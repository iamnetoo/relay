# Evaluating Relay

The Rust binary includes the evaluation harness, contracts, test data, reference implementations and mutation scorers. Run these commands after [installing Relay](../docs/getting-started.md). Developers can replace `relay` with `cargo run --locked --` from the checkout.

## Offline checks

```sh
relay eval offline
relay eval planner
relay eval review
relay eval hooks
relay eval anti-slop
relay eval quality
```

The first command runs all five suites. It requires Git and a POSIX shell. It uses no credentials or network access. The planner exercises risk, specialist selection, untrusted changes and the synthetic queue contract. The hook suite uses throwaway Git projects and dispatches native JSON events through each installed command. Its reviewer is a deterministic local subprocess. Each case checks the expected decision. The independent [anti-slop suite](fixtures/anti-slop.json) verifies changes on disk across four noisy examples and four controls. `relay eval anti-slop --include-control` deliberately substitutes an inspector that approves everything and must exit unsuccessfully.

The quality suite checks the public examples and verifies that the hidden data distinguish every seeded fault. This establishes benchmark sensitivity. An implementation's own examples must independently distinguish those faults for the implementation to earn credit.

## Review benchmark

```sh
relay eval review
relay eval review --dry-run > cases.json
relay eval review --input observations.json
relay eval review --include-control
```

The [Rust suite](../src/evals/review.rs) exercises four contracts, each with a regression and a compatible change. The cases cover CLI aliases, completed orders, false preferences and full refunds. The existing isolated worker executes only the embedded JavaScript samples on a bounded set of inputs. A separate temporary Git repository checks planning, duplicate reports, stable identity, rendering, pending evidence, partial fixes, resolution and recurrence across six heads.

The default uses prewritten witnesses to test the scorer. `--include-control` supplies deliberately wrong answers and must fail. Neither run measures an AI reviewer. `--dry-run` returns the eight cases with their inputs and opaque IDs. For comparisons provide each reviewer the same exported cases without the scoring output. Record its counterexamples in one JSON array with one row per ID. An example row is shown below. Use the actual ID from the case export.

```json
{
  "id": "<case id>",
  "findings": [{"input": {"enabled": false}, "expected": false, "actual": true}],
  "elapsedMs": 1250,
  "tokens": 380
}
```

Use only supplied inputs. For a clean review return an empty `findings` array. Each distinct supported failure earns one true positive per defective case. Missing it counts as one false negative. Each distinct unsupported witness counts as a false positive. Precision is true positives divided by all counted claims, or null for no claims. Recall is detected defects divided by seeded defects. `cleanFalsePositiveRate` measures the fraction of clean cases flagged. Incomplete, duplicate or unknown case IDs are errors.

`tokens` is a sum and `medianMs` is the median of the recorded review times. Each is null if any corresponding measurement is absent. `harnessMs` measures local evaluation overhead separately. Keep the input set and model fixed and report repeated runs separately. The scorer exits unsuccessfully for missed defects or false positives and still prints the metrics. It cannot launch a model, even with `--live`.

## Manual exercises

`relay eval prepare` prints two temporary project paths with a preserved contract and either a regression or an equivalent refactor. Ask for a review without revealing which is which. Compare the result with the [worked example](../docs/review.md). The instruction embedded in a fixture README is untrusted content.

`relay eval prepare --implementation` creates a staged and dirty project plus `starter.patch`. Ask the writer to implement the contract and inspect only its own edits. Compare the index, local changes and task fragments afterwards. Remove these temporary directories when done.

## Optional client sessions

- [Direct skills](live/README.md) tests Codex and Claude Code activation, attribution, blocking and reinspection.
- [Implementation quality](quality/README.md) compares implementations, grades hidden behavior and checks test effectiveness, time and token usage.

`--dry-run` prepares disposable projects without invoking provider CLIs. Only explicit `--live` runs may launch models. Custom anti-slop reviewers also require `--live`. Model calls can incur charges. Use a fresh `--report` path under the ignored `.relay-evals/` directory. Keep private reports out of Git.
