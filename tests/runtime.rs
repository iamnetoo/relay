#![cfg(unix)]
use serde_json::{Value as V, json};
use std::{fs, os::unix::fs::symlink, path::Path, process::Command};
use tempfile::tempdir;
const RELAY: &str = env!("CARGO_BIN_EXE_relay");
#[path = "runtime/review.rs"]
mod review;
fn relay(root: &Path) -> Command {
    let mut cmd = Command::new(RELAY);
    cmd.env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", root)
        .current_dir(root);
    cmd
}
fn run(root: &Path, args: &[&str]) -> V {
    let out = relay(root).args(args).output().unwrap();
    assert!(
        out.status.success(),
        "{args:?}: {} {}",
        String::from_utf8_lossy(&out.stderr),
        String::from_utf8_lossy(&out.stdout)
    );
    serde_json::from_slice(&out.stdout).unwrap()
}
fn git(root: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args([
            "-c",
            "user.name=Relay",
            "-c",
            "user.email=test@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "-c",
            "core.hooksPath=/dev/null",
        ])
        .args(args)
        .current_dir(root)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "{}",
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8(out.stdout).unwrap()
}
#[test]
fn installation_is_idempotent_and_settings_survive() {
    for host in ["codex", "claude", "cursor", "generic", "all"] {
        let d = tempdir().unwrap();
        let root = d.path();
        fs::create_dir(root.join(".claude")).unwrap();
        let path = root.join(".claude/settings.json");
        let settings = json!({
            "permissions": {"allow":["Read"]},
            "hooks": {"Stop":[{"hooks":[{"type":"command",
            "command": "echo user-hook"}]}]}
        });
        fs::write(&path, settings.to_string()).unwrap();
        let preview = run(root, &["init", "--dry-run", "--target", host]);
        assert!(!root.join(".relay").exists());
        let installed = run(root, &["init", "--target", host]);
        assert_eq!(installed["added"], preview["added"]);
        let second = run(root, &["init", "--target", host]);
        assert_eq!(second["added"], 0);
        assert_eq!(second["updated"], 0);
        assert!(!root.join(".relay/core/scripts").exists());
        let status = run(root, &["doctor"]);
        for client in if host == "all" {
            vec!["codex", "claude", "cursor", "generic"]
        } else {
            vec![host]
        } {
            assert_eq!(status["targets"][client]["installed"], true);
            if matches!(client, "codex" | "claude") {
                assert_eq!(status["targets"][client]["hooks"], true)
            }
        }
        let current: V = serde_json::from_slice(&fs::read(path).unwrap()).unwrap();
        assert_eq!(settings["permissions"], current["permissions"]);
        assert_eq!(settings["hooks"]["Stop"][0], current["hooks"]["Stop"][0]);
        assert_eq!(
            current["hooks"]["Stop"].as_array().unwrap().len(),
            if matches!(host, "all" | "claude") {
                2
            } else {
                1
            }
        )
    }
}
#[test]
fn preflight_rejects_conflicts_without_writing() {
    for p in [
        ".relay/core/skills/build/SKILL.md",
        ".claude/settings.json",
        ".codex/hooks.json",
        ".relay/core/scripts/relay.mjs",
    ] {
        let d = tempdir().unwrap();
        let root = d.path();
        let f = root.join(p);
        fs::create_dir_all(f.parent().unwrap()).unwrap();
        fs::write(&f, "customized").unwrap();
        assert!(
            !relay(root)
                .args(["init", "--yes"])
                .output()
                .unwrap()
                .status
                .success()
        );
        assert!(!root.join(".agents").exists());
        assert_eq!(fs::read_to_string(f).unwrap(), "customized")
    }
}
#[test]
fn no_follow_install_links() {
    let d = tempdir().unwrap();
    let external = tempdir().unwrap();
    symlink(external.path(), d.path().join(".relay")).unwrap();
    assert!(
        !relay(d.path())
            .args(["init", "--yes"])
            .output()
            .unwrap()
            .status
            .success()
    );
    assert!(!external.path().join("core").exists());
}
#[test]
fn no_hooks_and_mixed_targets() {
    let d = tempdir().unwrap();
    let root = d.path();
    run(root, &["init", "--target", "codex,claude", "--no-hooks"]);
    for p in [
        ".codex/hooks.json",
        ".claude/settings.json",
        ".cursor",
        ".relay/RELAY.md",
    ] {
        assert!(!root.join(p).exists())
    }
    for p in [
        ".agents/skills/relay/SKILL.md",
        ".claude/skills/relay/SKILL.md",
    ] {
        let t = fs::read_to_string(root.join(p)).unwrap();
        assert!(
            t.contains("## Build") && t.contains(".relay/core") && !t.contains("scripts/relay.mjs")
        )
    }
}
#[test]
fn init_and_uninstall_in_home_with_spaces() {
    let d = tempdir().unwrap();
    let root = d.path();
    let home = root.join("custom home");
    let install = || {
        Command::new("bash")
            .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/install.sh"))
            .args(["--binary", RELAY])
            .env("RELAY_HOME", &home)
            .output()
            .unwrap()
    };
    assert!(install().status.success());
    assert!(install().status.success());
    let bin = home.join("bin/relay");
    assert!(
        Command::new(&bin)
            .arg("version")
            .output()
            .unwrap()
            .status
            .success()
    );
    fs::write(home.join("config.toml"), "mine").unwrap();
    assert!(
        Command::new(&bin)
            .env("RELAY_HOME", &home)
            .arg("uninstall")
            .output()
            .unwrap()
            .status
            .success()
    );
    assert!(!bin.is_symlink());
    assert!(home.join("config.toml").exists());
    fs::write(&bin, "local script").unwrap();
    assert!(!install().status.success());
    assert_eq!(fs::read_to_string(bin).unwrap(), "local script")
}
#[test]
fn compares_divergent_branches_without_local_leak() {
    let d = tempdir().unwrap();
    let r = d.path();
    git(r, &["init", "-qb", "main"]);
    fs::write(r.join("src.ts"), "base").unwrap();
    git(r, &["add", "."]);
    git(r, &["commit", "-qm", "base"]);
    let base = git(r, &["rev-parse", "HEAD"]);
    git(r, &["switch", "-qc", "topic"]);
    fs::write(r.join("src.ts"), "requirePermission() // PRIVATE").unwrap();
    git(r, &["commit", "-qam", "topic"]);
    git(r, &["switch", "-q", "main"]);
    fs::write(r.join("extra.ts"), "").unwrap();
    git(r, &["add", "."]);
    git(r, &["commit", "-qm", "main"]);
    fs::write(r.join("local.ts"), "").unwrap();
    let before = git(r, &["status", "--porcelain"]);
    let result = run(r, &["review", "--base", "main", "--head", "topic"]);
    assert_eq!(result["scope"]["base"], base.trim());
    assert_eq!(result["changes"], json!([{"path":"src.ts","status":"M"}]));
    assert_eq!(result["plan"]["risk"], "high");
    assert!(!result.to_string().contains("PRIVATE"));
    assert_eq!(before, git(r, &["status", "--porcelain"]));
}
#[test]
fn context_and_preview_do_not_execute_repository_instructions() {
    let d = tempdir().unwrap();
    let r = d.path();
    git(r, &["init", "-qb", "main"]);
    for (name, t) in [
        ("vitest.config.ts", "touch ran"),
        ("app.ts", "PRIVATE payment"),
        ("package.json", "{}"),
        (".env", "PRIVATE"),
    ] {
        fs::write(r.join(name), t).unwrap()
    }
    symlink("app.ts", r.join("link")).unwrap();
    let review = run(r, &["review"]);
    assert_eq!(review["plan"]["contentNotScanned"], json!([".env", "link"]));
    let inv = run(r, &["context"]);
    assert_eq!(inv["languagesByFileCount"]["TypeScript"], 2);
    for (task, strategy) in [
        ("Implemente transferência de saldo", "critical"),
        ("update button color", "minimal"),
        ("refactor a parser", "advanced"),
        ("build CRUD", "standard"),
    ] {
        let p = run(r, &["validation", "--task", task, "--file", "app.ts"]);
        assert_eq!(p["strategy"], strategy);
        assert_eq!(p["frameworks"], json!(["vitest"]));
        assert!(!p.to_string().contains("PRIVATE"));
        if strategy == "critical" {
            assert_eq!(
                p["invariants"],
                json!([
                    "conservation-of-balance",
                    "non-negative-balance",
                    "atomic-transfer",
                    "idempotency"
                ])
            )
        }
    }
    assert!(!r.join("ran").exists())
}
fn controlled(root: &Path, src: &str, review: &str, verify: &str) -> Command {
    let mut cmd = relay(root);
    cmd.args([
        "run",
        "--file",
        "example.mjs",
        "--apply",
        "--writer",
        &json!([
            "sh",
            "-c",
            r#"printf %s "$1" >> example.mjs"#,
            "writer",
            src
        ])
        .to_string(),
        "--reviewer",
        &json!([RELAY, "eval", review]).to_string(),
        "--verify",
        verify,
        "--task",
        src,
    ]);
    cmd
}
#[test]
fn fail_closed_on_bad_evidence_and_verification() {
    for (review, verify) in [
        ("stale", r#"["true"]"#),
        ("skip", r#"["true"]"#),
        ("fail", r#"["true"]"#),
        ("double", r#"["false"]"#),
        ("double", r#"["sh","-c","touch side-effect"]"#),
    ] {
        let d = tempdir().unwrap();
        let root = d.path();
        let f = root.join("example.mjs");
        fs::write(&f, "// PRIVATE\n").unwrap();
        let out = controlled(root, "export const x = 2", review, verify)
            .output()
            .unwrap();
        assert!(!out.status.success());
        let v: V = serde_json::from_slice(&out.stdout).unwrap();
        assert_eq!(v["status"], "blocked");
        assert!(v["patch"].is_null());
        assert_eq!(fs::read_to_string(f).unwrap(), "// PRIVATE\n")
    }
}
#[test]
fn validator_gates_528_real_transfers_on_private_copies() {
    for delta in ["-", "+"] {
        let d = tempdir().unwrap();
        let root = d.path();
        let f = root.join("example.mjs");
        fs::write(&f, "// PRIVATE\n").unwrap();
        let cfg = json!({
            "property-based-testing": {"argv":[RELAY,"eval","transfer-properties","--file","example.mjs"],
            "required": true,
            "workspace": true}
        });
        let code = format!("export const transfer = (a,b,n) => [a-n,b{delta}n]\n");
        let out = controlled(root, &code, "double", r#"["true"]"#)
            .env("RELAY_VALIDATORS", cfg.to_string())
            .output()
            .unwrap();
        let v: V = serde_json::from_slice(&out.stdout).unwrap();
        assert_eq!(out.status.success(), delta == "+", "{v}");
        assert_eq!(
            v["rounds"][0]["validation"]["adapters"][0]["cases"], 528,
            "{v}"
        );
        assert_eq!(
            fs::read_to_string(f).unwrap().contains("transfer"),
            out.status.success()
        );
        if let Some(p) = v["patch"].as_str() {
            fs::remove_dir_all(Path::new(p).parent().unwrap()).unwrap()
        }
    }
}
#[test]
fn verifies_unmodified_candidate_again_after_all_three_receipts() {
    let d = tempdir().unwrap();
    let root = d.path();
    fs::write(root.join("example.mjs"), "// PRIVATE\n").unwrap();
    let verify = json!(["sh", "-c", "grep -q '>=' example.mjs"]).to_string();
    let out = controlled(root, "export const ok = n => n >= 5\n", "double", &verify)
        .args([
            "--quality-reviewer",
            &json!([RELAY, "eval", "double"]).to_string(),
        ])
        .env("RELAY_PARALLEL", "on")
        .env("RELAY_MUTATION_WORKERS", "4")
        .output()
        .unwrap();
    let r: V = serde_json::from_slice(&out.stdout).unwrap();
    assert!(out.status.success(), "{r}");
    let e = &r["rounds"][0];
    assert_eq!(e["effectiveness"]["rejected"], 1);
    assert_eq!(e["finalVerification"], "passed");
    assert_ne!(e["reviewId"], e["qualityReviewId"]);
    assert_ne!(e["reviewId"], e["effectiveness"]["reviewId"]);
    fs::remove_dir_all(Path::new(r["patch"].as_str().unwrap()).parent().unwrap()).unwrap()
}
#[test]
fn mutation_survivors_must_be_explained() {
    let d = tempdir().unwrap();
    let root = d.path();
    fs::write(root.join("example.mjs"), "// PRIVATE\n").unwrap();
    let out = controlled(
        root,
        "export const ok = n => n >= 5\n",
        "double",
        r#"["true"]"#,
    )
    .args([
        "--quality-reviewer",
        &json!([RELAY, "eval", "double"]).to_string(),
    ])
    .output()
    .unwrap();
    let r: V = serde_json::from_slice(&out.stdout).unwrap();
    assert!(!out.status.success());
    assert_eq!(r["rounds"][0]["effectiveness"]["survived"], 1);
    assert!(r["patch"].is_null())
}
#[test]
fn eval_controls_and_dry_runs_are_offline() {
    let d = tempdir().unwrap();
    let r = d.path();
    let v = run(
        r,
        &[
            "eval",
            "live",
            "--dry-run",
            "--host",
            "all",
            "--scenario",
            "clean",
        ],
    );
    assert_eq!(v["sessions"], 2);
    let v = run(
        r,
        &[
            "eval",
            "quality",
            "--dry-run",
            "--host",
            "claude",
            "--task",
            "feed",
        ],
    );
    assert_eq!(v["sessions"], 3);
    for args in [
        &["eval", "live", "--host", "codex"][..],
        &["eval", "live", "--dry-run", "--live", "--host", "claude"],
        &["eval", "calibration", "--host", "codex"],
        &["eval", "anti-slop", "--reviewer", "codex"],
        &["eval", "anti-slop", "--live", "--dry-run"],
        &["eval", "offline", "--live"],
    ] {
        assert!(!relay(r).args(args).output().unwrap().status.success())
    }
    let out = relay(r)
        .args(["eval", "anti-slop", "--include-control"])
        .output()
        .unwrap();
    assert!(!out.status.success());
    let v: V = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(v["detectionRate"], 0.0);
    assert_eq!(v["resolutionRate"], 0.0)
}
#[test]
fn unsupported_flags_tampering_and_budget_block_before_execution() {
    let d = tempdir().unwrap();
    let root = d.path();
    git(root, &["init", "-q"]);
    for bad in [
        "[]",
        "bad",
        r#"{"anti-slop":{"argv":["true"]}}"#,
        r#"{"smt-solving":{"argv":"bad"}}"#,
        r#"{"smt-solving":{"required":"true"}}"#,
        r#"{"static-analysis":{"costMs":0}}"#,
    ] {
        assert!(
            !relay(root)
                .env("RELAY_VALIDATORS", bad)
                .args(["validation", "--task", "build"])
                .output()
                .unwrap()
                .status
                .success()
        )
    }
    for args in [
        &["review", "--bad"][..],
        &["review", "--mode", "deep", "--focus", "security"],
        &["validation", "--task", "build", "--file", "../outside"],
    ] {
        assert!(!relay(root).args(args).output().unwrap().status.success())
    }
    let settings = json!({
        "smt-solving": {"argv":["true"],
        "costMs": 5000,
        "required": true},
        "property-based-testing": {"argv":["true"]},
        "differential-testing": {"argv":["true"],
        "languages": ["Python"]}
    });
    let out = relay(root)
        .env("RELAY_VALIDATORS", settings.to_string())
        .env("RELAY_VALIDATION_BUDGET_MS", "6000")
        .args(["validation", "--task", "transfer", "--file", "app.js"])
        .output()
        .unwrap();
    let v: V = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(v["adapters"][0]["status"], "planned");
    assert_eq!(v["adapters"][1]["status"], "over-budget");
    assert_eq!(v["adapters"][2]["status"], "incompatible");
    assert!(!v.to_string().contains("argv"))
}

#[test]
fn offline_suite_and_bundled_instructions_are_self_contained() {
    let dir = tempdir().unwrap();
    let manifest = run(dir.path(), &["validate"]);
    assert_eq!(manifest["adapters"], 4);
    assert_eq!(manifest["principles"], 25);
    let suites = run(dir.path(), &["eval", "offline"]);
    for name in ["planner", "review", "hooks", "quality", "antiSlop"] {
        assert_eq!(suites[name]["pass"], true, "{name}");
    }
    assert_eq!(suites["review"]["clean"], 4);
    assert_eq!(suites["review"]["truePositives"], 4);
    assert_eq!(suites["review"]["falsePositives"], 0);
    assert!(suites["review"]["tokens"].is_null());
    assert_eq!(suites["review"]["lifecycle"]["states"][5], "regression");
    assert_eq!(suites["quality"]["faults"], 37);
    assert_eq!(suites["hooks"]["cases"], 36);
    assert_eq!(suites["antiSlop"]["falsePositives"], 0);
}

#[test]
fn benchmark_worker_rejects_imports_and_mutated_inputs() {
    use std::{io::Write, process::Stdio};
    let dir = tempdir().unwrap();
    let evaluate = |source: &str| {
        let mut child = relay(dir.path())
            .args(["eval", "worker"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let request = json!({"source":source,"inputs":[{"n":1}]});
        child
            .stdin
            .take()
            .unwrap()
            .write_all(request.to_string().as_bytes())
            .unwrap();
        child.wait_with_output().unwrap()
    };
    for (source, expected) in [
        ("export default x => x.n + 1", json!([2])),
        ("export default x => ++x.n", json!([null])),
        ("export default x => typeof process", json!(["undefined"])),
    ] {
        let output = evaluate(source);
        assert!(output.status.success());
        assert_eq!(
            serde_json::from_slice::<V>(&output.stdout).unwrap(),
            expected
        );
    }
    assert!(
        !evaluate("import fs from 'node:fs'; export default x => fs")
            .status
            .success()
    );
}

#[test]
fn documentation_links_resolve() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR"));
    let link = regex::Regex::new(r"\]\(([^)]+)\)").unwrap();
    for folder in [".", "docs", "evals", "evals/live", "evals/quality"] {
        for entry in fs::read_dir(root.join(folder)).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().is_none_or(|s| s != "md") {
                continue;
            }
            let source = fs::read_to_string(&path).unwrap();
            for capture in link.captures_iter(&source) {
                let target = capture[1].split('#').next().unwrap();
                if !target.contains("://") {
                    assert!(
                        path.parent().unwrap().join(target).exists(),
                        "{} -> {target}",
                        path.display()
                    );
                }
            }
        }
    }
}
