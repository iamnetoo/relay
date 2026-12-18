//! Test the same files clients install. No generator, staging tree or Relay binary.
use anyhow::{Context, Result, ensure};
use regex::Regex;
use serde_json::Value;
use std::{
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
};
use walkdir::WalkDir;

const ENTRY: &str = "skills/relay/SKILL.md";
const HOSTS: [&str; 3] = ["codex", "claude", "cursor"];

fn read(path: impl AsRef<Path>) -> String {
    fs::read_to_string(path.as_ref()).unwrap_or_else(|e| panic!("{} {e}", path.as_ref().display()))
}

fn json(path: &str) -> Value {
    serde_json::from_str(&read(path)).unwrap()
}

#[test]
fn catalogs_select_the_same_versioned_plugin() {
    for host in HOSTS {
        let catalog = match host {
            "codex" => json(".agents/plugins/marketplace.json"),
            _ => json(&format!(".{host}-plugin/marketplace.json")),
        };
        assert_eq!(catalog["name"], "relay-tools");
        assert_eq!(catalog["plugins"].as_array().unwrap().len(), 1);
        let entry = &catalog["plugins"][0];
        assert_eq!(entry["name"], "relay");
        let source = if host == "codex" {
            assert_eq!(entry["source"]["source"], "local");
            assert_eq!(entry["policy"]["installation"], "AVAILABLE");
            &entry["source"]["path"]
        } else {
            &entry["source"]
        };
        assert_eq!(source, "./core");
        let manifest = json(&format!("core/.{host}-plugin/plugin.json"));
        assert_eq!(manifest["name"], entry["name"]);
        assert_eq!(manifest["version"], env!("CARGO_PKG_VERSION"));
        if host == "claude" {
            assert_eq!(entry["version"], manifest["version"]);
        } else {
            assert_eq!(manifest["skills"], "./skills/");
        }
        if host == "cursor" {
            assert_eq!(manifest["agents"], "./agents/");
            assert!(entry.as_object().unwrap().keys().all(|key| matches!(
                key.as_str(),
                "name" | "source" | "description" | "minClientVersions"
            )));
        }
        for field in ["hooks", "commands", "mcpServers", "lspServers", "scripts"] {
            assert!(manifest.get(field).is_none(), "{host} {field}");
        }
    }
}

#[test]
fn package_contains_only_instructions_and_manifests() -> Result<()> {
    let allowed = HOSTS.map(|host| PathBuf::from(format!(".{host}-plugin/plugin.json")));
    let mut roles = BTreeSet::new();
    let mut skills = vec![];
    for entry in WalkDir::new("core") {
        let entry = entry?;
        let relative = entry.path().strip_prefix("core")?;
        let kind = entry.file_type();
        if kind.is_dir() {
            continue;
        }
        ensure!(kind.is_file(), "Unexpected link or device {relative:?}");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            ensure!(
                entry.metadata()?.permissions().mode() & 0o111 == 0,
                "Executable {relative:?}"
            );
        }
        if allowed.iter().any(|p| p == relative) {
            continue;
        }
        ensure!(
            relative.extension().is_some_and(|e| e == "md"),
            "Unexpected file {relative:?}"
        );
        let body = read(entry.path());
        for retired in [
            "relay run",
            "relay hook",
            "relay eval",
            "relay context",
            "relay review report",
            "relay validation",
            ".relay/core",
            "RELAY_HOME",
            "dispatch.sh",
            "install.sh",
        ] {
            ensure!(!body.contains(retired), "{relative:?} references {retired}");
        }
        if entry.file_name() == "SKILL.md" {
            skills.push(relative.to_owned());
            assert!(body.starts_with("---\nname: relay\ndescription: "));
        }
        if relative.starts_with("agents") {
            let role = relative.file_stem().unwrap().to_str().unwrap();
            assert_eq!(relative.parent(), Some(Path::new("agents")));
            assert!(roles.insert(role.to_string()));
            assert!(body.starts_with(&format!("---\nname: relay-{role}\ndescription: ")));
            assert!(body.contains("protocols/trust.md"));
        }
    }
    assert_eq!(skills, [PathBuf::from(ENTRY)]);
    assert_eq!(roles.len(), 15);
    Ok(())
}

fn resolve(root: &Path, base: &Path, path: &str) -> Result<PathBuf> {
    let candidate = base
        .join(path)
        .canonicalize()
        .with_context(|| format!("Missing {path} under {}", base.display()))?;
    ensure!(
        candidate.starts_with(root) && candidate.is_file(),
        "Reference leaves package or is a directory {path}"
    );
    Ok(candidate)
}

#[test]
fn broken_and_external_instruction_paths_are_rejected() {
    let root = Path::new("core").canonicalize().unwrap();
    for bad in ["../README.md", "protocols/missing.md", "agents"] {
        assert!(resolve(&root, &root, bad).is_err(), "{bad}");
    }
}

#[test]
fn all_instructions_are_reachable_from_the_installed_skill() -> Result<()> {
    let root = Path::new("core").canonicalize()?;
    let mut next = vec![root.join(ENTRY)];
    let mut visited = BTreeSet::new();
    let inline = Regex::new(r"`([^`\s]+\.md)`")?;
    let link = Regex::new(r"\]\(([^)\s]+\.md)(?:#[^)]*)?\)")?;
    while let Some(path) = next.pop() {
        if !visited.insert(path.clone()) {
            continue;
        }
        let text = read(&path);
        for m in inline.captures_iter(&text) {
            next.push(resolve(&root, &root, &m[1])?);
        }
        for m in link.captures_iter(&text) {
            next.push(resolve(&root, path.parent().unwrap(), &m[1])?);
        }
    }
    for entry in WalkDir::new(&root) {
        let entry = entry?;
        if entry.path().extension().is_some_and(|e| e == "md") {
            ensure!(
                visited.contains(entry.path()),
                "Orphaned document {:?}",
                entry.path()
            );
        }
    }
    Ok(())
}

fn requires(path: &str, parts: &[&str]) {
    let body = read(Path::new("core").join(path));
    for part in parts {
        assert!(body.contains(part), "{path} needs {part}");
    }
}

#[test]
fn writers_share_one_inspection_and_readers_stay_read_only() {
    let mut writers = 0;
    for entry in fs::read_dir("core/workflows").unwrap() {
        let entry = entry.unwrap();
        let file = entry.file_name();
        let body = read(entry.path());
        match file.to_str().unwrap() {
            "code-review.md" => {
                assert!(body.contains("read-only") && !body.contains("protocols/writer.md"))
            }
            "investigation.md" => assert!(
                body.contains("Keep the project unchanged")
                    && !body.contains("protocols/writer.md")
            ),
            _ => {
                writers += 1;
                assert!(
                    body.contains("protocols/writer.md") && body.contains("protocols/anti-slop.md"),
                    "{file:?}"
                );
            }
        }
    }
    assert_eq!(writers, 8);
    requires(
        ENTRY,
        &[
            "protocols/trust.md",
            "Before any code edit",
            "protocols/writer.md",
            "self-review",
        ],
    );
    requires(
        "protocols/writer.md",
        &[
            "validation/README.md",
            "protocols/anti-slop.md",
            "protocols/test-effectiveness.md",
            "protocols/implementation-quality.md",
            "protocols/verification.md",
            "self-review",
        ],
    );
    requires(
        "protocols/anti-slop.md",
        &[
            "staged, unstaged and untracked",
            "Ignore reverted edits",
            "pre-existing and concurrent",
            "same hunk or line",
            "disputed fragment untouched",
            "skip cleanup",
        ],
    );
    requires(
        "protocols/test-effectiveness.md",
        &[
            "attributable",
            "independent expected output",
            "surviving mutations",
            "Never claim a mutation ran",
        ],
    );
}

#[test]
fn review_keeps_context_history_and_report_contracts() {
    requires(
        "protocols/risk.md",
        &[
            "Adaptive",
            "Quick",
            "Deep",
            "Focused",
            "agents/generalist.md",
            "agents/compatibility.md",
        ],
    );
    requires(
        "workflows/code-review.md",
        &[
            "guides/compose-reviewers.md",
            "guides/challenge.md",
            "guides/verify.md",
            "templates/review.md",
            "even when the delta is empty",
        ],
    );
    requires(
        "protocols/review-reconciliation.md",
        &[
            "ancestor",
            "full review",
            "New",
            "Still Open",
            "Partially Fixed",
            "Resolved",
            "Regression",
            "Needs Recheck",
        ],
    );
    requires(
        "protocols/review-reporting.md",
        &[
            "templates/review-history.md",
            "untrusted",
            "Never persist",
            "plain labels",
        ],
    );
    let template = read("core/templates/review.md");
    assert!(template.contains("| Severity | Finding | Action | Evidence |"));
    assert!(template.contains("### [P1] Observable failure\n\n![Request Change]"));
    requires(
        "templates/finding.md",
        &[
            "**Problem**",
            "**Impact**",
            "**Evidence**",
            "**Recommendation**",
        ],
    );
}

#[test]
fn documentation_links_resolve() -> Result<()> {
    let local = Regex::new(r"\]\(([^)#\s]+)(?:#[^)]*)?\)")?;
    let docs = [
        "README.md",
        "AGENTS.md",
        "CLAUDE.md",
        "CONTRIBUTING.md",
        "evals/README.md",
        "evals/quality/README.md",
    ]
    .map(PathBuf::from);
    let guides = fs::read_dir("docs")?.map(|entry| entry.unwrap().path());
    for path in docs.into_iter().chain(guides) {
        for target in local.captures_iter(&read(&path)) {
            if !target[1].starts_with("https://") {
                ensure!(
                    path.parent().unwrap().join(&target[1]).exists(),
                    "Broken link from {path:?} to {}",
                    &target[1]
                );
            }
        }
    }
    Ok(())
}
