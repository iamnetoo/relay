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
const OPERATIONS: [&str; 21] = [
    "benchmark",
    "build",
    "challenge",
    "compare",
    "compose-reviewers",
    "context",
    "debug",
    "design",
    "dispatch",
    "explain",
    "impact",
    "intent",
    "plan",
    "refactor",
    "review",
    "risk",
    "ship",
    "simplify",
    "test",
    "trace",
    "verify",
];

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
            "guides/",
        ] {
            ensure!(!body.contains(retired), "{relative:?} references {retired}");
        }
        if relative.starts_with("agents") {
            let role = relative.file_stem().unwrap().to_str().unwrap();
            assert_eq!(relative.parent(), Some(Path::new("agents")));
            assert!(roles.insert(role.to_string()));
            assert!(body.starts_with(&format!("---\nname: relay-{role}\ndescription: ")));
            assert!(body.contains("protocols/trust.md"));
        }
    }
    assert_eq!(roles.len(), 15);
    Ok(())
}

#[test]
fn each_operation_is_a_direct_skill_and_a_router_choice() -> Result<()> {
    let router = read(Path::new("core").join(ENTRY));
    let expected: BTreeSet<_> = OPERATIONS
        .into_iter()
        .chain(["relay"])
        .map(|name| PathBuf::from(format!("core/skills/{name}/SKILL.md")))
        .collect();
    let mut found = BTreeSet::new();
    let mut descriptions = BTreeSet::new();
    for item in WalkDir::new("core") {
        let item = item?;
        if item.file_name() != "SKILL.md" {
            continue;
        }
        let path = item.path();
        let body = read(path);
        let name = path
            .parent()
            .unwrap()
            .file_name()
            .unwrap()
            .to_str()
            .unwrap();
        let description = body
            .strip_prefix(&format!("---\nname: {name}\ndescription: "))
            .and_then(|text| text.split_once("\n---\n"))
            .map(|(desc, _)| desc.trim())
            .with_context(|| format!("Invalid skill metadata in {path:?}"))?;
        ensure!(
            !description.is_empty() && descriptions.insert(description.to_owned()),
            "Missing or duplicate description for {name}"
        );
        ensure!(
            body.contains("`protocols/entry.md`"),
            "Missing shared protocol in {name}"
        );
        if name != "relay" {
            ensure!(!body.contains(ENTRY), "{name} depends on the router");
            ensure!(
                router.contains(&format!("`skills/{name}/SKILL.md`")),
                "Missing route for {name}"
            );
        }
        found.insert(path.to_owned());
    }
    assert_eq!(found, expected);
    requires(ENTRY, &["relay <request>", "relay:<skill>"]);
    requires(
        "skills/review/SKILL.md",
        &[
            "read-only",
            "workflows/code-review.md",
            "protocols/review-reporting.md",
            "templates/review.md",
        ],
    );
    requires(
        "skills/build/SKILL.md",
        &["protocols/writer.md", "workflows/feature.md"],
    );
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
fn all_instructions_are_reachable_from_the_router() -> Result<()> {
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
        "protocols/entry.md",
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
            "skills/compose-reviewers/SKILL.md",
            "skills/challenge/SKILL.md",
            "skills/verify/SKILL.md",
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
fn markdown_badges_match_between_table_and_finding() -> Result<()> {
    let report = read("core/templates/review.md");
    let finding = read("core/templates/finding.md");
    assert!(report.contains("| Severity | Finding | Action | Evidence |"));
    let catalog = read("core/protocols/review-reporting.md");
    for doc in [&report, &finding, &catalog] {
        for fallback in [
            "Show plain text offline",
            "Use plain labels offline",
            "plain label fallback when images are unavailable",
        ] {
            ensure!(
                !doc.contains(fallback),
                "Offline Markdown must retain badges"
            );
        }
    }
    let images = Regex::new(
        r"!\[([^\]]+)\]\(https://img\.shields\.io/badge/([A-Za-z0-9%]+(?:-[A-Za-z0-9%]+)?)-([0-9A-F]{6})\?style=flat-square\)",
    )?;
    let row = report
        .lines()
        .find(|line| line.starts_with("| !["))
        .context("No finding row")?;
    let cells: Vec<_> = row.trim_matches('|').split('|').map(str::trim).collect();
    assert_eq!(cells.len(), 4);
    assert!(cells[1].contains("](#stable-id)"));
    let badges = |line: &str| {
        images
            .captures_iter(line)
            .map(|c| (c[1].to_owned(), c[2].to_owned(), c[3].to_owned()))
            .collect::<Vec<_>>()
    };
    for i in [0, 2, 3] {
        assert_eq!(badges(cells[i]).len(), 1, "Missing badge in column {i}");
    }
    let table = badges(row);
    for source in [&report, &finding] {
        let mut lines = source.lines();
        let heading = lines
            .find(|line| line.starts_with("### ["))
            .context("No finding heading")?;
        let severity = heading
            .trim_start_matches("### [")
            .split_once(']')
            .context("Missing severity")?
            .0;
        assert!(matches!(severity, "P0" | "P1" | "P2" | "P3"));
        let line = lines
            .find(|line| !line.is_empty())
            .context("Missing detail badges")?;
        let detail = badges(line);
        assert_eq!(
            detail.len(),
            3,
            "Expected action, risk and evidence below {heading}"
        );
        assert_eq!(detail[0], table[1]);
        assert_eq!(detail[2], table[2]);
        assert_eq!(
            table[0],
            (
                format!("{severity} · {}", detail[1].0),
                format!("{severity}-{}", detail[1].1),
                detail[1].2.clone()
            )
        );
        for (label, slug, color) in detail {
            assert_eq!(slug, label.replace(' ', "%20"));
            assert!(catalog.contains(&format!("{label} {color}")));
        }
    }
    Ok(())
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
