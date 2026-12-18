use super::*;
mod benchmark;
mod live;
mod offline;
mod oracle;
mod reports;
mod review;
const TASKS: [&str; 4] = ["feed", "refunds", "capacity", "resolver"];
fn spec(name: &str) -> Result<V> {
    Ok(serde_json::from_str(match name {
        "policy" => include_str!("../evals/quality/policy.json"),
        "feed" => include_str!("../evals/quality/tasks/feed.json"),
        "refunds" => include_str!("../evals/quality/tasks/refunds.json"),
        "capacity" => include_str!("../evals/quality/tasks/capacity.json"),
        "resolver" => include_str!("../evals/quality/tasks/resolver.json"),
        _ => bail!("Unknown benchmark task"),
    })?)
}
fn fixture(dir: &Path) -> Result<()> {
    git(dir, &["init", "-q", "-b", "main"])?;
    Ok(())
}
fn commit(dir: &Path) -> Result<()> {
    git(dir, &["add", "-A"])?;
    git(
        dir,
        &[
            "-c",
            "core.hooksPath=/dev/null",
            "-c",
            "user.name=Relay",
            "-c",
            "user.email=eval@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-qm",
            "Synthetic project",
        ],
    )?;
    Ok(())
}
fn executable() -> Result<String> {
    Ok(env::current_exe()?
        .to_str()
        .context("Unsupported executable path")?
        .into())
}
pub fn dispatch(a: &Args) -> Result<V> {
    ensure!(
        !(a.has("live") && a.has("dry-run")),
        "--dry-run and --live are mutually exclusive"
    );
    match a.pos.first().map_or("offline", String::as_str) {
        "review" => review::run(a),
        "proxy" | "fixture-check" => live::control(a),
        "worker" => benchmark::worker(),
        "check" => benchmark::check(&a.root()?),
        "score" => benchmark::score(
            &a.root()?,
            a.required("task")?,
            a.num("iteration", "1", 100)? as u32,
        ),
        "live" | "quality" | "study" if a.has("live") || a.has("dry-run") => live::run(a),
        "live" | "study" => bail!("Pass --dry-run to prepare or --live to allow billed sessions"),
        "report" | "performance" | "study-report" | "calibration" => reports::run(a),
        _ => offline::run(a),
    }
}

pub fn experiment(arms: &str, key: &str) -> Option<String> {
    let arm = env::var("RELAY_EVAL_ARM").ok()?;
    if arm.len() != 1
        || !arms.contains(&arm)
        || !TASKS.contains(&env::var("RELAY_EVAL_TASK").ok()?.as_str())
    {
        return None;
    }
    let controls: V = serde_json::from_str(include_str!("../evals/quality/control.json")).ok()?;
    controls[key].as_str().map(String::from)
}
pub fn capture(root: &Path) -> Result<String> {
    let trace = PathBuf::from(env::var("RELAY_HOOK_TRACE")?);
    let base = root.parent().context("No parent")?;
    ensure!(
        root == base.join("project")
            && trace == base.join("events.jsonl")
            && base.starts_with(env::temp_dir().canonicalize()?)
            && regular(&trace.symlink_metadata()?),
        "Invalid capture path"
    );
    let data = spec(&env::var("RELAY_EVAL_TASK")?)?;
    let key = id();
    let dir = base.join(format!("submission-{key}"));
    fs::create_dir(&dir)?;
    for name in [text(&data["file"])?, "cases.json"] {
        if let Some(value) = read(root, name)? {
            ensure!(value.len() <= 32768, "Oversize sample");
            create(&dir.join(name), value)?
        }
    }
    Ok(key)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn historical_hidden_cases() {
        // SHA-256 of canonical [label,input,expected] triples from v0.1, seed 1.
        for (task, digest) in TASKS.into_iter().zip([
            "d0a741634472b54bc742d1d95e75307d06a7342919c42c1d5ed597b6f8b5cb25",
            "6eab1bbd5a4cf87c9dd1728a4dd3f6c58bb8865df4ac8bcf312bc7bf78cd094e",
            "06972d3fdf1987e49e42a07439826bf4d9a2a38ad9aa5909b4772da00cc6e4eb",
            "d553eb9634e30b7ecab2abcad7e1f41a6b4dddd03ca39d42dcef5a5b9786b055",
        ]) {
            let cases = oracle::hidden(task, &spec(task).unwrap(), 1).unwrap();
            assert_eq!(hash(serde_json::to_vec(&cases).unwrap()), digest, "{task}")
        }
    }
}
