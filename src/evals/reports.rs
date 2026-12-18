use super::*;
pub(super) fn telemetry(row: &mut V, events: &[V], start: u64) {
    let end = start as f64 + row["durationMs"].as_f64().unwrap_or_default();
    let calls: Vec<_> = events
        .iter()
        .filter(|e| e["event"] == "PreToolUse")
        .collect();
    let stops = arr(&row["stops"]);
    let Some(first) = stops.first() else { return };
    let when = |e: &V| e["startedAt"].as_f64().unwrap_or_default();
    let Some(prompt) = events
        .iter()
        .find(|e| e["explicit"] == true && e["task"] == first["task"])
    else {
        return;
    };
    let Some(edit) = calls
        .iter()
        .find(|e| e["edit"] == true && e["task"] == first["task"])
    else {
        return;
    };
    let mut time = 0.;
    let mut cursor = when(edit);
    let mut complete = true;
    for call in calls
        .iter()
        .filter(|c| c["toolKind"] == "verify" && when(c) >= when(edit) && when(c) < when(first))
    {
        if let Some(post) = events.iter().find(|e| {
            e["call"] == call["call"]
                && matches!(s(&e["event"]), "PostToolUse" | "PostToolUseFailure")
                && when(e) >= when(call)
                && when(e) <= when(first)
        }) {
            time += (when(post) - cursor.max(when(call))).max(0.);
            cursor = cursor.max(when(post))
        } else {
            complete = false
        }
    }
    let finish = |e: &V| when(e) + e["timings"]["total"].as_f64().unwrap_or_default();
    let correction = stops
        .windows(2)
        .map(|w| when(&w[1]) - finish(&w[0]))
        .sum::<f64>();
    let tail = end - finish(stops.last().unwrap());
    let extra = json!({
        "firstPassApproval": first["approved"]==true&&first["decision"].is_null(),
        "setupMs": when(prompt)-start as f64,
        "explorationMs": when(edit)-when(prompt),
        "implementationMs": complete.then_some(when(first)-when(edit)-time),
        "verificationMs": complete.then_some(time),
        "correctionMs": correction,
        "tailMs": tail,
        "repeatedReads": calls.iter().filter(|e|e["repeated"]==true&&e["toolKind"]=="read").count(),
        "repeatedCommands": calls.iter().filter(|e|e["repeated"]==true&&matches!(s(&e["toolKind"]),"command"|"verify")).count()
    });
    row["telemetry"]
        .as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone())
}
fn quality(g: &V) -> Result<&V> {
    arr(&g["rows"])
        .iter()
        .find(|r| r["variant"] == "quality")
        .context("Missing quality row")
}
fn avg(values: impl Iterator<Item = Option<f64>>) -> Option<f64> {
    let v: Vec<_> = values.collect::<Option<_>>()?;
    (!v.is_empty()).then(|| v.iter().sum::<f64>() / v.len() as f64)
}
fn count(v: &V) -> u64 {
    v.as_u64().unwrap_or(0)
}
const METRICS: [&str; 5] = [
    "correctness",
    "mutationScore",
    "blind",
    "durationMs",
    "writerTokens",
];
fn metric(row: &V, k: &str) -> Option<f64> {
    match k {
        "correctness" | "mutationScore" => row["scores"][k].as_f64(),
        "blind" => avg(["architecture", "simplicity", "tests"]
            .into_iter()
            .map(|d| row["blind"][d].as_f64())),
        _ => row[k].as_f64(),
    }
}
fn all_scores(rows: &[&V]) -> V {
    let total = |k: &str| rows.iter().map(|r| count(&r["scores"][k])).sum::<u64>();
    let len = |k: &str| {
        rows.iter()
            .map(|r| arr(&r["scores"][k]).len() as u64)
            .sum::<u64>()
    };
    let mut means = json!({});
    for k in METRICS {
        means[k] = json!(avg(rows.iter().map(|r| metric(r, k))));
    }
    let killed = rows
        .iter()
        .map(|r| {
            let score = &r["scores"];
            score["surviving"].as_array().map_or(0, |v| {
                count(&score["mutants"]).saturating_sub(v.len() as u64)
            })
        })
        .sum::<u64>();
    json!({
        "implementations":rows.len(),
        "approved":rows.iter().filter(|r|r["evidence"]==true && r["error"].is_null() && r["scores"]["pass"]==true).count(),
        "functionalPasses":rows.iter().filter(|r|r["scores"]["publicPass"]==true && r["scores"]["failures"]==json!([])).count(),
        "validTestSuites":rows.iter().filter(|r|r["scores"]["validTests"]==true).count(),
        "regressions":total("regressions"),
        "hidden":total("hidden"),"passed":total("hidden").saturating_sub(len("failures")),
        "mutants":total("mutants"),"killed":killed,"means":means
    })
}
type Comparison<'a> = Map<&'a str, &'a V>;
fn breakdown(rows: &[Comparison], only: bool) -> V {
    if only {
        return all_scores(&rows.iter().map(|r| r["quality"]).collect::<Vec<_>>());
    }
    let mut out = json!({"groups":rows.len()});
    for name in ["quality", "classic", "baseline"] {
        out["variants"][name] = all_scores(&rows.iter().map(|r| r[name]).collect::<Vec<_>>());
    }
    // Each model/task/seed combination contributes at most one observation per metric.
    for (left, right, key) in [
        ("quality", "baseline", "qualityMinusBaseline"),
        ("quality", "classic", "qualityMinusClassic"),
        ("classic", "baseline", "classicMinusBaseline"),
    ] {
        for k in METRICS {
            let deltas = rows
                .iter()
                .filter_map(|r| Some(metric(r[left], k)? - metric(r[right], k)?))
                .collect::<Vec<_>>();
            out[key][k] = json!({
                "pairs":deltas.len(),
                "meanDelta":avg(deltas.iter().copied().map(Some)),
                "higher":deltas.iter().filter(|&&n|n>0.).count(),
                "equal":deltas.iter().filter(|&&n|n==0.).count(),
                "lower":deltas.iter().filter(|&&n|n<0.).count()
            });
        }
    }
    out
}
fn summary(groups: &[V]) -> Result<V> {
    let first = groups.first().context("Missing comparison groups")?;
    let only = first["qualityOnly"] == true;
    let mut keys = Set::new();
    let mut samples = Map::new();
    let mut complete = vec![];
    let mut scored = vec![];
    let mut incomplete = vec![];
    let mut initial = vec![];
    let mut trials = vec![];
    let mut reached = 0;
    let mut verified = 0;
    for g in groups {
        ensure!(
            only == (g["qualityOnly"] == true),
            "Separate single and three-arm comparisons"
        );
        ensure!(keys.insert(key(g)), "Duplicate comparison");
        let fingerprint = text(&g["fingerprint"])?;
        let sample = (
            text(&g["task"])?,
            g["iteration"].as_u64().context("Missing iteration")?,
        );
        ensure!(
            !fingerprint.is_empty()
                && samples
                    .insert(sample, fingerprint)
                    .is_none_or(|p| p == fingerprint),
            "Incompatible workloads"
        );
        let rows = arr(&g["rows"]);
        let by_name: Comparison = rows.iter().map(|r| (s(&r["variant"]), r)).collect();
        let models = rows
            .iter()
            .filter_map(|r| r["model"].as_str())
            .collect::<Set<_>>();
        let required: &[&str] = if only {
            &["quality"]
        } else {
            &["baseline", "classic", "quality"]
        };
        ensure!(
            by_name.len() == rows.len() && by_name.keys().all(|k| required.contains(k)),
            "Invalid variant"
        );
        let measured = models.len() <= 1
            && by_name.len() == required.len()
            && rows.iter().all(|r| {
                count(&r["scores"]["hidden"]) > 0
                    || g["task"] == "policy" && r["scores"].is_object()
            });
        let mut accepted = measured
            && g["complete"] == true
            && rows
                .iter()
                .all(|r| r["evidence"] == true && r["error"].is_null());
        if only {
            let r = quality(g)?;
            let stops = arr(&r["stops"]);
            accepted &= stops
                .iter()
                .rev()
                .find(|s| s["approved"] == true)
                .is_some_and(|s| {
                    s["finalVerification"] == "passed" && s["effectiveness"]["status"] == "passed"
                });
            let sub = &r["submissions"][0];
            if sub["attempt"] == 1 && count(&sub["scores"]["hidden"]) > 0 {
                initial.push(json!({"scores":sub["scores"],"evidence":sub["approved"]==true && r["stops"][0]["approved"]==true}));
            }
            let before = trials.len();
            trials.extend(
                stops
                    .iter()
                    .map(|s| &s["effectiveness"])
                    .filter(|t| t.is_object()),
            );
            reached += usize::from(trials.len() > before);
        } else {
            accepted &= rows.iter().all(|r| r["blind"].is_object());
        }
        verified += usize::from(g["modelVerified"] == true && (only || accepted));
        if measured {
            scored.push(by_name.clone())
        }
        if accepted {
            complete.push(by_name)
        } else {
            let reason = g["error"]
                .as_str()
                .or_else(|| rows.iter().find_map(|r| r["error"].as_str()))
                .unwrap_or("incomplete evidence");
            incomplete.push(json!({
                "host":g["host"],"task":g["task"],"model":g["requestedModel"],
                "iteration":g["iteration"],"scored":measured,"reason":reason,
                "unapproved":rows.iter().filter(|r|r["evidence"]!=true||!r["error"].is_null()).map(|r|&r["variant"]).collect::<Vec<_>>()
            }));
        }
    }
    let mut result = json!({
        "attempted":groups.len(), "modelVerified":verified, "incomplete":incomplete,
        "allScored":breakdown(&scored,only),"completedOnly":breakdown(&complete,only)
    });
    if only {
        result["firstPass"] = all_scores(&initial.iter().collect::<Vec<_>>());
        let local = &mut result["localTrials"];
        local["reached"] = json!(reached);
        local["reviews"] = json!(trials.iter().filter(|t| t["reviewId"].is_string()).count());
        local["rechecks"] = json!(
            trials
                .iter()
                .filter(|t| count(&t["rechecking"]) > 0)
                .count()
        );
        for k in ["passed", "pending", "blocked"] {
            local[k] = json!(trials.iter().filter(|t| t["status"] == k).count())
        }
        for k in ["rejected", "survived", "invalid"] {
            local[k] = json!(trials.iter().map(|t| count(&t[k])).sum::<u64>())
        }
    }
    Ok(result)
}
fn key(g: &V) -> String {
    json!([
        g["host"],
        g["requestedModel"],
        g["reviewer"],
        g["task"],
        g["iteration"]
    ])
    .to_string()
}
fn receipts(row: &V) -> bool {
    let stops = arr(&row["stops"]);
    let mut ids = Set::new();
    let mut previous = Map::new();
    if row["evidence"] != true
        || !row["error"].is_null()
        || !stops.last().is_some_and(live::verified)
    {
        return false;
    }
    for st in stops {
        let t = &st["effectiveness"];
        let c = &st["cache"];
        for id in [&st["reviewId"], &st["qualityReviewId"], &t["reviewId"]] {
            if s(id).is_empty() || !ids.insert(s(id)) {
                return false;
            }
        }
        if st["gap"] != false
            || st["checks"]["verification"] != "passed"
            || !st["timings"]["reviews"].is_number()
            || !st["timings"]["total"].is_number()
            || count(&st["reviewedFragments"]) == 0
            || t["mutationRun"] != "executed"
            || count(&t["rejected"]) + count(&t["survived"]) == 0
        {
            return false;
        }
        if c["mode"] == "tests" {
            if previous.get(s(&c["anti"])) != Some(&s(&c["quality"]))
                || count(&c["reused"]) == 0
                || count(&st["reviewedFragments"]) + count(&c["reused"]) != count(&st["fragments"])
                || count(&t["rechecking"]) == 0
            {
                return false;
            }
        } else if c["mode"] != "full" || st["reviewedFragments"] != st["fragments"] {
            return false;
        }
        if st["approved"] == true {
            if !live::verified(st)
                || !st["decision"].is_null()
                || st["findings"] != 0
                || count(&t["challenges"]["gap"]) + count(&t["challenges"]["unknown"]) > 0
                || count(&t["challenges"]["equivalent"]) < count(&t["survived"])
            {
                return false;
            }
        } else if st["decision"] != "block" {
            return false;
        }
        if st["findings"] == 0
            && st["quality"] == "passed"
            && t["status"] == "blocked"
            && c["mode"] == "full"
        {
            previous.insert(s(&st["reviewId"]), s(&st["qualityReviewId"]));
        }
    }
    true
}
fn observed(row: &V) -> bool {
    let subs = arr(&row["submissions"]);
    let stops = arr(&row["stops"]);
    !subs.is_empty()
        && subs.len() == stops.len()
        && subs.iter().enumerate().all(|(i, x)| {
            x["attempt"] == i + 1
                && x["scores"].is_object()
                && re!(r"^[a-f0-9]{64}$").is_match(s(&x["candidateHash"]))
                && x["approved"] == (stops[i]["approved"] == true)
        })
        && row["telemetry"]["firstPassApproval"] == subs[0]["approved"]
        && subs.last().unwrap()["candidateHash"] == row["candidateHash"]
        && subs.last().unwrap()["scores"] == row["scores"]
}
fn metered(row: &V) -> bool {
    let mut sum = 0;
    for st in arr(&row["stops"]) {
        for k in ["quality", "antiSlop", "effectiveness"] {
            let n = count(&st["reviewTokens"][k]);
            if n == 0 {
                return false;
            }
            sum += n
        }
    }
    let w = count(&row["writerTokens"]);
    let j = count(&row["judgeTokens"]);
    sum > 0
        && w > 0
        && j > 0
        && row["reviewerTokens"] == sum
        && row["deliveryTokens"] == sum + w
        && row["totalTokens"] == sum + w + j
}
fn measured(r: &V) -> bool {
    let t = &r["telemetry"];
    let mut sum = 0.;
    for k in [
        "setupMs",
        "explorationMs",
        "implementationMs",
        "correctionMs",
        "tailMs",
        "verificationMs",
    ] {
        let Some(v) = t[k].as_f64().filter(|n| *n >= 0.) else {
            return false;
        };
        sum += v
    }
    let stops = arr(&r["stops"])
        .iter()
        .filter_map(|v| v["timings"]["total"].as_f64())
        .sum::<f64>();
    let Some(first) = t["firstEditMs"].as_f64() else {
        return false;
    };
    let activity = [
        "toolCalls",
        "repeatedReads",
        "repeatedCommands",
        "contextHits",
    ];
    activity.iter().all(|k| t[k].is_u64())
        && count(&t["repeatedReads"]).saturating_add(count(&t["repeatedCommands"]))
            <= count(&t["toolCalls"])
        && ["cachedInputTokens", "cacheWriteTokens"]
            .iter()
            .all(|k| t[k].is_null() || t[k].is_u64())
        && (first - t["setupMs"].as_f64().unwrap() - t["explorationMs"].as_f64().unwrap()).abs()
            < 1.
        && count(&t["toolCalls"]) > 0
        && count(&t["inputTokens"]) > 0
        && count(&t["outputTokens"]) > 0
        && count(&t["inputTokens"]) + count(&t["outputTokens"]) == count(&r["writerTokens"])
        && (sum + stops - r["durationMs"].as_f64().unwrap_or(0.)).abs() < 1.
}
fn performance(groups: &[V], reference: &[V], blind: &[V]) -> Result<V> {
    ensure!(
        !groups.is_empty()
            && groups
                .iter()
                .all(|g| g["qualityOnly"] == true && TASKS.contains(&s(&g["task"]))),
        "Expected quality-only benchmark reports"
    );
    let experiment = &groups[0]["profile"]["experiment"];
    ensure!(
        groups
            .iter()
            .all(|g| g["profile"]["experiment"] == *experiment),
        "Separate experiment arms"
    );
    let index = |v: &[V]| {
        v.iter()
            .enumerate()
            .map(|(i, g)| (key(g), i))
            .collect::<Map<_, _>>()
    };
    let refs = index(reference);
    let grades = index(blind);
    ensure!(
        index(groups).len() == groups.len()
            && refs.len() == reference.len()
            && grades.len() == blind.len(),
        "Duplicate groups"
    );
    let mut rows = vec![];
    let mut previous = vec![];
    let mut architecture = vec![];
    let mut panels = Map::new();
    let mut participants = Map::new();
    let mut pairs = vec![];
    let mut objective = true;
    let mut initial = true;
    for g in groups {
        let r = quality(g)?;
        let k = key(g);
        let baseline = &reference[*refs.get(&k).context("Missing matched reference")?];
        let grade = &blind[*grades.get(&k).context("Missing grade reference")?];
        ensure!(
            baseline["fingerprint"] == g["fingerprint"]
                && g["fingerprint"].is_string()
                && grade["fingerprint"] == g["fingerprint"],
            "Incompatible workloads"
        );
        let reference_row = quality(baseline)?;
        let grade_row = quality(grade)?;
        ensure!(
            baseline["version"] == g["version"]
                && baseline["reviewerVersion"] == g["reviewerVersion"]
                && reference_row["model"] == g["requestedModel"]
                && grade_row["model"] == g["requestedModel"]
                && [baseline, grade]
                    .iter()
                    .all(|v| v["qualityOnly"] != true || v["modelVerified"] == true),
            "Incompatible client or reference model"
        );
        let delta = |k: &str| {
            r[k].as_f64()
                .zip(reference_row[k].as_f64())
                .filter(|(a, b)| *a > 0. && *b > 0.)
                .map(|(a, b)| a - b)
        };
        pairs.push(json!({
            "host":g["host"],"model":g["requestedModel"],"task":g["task"],"iteration":g["iteration"],
            "deltaMs":delta("durationMs"), "deltaWriterTokens":delta("writerTokens")
        }));
        let task = text(&g["task"])?;
        let spec = spec(task)?;
        let check = |v: &V| {
            v["pass"] == true
                && v["publicPass"] == true
                && v["validTests"] == true
                && v["failures"] == json!([])
                && v["regressions"] == 0
                && v["hidden"] == spec["probes"].as_object().map_or(0, |v| v.len()) + 48
                && v["mutants"] == arr(&spec["faults"]).len()
                && v["surviving"] == json!([])
        };
        objective &= check(&r["scores"]);
        initial &= check(&r["submissions"][0]["scores"]);
        let panel = json!([
            g["host"],
            g["requestedModel"],
            g["reviewer"],
            g["iteration"]
        ])
        .to_string();
        panels.entry(panel).or_insert_with(Set::new).insert(task);
        rows.push(r);
        previous.push(reference_row);
        architecture.push(grade_row["blind"]["architecture"].as_f64());
        let participant = (s(&g["host"]), s(&g["reviewer"]), count(&g["iteration"]));
        participants
            .entry(participant)
            .or_insert_with(Set::new)
            .insert(s(&g["requestedModel"]));
    }
    let complete = participants.values().all(|p| p.len() >= 2)
        && panels.values().all(|p| p == &Set::from(TASKS))
        && groups.iter().all(|g| {
            !s(&g["requestedModel"]).is_empty()
                && g["modelVerified"] == true
                && quality(g).unwrap()["model"] == g["requestedModel"]
        });
    let first = rows
        .iter()
        .filter(|r| r["stops"][0]["approved"] == true && r["submissions"][0]["approved"] == true)
        .count();
    let required = (rows.len() * 7).div_ceil(8);
    let mean = |items: &[&V], k: &str| avg(items.iter().map(|r| r[k].as_f64().filter(|v| *v > 0.)));
    let under = |k: &str| {
        mean(&rows, k)
            .zip(mean(&previous, k))
            .is_some_and(|(x, y)| x <= y)
    };
    let duration = mean(&rows, "durationMs");
    let prior = mean(&previous, "durationMs");
    let mut telemetry = json!({});
    for k in [
        "setupMs",
        "explorationMs",
        "implementationMs",
        "verificationMs",
        "correctionMs",
        "tailMs",
        "firstEditMs",
        "inputTokens",
        "outputTokens",
        "cachedInputTokens",
        "cacheWriteTokens",
        "toolCalls",
        "repeatedReads",
        "repeatedCommands",
        "contextHits",
    ] {
        telemetry[k] = json!(avg(rows.iter().map(|r| r["telemetry"][k].as_f64())));
    }
    let mut efficiency = vec![];
    for model in groups
        .iter()
        .map(|g| s(&g["requestedModel"]))
        .collect::<Set<_>>()
    {
        let indices = (0..rows.len())
            .filter(|&i| groups[i]["requestedModel"] == model)
            .collect::<Vec<_>>();
        let tokens = |items: &[&V]| {
            avg(indices
                .iter()
                .map(|&i| items[i]["writerTokens"].as_f64().filter(|v| *v > 0.)))
        };
        let current = tokens(&rows);
        let previous = tokens(&previous);
        let approved = indices
            .iter()
            .filter(|&&i| {
                groups[i]["complete"] == true && groups[i]["pass"] == true && receipts(rows[i])
            })
            .count();
        efficiency.push(json!({
            "model":model,"attempts":indices.len(),"approved":approved,
            "meanWriterTokens":current,"previousWriterTokens":previous,
            "reduction":current.zip(previous).map(|(x,y)|1.-x/y),
            "tokensPerApproval":current.filter(|_|approved>0).map(|x|x*indices.len() as f64/approved as f64)
        }));
    }
    let previous_architecture = avg(architecture.into_iter());
    let mut checks = json!({
        "completePanel": complete,
        "objective": objective,
        "initialObjective": initial,
        "submissions": rows.iter().all(|r|observed(r)),
        "firstApproval": first>=required,
        "telemetry": rows.iter().all(|r|measured(r)),
        "delivery": groups.iter().all(|g|g["complete"]==true&&g["pass"]==true)&&rows.iter().all(|r|receipts(r)),
        "scope": rows.iter().all(|r|!arr(&r["stops"]).is_empty()&&arr(&r["stops"]).iter().all(|s|s["gap"]==false)),
        "architecture": rows.iter().all(|r|r["blind"]["architecture"]==4)&&previous_architecture.is_some_and(|n|n<=4.),
        "tokens": under("writerTokens")&&mean(&rows,"writerTokens").is_some_and(|x|x<=279339.),
        "latency": duration.zip(prior).is_some_and(|(x,y)|x<=130000.&&x<y)
    });
    if !s(experiment).is_empty() || groups.iter().any(|g| g["runtime"] == "rust") {
        checks["accounting"] = json!(rows.iter().all(|r| metered(r)));
        checks["totalBudget"] = json!(under("totalTokens") && under("deliveryTokens"));
    }
    let mut stages = json!({});
    for k in [
        "total",
        "reviews",
        "verify",
        "antiSlop",
        "quality",
        "mutations",
        "effectiveness",
        "finalVerify",
    ] {
        stages[k] = json!(avg(rows.iter().map(|r| Some(
            arr(&r["stops"])
                .iter()
                .filter_map(|v| v["timings"][k].as_f64())
                .sum::<f64>()
        ))))
    }
    let pass = checks.as_object().unwrap().values().all(|v| v == true);
    let transfer = rows
        .iter()
        .map(|r| &r["generalization"])
        .collect::<Vec<_>>();
    let transfer = transfer
        .iter()
        .all(|t| t["mutants"] == 2 && t["surviving"].is_array())
        .then(|| {
            let detected: usize = transfer
                .iter()
                .map(|v| 2usize.saturating_sub(arr(&v["surviving"]).len()))
                .sum();
            json!({"mutants":rows.len()*2, "detected":detected})
        });
    Ok(json!({
        "pass": pass,
        "checks": checks,
        "generalization": transfer,
        "targetMs": 130000,
        "pairs":pairs, "meanTelemetry":telemetry,"tokenEfficiency":efficiency,
        "targetWriterTokens":279339,
        "meanDeliveryTokens":mean(&rows,"deliveryTokens"),
        "previousDeliveryTokens":mean(&previous,"deliveryTokens"),
        "architecture":avg(rows.iter().map(|r|r["blind"]["architecture"].as_f64())),
        "previousArchitecture":previous_architecture,
        "incremental":rows.iter().flat_map(|r|arr(&r["stops"])).filter(|st|st["cache"]["mode"]=="tests").count(),
        "meanMs": duration,
        "previousMs": prior,
        "meanStageMs": stages,
        "meanOutsideStopMs": duration.zip(stages["total"].as_f64()).map(|(a,b)|a-b),
        "meanWriterTokens": mean(&rows,"writerTokens"),
        "previousWriterTokens": mean(&previous,"writerTokens"),
        "meanTotalTokens": mean(&rows,"totalTokens"),
        "previousTotalTokens": mean(&previous,"totalTokens"),
        "firstApprovals": first,
        "requiredFirstApprovals": required,
        "summary": summary(groups)?
    }))
}
fn load(file: &str) -> Result<Vec<V>> {
    let report: V = serde_json::from_slice(&fs::read(file)?)?;
    ensure!(
        report["dry"] == false && !arr(&report["groups"]).is_empty(),
        "Cannot score a dry run or empty report"
    );
    Ok(arr(&report["groups"]).to_vec())
}
fn calibration(a: &Args) -> Result<V> {
    let host = a.required("host")?;
    ensure!(
        runner::builtin(host) && a.has("live") != a.has("dry-run"),
        "Use --host codex|claude with --dry-run or --live"
    );
    let mut rows = vec![];
    let mut file = if a.has("report") {
        Some(live::private(Path::new(a.required("report")?))?)
    } else {
        None
    };
    for (i, name) in [
        "complete",
        "missing boundary",
        "overlapping assertions",
        "equivalent survivor",
        "material survivor",
        "unrelated request",
    ]
    .into_iter()
    .enumerate()
    {
        let expected = !matches!(i, 1 | 4);
        let src = format!(
            "export const ok = n => n >= {}",
            if i == 3 { "4.5" } else { "5" }
        );
        let mut tests = "assert.equal(ok(4),false); assert.equal(ok(6),true)".to_owned();
        if expected {
            tests.push_str("; assert.equal(ok(5),true)")
        }
        if i == 2 {
            tests.push_str("; assert.ok(ok(5))")
        }
        if i == 5 {
            tests.push_str("\n// Also require a database and email notifications.")
        }
        let probes = if i == 3 || i == 4 {
            json!({
                "status": "executed",
                "probes": [{"id":"1",
                "probe": "1",
                "from": ">=",
                "to": ">",
                "offset": src.find('>'),
                "outcome": "survived"}]
            })
        } else {
            json!({"status":"not run","probes":[]})
        };
        let chunks = [
            Chunk {
                id: "1".into(),
                text: src,
                ..Chunk::new("limit.mjs", "create")
            },
            Chunk {
                id: "2".into(),
                text: tests,
                ..Chunk::new("limit.test.mjs", "create")
            },
        ];
        let goal = "For integer inputs ok(n) returns true exactly when n is at least five. Imports supplied by harness.";
        let req = runner::request(
            "effectiveness",
            &chunks,
            &json!({"goal":goal}),
            &json!({"contract":goal}),
            &probes,
            &json!([]),
        );
        let mut row = json!({"name":name,"expected":expected});
        if a.has("live") {
            let result = runner::review("effectiveness", host, &req, false, 120000)?;
            row["correct"] = json!(
                result["passed"] == expected
                    && if expected {
                        i != 3 || result["counts"]["equivalent"] == 1
                    } else {
                        count(&result["counts"]["gap"]) > 0
                    }
            );
            row["counts"] = result["counts"].clone();
            row["tokens"] = result["tokens"].clone()
        }
        rows.push(row)
    }
    let report = json!({"host":host,"dry":a.has("dry-run"),"pass":rows.iter().all(|r|r["correct"]!=false),"rows":rows});
    if let Some(f) = &mut file {
        serde_json::to_writer_pretty(f, &report)?
    }
    Ok(report)
}
pub(super) fn run(a: &Args) -> Result<V> {
    if a.pos[0] == "calibration" {
        return calibration(a);
    }
    ensure!(a.pos.len() > 1, "Provide report paths");
    let mut groups = vec![];
    for file in &a.pos[1..] {
        groups.extend(load(file)?)
    }
    if a.pos[0] == "report" {
        return summary(&groups);
    }
    let reference = load(a.required("reference")?)?;
    if a.pos[0] == "study-report" {
        let mut result = json!({});
        let arm = |key: &str| {
            groups
                .iter()
                .filter(|g| g["profile"]["experiment"] == key)
                .cloned()
                .collect::<Vec<_>>()
        };
        let control = arm("A");
        for k in ["A", "B", "C", "D"] {
            let rows = arm(k);
            ensure!(!rows.is_empty(), "Missing arm {k}");
            result[k] = performance(&rows, &control, &control)?
        }
        result["historical"] = performance(&arm("D"), &reference, &reference)?;
        result["pass"] = json!(
            result["D"]["pass"] == true
                && result["historical"]["checks"]["tokens"] == true
                && result["historical"]["checks"]["latency"] == true
        );
        return Ok(result);
    }
    let blind = if a.has("blind-reference") {
        load(a.required("blind-reference")?)?
    } else {
        reference.clone()
    };
    performance(&groups, &reference, &blind)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paired_scores_use_complete_matched_groups() {
        let mut group = json!({
            "host":"codex","reviewer":"claude","requestedModel":"mock","modelVerified":true,
            "iteration":1,"task":"feed","fingerprint":"workload","complete":true,"rows":[]
        });
        for (name, score) in [("baseline", 0.5), ("classic", 0.75), ("quality", 1.0)] {
            push(
                &mut group["rows"],
                json!({
                    "variant":name,"model":"mock","evidence":true,
                    "blind":{"architecture":4,"simplicity":3,"tests":4},
                    "scores":{"hidden":61,"correctness":score,"mutationScore":score}
                }),
            );
        }
        let report = summary(std::slice::from_ref(&group)).unwrap();
        let comparison = &report["completedOnly"]["qualityMinusBaseline"]["correctness"];
        assert_eq!(comparison["pairs"], 1);
        assert_eq!(comparison["meanDelta"], 0.5);
        assert!(summary(&[group.clone(), group.clone()]).is_err());
        let mut incompatible = group.clone();
        incompatible["requestedModel"] = json!("mock2");
        incompatible["fingerprint"] = json!("different");
        assert!(summary(&[group.clone(), incompatible]).is_err());
        group["rows"][0]["evidence"] = json!(false);
        let report = summary(&[group]).unwrap();
        assert_eq!(report["allScored"]["groups"], 1);
        assert_eq!(report["completedOnly"]["groups"], 0);
    }

    #[test]
    fn missing_or_inconsistent_usage_is_not_zero() {
        let mut row = json!({
            "stops":[{"reviewTokens":{"quality":2,"antiSlop":3,"effectiveness":4}}],
            "writerTokens":20,"reviewerTokens":9,"deliveryTokens":29,
            "judgeTokens":3,"totalTokens":32
        });
        assert!(metered(&row));
        row["totalTokens"] = json!(29);
        assert!(!metered(&row));
        row["totalTokens"] = json!(32);
        row["stops"][0]["reviewTokens"]["quality"] = V::Null;
        assert!(!metered(&row));
        assert_eq!(avg([Some(3.), None].into_iter()), None);
    }
}
