use super::*;
use std::io::{Seek, SeekFrom};
pub fn builtin(name: &str) -> bool {
    matches!(name, "codex" | "claude")
}
pub fn command(name: &str, role: &str, model: &str, meter: bool) -> Result<Vec<String>> {
    if role == "verify" || !builtin(name) {
        return serde_json::from_str::<V>(name)
            .ok()
            .and_then(|v| argv(&v).ok())
            .with_context(|| format!("Expected a command as a JSON argument array for --{role}"));
    }
    let writer = role == "writer";
    let mut args = vec![name];
    if name == "codex" {
        args.push("exec");
        if meter {
            args.push("--json")
        }
    } else {
        args.push("--print");
        if meter {
            args.extend(["--output-format", "json"])
        }
    }
    if !model.is_empty() {
        ensure!(
            re!(r"^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$").is_match(model),
            "Invalid reviewer model"
        );
        args.extend(["--model", model])
    }
    if name == "codex" {
        args.extend([
            "--ephemeral",
            "--skip-git-repo-check",
            "--ignore-user-config",
            "--sandbox",
            if writer {
                "workspace-write"
            } else {
                "read-only"
            },
        ]);
        if !writer {
            args.extend(["--disable", "shell_tool", "--disable", "unified_exec"])
        }
        args.push("-")
    } else {
        args.extend([
            "--no-session-persistence",
            "--strict-mcp-config",
            "--disable-slash-commands",
            "--restricted",
            "--tools",
            if writer {
                "Read,Edit,Write,Glob,Grep"
            } else {
                ""
            },
            "--permission-mode",
            if writer { "acceptEdits" } else { "dontAsk" },
        ])
    }
    Ok(args.into_iter().map(String::from).collect())
}
pub fn clean(cmd: &mut Command) {
    for (k, _) in env::vars_os() {
        let t = k.to_string_lossy();
        if t.starts_with("GIT_")
            || matches!(&*t, "PWD" | "OLDPWD" | "INIT_CWD" | "RELAY_VALIDATORS")
        {
            cmd.env_remove(k);
        }
    }
    cmd.env("RELAY_RUNTIME_CHILD", "1");
}
// Anonymous files avoid deadlock on full pipes, even if a descendant inherits stdin.
pub fn process(cmd: &mut Command, input: &str, timeout: u64) -> Result<(Option<i32>, String)> {
    ensure!(timeout > 0, "Time limit exceeded");
    let mut data = tempfile::tempfile()?;
    data.write_all(input.as_bytes())?;
    data.rewind()?;
    let mut out = tempfile::tempfile()?;
    let err = tempfile::tempfile()?;
    cmd.stdin(data)
        .stdout(out.try_clone()?)
        .stderr(err.try_clone()?);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let mut child = cmd.spawn()?;
    let start = Instant::now();
    let status = loop {
        let big = out.metadata()?.len() > 4194304 || err.metadata()?.len() > 4194304;
        if big || start.elapsed() >= Duration::from_millis(timeout) {
            #[cfg(unix)]
            unsafe {
                libc::kill(-(child.id() as i32), libc::SIGKILL);
            }
            let _ = child.kill();
            let _ = child.wait();
            bail!("Process exceeded time or output limit")
        }
        if let Some(exit) = child.try_wait()? {
            break exit;
        }
        thread::sleep(Duration::from_millis(3))
    };
    out.seek(SeekFrom::Start(0))?;
    let mut buf = String::new();
    out.take(4194305).read_to_string(&mut buf)?;
    ensure!(buf.len() <= 4194304, "Output too large");
    Ok((status.code(), buf))
}
pub fn invoke(
    args: &[String],
    dir: &Path,
    input: &str,
    timeout: u64,
) -> Result<(Option<i32>, String)> {
    let mut cmd = Command::new(&args[0]);
    cmd.current_dir(dir).args(&args[1..]);
    clean(&mut cmd);
    process(&mut cmd, input, timeout)
}
pub fn exec(role: &str, args: &[String], dir: &Path, input: &str, timeout: u64) -> Result<String> {
    let (status, out) = invoke(args, dir, input, timeout)
        .map_err(|_| anyhow!("{role} failed (process error or timeout)"))?;
    ensure!(status == Some(0), "{role} failed (exit {status:?})");
    Ok(out)
}
pub fn completion(host: &str, raw: &str) -> Result<(String, V)> {
    let mut usage = vec![];
    let mut answer = None;
    if host == "codex" {
        for line in raw.lines().filter(|x| !x.trim().is_empty()) {
            let e: V = serde_json::from_str(line)?;
            if e["type"] == "item.completed" && e["item"]["type"] == "agent_message" {
                answer = e["item"]["text"].as_str().map(String::from)
            }
            if e["type"] == "turn.completed" {
                usage.push(e["usage"].clone())
            }
        }
    } else {
        let e: V = serde_json::from_str(raw)?;
        if e["is_error"] != true {
            answer = e["result"].as_str().map(String::from)
        }
        usage.push(e["usage"].clone())
    }
    let tokens = if usage.is_empty() {
        None
    } else {
        usage.iter().try_fold(0u64, |n, u| {
            n.checked_add(u["input_tokens"].as_u64()?)?
                .checked_add(u["output_tokens"].as_u64()?)
        })
    };
    Ok((answer.context("Missing model response")?, json!(tokens)))
}
pub fn coverage(req: &V, res: &V) -> Result<()> {
    let mut expected: Set<_> = arr(&req["changes"]).iter().map(|v| s(&v["id"])).collect();
    ensure!(
        res["reviewed"].is_array()
            && arr(&res["reviewed"]).len() == expected.len()
            && arr(&res["reviewed"]).iter().all(|v| expected.remove(s(v))),
        "Incomplete inspection coverage"
    );
    Ok(())
}
fn keys(v: &V, allowed: &str) -> bool {
    v.as_object().is_some_and(|m| {
        m.keys()
            .all(|k| allowed.split_ascii_whitespace().any(|a| a == k))
    })
}
fn present(v: &V) -> bool {
    !s(v).trim().is_empty() && s(v).chars().count() <= 1600
}
pub const DIMENSIONS: [&str; 7] = [
    "architecture",
    "conventions",
    "simplicity",
    "correctness",
    "maintainability",
    "reliability",
    "testing",
];
pub fn validate(req: &V, res: &V, calibrated: bool) -> Result<V> {
    let stage = s(&req["kind"]);
    let allowed = match stage {
        "implementation-quality" => "reviewId reviewed findings assessments",
        "test-effectiveness" => "reviewId reviewed findings challenges",
        _ => "reviewId reviewed findings",
    };
    ensure!(
        keys(res, allowed) && res["reviewId"] == req["reviewId"] && res["findings"].is_array(),
        "Missing or stale inspection evidence"
    );
    coverage(req, res)?;
    let findings = arr(&res["findings"]);
    let ids: Map<_, _> = arr(&req["changes"])
        .iter()
        .map(|c| (s(&c["id"]), s(&c["text"])))
        .collect();
    let mut out =
        json!({"reviewId":res["reviewId"],"findings":findings,"passed":findings.is_empty()});
    if stage.is_empty() {
        let mut seen = Set::new();
        for f in findings {
            let k = s(&f["id"]);
            ensure!(
                keys(f, "id reason replacement")
                    && ids.contains_key(k)
                    && seen.insert(k)
                    && present(&f["reason"])
                    && f.get("replacement").is_none_or(V::is_string),
                "Invalid or out-of-scope finding"
            )
        }
        return Ok(out);
    }
    for f in findings {
        let evidence = &f["evidence"];
        ensure!(
            present(&f["reason"])
                && ids.get(s(&f["id"])).is_some_and(|t| if t.is_empty() {
                    evidence == ""
                } else {
                    present(evidence) && t.contains(s(evidence))
                }),
            "Invalid or out-of-scope finding evidence"
        )
    }
    if stage == "implementation-quality" {
        let a = &res["assessments"];
        ensure!(
            a.as_object().is_some_and(|m| m.len() == DIMENSIONS.len())
                && DIMENSIONS
                    .iter()
                    .all(|&d| matches!(s(&a[d]), "pass" | "na" | "fail" | "unknown"))
                && a["correctness"] != "na",
            "Incomplete quality assessment"
        );
        let mut missing: Set<_> = DIMENSIONS.into_iter().filter(|&k| a[k] == "fail").collect();
        for f in findings {
            let dim = s(&f["dimension"]);
            ensure!(
                keys(f, "id dimension reason evidence") && a[dim] == "fail",
                "Invalid or out-of-scope quality finding"
            );
            missing.remove(dim);
        }
        ensure!(missing.is_empty(), "Missing quality finding evidence");
        let unknown: Vec<_> = DIMENSIONS
            .into_iter()
            .filter(|&k| a[k] == "unknown")
            .collect();
        if !unknown.is_empty() {
            out["passed"] = json!(false)
        }
        out["unknown"] = json!(unknown);
        out["assessments"] = a.clone();
    } else {
        let challenges = arr(&res["challenges"]);
        ensure!(
            (1..=48).contains(&challenges.len()),
            "Missing test challenges"
        );
        let mut survivors: Map<_, _> = arr(&req["mutations"]["probes"])
            .iter()
            .filter(|p| p["outcome"] == "survived")
            .map(|p| (s(&p["probe"]), s(&p["id"])))
            .collect();
        let mut pending: Set<_> = arr(&req["recheck"]).iter().map(|r| s(&r["key"])).collect();
        let mut gaps = vec![];
        let mut unresolved = vec![];
        let mut counts = Map::new();
        for c in challenges {
            let k = s(&c["id"]);
            let v = s(&c["verdict"]);
            ensure!(
                keys(
                    c,
                    "id invariant fault example verdict probe recheck expected incorrect missedBy"
                ) && ids.contains_key(k)
                    && ["invariant", "fault", "example"]
                        .iter()
                        .all(|&x| present(&c[x]))
                    && matches!(
                        v,
                        "covered" | "gap" | "unknown" | "equivalent" | "na" | "suggestion"
                    ),
                "Invalid test challenge"
            );
            if let Some(r) = c.get("recheck") {
                ensure!(
                    pending.remove(s(r)) && !matches!(v, "na" | "suggestion"),
                    "Invalid test recheck"
                )
            }
            if let Some(p) = c.get("probe") {
                ensure!(
                    survivors.remove(s(p)) == Some(k)
                        && matches!(v, "gap" | "equivalent" | "unknown"),
                    "Invalid survivor assessment"
                )
            }
            if v == "gap" {
                ensure!(
                    !calibrated
                        || (["expected", "incorrect", "missedBy"]
                            .iter()
                            .all(|&x| present(&c[x]))
                            && s(&c["expected"]).trim() != s(&c["incorrect"]).trim()),
                    "Missing discriminating evidence for test gap"
                );
                gaps.push(k)
            }
            if matches!(v, "gap" | "unknown") {
                unresolved.push(json!({
                    "key": (unresolved.len()+1).to_string(),
                    "invariant": c["invariant"],
                    "fault": c["fault"],
                    "example": c["example"]
                }));
                if v == "unknown" {
                    push(
                        &mut out["findings"],
                        json!({"id":k,"reason":format!("Check the unresolved behavior. {}",s(&c["example"]))}),
                    )
                }
            }
            *counts.entry(v).or_insert(0) += 1;
        }
        ensure!(survivors.is_empty(), "Unreviewed surviving mutation");
        ensure!(pending.is_empty(), "Missing test recheck");
        for f in findings {
            ensure!(keys(f, "id reason evidence"), "Invalid test finding");
            let i = gaps
                .iter()
                .position(|&k| f["id"] == k)
                .context("Invalid or out-of-scope test finding")?;
            gaps.remove(i);
        }
        ensure!(gaps.is_empty(), "Missing test finding");
        out["passed"] = json!(unresolved.is_empty());
        out["unresolved"] = json!(unresolved);
        out["counts"] = json!(counts)
    }
    Ok(out)
}
pub fn request(
    stage: &str,
    chunks: &[Chunk],
    context: &V,
    checks: &V,
    mutations: &V,
    recheck: &V,
) -> V {
    let mut r = json!({"reviewId":id(),"changes":chunks.iter().map(|c|c.payload(stage)).collect::<Vec<_>>()});
    let body = match stage {
        "quality" => {
            r["kind"] = json!("implementation-quality");
            r["checks"] = checks.clone();
            r["dimensions"] = json!(DIMENSIONS);
            r["context"] = context.clone();
            let rubric = bundle::asset("protocols/implementation-quality.md")
                .split("## Independent review")
                .nth(1)
                .unwrap()
                .split("## Final verification")
                .next()
                .unwrap();
            let invariants = if checks["candidateInvariants"].is_array() {
                "Challenge error paths, intent and preserved state with a concrete counterexample. Invariants are hypotheses. Require support in the contract."
            } else {
                ""
            };
            let incremental = if context["incremental"] == true {
                "Only task tests changed. Check correctness and interaction with the public contract across all dimensions."
            } else {
                ""
            };
            include_str!("data/quality.txt")
                .replace("{rubric}", rubric)
                .replace("{invariants}", invariants)
                .replace("{incremental}", incremental)
        }
        "effectiveness" => {
            r["kind"] = json!("test-effectiveness");
            r["checks"] = checks.clone();
            r["goal"] = context["goal"].clone();
            r["mutations"] = mutations.clone();
            r["recheck"] = recheck.clone();
            let protocol = bundle::asset("protocols/test-effectiveness.md");
            let challenge = protocol.split("## Challenge").nth(1).unwrap();
            let (rubric, calibration) = challenge.split_once("## Calibration").unwrap();
            include_str!("data/effectiveness.txt")
                .replace("{rubric}", rubric)
                .replace(
                    "{calibration}",
                    calibration
                        .split("## Strengthen and verify")
                        .next()
                        .unwrap(),
                )
        }
        _ => {
            let checklist = bundle::asset("skills/simplify/SKILL.md")
                .split("## Automatic checklist")
                .nth(1)
                .unwrap()
                .split("## Explicit simplification")
                .next()
                .unwrap();
            format!("{}\n{}", include_str!("data/anti.txt"), checklist)
        }
    };
    let mut body = body;
    if stage == "effectiveness"
        && let Some(control) = evals::experiment("AB", "review")
    {
        let start = body.find("On initial review").unwrap();
        let end = body.find("If recheck is nonempty").unwrap();
        body.replace_range(start..end, &control);
    }
    r["instructions"] = json!(body);
    r
}
pub fn review(stage: &str, name: &str, request: &V, simple: bool, timeout: u64) -> Result<V> {
    let fast = !env_or("RELAY_FAST_MODEL", "").is_empty()
        && (stage == "antiSlop" || (simple && env_or("RELAY_FAST_RECHECK", "") == "on"));
    let model = env_or(
        if fast {
            "RELAY_FAST_MODEL"
        } else {
            "RELAY_REVIEW_MODEL"
        },
        "",
    );
    let meter = builtin(name) && env_or("RELAY_MEASURE_TOKENS", "") == "on";
    let args = command(name, "reviewer", &model, meter)?;
    let dir = tempdir()?;
    let start = Instant::now();
    let raw = exec("reviewer", &args, dir.path(), &request.to_string(), timeout)?;
    let (raw, tokens) = if meter {
        completion(name, &raw)?
    } else {
        (raw, V::Null)
    };
    let res = serde_json::from_str(&raw).context("Invalid reviewer JSON")?;
    let mut out = validate(
        request,
        &res,
        builtin(name) && evals::experiment("AB", "review").is_none(),
    )?;
    out["duration"] = json!(elapsed(start));
    if meter {
        out["tokens"] = tokens
    }
    out["route"] = json!(if !builtin(name) {
        "adapter"
    } else if fast {
        "fast"
    } else if model.is_empty() {
        "default"
    } else {
        "standard"
    });
    Ok(out)
}
pub fn verify(dir: &Path, state: &Snapshot, args: &[String], timeout: u64) -> Result<()> {
    let temp = tempdir()?;
    let cwd = temp.path().join("check");
    state.copy(dir, &cwd)?;
    exec("verify", args, &cwd, "", timeout)?;
    state.check(&cwd, None)
}
pub fn syntax(root: &Path, chunks: &[Chunk]) -> Result<usize> {
    let mut checked = Set::new();
    for c in chunks {
        if !matches!(c.kind.as_str(), "edit" | "create")
            || !re!(r"\.(?:[cm]?js|json)$").is_match(&c.path)
            || re!(r"(^|/)(tsconfig|jsconfig)(\..+)?\.json$").is_match(&c.path)
            || !checked.insert(&c.path)
        {
            continue;
        }
        let t = read(root, &c.path)?.context("Missing source")?;
        if c.path.ends_with(".json") {
            serde_json::from_str::<V>(&t).context("Invalid JSON")?;
        } else {
            let src = boa_engine::Source::from_bytes(t.as_bytes());
            let ctx = &mut boa_engine::Context::default();
            let valid = if c.path.ends_with(".cjs") {
                boa_engine::Script::parse(src, None, ctx).is_ok()
            } else {
                boa_engine::Module::parse(src, None, ctx).is_ok()
            };
            ensure!(valid, "JavaScript syntax check failed")
        }
    }
    Ok(checked.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn receipts_bind_each_fragment_once_to_the_current_review() {
        let request = json!({"reviewId":"current","changes":[{"id":"a"},{"id":"b"}]});
        let proof = json!({"reviewId":"current","reviewed":["b","a"],"findings":[]});
        assert!(validate(&request, &proof, false).is_ok());
        for (field, bad) in [
            ("reviewId", json!("previous")),
            ("reviewed", json!(["a", "a"])),
            ("reviewed", json!(["a"])),
            ("reviewed", json!(["a", "unrelated"])),
            (
                "findings",
                json!([{"id":"unrelated","reason":"outside the task"}]),
            ),
            ("command", json!("unexpected")),
        ] {
            let mut receipt = proof.clone();
            receipt[field] = bad;
            assert!(validate(&request, &receipt, false).is_err(), "{field}");
        }
    }
}
