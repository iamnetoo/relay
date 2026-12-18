# Offline evaluations

Run from the source checkout with Rust 1.90 or newer. The evaluation code lives outside the plugin. With dependencies cached, these commands need no network, provider account or installed agent.

```sh
cargo test --locked
cargo test --locked --test plugins
cargo test --locked --test offline
```

## What the suites measure

- [Plugin tests](../tests/plugins.rs) check marketplace paths, versions, direct skills, router coverage, agent metadata, allowed package contents, instruction reachability, writer coverage and consistency of the Markdown badge examples.
- [Review cases](src/review.rs) pair four seeded regressions with four compatible changes. The oracle compares fixed JavaScript functions in a test-only Boa context. Positive and noisy controls exercise detection, misses and false positives. No candidate code is loaded from a recorded review.
- The [queue fixture](fixtures/scheduler.json) checks the [contract](fixtures/contract.md) for final, active and stale jobs. The [starter patch](fixtures/starter.patch) is available for manual exercises with pre-existing work.
- [Anti-slop examples](fixtures/anti-slop.json) include four before/after pairs and four cases to keep. Tests compare the outputs of the paired examples on sample inputs and check the control layout. They do not measure an assistant's ability to choose a cleanup.
- [Quality tasks](quality/README.md) check historical case digests, public examples and the distinguishability of seeded faults.

These tests never start an agent. They cannot establish compliance with instructions, independence of reviewers, first-pass acceptance, model quality, latency or token savings. The earlier hook and live-session drivers depended on the former runtime and are absent from this version.

## Score an existing review

Print the eight anonymized cases from the named test.

```sh
cargo test --locked --test offline review::review_cases -- --exact --nocapture
```

The JSON line contains the contract, base, head and candidate inputs. Collect one object per case in a JSON array. Each finding gives an input from the case and its expected and actual result. Use an empty findings array for a clean pass. The following example shows the shape of one row.

```json
[
  {
    "id": "replace-with-case-id",
    "findings": [
      { "input": { "enabled": false }, "expected": false, "actual": true }
    ],
    "elapsedMs": 1200,
    "tokens": 350
  }
]
```

Use a complete file of at most 1 MiB. Timing and tokens are optional. The test accepts observations as data and prints the score. Missing or duplicate IDs, missed defects and unjustified findings fail the test. Aggregate timing and token fields require all eight measurements.

```sh
RELAY_REVIEW_INPUT=observations.json cargo test --locked --test offline review::review_cases -- --exact --nocapture
```

For a fair comparison use the same blinded cases and scoring rules for both sets of observations. Keep independent records of client, model, permissions, prompt and budget. The seeded controls are calibration data only.
