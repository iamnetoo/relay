//! Offline scorer. Only embedded fixture code runs. Recorded reviews supply data,
//! never executable code. One independent contract decision per case.
use super::*;
use anyhow::anyhow;
use boa_engine::{
    Context as JsContext, JsValue, Module, Source, builtins::promise::PromiseState, js_string,
    module::IdleModuleLoader,
};
use serde::{Deserialize, Serialize};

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

#[derive(Clone, Deserialize)]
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

enum Review {
    Cases,
    Oracle,
    Noisy,
    Recorded(Vec<Observation>),
}

fn score(review: Review) -> Result<V> {
    let recorded = matches!(review, Review::Recorded(_));
    let negative = matches!(review, Review::Noisy);
    let preview = matches!(review, Review::Cases);
    let mut records = Map::new();
    if let Review::Recorded(rows) = review {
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
            if preview {
                tasks.insert(
                    id.clone(),
                    json!({"id":id,"file":case.file,"contract":case.contract,
                    "base":source(case.base),"head":source(body),"inputs":case.inputs}),
                );
                continue;
            }
            let before = outputs(&source(case.base), &case.inputs)?;
            let after = outputs(&source(body), &case.inputs)?;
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
            let row = if recorded {
                records
                    .remove(&id)
                    .with_context(|| format!("Missing case {id}"))?
            } else {
                // Exercise a positive and a negative scorer control. Neither is model output.
                let findings = if negative {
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
    if preview {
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
        "source":if recorded{"recorded"}else if negative{"negative-control"}else{"oracle-control"}}),
    )
}

// Only the module strings compiled into this test are executable.
fn outputs(source: &str, inputs: &[V]) -> Result<Vec<V>> {
    let mut ctx = JsContext::builder()
        .module_loader(std::rc::Rc::new(IdleModuleLoader))
        .build()
        .map_err(|_| anyhow!("Engine unavailable"))?;
    ctx.runtime_limits_mut().set_loop_iteration_limit(200000);
    let module = Module::parse(Source::from_bytes(source), None, &mut ctx)
        .map_err(|_| anyhow!("Invalid candidate"))?;
    let result = module.load_link_evaluate(&mut ctx);
    ctx.run_jobs();
    ensure!(
        matches!(result.state(), PromiseState::Fulfilled(_)),
        "Unsupported imports or failed module"
    );
    let fun = module
        .namespace(&mut ctx)
        .get(js_string!("default"), &mut ctx)
        .ok()
        .and_then(|v| v.as_callable().cloned())
        .context("Missing default function")?;
    let mut results = vec![];
    for input in inputs {
        let mut test = || -> Option<V> {
            let arg = JsValue::from_json(input, &mut ctx).ok()?;
            let output = fun
                .call(&JsValue::undefined(), std::slice::from_ref(&arg), &mut ctx)
                .ok()?
                .to_json(&mut ctx)
                .ok()?;
            (arg.to_json(&mut ctx).ok()? == *input && output.to_string().len() <= 65536)
                .then_some(output)
        };
        results.push(test().unwrap_or(V::Null))
    }
    Ok(results)
}

#[test]
fn seeded_and_noisy_reviews_are_distinguishable() -> Result<()> {
    let report = score(Review::Oracle)?;
    assert_eq!(report["pass"], true);
    assert_eq!(report["truePositives"], 4);
    assert_eq!(report["clean"], 4);
    let noisy = score(Review::Noisy)?;
    assert_eq!(noisy["pass"], false);
    assert_eq!(noisy["falsePositives"], 8);
    assert_eq!(noisy["falseNegatives"], 4);
    Ok(())
}

#[test]
fn recorded_reviews_require_one_result_per_case() -> Result<()> {
    let tasks = score(Review::Cases)?;
    let mut rows: Vec<Observation> = arr(&tasks["cases"])
        .iter()
        .map(|task| Observation {
            id: s(&task["id"]).into(),
            findings: vec![],
            tokens: Some(1),
            elapsed_ms: Some(2),
        })
        .collect();
    let silent = score(Review::Recorded(rows.clone()))?;
    assert_eq!(silent["falseNegatives"], 4);
    assert_eq!(silent["falsePositives"], 0);
    assert_eq!(silent["tokens"], 8);
    assert_eq!(silent["medianMs"], 2.0);
    assert_eq!(silent["pass"], false);
    let last = rows.pop().unwrap();
    assert!(score(Review::Recorded(rows)).is_err());
    let duplicate = last.clone();
    assert!(score(Review::Recorded(vec![last, duplicate])).is_err());
    Ok(())
}

#[test]
fn review_cases() -> Result<()> {
    if let Some(path) = std::env::var_os("RELAY_REVIEW_INPUT") {
        let file = std::fs::File::open(path)?;
        ensure!(
            file.metadata()?.is_file() && file.metadata()?.len() <= 1_048_576,
            "Expected a regular review file up to 1 MiB"
        );
        let rows = serde_json::from_reader(file)?;
        let report = score(Review::Recorded(rows))?;
        println!("{report}");
        ensure!(
            report["pass"] == true,
            "Review missed a defect or reported a false positive"
        );
    } else {
        println!("{}", score(Review::Cases)?);
    }
    Ok(())
}

#[test]
fn queue_fixture_preserves_final_jobs() -> Result<()> {
    let data: V = serde_json::from_str(include_str!("../fixtures/scheduler.json"))?;
    let inputs = [
        json!([{"phase":"complete","sequence":4},{"phase":"active","sequence":5}]),
        json!([{"phase":"active","sequence":4},{"phase":"complete","sequence":4}]),
        json!([{"phase":"active","sequence":4,"id":1},{"phase":"complete","sequence":5}]),
    ];
    let run = |key: &str| {
        outputs(
            &format!(
                "{}\nexport default args => applyEvent(...args)",
                s(&data[key])
            ),
            &inputs,
        )
    };
    let expected = vec![
        inputs[0][0].clone(),
        inputs[1][0].clone(),
        json!({"phase":"complete","sequence":5,"id":1}),
    ];
    assert_eq!(run("scheduler")?, expected);
    assert_eq!(run("compatible")?, expected);
    assert_ne!(run("proposal")?[0], expected[0]);
    Ok(())
}

#[test]
fn anti_slop_examples_preserve_observable_results() -> Result<()> {
    let rows: Vec<Vec<String>> = serde_json::from_str(include_str!("../fixtures/anti-slop.json"))?;
    let inputs = [
        json!({"label":"job","enabled":0}),
        json!({"label":"x","enabled":1}),
        json!({"enabled":false}),
        json!({}),
    ];
    let mut cleaned = 0;
    for row in &rows {
        let candidate = match row[0].as_str() {
            "narrating comment" | "identity wrapper" => "label",
            "boolean conversion" => "active",
            "unreachable fallback" => "count",
            "clean accessor"
            | "authorization boundary"
            | "documented compatibility"
            | "error propagation" => {
                assert_eq!(row.len(), 2);
                continue;
            }
            other => bail!("Unexpected case {other}"),
        };
        let run = |code: &str| {
            outputs(
                &format!("{code}\nexport default job => [{candidate}(job) ?? null]"),
                &inputs,
            )
        };
        assert_ne!(row[1], row[2]);
        assert_eq!(run(&row[1])?, run(&row[2])?, "{}", row[0]);
        cleaned += 1;
    }
    assert_eq!((rows.len(), cleaned), (8, 4));
    Ok(())
}
