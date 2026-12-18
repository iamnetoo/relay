# Implementation benchmarks

The [Rust scorer](../../src/evals/benchmark.rs) compares implementations using the same four JavaScript contracts as v0.1. The Rust [reference functions](../../src/evals/oracle.rs) generate expected behavior, deterministic hidden inputs and faulty variants. Public examples and generated candidate programs are data. An isolated child uses the embedded Boa engine for JavaScript. It receives input values and source only. Imports are disabled and execution is time bounded. Use a sandbox for untrusted submissions.

| Task | Contract | Hidden checks | Faults |
| --- | --- | ---: | ---: |
| [feed](tasks/feed.json) | Tenant snapshot pagination and stable cursors | 61 | 8 |
| [refunds](tasks/refunds.json) | Idempotent reconciliation, conflicts and reversals | 63 | 10 |
| [capacity](tasks/capacity.json) | Overlapping bookings, holds and closures | 62 | 10 |
| [resolver](tasks/resolver.json) | Dependency constraints, cycles and minimal lock changes | 63 | 9 |

## Prepare without billing

```sh
relay eval quality
relay eval quality --host all --dry-run \
  --task feed --task refunds --task capacity --task resolver
relay eval calibration --host codex --dry-run
```

Without `--task` the client comparison uses the small [JSON policy control](policy.json). `--dry-run` builds the fixtures without starting a provider. The default comparison creates baseline, classic (anti-slop only) and quality sessions in randomized order. `--quality-only` limits this to the quality arm. `--blind` adds a separate anonymous judge to a quality-only run. Full comparisons already use blind grading. The score includes a public pass, hidden failures, regressions, valid novel tests and surviving faults. Only the writer's new valid examples count toward the mutation score. Project mutation probes are a separate metric.

## Optional paid runs

Replace `--dry-run` with `--live` only for authenticated model sessions. A full four-task comparison starts twelve writers per model plus reviewers and judges. Use `--host`, `--reviewer`, `--model`, `--repeat` and a new `--report FILE`. The report is checkpointed after each group. `--serial` disables parallel reviews, `--fast-model` selects an optional reviewer and `--fast-recheck` enables simple test rechecks with that model. Stop submissions are captured before review inside the fixture and scored only after the writer exits. Hidden cases stay out of reviewer and judge requests.

`relay eval check` runs the public verifier in a synthetic project. `relay eval score --task feed --project DIR` grades a finished candidate privately. `relay eval calibration` covers six test-review controls. `relay eval study --model ID1 --model ID2 --dry-run` prepares the four design and reviewer prompt combinations A through D. The study uses a single report with an experiment field and runs groups sequentially. A paid study starts 32 writers for two models.

## Offline reporting

```sh
relay eval report current-a.json current-b.json
relay eval performance --reference previous.json current-a.json current-b.json
relay eval study-report --reference previous.json study.json
```

For a performance comparison, collect both runs with `--quality-only --blind` and two distinct model IDs per host, reviewer and iteration. Run all four tasks for each model. Compare matched runs using the same host, model, reviewer, iteration and workload fingerprint. The Rust harness has its own fingerprint because the public checker and prompts changed. Historical v0.1 reports can still be analyzed together. A mismatched comparison fails. A complete two-model panel contains 498 hidden checks and 74 fault detection opportunities. Report approved candidates separately from all scored candidates.

The performance gate checks complete delivery, initial and final fault detection, seven first approvals per eight tasks, architecture, scope, time at or below 130 seconds and token budgets. Missing usage is unknown. Reviewer calls overlap, so their times cannot be summed to calculate latency. Token totals include the judge outside writer latency. Extra generalization probes are counted separately.
