use super::*;
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Owned {
    origin: String,
    pub hash: Option<String>,
    pub edits: Vec<Chunk>,
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) struct Prediction {
    pub from: String,
    path: String,
    before: Option<String>,
    pub expected: Vec<Owned>,
    drift: bool,
}
#[derive(Clone, Serialize, Deserialize)]
pub(super) enum Pending {
    Structured(Vec<Prediction>),
    Opaque(String, String),
    Unknown,
}
fn baseline(current: Option<String>, previous: &Owned) -> Result<Option<String>> {
    let mut out = current.unwrap_or_default();
    for c in previous.edits.iter().rev() {
        if c.kind == "create" {
            return Ok(None);
        }
        if c.kind == "delete" {
            return Ok(Some(c.original.clone()));
        }
        let end = c.start + c.text.len();
        ensure!(
            out.get(c.start..end) == Some(c.text.as_str()),
            "Invalid baseline"
        );
        out.replace_range(c.start..end, &c.original)
    }
    Ok(Some(out))
}
fn inventory(root: &Path) -> Result<String> {
    let mut entries = vec![];
    for p in paths(root)? {
        let Ok(file) = safe(root, &p) else { continue };
        let Ok(m) = file.symlink_metadata() else {
            continue;
        };
        #[cfg(unix)]
        let time = (m.ctime(), m.ctime_nsec());
        #[cfg(not(unix))]
        let time = m.modified()?;
        if m.is_file() {
            entries.push((p, m.len(), time))
        }
    }
    Ok(hash(format!("{entries:?}")))
}
fn update(t: &str, body: &[&str]) -> Result<String> {
    let lines = t.lines().collect::<Vec<_>>();
    let mut at = 0;
    let mut cursor = 0;
    let mut output = vec![];
    while at < body.len() {
        if body[at].starts_with("@@") {
            at += 1
        }
        let mut old = vec![];
        let mut new = vec![];
        while at < body.len() && !body[at].starts_with("@@") && body[at] != "*** End of File" {
            let l = body[at];
            at += 1;
            ensure!(l.starts_with([' ', '+', '-']), "Invalid patch line");
            if !l.starts_with('+') {
                old.push(&l[1..])
            }
            if !l.starts_with('-') {
                new.push(&l[1..])
            }
        }
        let eof = body.get(at) == Some(&"*** End of File");
        if eof {
            at += 1
        }
        let end = lines.len().checked_sub(old.len()).context("Unknown hunk")?;
        let start = if eof || old.is_empty() { end } else { cursor };
        let mut positions =
            (start..=end).filter(|&i| i >= cursor && lines[i..i + old.len()] == old);
        let pos = positions.next().context("Unknown hunk")?;
        ensure!(positions.next().is_none(), "Ambiguous hunk");
        output.extend(&lines[cursor..pos]);
        output.extend(new);
        cursor = pos + old.len()
    }
    output.extend(&lines[cursor..]);
    Ok(output.join("\n") + "\n")
}
pub(super) fn prepare(root: &Path, t: &Task, e: &V) -> Result<Pending> {
    let tool = s(&e["tool_name"]);
    let input = &e["tool_input"];
    if !matches!(tool, "apply_patch" | "Edit" | "Write" | "MultiEdit") {
        let inv = inventory(root)?;
        let key = hash(json!([t.id, e["agent_id"], e["cwd"], tool, input, inv]).to_string());
        return Ok(Pending::Opaque(inv, key));
    }
    let cwd = fs::canonicalize(text(&e["cwd"])?)?;
    let path = |name: &str| -> Result<String> {
        let mut f = PathBuf::new();
        for part in cwd.join(name).components() {
            match part {
                std::path::Component::ParentDir => {
                    ensure!(f != root && !f.is_symlink() && f.pop(), "Path traversal")
                }
                std::path::Component::CurDir => (),
                other => f.push(other.as_os_str()),
            }
        }
        let p = f
            .strip_prefix(root)?
            .to_str()
            .context("Invalid path")?
            .replace(std::path::MAIN_SEPARATOR, "/");
        safe(root, &p)?;
        Ok(p)
    };
    let mut entries = vec![];
    let mut add =
        |from: String, p: String, prior: Option<String>, next: Option<String>| -> Result<()> {
            if from != p {
                ensure!(read(root, &p)?.is_none(), "Move destination exists")
            }
            if let Some(n) = &next {
                ensure!(n.len() <= 4194304 && !n.contains('\0'), "Invalid text")
            }
            let before = prior.as_ref().map(hash);
            let previous = t.files.get(&from);
            let intact = previous.filter(|v| v.hash == before);
            let origin = intact.map_or(from.clone(), |x| x.origin.clone());
            let base = if let Some(prev) = intact {
                baseline(prior.clone(), prev)?
            } else {
                prior.clone()
            };
            let mut variants = vec![next.clone()];
            if prior.is_some_and(|v| v.contains("\r\n"))
                && let Some(n) = next.filter(|n| n.contains('\n') && !n.contains('\r'))
            {
                variants.push(Some(n.replace('\n', "\r\n")))
            }
            let mut expected = vec![];
            for v in variants {
                expected.push(Owned {
                    origin: origin.clone(),
                    hash: v.as_ref().map(hash),
                    edits: edits(&p, base.as_deref(), v.as_deref())?,
                })
            }
            entries.push(Prediction {
                from,
                path: p,
                before,
                expected,
                drift: previous.is_some() && intact.is_none(),
            });
            Ok(())
        };
    if tool == "apply_patch" {
        let lines: Vec<_> = text(&input["command"])?.trim().lines().collect();
        ensure!(
            lines.first() == Some(&"*** Begin Patch") && lines.last() == Some(&"*** End Patch"),
            "Invalid patch"
        );
        let header = re!(r"^\*\*\* (Add|Delete|Update) File: (.+)$");
        let mut i = 1;
        while i < lines.len() - 1 {
            let h = header.captures(lines[i]).context("Missing path")?;
            i += 1;
            let from = path(&h[2])?;
            let p = if let Some(to) = lines[i].strip_prefix("*** Move to: ") {
                i += 1;
                path(to)?
            } else {
                from.clone()
            };
            let start = i;
            while i < lines.len() - 1 && !header.is_match(lines[i]) {
                i += 1
            }
            let body = &lines[start..i];
            let prior = read(root, &from)?;
            let next = match &h[1] {
                "Delete" => None,
                "Update" => Some(update(prior.as_deref().context("File missing")?, body)?),
                _ => {
                    ensure!(
                        prior.is_none() && body.iter().all(|l| l.starts_with('+')),
                        "Invalid addition"
                    );
                    Some(body.iter().map(|l| format!("{}\n", &l[1..])).collect())
                }
            };
            add(from, p, prior, next)?
        }
    } else {
        let p = path(text(&input["file_path"])?)?;
        let prior = read(root, &p)?;
        let mut next = prior.clone().unwrap_or_default();
        if tool == "Write" {
            next = text(&input["content"])?.into()
        } else {
            let edits = if tool == "Edit" {
                std::slice::from_ref(input)
            } else {
                input["edits"].as_array().context("Invalid edits")?
            };
            for part in edits {
                let old = text(&part["old_string"])?;
                let new = text(&part["new_string"])?;
                if old.is_empty() && next.is_empty() {
                    next = new.to_string();
                    continue;
                }
                ensure!(!old.is_empty() && next.contains(old), "Missing edit");
                if part["replace_all"] == true {
                    next = next.replace(old, new)
                } else {
                    ensure!(next.find(old) == next.rfind(old), "Ambiguous edit");
                    next = next.replacen(old, new, 1)
                }
            }
        }
        add(p.clone(), p, prior, Some(next))?
    }
    ensure!(!entries.is_empty(), "Empty plan");
    Ok(Pending::Structured(entries))
}
pub(super) fn record(root: &Path, t: &mut Task, pending: Pending, failed: bool) -> Result<()> {
    match pending {
        Pending::Unknown => ensure!(failed, "Missing or unsupported edit record."),
        Pending::Opaque(inv, key) => {
            ensure!(
                inv == inventory(root)?,
                "Unattributed changes during a shell or external tool call."
            );
            if !failed {
                t.history.push(key);
                t.history.drain(..t.history.len().saturating_sub(48));
            }
        }
        Pending::Structured(entries) => {
            for e in entries {
                let actual = read(root, &e.path)?.map(hash);
                if e.from == e.path && actual == e.before {
                    continue;
                }
                if e.from != e.path {
                    let source = read(root, &e.from)?.map(hash);
                    if source == e.before && actual.is_none() {
                        continue;
                    }
                    ensure!(source.is_none(), "Move failed")
                }
                let owner = e
                    .expected
                    .into_iter()
                    .find(|x| x.hash == actual)
                    .context("Tool result differs from the requested edit.")?;
                if e.drift {
                    t.gap = "Concurrent changes interrupted the edit history.".into()
                }
                t.approved.clear();
                t.files.remove(&e.from);
                t.files.remove(&e.path);
                if !owner.edits.is_empty() || owner.origin != e.path {
                    t.files.insert(e.path, owner);
                }
            }
        }
    }
    Ok(())
}
pub(super) fn scope(root: &Path, t: &Task) -> Result<(Vec<Chunk>, String)> {
    ensure!(
        t.agents.is_empty(),
        "Wait for delegated work to finish before completing the task."
    );
    let mut gap = if t.pending.is_empty() {
        t.gap.clone()
    } else {
        "Missing post-tool event.".into()
    };
    let mut chunks = vec![];
    for (p, file) in &t.files {
        if Chunk::new(p, "").doc() && Chunk::new(&file.origin, "").doc() {
            continue;
        }
        let Ok(current) = read(root, p) else {
            gap = "Cannot safely read a changed file.".into();
            continue;
        };
        let drift = current.as_ref().map(hash) != file.hash;
        if drift {
            gap = "Concurrent edits excluded from inspection.".into()
        }
        let mut edits = file.edits.clone();
        if p != &file.origin {
            edits.insert(0, Chunk::new(p, "rename"))
        }
        for mut c in edits {
            if drift
                && (c.text.is_empty()
                    || current.as_ref().is_none_or(|v| {
                        v.find(&c.text) != Some(c.start) || v.rfind(&c.text) != Some(c.start)
                    }))
            {
                continue;
            }
            c.original.clear();
            c.id = (chunks.len() + 1).to_string();
            chunks.push(c)
        }
    }
    Ok((chunks, gap))
}
