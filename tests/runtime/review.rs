use super::*;

fn repository() -> tempfile::TempDir {
    let dir = tempdir().unwrap();
    let root = dir.path();
    git(root, &["init", "-qb", "main"]);
    commit(root, "cli.rs", "fn parse() { old() }\n");
    commit(root, "cli.rs", "fn parse() { new() }\n");
    dir
}
fn commit(root: &Path, path: &str, body: &str) {
    fs::write(root.join(path), body).unwrap();
    git(root, &["add", "--", path]);
    git(root, &["commit", "-qm", "fixture"]);
}
const PIN: &[&str] = &["review", "--base", "HEAD^", "--head", "HEAD"];
const REPORT: &[&str] = &[
    "review",
    "report",
    "--input",
    "input.json",
    "--base",
    "HEAD^",
    "--head",
    "HEAD",
    "--format",
    "json",
];
fn claim(root: &Path) -> V {
    let p = run(root, PIN);
    json!({
        "reviewId": p["reviewId"],"roles":["generalist","compatibility"],"reviewed":["cli.rs"],
        "language":"pt","title":"Relay v0.3.0",
        "findings":[{
            "key":"cli.output-removed","title":"Old output flag removed","reviewer":"compatibility",
            "category":"compatibility","path":"cli.rs","line":1,"level":"traced",
            "severity":"P2","risk":"high","action":"breaking-change","confidence":"medium",
            "problem":"Removed parser","impact":"Build exits","evidence":"Old parser accepted --out",
            "challenge":"No old alias found","recommendation":"Keep an alias","diff":"- new()\n+ both()"
        }]
    })
}
fn write(root: &Path, name: &str, v: &V) {
    fs::write(root.join(name), serde_json::to_vec(v).unwrap()).unwrap()
}
fn fails(root: &Path, args: &[&str], reason: &str) {
    let out = relay(root).args(args).output().unwrap();
    let err = String::from_utf8_lossy(&out.stderr);
    assert!(
        !out.status.success() && err.contains(reason),
        "{args:?} {err}"
    );
}

#[test]
fn adaptive_review_respects_focus_and_cost() {
    let dir = repository();
    let root = dir.path();
    let p = run(root, PIN);
    assert_eq!(p["plan"]["generalistIndependentIfAuthorized"], true);
    for role in ["compatibility", "generalist"] {
        assert!(p["plan"]["core"].as_array().unwrap().contains(&json!(role)));
    }
    assert_eq!(
        run(root, &["review", "--base", "HEAD^", "--mode", "quick"])["plan"]["generalistIndependentIfAuthorized"],
        false
    );
    let focus = run(
        root,
        &["review", "--base", "HEAD^", "--focus", "compatibility"],
    );
    assert_eq!(focus["plan"]["core"], json!(["compatibility"]));
    assert_eq!(focus["plan"]["specialists"], json!([]));
    for (path, body) in [
        ("docs.md", "cli --out"),
        ("local.rs", "fn square(x:i32)->i32 { x*x }"),
    ] {
        commit(root, path, body);
        let p = run(root, PIN);
        assert_eq!(p["plan"]["generalistIndependentIfAuthorized"], false);
        assert!(
            !p["plan"]["core"]
                .as_array()
                .unwrap()
                .contains(&json!("compatibility"))
        );
    }
}

#[test]
fn separate_reviewers_merge_without_order_dependence() {
    let dir = repository();
    let root = dir.path();
    let mut v = claim(root);
    v["roles"] = json!(["compatibility"]);
    write(root, "first.json", &v);
    v["roles"] = json!(["generalist"]);
    v["findings"][0]["reviewer"] = json!("generalist");
    v["findings"][0]["level"] = json!("tested");
    write(root, "second.json", &v);
    let merge = |a, b| {
        run(
            root,
            &[
                "review", "report", "--base", "HEAD^", "--head", "HEAD", "--format", "json",
                "--input", a, "--input", b,
            ],
        )
    };
    let merged = merge("first.json", "second.json");
    assert_eq!(merged, merge("second.json", "first.json"));
    assert_eq!(merged["findings"][0]["finding"]["reviewer"], "generalist");
    assert_eq!(
        merged["findings"][0]["corroboration"][0]["reviewer"],
        "compatibility"
    );
    assert_eq!(
        merged["findings"][0]["sources"],
        json!(["compatibility", "generalist"])
    );
    v["reviewId"] = json!("old");
    write(root, "second.json", &v);
    fails(
        root,
        &[
            "review",
            "report",
            "--base",
            "HEAD^",
            "--head",
            "HEAD",
            "--input",
            "first.json",
            "--input",
            "second.json",
        ],
        "Different review scopes",
    );
}

#[test]
fn working_tree_receipts_reject_changed_inputs_and_unscanned_gaps() {
    let dir = repository();
    let root = dir.path();
    fs::write(root.join("cli.rs"), "fn main(){ local() }").unwrap();
    let receipt = root.join(".git/review.json");
    let plan = run(root, &["review", "--base", "HEAD"]);
    let mut input = claim(root);
    input["reviewId"] = plan["reviewId"].clone();
    fs::write(&receipt, serde_json::to_vec(&input).unwrap()).unwrap();
    let args = [
        "review",
        "report",
        "--base",
        "HEAD",
        "--input",
        receipt.to_str().unwrap(),
        "--format",
        "json",
    ];
    assert_eq!(run(root, &args)["verdict"], "Request changes");
    fs::write(root.join("cli.rs"), "fn main(){ other() }").unwrap();
    fails(root, &args, "Stale review");
    fs::write(root.join(".env"), "PRIVATE").unwrap();
    let next = run(root, &["review", "--base", "HEAD"]);
    input["reviewId"] = next["reviewId"].clone();
    input["reviewed"] = json!([".env", "cli.rs"]);
    input["findings"] = json!([]);
    fs::write(&receipt, serde_json::to_vec(&input).unwrap()).unwrap();
    let r = run(root, &args);
    assert_eq!(r["verdict"], "Inconclusive");
    assert!(!r.to_string().contains("PRIVATE"));
}

#[test]
fn disputes_need_evidence_and_keep_sources_in_any_order() {
    let dir = repository();
    let root = dir.path();
    let mut v = claim(root);
    let mut alternate = v["findings"][0].clone();
    alternate["reviewer"] = json!("generalist");
    alternate["severity"] = json!("P1");
    alternate["title"] = json!("A different symptom");
    v["findings"].as_array_mut().unwrap().push(alternate);
    write(root, "input.json", &v);
    let first = run(root, REPORT);
    assert_eq!(first["verdict"], "Inconclusive");
    assert_eq!(first["findings"][0]["status"], "needs-recheck");
    v["findings"].as_array_mut().unwrap().reverse();
    write(root, "input.json", &v);
    assert_eq!(run(root, REPORT), first);
    v["checks"] = json!([{"key":"cli.output-removed","decision":"confirm","select":"compatibility",
        "independent":true,"reviewer":"generalist","level":"tested","evidence":"One affected caller"}]);
    write(root, "input.json", &v);
    fails(root, REPORT, "independently");
    v["checks"][0]["reviewer"] = json!("verifier");
    write(root, "input.json", &v);
    let resolved = run(root, REPORT);
    let findings = &resolved["findings"];
    assert_eq!(resolved["verdict"], "Request changes");
    assert_eq!(findings.as_array().unwrap().len(), 1);
    assert_eq!(findings[0]["id"], first["findings"][0]["id"]);
    assert_eq!(
        findings[0]["sources"],
        json!(["compatibility", "generalist"])
    );
    assert_eq!(findings[0]["finding"]["severity"], "P2");
    assert_eq!(findings[0]["corroboration"][0]["reviewer"], "generalist");
    v["checks"][0]["decision"] = json!("reject");
    v["checks"][0]["select"] = V::Null;
    write(root, "input.json", &v);
    assert_eq!(run(root, REPORT)["findings"], json!([]));
    v["checks"][0]["level"] = json!("unverified");
    write(root, "input.json", &v);
    fails(root, REPORT, "requires evidence");
}

#[test]
fn evidence_gaps_never_turn_into_clean_reviews() {
    let dir = repository();
    let root = dir.path();
    let input = claim(root);
    for (field, value) in [("level", "unverified"), ("confidence", "low")] {
        let mut v = input.clone();
        v["findings"][0][field] = json!(value);
        write(root, "input.json", &v);
        assert_eq!(run(root, REPORT)["verdict"], "Inconclusive");
    }
    for (field, value, reason) in [
        ("line", json!(20), "outside"),
        ("path", json!("other.rs"), "outside"),
        ("path", json!("../cli.rs"), "anchor"),
        ("severity", json!("P5"), "unknown variant"),
        ("challenge", json!(""), "challenge"),
        ("evidence", json!("  "), "evidence"),
    ] {
        let mut v = input.clone();
        v["findings"][0][field] = value;
        write(root, "input.json", &v);
        fails(root, REPORT, reason);
    }
    let mut clean = input;
    clean["findings"] = json!([]);
    write(root, "input.json", &clean);
    assert_eq!(run(root, REPORT)["verdict"], "No verified blockers");
    clean["reviewed"] = json!([]);
    write(root, "input.json", &clean);
    let incomplete = run(root, REPORT);
    assert_eq!(incomplete["verdict"], "Inconclusive");
    write(root, "prev.json", &incomplete);
    fails(
        root,
        &["review", "--head", "HEAD", "--previous", "prev.json"],
        "incomplete",
    );
}

#[test]
fn markdown_matches_preview_and_escapes_untrusted_text() {
    let dir = repository();
    let root = dir.path();
    let mut v = claim(root);
    let mut second = v["findings"][0].clone();
    second["key"] = json!("cli.other-contract");
    second["severity"] = json!("P1");
    second["side"] = json!("base");
    second["title"] = json!("Missing alias | ![external](https://invalid.test/image)");
    second["problem"] = json!("<img src='x'>");
    second["snippet"] = json!("```\nunsafe fence\n```");
    v["findings"].as_array_mut().unwrap().push(second);
    write(root, "input.json", &v);
    let report = run(root, REPORT);
    write(root, "state.json", &report);
    let render = |format: &str| {
        let output = relay(root)
            .args([
                "review",
                "render",
                "--input",
                "state.json",
                "--github",
                "org/repo",
                "--format",
                format,
            ])
            .output()
            .unwrap();
        assert!(output.status.success());
        String::from_utf8(output.stdout).unwrap()
    };
    let md = render("markdown");
    assert!(md.starts_with("# Code Review · Relay v0.3.0\n\n## Findings\n\n| Severidade |"));
    assert!(md.contains("### [P2] Old output flag removed\n\n![Breaking Change]"));
    assert!(md.find("### [P1]").unwrap() < md.find("### [P2]").unwrap());
    assert!(!md.contains("![external]") && !md.contains("<img") && !md.contains("Como validar"));
    assert!(md.contains("&#124;") && md.contains("````\n```"));
    for key in ["base", "head"] {
        assert!(md.contains(&format!(
            "/blob/{}/cli.rs#L1",
            report["scope"][key].as_str().unwrap()
        )));
    }
    for e in report["findings"].as_array().unwrap() {
        let id = e["id"].as_str().unwrap();
        assert!(md.contains(&format!("](#{id})")) && md.contains(&format!("id=\"{id}\"")));
    }
    for name in ["Problem", "Impact", "Evidence", "Recommendation"] {
        assert_eq!(md.matches(&format!("**{name}**")).count(), 2);
    }
    assert!(md.contains("```diff"));
    let plain = render("text");
    assert!(
        !plain.contains("img.shields.io") && plain.contains("Breaking Change · High Risk · Traced")
    );
    assert_eq!(serde_json::from_str::<V>(&render("json")).unwrap(), report);
}

#[test]
fn incremental_delta_preserves_identity_across_moves_and_rejects_stale_history() {
    let dir = repository();
    let root = dir.path();
    let mut v = claim(root);
    write(root, "input.json", &v);
    let prev = run(root, REPORT);
    write(root, "prev.json", &prev);
    let before = git(root, &["status", "--porcelain"]);
    let args = ["review", "--head", "HEAD", "--previous", "prev.json"];
    let plan = run(root, &args);
    assert_eq!(plan["changes"], json!([]));
    assert_eq!(plan["recheck"][0]["id"], prev["findings"][0]["id"]);
    assert_eq!(before, git(root, &["status", "--porcelain"]));
    git(root, &["mv", "cli.rs", "parser.rs"]);
    commit(root, "parser.rs", "// moved\nfn main(){ new() }\n");
    let next = run(root, &args);
    assert_eq!(next["scope"]["from"], prev["scope"]["head"]);
    assert_eq!(
        next["changes"],
        json!([{"path":"cli.rs","status":"D"},{"path":"parser.rs","status":"A"}])
    );
    let report = [
        "review",
        "report",
        "--head",
        "HEAD",
        "--previous",
        "prev.json",
        "--input",
        "input.json",
        "--format",
        "json",
    ];
    fails(root, &report, "Stale review");
    v["reviewId"] = next["reviewId"].clone();
    v["reviewed"] = json!(["cli.rs", "parser.rs"]);
    v["findings"][0]["path"] = json!("parser.rs");
    v["findings"][0]["line"] = json!(2);
    v["findings"][0]["title"] = json!("Renamed and reworded");
    write(root, "input.json", &v);
    let moved = run(root, &report);
    assert_eq!(moved["findings"][0]["status"], "still-open");
    assert_eq!(moved["findings"][0]["id"], prev["findings"][0]["id"]);
    fails(root, &["review", "--previous", "prev.json"], "pinned");
    fails(
        root,
        &[
            "review",
            "--previous",
            "prev.json",
            "--head",
            "HEAD",
            "--focus",
            "security",
        ],
        "focus",
    );
    fails(
        root,
        &[
            "review",
            "--previous",
            "prev.json",
            "--head",
            "HEAD",
            "--base",
            "HEAD^",
        ],
        "merge base",
    );
    git(root, &["switch", "-qc", "rewrite", "HEAD~2"]);
    commit(root, "parser.rs", "rewritten");
    fails(root, &args, "ancestor");
    let mut changed = prev;
    changed["findings"] = json!([]);
    write(root, "prev.json", &changed);
    fails(root, &args, "digest");
}

#[test]
fn benchmark_scores_recorded_witnesses_and_rejects_live_mode() {
    let dir = tempdir().unwrap();
    let root = dir.path();
    let tasks = run(root, &["eval", "review", "--dry-run"]);
    let mut rows = vec![];
    for case in tasks["cases"].as_array().unwrap() {
        assert!(case.get("seeded").is_none());
        let mut findings = vec![];
        if case["file"] == "config.mjs" {
            let witness = json!({"input":{"enabled":false},"expected":false,"actual":true});
            findings = vec![witness.clone(), witness];
        }
        rows.push(
            json!({"id":case["id"],"findings":findings,"tokens":15,"elapsedMs":rows.len()+1}),
        );
    }
    write(root, "records.json", &json!(rows));
    let out = relay(root)
        .args(["eval", "review", "--input", "records.json"])
        .output()
        .unwrap();
    assert!(!out.status.success());
    let score: V = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(score["precision"], 0.5);
    assert_eq!(score["recall"], 0.25);
    assert_eq!(score["falseNegatives"], 3);
    assert_eq!(score["falsePositives"], 1);
    assert_eq!(score["medianMs"], 4.5);
    assert_eq!(score["tokens"], 120);
    fails(root, &["eval", "review", "--live"], "Unknown option");
    rows.push(rows[0].clone());
    write(root, "records.json", &json!(rows));
    fails(
        root,
        &["eval", "review", "--input", "records.json"],
        "Duplicate",
    );
}
