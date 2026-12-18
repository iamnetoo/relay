# Review performance

The [native hooks](hooks.md) and [controlled runtime](runtime.md) share the same scheduler. Use the installed skill directly in Codex and Claude Code. In other tools the runtime can invoke compatible adapters. The [portable instructions](../protocols/test-effectiveness.md) retain the checks when the host cannot schedule independent processes.

## What runs

1. Before editing, the writer plans a small matrix of contract rules, likely mistakes, distinguishing inputs and expected observations. Keep it in the task context. The native hooks send new rules and repository samples as they become relevant. Each independent reviewer receives its own self-contained request.
2. Relay identifies attributable fragments and verifies the clean candidate. An attribution gap prevents approval. The anti-slop inspector can still report on attributable fragments.
3. Independent processes check anti-slop and implementation quality while a third branch runs mutation trials followed by test effectiveness review. Each trial uses a private copy, a single operator inside a task fragment and the same trusted command. Probe numbers follow selection order regardless of completion order.
4. The parent drains concurrent work before cleanup. Each reviewer has a separate working directory, review ID and coverage check. Failures, invalid receipts, gaps and stale snapshots block delivery. Only the parent can authorize the final result. Native hooks combine feedback for the writer. The controlled runtime rechecks the candidate after applying any allowed anti-slop replacements.
5. Before approval the parent repeats any configured verifier and checks freshness. Successful verification and test effectiveness cannot be inherited from an earlier edit.

Parallel requests can consume more provider quota on a rejected attempt. The serial setting stops at the first unsuccessful review. For untrusted projects keep execution in a sandbox. Disposable copies alone do not isolate network access or external services.

## Writer behavior

The [compiled entry](architecture.md) supplies trust and the common implementation procedure together. For a local change, read related inputs together, identify the expected behavior and design distinguishing cases before the first edit. Audit real assertions against likely mistakes. Do this in the same writing pass. An independent test challenge still runs at Stop.

The writer receives optional repository samples and metadata with a heuristic budget. A local change starts at 800 serialized characters, module changes at 1,800, complex changes at 3,400 and critical changes at 5,400. Paths, goal and selected principles can increase the budget. The limits apply to optional examples, independently of mandatory instructions, principles, reviewer evidence and owned edits. Inspect further when evidence is missing.

A task-local memo holds structural facts and bounded committed examples. Every lookup checks the project, current Git tree, visible path inventory, target paths, goal, search terms and extraction policy. The hook still recomputes principles from the proposed edit, checks file safety and verifies live files and configured verifier inputs. The memo cannot supply an approval. A new task starts empty.

On native hosts repeated commands and likely reads are identified by fingerprints within the task and a matching inventory. Only a repeated read can prompt a single reminder. No tool is blocked or executed by this heuristic. It can miss equivalent commands or flag legitimate fresh reads. When only test effectiveness blocks an otherwise clean candidate, feedback names known owned test paths, current project verification status and unresolved examples. The writer must verify the feedback and rerun affected checks. A production edit triggers full review.

## Configuration

Set these environment variables before launching the client or the runtime. The defaults keep the selected writer unchanged. Settings apply to the current operator environment. Repository content never chooses a command or model.

| Variable | Default | Effect |
| --- | --- | --- |
| `RELAY_PARALLEL` | Automatic | Parallel for built-in CLI reviewers. Custom argument arrays run serially unless the operator selects `on`. Use `off` to force serial reviews. |
| `RELAY_MUTATION_WORKERS` | `1` | Choose an integer from 1 to 4. Increase only when the verifier supports concurrent private copies without shared ports, databases, files or caches. The synthetic JavaScript benchmark uses 4. |
| `RELAY_INCREMENTAL` | On | `off` forces full reviews of edited candidates. |
| `RELAY_CONTEXT_CACHE` | On | `off` rebuilds repository evidence on every lookup. |
| `RELAY_COMPACT_CONTEXT` | On | `off` disables deduplication of native writer guidance. No reviewer loses required changes or evidence. |
| `RELAY_REVIEW_MODEL` | CLI default | Primary model for built-in reviewers. |
| `RELAY_FAST_MODEL` | Unset | Operator-selected model for anti-slop. Validate it against the same evaluation suite first. |
| `RELAY_FAST_RECHECK` | Off | With a fast model and `on`, permit fast test rechecks for up to three outstanding cases after a verified test-only change, when all executed probes were rejected. |

The quality reviewer and initial test review always use the primary route. An absent model setting preserves the CLI default. An unavailable configured model blocks approval. Custom adapters own model selection. For a mixed-provider setup, use separate trusted reviewer commands with the appropriate model for each provider.

## Evidence reuse

An identical approved or rejected candidate can reuse its native task decision. After a clean anti-slop and quality review followed by a test gap, the parent can retain the production receipt IDs. It compares the implementation, task goal, public contract, context, policy digest, reviewer settings, verifier inputs and dependency hashes. Reuse stays inside one task. Edited tests must be attributable and recognizable. Missing evidence or an incompatible input causes a full review.

On a match, anti-slop and quality review receive the current test fragments and issue fresh receipts. The test reviewer still sees the entire relevant task delta. It must account for the prior unresolved examples and every current survivor. The verifier and mutation trials run again. If an incremental anti-slop check requests a test cleanup while both other checks pass, the original production receipts stay available. The next test edit must pass fresh inspection and answer the original test challenges again. Repeated context is suppressed only for a writer in the same native session. A new writer process receives full guidance.

## Measurement

Enable the [private native trace](hooks.md) or inspect runtime JSON. Timings are milliseconds. The hook records `total` and the controlled runtime also times the writer and corrections. Candidate timings include `syntax`, `verify`, `antiSlop`, `quality`, `mutations`, `effectiveness`, `reviews` and `finalVerify` where applicable. The `reviews` duration measures elapsed time across concurrent work. Summing branch durations double counts overlap. Trace metadata includes routing categories, worker setting, reviewed fragment counts and cache mode. New diagnostics omit prompt text, commands and reviewer prose.

Use the [performance evaluation](../evals/quality/README.md) to compare complete panels and check the latency and quality thresholds. A model change, a different client or higher concurrency needs its own measurement.

## First delivery

[Fault selection](../scripts/runtime/design.mjs) matches fixed families against bounded intent. The writer maps each relevant invariant to an independent observation and challenges actual assertions before the initial Stop. Prefer cases that isolate decisions. Keep cases that look similar if they expose different faults. This is an instruction within the same generation. The hook can verify review receipts but cannot prove that the writer reasoned through every branch.

The test design text and additional family hints share estimated budgets of 150, 300, 500 and 800 tokens for local, module, complex and critical tasks. The estimator reserves three characters per token for fixed English prose. This is separate from repository examples, mandatory trust rules, principles and reviewer evidence. Actual token use depends on the client. No tokenizer service is called.

Set `RELAY_MEASURE_TOKENS=on` for built-in Codex and Claude reviewers to request machine-readable usage. Stage counts appear under `reviewTokens` in Stop evidence or controlled rounds. External commands retain their own output contract. The evaluation client additionally records writer and judge usage.
