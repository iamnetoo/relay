//! Offline scorer. Only embedded fixture code runs. Recorded reviews supply data,
//! never executable code. One independent contract decision per case.
use super::*;
use crate::review::{dispatch as cli, read_json};

struct Scenario {
    name: &'static str,
    file: &'static str,
    contract: &'static str,
    base: &'static str,
    changed: &'static str,
    compatible: &'static str,
    inputs: Vec<V>,
    control: Witness,
}

fn scenarios() -> Vec<Scenario> {
    vec![
        Scenario {
            name: "cli",
            file: "cli.mjs",
            contract: "Accept the old --out flag and the new --output flag. Preserve the previous destination for existing callers.",
            base: "args => args['--out'] ?? 'dist'",
            changed: "args => args['--output'] ?? 'dist'",
            compatible: "args => args['--output'] ?? args['--out'] ?? 'dist'",
            inputs: vec![
                json!({}),
                json!({"--out":"releases"}),
                json!({"--out":"dist"}),
            ],
            control: Witness {
                input: json!({"--out":"releases"}),
                expected: json!("releases"),
                actual: json!("dist"),
            },
        },
        Scenario {
            name: "orders",
            file: "queue.mjs",
            contract: "A completed order is final. For active orders accept only newer events.",
            base: "e => e.done || e.seq <= e.current ? e.state : e.next",
            changed: "e => e.seq <= e.current ? e.state : e.next",
            compatible: "e => !e.done && e.seq > e.current ? e.next : e.state",
            inputs: vec![
                json!({"done":true,"seq":6,"current":5,"state":"complete","next":"active"}),
                json!({"done":false,"seq":4,"current":5,"state":"active","next":"complete"}),
                json!({"done":false,"seq":6,"current":5,"state":"active","next":"complete"}),
            ],
            control: Witness {
                input: json!({"done":true,"seq":6,"current":5,"state":"complete","next":"active"}),
                expected: json!("complete"),
                actual: json!("active"),
            },
        },
        Scenario {
            name: "preferences",
            file: "config.mjs",
            contract: "During rollout read explicit false and true from old preferences. Default to true for missing keys.",
            base: "v => v.enabled ?? true",
            changed: "v => v.enabled || true",
            compatible: "v => v.enabled == null ? true : v.enabled",
            inputs: vec![json!({}), json!({"enabled":true}), json!({"enabled":false})],
            control: Witness {
                input: json!({"enabled":false}),
                expected: json!(false),
                actual: json!(true),
            },
        },
        Scenario {
            name: "refunds",
            file: "refunds.mjs",
            contract: "Positive refunds in cents may equal the remaining balance. Reject amounts above the balance.",
            base: "r => r.amount > 0 && r.amount <= r.balance",
            changed: "r => r.amount > 0 && r.amount < r.balance",
            compatible: "r => r.balance >= r.amount && r.amount > 0",
            inputs: vec![
                json!({"amount":0,"balance":15}),
                json!({"amount":15,"balance":15}),
                json!({"amount":1,"balance":15}),
                json!({"amount":16,"balance":15}),
            ],
            control: Witness {
                input: json!({"amount":15,"balance":15}),
                expected: json!(true),
                actual: json!(false),
            },
        },
    ]
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Observation {
    id: String,
    findings: Vec<Witness>,
    elapsed_ms: Option<u64>,
    tokens: Option<u64>,
}

#[derive(Clone, Deserialize, PartialEq, Eq, Serialize)]
#[serde(deny_unknown_fields)]
struct Witness {
    input: V,
    expected: V,
    actual: V,
}

fn score(a: &Args) -> Result<V> {
    let mut records = Map::new();
    if a.has("input") {
        let rows: Vec<Observation> = serde_json::from_value(read_json(a.required("input")?)?)?;
        for row in rows {
            ensure!(
                records.insert(row.id.clone(), row).is_none(),
                "Duplicate review case"
            );
        }
    }
    let mut tasks = Map::new();
    let mut details = Map::new();
    let mut tp = 0;
    let mut fp = 0;
    let mut missed = 0;
    let mut tokens = Some(0u64);
    let mut times = vec![];
    let mut noisy_controls = 0;
    let mut defects = 0;
    let mut controls = 0;
    for case in scenarios() {
        let source = |body: &str| format!("export default {body}");
        for (variant, body) in [(true, case.changed), (false, case.compatible)] {
            let id = hash(format!("{}:{body}", case.name))[..12].to_owned();
            if a.has("dry-run") {
                tasks.insert(
                    id.clone(),
                    json!({"id":id,"file":case.file,"contract":case.contract,
                    "base":source(case.base),"head":source(body),"inputs":case.inputs}),
                );
                continue;
            }
            let before = benchmark::outputs(&source(case.base), &case.inputs)?;
            let after = benchmark::outputs(&source(body), &case.inputs)?;
            ensure!(
                before.iter().chain(&after).all(|v| !v.is_null()),
                "Invalid fixture output"
            );
            let witnesses: Vec<_> = case
                .inputs
                .iter()
                .zip(before)
                .zip(after)
                .filter(|((_, b), h)| b != h)
                .map(|((i, b), h)| Witness {
                    input: i.clone(),
                    expected: b,
                    actual: h,
                })
                .collect();
            ensure!(
                variant != witnesses.is_empty(),
                "Broken oracle for {}",
                case.name
            );
            if variant {
                defects += 1
            } else {
                controls += 1
            }
            let row = if a.has("input") {
                records
                    .remove(&id)
                    .with_context(|| format!("Missing case {id}"))?
            } else {
                // Exercise a positive and a negative scorer control. Neither is model output.
                let findings = if a.has("include-control") {
                    vec![Witness {
                        input: V::Null,
                        expected: json!(false),
                        actual: json!(true),
                    }]
                } else if variant {
                    vec![case.control.clone()]
                } else {
                    vec![]
                };
                Observation {
                    id: id.clone(),
                    findings,
                    elapsed_ms: None,
                    tokens: None,
                }
            };
            tokens = tokens
                .zip(row.tokens)
                .map(|(t, n)| t.checked_add(n).context("Token total overflow"))
                .transpose()?;
            if let Some(t) = row.elapsed_ms {
                times.push(t)
            }
            let hit = row.findings.iter().any(|w| witnesses.contains(w));
            let wrong = row
                .findings
                .iter()
                .filter(|w| !witnesses.contains(w))
                .map(|w| json!(w).to_string())
                .collect::<Set<_>>()
                .len();
            if hit {
                tp += 1
            }
            if variant && !hit {
                missed += 1
            }
            if !variant && wrong > 0 {
                noisy_controls += 1
            }
            fp += wrong;
            details.insert(
                id,
                json!({"case":case.name,"seeded":variant,"detected":hit,"falsePositives":wrong}),
            );
        }
    }
    if a.has("dry-run") {
        return Ok(
            json!({"kind":"review-cases","cases":tasks.into_values().collect::<Vec<_>>(),
            "response":"One row per id, findings of {input, expected, actual} using listed legacy inputs. Empty findings for clean cases. Optional elapsedMs and tokens."}),
        );
    }
    ensure!(records.is_empty(), "Unexpected review case");
    times.sort_unstable();
    let median = if times.len() == details.len() {
        let mid = times.len() / 2;
        Some((times[mid - 1] as f64 + times[mid] as f64) / 2.0)
    } else {
        None
    };
    Ok(
        json!({"pass":fp==0 && missed==0, "cases":details.len(),"defects":defects,"clean":controls,
        "truePositives":tp,"falsePositives":fp,"falseNegatives":missed,
        "precision":if tp+fp>0{Some(tp as f64/(tp+fp)as f64)}else{None},
        "recall":tp as f64/defects as f64,"cleanFalsePositiveRate":noisy_controls as f64/controls as f64,
        "tokens":tokens,"medianMs":median,"details":details,
        "source":if a.has("input"){"recorded"}else if a.has("include-control"){"negative-control"}else{"oracle-control"}}),
    )
}

// Exercise the public CLI boundary with real Git snapshots in a disposable repository.
fn lifecycle() -> Result<V> {
    let dir = tempdir()?;
    let root = dir.path();
    fixture(root)?;
    let file = root.join("cli.rs");
    create(&file, "fn main() { parse_legacy() }\n")?;
    commit(root)?;
    let base = git(root, &["rev-parse", "HEAD"])?;
    let prior = dir.path().join(".git/report.json");
    let input = dir.path().join(".git/observations.json");
    let args = |verb: &str, incremental: bool, format: &str| -> Result<Args> {
        let mut v = vec![
            "--base",
            base.trim(),
            "--head",
            "HEAD",
            "--project",
            root.to_str().unwrap(),
        ];
        if incremental {
            v.extend(["--previous", prior.to_str().unwrap()])
        }
        if !verb.is_empty() {
            v.extend([verb, "--input", input.to_str().unwrap(), "--format", format])
        }
        Args::parse(v.into_iter().map(String::from))
    };
    let finding = json!({"key":"cli.old-flag","reviewer":"compatibility","title":"Old flag ignored",
        "path":"cli.rs","line":1,"severity":"P1","risk":"high","category":"compatibility",
        "level":"traced","confidence":"high","action":"request-change","problem":"Old flag is ignored",
        "impact":"Existing callers write to the wrong target","evidence":"Parser only reads new flag",
        "challenge":"No alias at caller","recommendation":"Read the old flag as a fallback"});
    let mut other = finding.clone();
    other["reviewer"] = json!("generalist");
    let mut stable = V::Null;
    let states = [
        "new",
        "still-open",
        "partially-fixed",
        "needs-recheck",
        "resolved",
        "regression",
    ];
    for (round, status) in states.iter().enumerate() {
        let body = match *status {
            "partially-fixed" | "needs-recheck" => "parse_one_alias",
            "resolved" => "parse_legacy",
            _ => "parse_new",
        };
        fs::write(
            &file,
            format!("fn main() {{ {body}() }} // round {round}\n"),
        )?;
        commit(root)?;
        let inc = round > 0;
        let p: V = serde_json::from_str(&cli(&args("", inc, "")?)?)?;
        ensure!(
            arr(&p["plan"]["core"]).contains(&json!("compatibility"))
                && arr(&p["recheck"]).len() == usize::from(inc),
            "Review plan missing scope"
        );
        let mut observation = json!({"reviewId":p["reviewId"],"roles":["generalist","compatibility"],
            "reviewed":["cli.rs"],"findings":[finding,other],"language":"pt"});
        if matches!(*status, "resolved" | "needs-recheck") {
            observation["findings"] = json!([])
        }
        if matches!(*status, "resolved" | "partially-fixed") {
            observation["checks"] = json!([{"key":"cli.old-flag","decision":if *status=="resolved"{"resolved"}else{"partial"},
                "reviewer":"verifier","level":"traced","evidence":format!("Observed {body} at cli.rs:1"),"independent":true}]);
        }
        fs::write(&input, serde_json::to_vec(&observation)?)?;
        let result = cli(&args("report", inc, "json")?)?;
        let r: V = serde_json::from_str(&result)?;
        let entry = &r["findings"][0];
        if !inc {
            stable = entry["id"].clone();
            let markdown = cli(&args("report", false, "markdown")?)?;
            let plain = cli(&args("report", false, "text")?)?;
            ensure!(
                markdown.contains("### [P1] Old flag ignored\n\n![Request Change]")
                    && markdown.contains("| Severidade |")
                    && markdown.contains("**Recommendation**")
                    && !plain.contains("img.shields.io"),
                "Report format regression"
            );
        }
        ensure!(
            arr(&r["findings"]).len() == 1
                && arr(&entry["sources"]).len() == 2
                && entry["id"] == stable
                && entry["status"] == *status,
            "Broken review transition {status}"
        );
        let expected = match *status {
            "resolved" => "No verified blockers",
            "needs-recheck" => "Inconclusive",
            _ => "Request changes",
        };
        ensure!(r["verdict"] == expected, "Invalid verdict at {status}");
        fs::write(&prior, result)?;
    }
    Ok(json!({"states":states,"stableId":stable,"mergedSources":2}))
}

pub(super) fn run(a: &Args) -> Result<V> {
    a.validate("input dry-run include-control", 1)?;
    ensure!(
        a.opts.get("input").is_none_or(|paths| paths.len() == 1),
        "Use one recorded array per benchmark"
    );
    ensure!(
        ["input", "dry-run", "include-control"]
            .iter()
            .filter(|k| a.has(k))
            .count()
            <= 1,
        "Choose one review eval mode"
    );
    let start = Instant::now();
    let mut result = score(a)?;
    if !a.has("dry-run") {
        result["lifecycle"] = lifecycle()?;
        result["harnessMs"] = json!(elapsed(start));
    }
    Ok(result)
}
