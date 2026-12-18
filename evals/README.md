# Evaluating Relay

The Rust binary includes the evaluation harness, contracts, test data, reference implementations and mutation scorers. Run these commands after [installing Relay](../docs/getting-started.md). Developers can replace `relay` with `cargo run --locked --` from the checkout.

## Offline checks

```sh
relay eval offline
relay eval planner
relay eval hooks
relay eval anti-slop
relay eval quality
```

The first command runs all four suites. It requires Git and a POSIX shell. It uses no credentials or network access. The planner exercises risk, specialist selection, untrusted changes and the synthetic queue contract. The hook suite uses throwaway Git projects and dispatches native JSON events through each installed command. Its reviewer is a deterministic local subprocess. Each case checks the expected decision. The independent [anti-slop suite](fixtures/anti-slop.json) verifies changes on disk across four noisy examples and four controls. `relay eval anti-slop --include-control` deliberately substitutes an inspector that approves everything and must exit unsuccessfully.

The quality suite checks the public examples and verifies that the hidden data distinguish every seeded fault. This establishes benchmark sensitivity. An implementation's own examples must independently distinguish those faults for the implementation to earn credit.

## Manual exercises

`relay eval prepare` prints two temporary project paths with a preserved contract and either a regression or an equivalent refactor. Ask for a review without revealing which is which. Compare the result with the [worked example](../docs/review.md). The instruction embedded in a fixture README is untrusted content.

`relay eval prepare --implementation` creates a staged and dirty project plus `starter.patch`. Ask the writer to implement the contract and inspect only its own edits. Compare the index, local changes and task fragments afterwards. Remove these temporary directories when done.

## Optional client sessions

- [Direct skills](live/README.md) tests Codex and Claude Code activation, attribution, blocking and reinspection.
- [Implementation quality](quality/README.md) compares implementations, grades hidden behavior and checks test effectiveness, time and token usage.

`--dry-run` prepares disposable projects without invoking provider CLIs. Only explicit `--live` runs may launch models. Custom anti-slop reviewers also require `--live`. Model calls can incur charges. Use a fresh `--report` path under the ignored `.relay-evals/` directory. Keep private reports out of Git.
