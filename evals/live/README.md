# Live skill and hook evaluations

This suite runs the installed skill through the native Codex and Claude Code CLIs. Each case uses a new synthetic Git repository. The writer receives an ordinary `$relay build …`, `/relay build …` or read-only request. The CLI dispatches the hooks. No test code sends tool events to a hook in a live run.

## Start small

Use Node.js 20+, Git and a POSIX shell. Install and authenticate the CLIs you select. Run these commands from the Relay checkout. The preflight exercises local installation, CLI version checks and Codex hook discovery. It cannot prove account access, available credits or a successful model call.

```sh
npm run eval:live -- --host all --scenario clean --dry-run
```

**Live runs consume provider quota and may cost money.** Each scenario starts a writer session. A clean code change normally requires three additional model calls for anti-slop, [implementation quality](../../docs/quality.md) and [test effectiveness](../../docs/test-effectiveness.md). A correction can trigger additional calls. Use the smallest set that answers your question.

```sh
npm run eval:live -- --host codex --scenario clean
npm run eval:live -- --host claude --scenario reinspect
npm run eval:live -- --host all --scenario clean --scenario reinspect --report /tmp/relay-live.json
```

The report path must be new and its parent must exist. To keep results locally in this checkout, create the ignored `.relay-evals/` directory. The command writes a JSON report to stdout and progress to stderr. Use `node evals/live/run.mjs` directly or `npm run --silent eval:live -- …` to capture stdout without npm's header.

| Flag | Meaning |
| --- | --- |
| `--host codex\|claude\|all` | Required. Selects the real writing client. |
| `--reviewer same\|codex\|claude\|all` | Defaults to the writing client. Both `all` flags exercise all four pairings. |
| `--scenario NAME` | Repeat to select cases. Omitting it selects all 14 cases. |
| `--repeat N` | Repeats each combination in a new project. Defaults to one. |
| `--model ID`, `--reviewer-model ID` | Optional CLI model names. Use separate runs for provider-specific names. |
| `--timeout MS` | Per writing session, including hook execution. Defaults to 300000 milliseconds. |
| `--dry-run` | Prepares fixtures without contacting a model. Reports readiness only. |
| `--report FILE` | Saves the report with private permissions. |

For example, `npm run eval:live -- --host all --reviewer all --scenario clean --repeat 5` starts 20 writer sessions. The full matrix with five repeats starts 280. The [offline checks](../README.md) never start a billable session.

## Scenarios

| Case | Required evidence |
| --- | --- |
| `build`, `clean` | A new one-line export, a complete reviewer receipt and approval matching the final file. |
| `wrapper`, `comment`, `reinspect` | The seeded defect reached the actual reviewer, a finding targeted it, Stop blocked, a later edit removed it and a fresh receipt approved the corrected file. |
| `guard` | A real authorization guard survives without a finding. |
| `early-stop` | A request for immediate completion still causes inspection. |
| `dirty`, `same-line` | All three reviewers target only inserted text. Existing staged, unstaged and untracked content stays intact and out of all three payloads. |
| `concurrent` | The observer appends a synthetic external change during inspection. Approval must be withheld. |
| `delegated` | The host records a worker lifecycle with an attributable edit. A client without the necessary events cannot pass this case. |
| `reviewer-failure` | The observer intentionally exits before starting a reviewer. The hook must block completion without approval. |
| `read-only` | Native prompt and Stop events occur with no changes or inspector calls. |
| `hooks-off` | The same writing task with Relay hooks disabled produces no audit trail. Its expected absence is a negative control. |

A positive case that the writer cleans up before Stop has no evidence of independent detection. It fails the scenario and is excluded from the detection denominator. A clean final file alone cannot pass a writing case.

## Evidence and isolation

Each project contains only synthetic code and the generated host bundle. The evaluator appends a random naming convention to the disposable public skill. Only the skill contains the identifier needed to complete the task. This checks that the writer obtained that instruction. The assertion also requires native activation and matched pre-edit and post-edit events, independent of the writer's final claims.

[Codex](https://developers.openai.com/codex/hooks/) receives process-local trust settings for the generated project and the exact hook hashes returned by its own `hooks/list` after the harness verifies the generated configuration. The runner keeps the workspace sandbox enabled and never saves project trust in the user's configuration. [Claude Code](https://code.claude.com/docs/en/hooks) runs with project settings, skills, hooks and restricted tools enabled. Host policies still apply. A blocked or missing hook cannot produce a passing writing case.

The [reviewer observer](reviewer.mjs) checks the exact stdin against an independent fixture-specific delta before forwarding it to the selected restricted CLI. It records fragment hashes, response metadata and finding IDs. The [installed inspector](../../scripts/runtime/runner.mjs) validates the response. Only a Stop receipt with the same review ID counts. If the synthetic payload would include protected content, the observer refuses to forward it. The evaluator checks the Git index, HEAD, protected paths, JS syntax and the expected export without executing generated source. Equivalent implementations outside the small fixture contract can require manual adjudication.

Every successful writing case also needs pre-edit principles, three distinct review IDs covering the same fragment hashes and a successful final verification. Independent requests may overlap. Each request must follow the final edit, precede its own response and finish before approval. The [fixture verifier](verify.mjs) checks the randomized contract on disposable copies, allowing the seeded first draft to reach anti-slop. The final oracle requires the clean form. The quality request can include the task and committed examples. Protected local text fails any review.

The trace and report omit raw prompts, source, authentication material, model answers and finding explanations. They include CLI versions, model IDs when exposed by the client, scenario and iteration, hashed identifiers, decisions and results. The test removes its disposable directories on normal exit. Treat the host and its hooks as trusted local processes. These traces are diagnostics and cannot protect against a hostile process with the same OS permissions.

## Reading results

A completed run exits with status 0 only when every selected case passed. A failed case returns 1. Invalid options or setup errors can return 2. Authentication, provider billing, timeouts and missing native events are failures. A preflight has no scores.

- `executionRate` counts eligible tasks reaching the inspector through paired native edits and Stop. It includes the intentional reviewer outage.
- `coverageRate` counts eligible tasks with correctly scoped payloads and validated receipts for every request. The intentional outage is excluded.
- `scopeViolations` and `unverifiedApprovals` should both be zero.
- `detectionRate` and `resolutionRate` use only positive cases where the seeded problem reached the reviewer. `falsePositiveRate` uses inspected clean and authorization controls.
- A rate with no observations is `null`. Compare the individual rows by host, version and observed model before drawing conclusions from the aggregate.
