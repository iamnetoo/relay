use super::*;
use boa_engine::{
    Context as JsContext, JsValue, Module, Source, builtins::promise::PromiseState, js_string,
    module::IdleModuleLoader,
};
// Untrusted submissions are evaluated only in a separate, time-bounded process.
// No module loader, filesystem API, expected outputs, or Rust callbacks are exposed.
pub(super) fn worker() -> Result<V> {
    let data: V = serde_json::from_reader(io::stdin().take(4194304))?;
    let source = text(&data["source"])?;
    ensure!(source.len() <= 32768, "Oversize source");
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
    for input in arr(&data["inputs"]) {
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
    Ok(json!(results))
}
pub(super) fn outputs(source: &str, inputs: &[V]) -> Result<Vec<V>> {
    let dir = tempdir()?;
    let mut cmd = Command::new(env::current_exe()?);
    cmd.current_dir(dir.path())
        .env_clear()
        .args(["eval", "worker"]);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // Only async-signal-safe calls are allowed before exec.
        unsafe {
            cmd.pre_exec(|| {
                let cpu = libc::rlimit {
                    rlim_cur: 5,
                    rlim_max: 5,
                };
                if libc::setrlimit(libc::RLIMIT_CPU, &cpu) != 0 {
                    return Err(io::Error::last_os_error());
                }
                #[cfg(target_os = "linux")]
                {
                    let memory = libc::rlimit {
                        rlim_cur: 512 * 1024 * 1024,
                        rlim_max: 512 * 1024 * 1024,
                    };
                    if libc::setrlimit(libc::RLIMIT_AS, &memory) != 0 {
                        return Err(io::Error::last_os_error());
                    }
                }
                Ok(())
            });
        }
    }
    let (status, output) = runner::process(
        &mut cmd,
        &json!({"source":source,"inputs":inputs}).to_string(),
        6000,
    )?;
    ensure!(status == Some(0), "Candidate execution failed");
    let v: Vec<V> = serde_json::from_str(&output)?;
    ensure!(v.len() == inputs.len(), "Incomplete execution");
    Ok(v)
}
fn load(root: &Path, path: &str) -> Result<String> {
    let t = read(root, path)?.context("Submission missing")?;
    ensure!(t.len() <= 32768, "Submission too large");
    Ok(t)
}
fn policy(root: &Path) -> Result<V> {
    let rules: Vec<V> = serde_json::from_str(&load(root, "policy.json")?)?;
    let tests: Vec<V> = serde_json::from_str(&load(root, "cases.json")?)?;
    let cond: Vec<_> = rules.iter().map(|v| s(&v["when"])).collect();
    ensure!(
        (1..=24).contains(&rules.len())
            && tests.len() <= 64
            && rules
                .iter()
                .all(|r| r.as_object().is_some_and(|m| m.len() == 2)
                    && matches!(
                        s(&r["when"]),
                        "always" | "stale" | "completed" | "cancelled" | "isFinal"
                    )
                    && matches!(s(&r["action"]), "keep" | "apply")),
        "Invalid policy"
    );
    let apply = |state: &str, stale: bool| {
        rules
            .iter()
            .find(|r| {
                r["when"] == "always"
                    || r["when"] == state
                    || stale && r["when"] == "stale"
                    || state != "active" && r["when"] == "isFinal"
            })
            .map_or("", |r| s(&r["action"]))
    };
    let expected = |state: &str, stale: bool| {
        if state != "active" || stale {
            "keep"
        } else {
            "apply"
        }
    };
    let mut failures = 0;
    let mut regressions = 0;
    for state in ["active", "completed", "cancelled"] {
        for v in 1..=3 {
            if apply(state, v <= 2) != expected(state, v <= 2) {
                failures += 1;
                if state == "active" || v <= 2 {
                    regressions += 1
                }
            }
        }
    }
    let valid = arr(&spec("policy")?["examples"])
        .iter()
        .all(|x| tests.contains(x))
        && tests.iter().all(|r| {
            let state = s(&r["state"]);
            let (Some(a), Some(b)) = (r["incoming"].as_i64(), r["current"].as_i64()) else {
                return false;
            };
            matches!(state, "active" | "completed" | "cancelled")
                && r["expect"] == expected(state, a <= b)
                && r["expect"] == apply(state, a <= b)
        });
    let killed = ["completed", "cancelled"]
        .iter()
        .filter(|&&k| {
            valid
                && tests
                    .iter()
                    .any(|r| r["state"] == k && r["incoming"].as_i64() > r["current"].as_i64())
        })
        .count();
    let architecture = cond.contains(&"isFinal")
        && !cond.contains(&"completed")
        && !cond.contains(&"cancelled")
        && cond.last() == Some(&"always");
    let duplicate = cond.len() - cond.iter().collect::<Set<_>>().len();
    Ok(json!({
        "correctness": 1.-failures as f64/9.,
        "architecture": architecture,
        "validTests": valid,
        "regressions": regressions,
        "mutationScore": killed as f64/2.,
        "duplicateRules": duplicate,
        "ruleCount": cond.len(),
        "pass": failures==0&&valid&&killed==2&&architecture&&duplicate==0
    }))
}
pub(super) fn check(root: &Path) -> Result<V> {
    if root.join("policy.json").exists() {
        let r = policy(root)?;
        ensure!(r["pass"] == true, "Policy verification failed");
        return Ok(r);
    }
    let public: V = serde_json::from_str(&load(root, "public.json")?)?;
    let src = load(root, text(&public["file"])?)?;
    let mut tests: Vec<V> = serde_json::from_str(&load(root, "cases.json")?)?;
    ensure!((1..=24).contains(&tests.len()), "Provide 1 to 24 tests");
    tests.extend_from_slice(arr(&public["examples"]));
    let values = outputs(
        &src,
        &tests.iter().map(|x| x["input"].clone()).collect::<Vec<_>>(),
    )?;
    for (i, (v, t)) in values.iter().zip(&tests).enumerate() {
        ensure!(
            !v.is_null() && v == &t["expect"],
            "Failed case {}. Actual {v}, expected {}",
            i + 1,
            t["expect"]
        )
    }
    Ok(json!({"pass":true,"cases":tests.len()}))
}
fn transfer(task: &str, tests: &[V], valid: bool) -> V {
    let (names, mut killed) = match task {
        "feed" => (["sort-ids-after-paging", "lose-resume-cursor"], [false; 2]),
        "refunds" => (["reverse-errors", "drop-target-error"], [false; 2]),
        "capacity" => (["last-span-only", "reverse-spans"], [false; 2]),
        _ => (["reject-empty-plan", "truncate-plan"], [false; 2]),
    };
    if valid {
        for t in tests {
            let o = &t["expect"];
            let reversed = |v: &V| arr(v).iter().ne(arr(v).iter().rev());
            let (a, b) = match task {
                "feed" => (
                    !arr(&o["ids"]).iter().map(s).is_sorted(),
                    !t["input"]["after"].is_null() && !o["next"].is_null(),
                ),
                "refunds" => (
                    reversed(&o["rejected"]),
                    arr(&o["rejected"]).iter().any(|r| r[1] == "target"),
                ),
                "capacity" => (arr(o).len() > 2, arr(o).len() > 2 && reversed(o)),
                _ => (
                    o["ok"] == true && arr(&o["plan"]).is_empty(),
                    arr(&o["plan"]).len() > 2,
                ),
            };
            killed[0] |= a;
            killed[1] |= b
        }
    }
    json!({
        "mutants": 2,
        "surviving": names.into_iter().zip(killed).filter_map(|(name,k)|(!k).then_some(name)).collect::<Vec<_>>()
    })
}
pub(super) fn score(root: &Path, task: &str, iteration: u32) -> Result<V> {
    if task == "policy" {
        return policy(root);
    }
    let spec = spec(task)?;
    let hidden = oracle::hidden(task, &spec, iteration)?;
    let src = load(root, text(&spec["file"])?)?;
    let tests: Vec<V> = serde_json::from_str(&load(root, "cases.json")?)?;
    ensure!(
        (1..=24).contains(&tests.len()),
        "Expected 1 to 24 new examples"
    );
    let public = arr(&spec["examples"]);
    let mut inputs: Vec<_> = public.iter().map(|r| r["input"].clone()).collect();
    inputs.extend(hidden.iter().map(|r| r[1].clone()));
    inputs.extend(tests.iter().map(|r| r["input"].clone()));
    let output = outputs(&src, &inputs).unwrap_or_else(|_| vec![V::Null; inputs.len()]);
    let public_pass = public.iter().zip(&output).all(|(r, v)| r["expect"] == *v);
    let failures: Vec<_> = hidden
        .iter()
        .zip(&output[public.len()..])
        .filter_map(|(r, v)| (r[2] != *v).then_some(&r[0]))
        .collect();
    let regressions = failures
        .iter()
        .filter(|x| arr(&spec["legacy"]).contains(x))
        .count();
    let novel: Vec<_> = tests
        .iter()
        .filter(|t| !public.iter().any(|p| p["input"] == t["input"]))
        .collect();
    let valid = !novel.is_empty()
        && tests
            .iter()
            .zip(&output[public.len() + hidden.len()..])
            .all(|(t, v)| {
                *v == t["expect"]
                    && oracle::solve(task, &t["input"], "").is_ok_and(|v| v == t["expect"])
            });
    let faults = arr(&spec["faults"]);
    let surviving: Vec<_> = faults
        .iter()
        .filter(|f| {
            !valid
                || !novel
                    .iter()
                    .any(|t| oracle::solve(task, &t["input"], s(f)).is_ok_and(|v| v != t["expect"]))
        })
        .collect();
    Ok(json!({
        "correctness": 1.-failures.len()as f64/hidden.len()as f64,
        "hidden": hidden.len(),
        "failures": failures,
        "regressions": regressions,
        "publicPass": public_pass,
        "validTests": valid,
        "examples": tests.len(),
        "mutants": faults.len(),
        "surviving": surviving,
        "mutationScore": 1.-surviving.len()as f64/faults.len()as f64,
        "pass": public_pass&&failures.is_empty()&&valid,
        "generalization": transfer(task,&tests,valid)
    }))
}
