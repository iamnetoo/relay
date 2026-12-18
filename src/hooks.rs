use super::*;
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt};
mod edits;
#[derive(Serialize, Deserialize, Default, Clone)]
struct Task {
    id: String,
    turn: String,
    goal: String,
    agents: Set<String>,
    pending: Map<String, edits::Pending>,
    files: Map<String, edits::Owned>,
    gap: String,
    attempts: u8,
    continuation: String,
    checking: String,
    approved: String,
    rejected: V,
    memo: V,
    seen: Vec<String>,
    guided: bool,
    history: Vec<String>,
    hinted: bool,
}
struct Store {
    path: PathBuf,
}
impl Store {
    fn open(root: &Path, host: &str, session: &str) -> Result<Self> {
        ensure!(!session.is_empty(), "Missing session id");
        #[cfg(unix)]
        let uid = unsafe { libc::geteuid() };
        #[cfg(not(unix))]
        let uid = "user";
        let dir = env::temp_dir().join(format!("relay-native-{uid}"));
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        builder.mode(0o700);
        if let Err(e) = builder.create(&dir) {
            ensure!(
                e.kind() == io::ErrorKind::AlreadyExists,
                "Private state unavailable"
            )
        }
        let m = dir.symlink_metadata()?;
        ensure!(m.is_dir(), "Unsafe hook state");
        #[cfg(unix)]
        ensure!(m.mode() & 0o077 == 0 && m.uid() == uid, "Unsafe hook state");
        Ok(Self {
            path: dir.join(format!(
                "{}.json",
                hash(json!([root, host, session]).to_string())
            )),
        })
    }
    fn update<T>(&self, f: impl FnOnce(&mut Option<Task>) -> Result<T>) -> Result<T> {
        // Lock the store only while changing state. Review processes run outside the lock.
        let lock = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(self.path.with_file_name("state.lock"))?;
        lock.lock()?;
        let mut task = if self.path.try_exists()? {
            ensure!(regular(&self.path.symlink_metadata()?), "Unsafe state");
            Some(serde_json::from_slice(&fs::read(&self.path)?)?)
        } else {
            None
        };
        let out = f(&mut task)?;
        if let Some(t) = task {
            atomic(&self.path, &serde_json::to_vec(&t)?)?
        } else if self.path.try_exists()? {
            fs::remove_file(&self.path)?
        }
        Ok(out)
    }
    fn prune(&self) -> Result<()> {
        for e in fs::read_dir(self.path.parent().unwrap())? {
            let e = e?;
            if re!(r"^[0-9a-f]{64}\.json$").is_match(&e.file_name().to_string_lossy())
                && e.metadata()?
                    .modified()?
                    .elapsed()
                    .unwrap_or_default()
                    .as_secs()
                    > 86400
            {
                let _ = fs::remove_file(e.path());
            }
        }
        Ok(())
    }
}
fn out_of_turn(t: &Task, e: &V) -> bool {
    !t.turn.is_empty()
        && e["turn_id"].is_string()
        && t.turn != e["turn_id"]
        && !t.agents.contains(s(&e["agent_id"]))
        && t.continuation.is_empty()
}
fn reply(name: &str, msg: &str) -> V {
    if msg.is_empty() {
        json!({})
    } else {
        json!({"hookSpecificOutput":{"hookEventName":name,"additionalContext":msg}})
    }
}
fn advise(root: &Path, t: &mut Task, name: &str, chunks: &[Chunk], ev: &mut V) -> Result<V> {
    let readonly = re!(
        r"(?i)^(?:[/$]relay\s+)?(?:review|context|plan|validation|explain|trace|impact|risk|verify)\b"
    );
    if env_or("RELAY_QUALITY", "") == "off" || chunks.is_empty() && readonly.is_match(&t.goal) {
        return Ok(json!({}));
    }
    let hits = t.memo["hits"].as_u64().unwrap_or(0);
    let ctx = validation::context(root, &t.goal, chunks, None, &mut t.memo)?;
    let plan = validation::plan(&ctx, chunks, &validation::policy()?)?;
    ev["contextHits"] = json!(t.memo["hits"].as_u64().unwrap_or(0) - hits);
    ev["budget"] = plan["complexity"].clone();
    ev["strategy"] = plan["strategy"].clone();
    ev["principles"] = plan["principles"].clone();
    let msg = validation::guidance(
        &ctx,
        &plan,
        env_or("RELAY_TEST_REVIEWER", "") != "off",
        &mut t.seen,
    )?;
    t.guided = true;
    ev["guidanceBytes"] = json!(msg.len());
    Ok(reply(name, &msg))
}
fn finish(t: &mut Task, issue: &str) -> V {
    let msg = format!("Relay implementation checks incomplete. {issue}");
    if env_or("RELAY_HOOK_MODE", "") == "advisory" {
        return json!({"systemMessage":msg});
    }
    t.attempts = t.attempts.saturating_add(1);
    if t.attempts >= 3 {
        let reason = format!("{msg} Retry limit reached. No approval.");
        return json!({"continue":false,"stopReason":reason,"systemMessage":reason});
    }
    let reason = format!(
        "{msg} Recheck the owned edits and rerun affected tests after any fix. Leave unrelated work untouched. Do not claim approval."
    );
    t.continuation = hash(&reason);
    json!({"decision":"block","reason":reason})
}
fn gate(root: &Path, host: &str, t: &mut Task, ev: &mut V) -> Result<V> {
    let (chunks, gap) = edits::scope(root, t)?;
    ev["fragments"] = json!(chunks.len());
    ev["gap"] = json!(!gap.is_empty());
    if !gap.is_empty() {
        ev["scopeIssue"] = json!(gap)
    }
    if chunks.is_empty() {
        ensure!(gap.is_empty(), "{gap}");
        return Ok(json!({}));
    }
    let anti = env_or("RELAY_HOOK_REVIEWER", host);
    let quality = if gap.is_empty() && env_or("RELAY_QUALITY", "") != "off" {
        env_or("RELAY_QUALITY_REVIEWER", &anti)
    } else {
        "off".into()
    };
    let tester = env_or("RELAY_TEST_REVIEWER", &quality);
    let verify = if quality != "off" {
        env::var("RELAY_QUALITY_VERIFY")
            .ok()
            .map(|x| runner::command(&x, "verify", "", false))
            .transpose()?
    } else {
        None
    };
    let cfg = pipeline::Config {
        anti,
        quality,
        tester,
        verify,
        timeout: 120000,
        mutate: env_or("RELAY_MUTATIONS", "") != "off",
        contract: env_or("RELAY_TEST_CONTRACT", "")
            .chars()
            .take(2400)
            .collect(),
        scope: validation::intent(&env_or("RELAY_QUALITY_VERIFY_DESCRIPTION", "")),
    };
    ensure!(
        !cfg.quality() || t.guided,
        "Missing engineering context before editing"
    );
    let policy = if gap.is_empty() {
        validation::policy()?
    } else {
        validation::Policy {
            config: json!({}),
            budget: 30000,
        }
    };
    let hits = t.memo["hits"].as_u64().unwrap_or(0);
    let ctx = validation::context(root, &t.goal, &chunks, None, &mut t.memo)?;
    ev["contextHits"] = json!(t.memo["hits"].as_u64().unwrap_or(0) - hits);
    let full = cfg.verify.is_some()
        || policy
            .config
            .as_object()
            .unwrap()
            .values()
            .any(|v| v["workspace"] == true);
    let relevant = || {
        if full {
            paths(root)
        } else {
            Ok(t.files.keys().cloned().collect())
        }
    };
    let state = Snapshot::take(root, Some(&relevant()?))?;
    let signature = hash(json!([cfg.settings(), ctx, chunks, state.hash, policy]).to_string());
    if gap.is_empty() {
        if t.approved == signature && policy.config == json!({}) {
            ev["cache"] = json!({"mode":"approved"});
            return Ok(json!({}));
        }
        if t.rejected["signature"] == signature {
            ev["cache"] = json!({"mode":"rejected"});
            let issue = s(&t.rejected["issue"]).to_owned();
            return Ok(finish(t, &issue));
        }
    }
    let fresh = || -> Result<()> {
        if gap.is_empty() {
            state
                .check(root, Some(&relevant()?))
                .context("The result changed during inspection")?;
            for (p, file) in &t.files {
                ensure!(
                    read(root, p)?.map(hash) == file.hash,
                    "The result changed during inspection"
                )
            }
            if cfg.quality() {
                ensure!(
                    validation::context(root, &t.goal, &chunks, None, &mut V::Null)? == ctx,
                    "Engineering context changed during inspection"
                )
            }
        }
        Ok(())
    };
    let out = pipeline::Gate {
        root,
        state: &state,
        chunks: &chunks,
        ctx: &ctx,
        cfg: &cfg,
        policy: &policy,
        previous: &t.rejected["cache"],
        fresh: &fresh,
    }
    .inspect(ev)?;
    ensure!(gap.is_empty(), "{gap}");
    if out["passed"] != true {
        t.approved.clear();
        t.rejected = json!({"signature":signature,"issue":out["feedback"],"cache":out["cache"]});
        return Ok(finish(t, s(&out["feedback"])));
    }
    t.approved = signature;
    t.rejected = V::Null;
    t.continuation.clear();
    ev["approved"] = json!(true);
    let message = if cfg.quality() {
        let tests = if ev["effectiveness"].is_object() {
            format!(
                " Test effectiveness reviewed. Mutations {}, rejected {}, survived {}.",
                s(&ev["effectiveness"]["mutationRun"]),
                ev["effectiveness"]["rejected"],
                ev["effectiveness"]["survived"]
            )
        } else {
            String::new()
        };
        format!(
            "Relay anti-slop and quality review passed. Project checks {}. Files checked for syntax {}.{tests}{}",
            s(&ev["verification"]),
            ev["syntaxFiles"],
            validation::summary(&ev["validation"])
        )
    } else {
        "Relay anti-slop passed for the verified task changes.".into()
    };
    Ok(json!({"systemMessage":message}))
}
fn handle(host: &str, root: &Path, e: &V, ev: &mut V) -> Result<V> {
    ensure!(matches!(host, "codex" | "claude"), "Unknown host");
    let store = Store::open(root, host, text(&e["session_id"])?)?;
    let name = text(&e["hook_event_name"])?;
    if name == "Stop" {
        if env::var_os("RELAY_EVAL_TASK").is_some() {
            ev["sample"] = json!(evals::capture(root).ok())
        }
        let snapshot = store.update(|task| {
            let Some(t) = task.as_mut().filter(|t| !out_of_turn(t, e)) else {
                return Ok(None);
            };
            t.checking = id();
            ev["task"] = json!(t.id);
            Ok(Some(t.clone()))
        })?;
        let Some(mut t) = snapshot else {
            return Ok(json!({}));
        };
        let result = gate(root, host, &mut t, ev)
            .unwrap_or_else(|err| finish(&mut t, &format!("Inspection failed. {err}")));
        return store.update(|task| {
            let Some(live) = task.as_mut().filter(|x| x.id == t.id) else {
                return Ok(json!({}));
            };
            if live.checking != t.checking {
                return Ok(finish(live, "Edit history changed during inspection."));
            }
            t.checking.clear();
            *live = t;
            Ok(result)
        });
    }
    store.update(|task| transition(&store, task, host, root, e, ev))
}

fn transition(
    store: &Store,
    task: &mut Option<Task>,
    host: &str,
    root: &Path,
    e: &V,
    ev: &mut V,
) -> Result<V> {
    let name = text(&e["hook_event_name"])?;
    let tool = s(&e["tool_name"]);
    let agent = s(&e["agent_id"]);
    if !matches!(name, "UserPromptSubmit" | "SessionEnd")
        && task.as_ref().is_some_and(|t| out_of_turn(t, e))
    {
        return Ok(json!({}));
    }
    if matches!(name, "SessionEnd" | "Interrupt" | "StopFailure") {
        *task = None;
        return Ok(json!({}));
    }
    let prompt = s(&e["prompt"]).trim();
    let expand = name == "UserPromptExpansion"
        && e["command_name"] == "relay"
        && e["expansion_type"] == "slash_command";
    let skill = name == "PreToolUse"
        && tool == "Skill"
        && e["tool_input"]["skill"] == "relay"
        && task.is_none();
    if name == "UserPromptSubmit" || expand || skill {
        if name == "UserPromptSubmit" {
            store.prune()?;
            if let Some(t) = task.as_mut().filter(|t| t.continuation == hash(prompt)) {
                t.turn = s(&e["turn_id"]).into();
                t.continuation.clear();
                return Ok(json!({}));
            }
            let explicit = if host == "codex" {
                re!(r"(?:^|\s)(?:\$relay|\[\$relay\]\([^)]+\))(?:\s|$)").is_match(prompt)
            } else {
                re!(r"^/relay(?:\s|$)").is_match(prompt)
            };
            ev["explicit"] = json!(explicit);
            if !explicit && env_or("RELAY_HOOK_SCOPE", "") != "project" {
                *task = None;
                return Ok(json!({}));
            }
        } else {
            ev["explicit"] = json!(true)
        }
        let goal = [
            s(&e["command_args"]),
            s(&e["tool_input"]["args"]),
            prompt,
            task.as_ref().map_or("", |t| t.goal.as_str()),
        ]
        .into_iter()
        .find(|v| !v.is_empty())
        .unwrap_or("");
        *task = Some(Task {
            id: id(),
            turn: s(&e["turn_id"]).into(),
            goal: validation::intent(goal),
            ..Default::default()
        });
        let t = task.as_mut().unwrap();
        ev["task"] = json!(t.id);
        return Ok(advise(root,t,name,&[],ev).unwrap_or_else(|_| {
            t.gap = "Engineering context unavailable. Check RELAY_VALIDATORS and RELAY_VALIDATION_BUDGET_MS.".into();
            json!({"systemMessage":t.gap})
        }));
    }
    let Some(t) = task else { return Ok(json!({})) };
    ev["task"] = json!(t.id);
    match name {
        "SubagentStart" if !agent.is_empty() => {
            t.agents.insert(agent.into());
            t.checking.clear()
        }
        "SubagentStop" => {
            t.agents.remove(agent);
        }
        "PreToolUse" | "PostToolUse" | "PostToolUseFailure" if tool != "Skill" => {
            let readonly = matches!(tool, "Read" | "Glob" | "Grep");
            if readonly && name != "PreToolUse" {
                return Ok(json!({}));
            }
            if !readonly {
                t.checking.clear()
            }
            let key = hash(json!([e["turn_id"], agent, tool, e["tool_use_id"]]).to_string());
            if s(&e["tool_use_id"]).is_empty() && !readonly {
                t.gap = "Missing tool id.".into();
                return Ok(json!({}));
            }
            if name == "PreToolUse" {
                if t.pending.contains_key(&key) {
                    t.gap = "Duplicate tool id.".into()
                }
                let pending = edits::prepare(root, t, e).unwrap_or(edits::Pending::Unknown);
                let mut out = json!({});
                if let edits::Pending::Structured(entries) = &pending {
                    let mut proposed: Vec<_> = entries
                        .iter()
                        .flat_map(|x| x.expected[0].edits.clone())
                        .collect();
                    if !proposed.is_empty() {
                        proposed.extend(
                            t.files
                                .iter()
                                .filter(|(p, _)| !entries.iter().any(|x| x.from == p.as_str()))
                                .flat_map(|(_, f)| f.edits.clone()),
                        );
                        out = advise(root, t, name, &proposed, ev).unwrap_or_else(|_| {
                            t.gap = "Engineering context unavailable.".into();
                            json!({"systemMessage":t.gap})
                        })
                    }
                }
                if let edits::Pending::Opaque(_, fingerprint) = &pending {
                    if t.history.contains(fingerprint) {
                        ev["repeated"] = json!(true);
                        if ev["toolKind"] == "read" && !t.hinted {
                            t.hinted = true;
                            out = reply(
                                name,
                                "A read repeated with no detected project change. Reuse prior evidence where reliable. Continue reading for missing context or possible drift.",
                            )
                        }
                    }
                    if readonly {
                        t.history.push(fingerprint.clone());
                        t.history.drain(..t.history.len().saturating_sub(48));
                    }
                }
                if !readonly {
                    t.pending.insert(key, pending);
                }
                return Ok(out);
            }
            let pending = t.pending.remove(&key).unwrap_or(edits::Pending::Unknown);
            if let Err(err) = edits::record(root, t, pending, name == "PostToolUseFailure") {
                t.gap = err.to_string()
            }
        }
        _ => (),
    }
    Ok(json!({}))
}
pub(crate) fn trace(ev: &V) -> Result<()> {
    let Some(path) = env::var_os("RELAY_HOOK_TRACE")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
    else {
        return Ok(());
    };
    let mut options = fs::OpenOptions::new();
    options.append(true);
    #[cfg(unix)]
    options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    let mut file = options.open(path)?;
    let m = file.metadata()?;
    ensure!(regular(&m), "Unsafe trace");
    #[cfg(unix)]
    ensure!(
        m.uid() == unsafe { libc::geteuid() } && m.mode() & 0o077 == 0,
        "Trace must be private"
    );
    file.write_all(format!("{ev}\n").as_bytes())?;
    Ok(())
}
pub fn entry(args: &[String]) {
    if env_or("RELAY_RUNTIME_CHILD", "") == "1" || env_or("RELAY_HOOK_MODE", "") == "off" {
        println!("{{}}");
        return;
    }
    let t = Instant::now();
    let host = args.first().map_or("", String::as_str);
    let e: V = serde_json::from_reader(io::stdin().take(16777216)).unwrap_or_default();
    let tool = s(&e["tool_name"]);
    let command = s(&e["tool_input"]["command"]).trim();
    let verify = re!(
        r"^(node .*check|node --test|npm (run )?(test|verify|check)|cargo test|go test|pytest|vitest|jest|relay eval check)"
    );
    let read =
        re!(r"^(cat|head|tail|ls|rg|pwd|grep|wc|git (diff|status|show|log|ls-files)|sed -n)\b");
    let kind = match tool {
        "apply_patch" | "Edit" | "Write" | "MultiEdit" => "edit",
        "Read" | "Glob" | "Grep" => "read",
        "Bash" | "PowerShell" if verify.is_match(command) => "verify",
        "Bash" | "PowerShell"
            if read.is_match(command)
                && !command.contains(['\n', ';', '&', '|', '>', '<', '$', '`']) =>
        {
            "read"
        }
        "Bash" | "PowerShell" => "command",
        _ => "other",
    };
    let mut ev = json!({
        "event": e["hook_event_name"],
        "host": host,
        "session": hash(s(&e["session_id"])),
        "edit": kind=="edit",
        "startedAt": now()
    });
    if e["tool_use_id"].is_string() {
        ev["call"] = json!(hash(
            json!([e["agent_id"], tool, e["tool_use_id"]]).to_string()
        ));
        ev["toolKind"] = json!(kind)
    }
    if e["agent_id"].is_string() {
        ev["worker"] = json!(hash(s(&e["agent_id"])))
    }
    if e["model"].is_string() {
        ev["model"] = e["model"].clone()
    }
    let out = (|| -> Result<V> {
        let a = Args::parse(args.iter().skip(1).cloned())?;
        a.validate("project", 0)?;
        handle(host, &a.root()?, &e, &mut ev)
    })()
    .unwrap_or_else(|_| {
        let m = "Relay could not verify the session. No approval.";
        if (e.is_null() || e["hook_event_name"] == "Stop")
            && env_or("RELAY_HOOK_MODE", "") != "advisory"
        {
            json!({"continue":false,"stopReason":m,"systemMessage":m})
        } else {
            json!({"systemMessage":m})
        }
    });
    ev["timings"]["total"] = json!(elapsed(t));
    if out["continue"] == false {
        ev["decision"] = json!("halt")
    } else if out["decision"].is_string() {
        ev["decision"] = out["decision"].clone()
    }
    if trace(&ev).is_err() {
        eprintln!("Relay could not append hook evidence.")
    }
    println!("{out}")
}
