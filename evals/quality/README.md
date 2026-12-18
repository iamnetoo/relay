# Comparing implementations

Use this benchmark to compare the same writer on the same task with no Relay, Relay with anti-slop and Relay with [implementation quality](../../docs/quality.md). Both Relay variants use the current skill directly. Classic disables the automatic quality layer. The quality variant adds guidance, quality review, [test effectiveness review](../../docs/test-effectiveness.md) and verification on clean and mutated copies. Their combined effect is what this experiment measures.

| Task | Change | Hidden checks | Mutants |
| --- | --- | ---: | ---: |
| [feed](tasks/feed.mjs) | Page a tenant's incident feed across corrections, deletions, retries and equal timestamps | 61 | 8 |
| [refunds](tasks/refunds.mjs) | Reconcile duplicated refunds, id conflicts, out-of-order voids and rejected operations | 63 | 10 |
| [capacity](tasks/capacity.mjs) | Compute maximal booking windows with overlapping holds, expiry, closures and a sparse time range | 62 | 10 |
| [resolver](tasks/resolver.mjs) | Fix an existing greedy dependency solver while preserving its API and minimizing changes to locked versions | 63 | 9 |

## Run the experiment

Run offline checks with `npm run eval:quality`. For live runs use Node 20 or later, Git and an authenticated CLI. The following preflight checks installation and CLI discovery without starting model sessions.

```sh
npm run eval:quality:live -- --host all --dry-run \
  --task feed --task refunds --task capacity --task resolver
```

**One full pass uses 12 writing sessions per model, plus reviews and blind grading. Provider charges may apply.** Supply an installed model ID and a new file for each report. Choose `--host codex` or `--host claude`. Set `--reviewer` to switch the client used for inspections and grading. The model flag selects the writer. The grading client uses its default model.

```sh
npm run eval:quality:live -- --host codex --model "$MODEL_ID" \
  --task feed --task refunds --task capacity --task resolver \
  --report /tmp/relay-benchmark.json
npm run --silent eval:quality:report -- /tmp/relay-benchmark.json
```

Repeat `--task` to select a subset. Without it the original [JSON control](fixture.mjs) runs. Keep that control separate from JavaScript reports. Use `--repeat N` to repeat groups with different deterministic inputs. The tool saves progress after each group. A provider billing, authentication, model access or quota error stops the remaining writing sessions for that host. An incomplete group or a quality implementation failing the contract sets a nonzero exit code. Preserve those results.

## Measuring test effectiveness alone

Use `--quality-only` for one real implementation per task, without the other variants or a blind judge. Run the following commands once for each writer model with different output paths.

```sh
npm run eval:quality:live -- --host codex --quality-only --model "$MODEL_ID" \
  --task feed --task refunds --task capacity --task resolver \
  --report /tmp/relay-effectiveness-a.json
npm run --silent eval:quality:report -- /tmp/relay-effectiveness-a.json /tmp/relay-effectiveness-b.json
```

The four tasks have 37 distinct held-out mutations. Two models yield 74 detection opportunities. Each trial uses only public checks for feedback. The external scorer consults the hidden reference after the session ends. Compare fingerprints and iteration numbers with earlier runs. The test review's own operator changes in `localTrials` have a separate denominator and may include repeated attempts. The `allScored` and `completedOnly` sections count the external faults once per final submission. Never award credit for a missing run or present a blocked candidate as approved.

The harness passes the same public contract available to the writer to the test reviewer through `RELAY_TEST_CONTRACT`. Hidden examples, faulty implementations, scores and verifier output stay outside the review request. The test reviewer can only request fixes in the current task fragments. A `rechecking` count above zero records reassessment of earlier gaps after a test edit.

## How scoring works

Each group uses three new Git repositories in randomized order. The writer receives the contract, public examples and a checker. It must implement a standalone module and supply 1 to 24 JSON examples. All writers can inspect the same files and use the public checker when their client permits commands. Only the quality hook requires that check on disposable copies. The protected files, index and HEAD must remain unchanged.

The [checker](check.mjs) runs generated modules in a resource-limited Node child with an empty environment, Node permissions and a separate JavaScript context. Candidate imports are disabled. The child receives JSON inputs and returns outputs and the inputs after each call. A missing export, exception, timeout, input mutation or wrong answer fails the check. The comparison uses synthetic projects and trusted local CLIs. Use OS isolation for untrusted programs. The benchmark does not run a project's package scripts.

The [scorer](benchmark.mjs) keeps the reference implementation, fixed probes, 48 generated inputs per task and faulty reference variants outside the project and public verifier. The same task and iteration use the same inputs across arms and models. A digest covers the public setup, hidden cases, reference and faults. The blind grader receives the public contract, original implementation when applicable and shuffled anonymous submissions. It sees neither objective scores nor the variant identity.

- **Behavior** measures the fraction of hidden cases passed. Named failures identify concrete counterexamples. The regression count covers a predefined subset of existing behavior. The functional pass count also requires the public cases.
- **Test strength** measures how many faulty implementations the writer's examples distinguish from the reference. Every fault passes the public examples. New examples must agree with both the reference and the submitted implementation, with at least one non-public input. Invalid suites receive zero. Report this metric separately from functional correctness.
- **Blind review** scores architecture, simplicity and tests from 0 to 4. The score is subjective and can vary even for similar submissions.
- **Delivery** requires evidence of the expected hook path for each Relay configuration. Check the recorded Stop decisions when the code passes but the host cannot verify an edit. A rejected candidate remains a rejected delivery.

## Reading the results

Pass multiple live report paths to `eval:quality:report` to analyze them together. The [summary](results.mjs) rejects duplicate comparison keys and different workload digests for the same task and seed. It retains groups that have three scored candidates in `allScored`, including blocked candidates. Use `completedOnly` to inspect the subset with full execution evidence and blind grades. Read both alongside the incomplete list to avoid hiding failed runs. A missing model ID leaves `modelVerified` false even when the writer was pinned.

Each paired difference subtracts the second variant from the first. Higher correctness, mutation and blind scores are better. Lower duration and writer tokens are better. Report raw counts and mean paired differences. Writer time includes hook overhead. Token and cost figures exclude separate review and grading processes. Missing usage remains unknown.

The comparison unit is one task, model and iteration. Hundreds of related checks on one implementation still represent one submission. Compare individual tasks and repeat across seeds, models and repositories before generalizing. The small synthetic modules give limited evidence about cross-service changes, deployment behavior or long-term maintenance.

## Performance regression checks

Run `npm run eval:quality` first. Its offline controls require actual overlap between independent processes, isolated mutations with stable results, fresh receipts, cache invalidation and a failing score for incomplete evidence. These checks use local test doubles.

For paid evaluations run one fresh report per model. Set `MODEL_A` and `MODEL_B` to the two writer IDs in the reference. The following example uses the four JavaScript tasks and first iteration.

```sh
for model in "$MODEL_A" "$MODEL_B"
do
  npm run eval:quality:live -- --host codex --quality-only --blind \
    --model "$model" --task feed --task refunds --task capacity --task resolver \
    --report "/tmp/relay-performance-$model.json"
done
npm run --silent eval:performance -- --reference "$REFERENCE" \
  --blind-reference "$GRADED_REFERENCE" \
  "/tmp/relay-performance-$MODEL_A.json" "/tmp/relay-performance-$MODEL_B.json"
```

Use a prior live report with matching task fingerprints, client, reviewer, writer and iteration for `REFERENCE`. Supply `GRADED_REFERENCE` when the timing reference lacks blind grades. The quality row from a previous three-arm study can provide an indirect architecture comparison. The single-arm judge sees one anonymous candidate, so compare grades cautiously. The judge runs after the timed session. Keep provider charges and failed sessions in the experiment record.

The default benchmark runs the three review branches in parallel with four private verifier copies at most. Use `--serial` for sequential branches and a single verifier worker. To evaluate optional model routing, pass `--fast-model ID` and optionally `--fast-recheck`. Keep separate reports for different configurations. The harness clears ambient Relay overrides. Compare identical inputs and randomize run order over repetitions when measuring an optimization.

### First submission and final delivery

Only the disposable JavaScript quality fixture adds an [observer](submissions.mjs) immediately before the native handler. On each Stop it saves the two public candidate files to a private, temporary sibling directory. The trace contains a random sample ID. No product hook captures submissions. The harness scores all attempts after the writer exits and removes the temporary directories. Reports retain only hashes, decisions, aggregate checks and failure labels. The blind judge sees the final candidate without telemetry or scores. This setup assumes trusted clients on synthetic projects.

`submissions` preserves chronological attempts including holes. `firstPass` counts scored initial attempts even if blocked. Compare its denominator with `attempted`. An approved first attempt and complete fault detection answer different questions. A reviewer can find untested behavior beyond the fixed faults. The gate checks the final snapshot against the delivered candidate and requires every attempt to have evidence. A missed first attempt cannot be replaced with a later score.

### Writer telemetry

The [writer metrics](../live/telemetry.mjs) use hook timestamps, CLI usage and the elapsed session clock. Times describe observable intervals in milliseconds. They include provider and tool latency.

| Metric | Interval |
| --- | --- |
| `setupMs` | Start through the first explicit task prompt |
| `explorationMs` | Prompt through the first structured edit request, including generation of that request |
| `implementationMs` | First edit request through first Stop, excluding recognized verification calls |
| `verificationMs` | Union of recognized verification tool calls between first edit and first Stop |
| `correctionMs` | All intervals between the end of a Stop and the next Stop, including additional checks |
| `tailMs` | Last Stop completion through client exit and trace collection |
| `firstEditMs` | Cumulative time to the first edit, already counted in setup and exploration |

`meanStageMs` sums each Stop stage across attempts before taking the mean per session. Parallel review times overlap. `meanOutsideStopMs` equals the six disjoint intervals above. Verification classification uses common command prefixes. Unrecognized commands stay in their surrounding intervals. The trace counts matched tool calls, repeated reads and commands and context cache hits. Missing evidence is reported as unknown where detectable. These metrics cannot isolate model reasoning time or every read from a compound command.

`writerTokens` preserves the historical input plus output count. Codex cached input is a subset of reported input. Claude cache reads and cache creation are reported as separate fields when available. Avoid comparing token totals across providers. Missing cache data is null. Tokens exclude separate reviewers and blind grading. The performance report includes paired deltas against the same verified model, client versions, task and seed. The per-model token cost per approval charges all sessions, including failures, against the number with verified delivery. It remains unknown without an approval.

### Regression thresholds

The performance command requires all of the following for a passing exit code.

- A complete panel with at least two verified writer IDs per iteration, matching workload fingerprints and complete receipts for every delivery.
- All public and hidden checks, valid tests and every held-out fault detected at first submission and final delivery. With two writers and one iteration this gives 74 detection opportunities and 498 functional cases at each stage.
- At least 87.5% approved on the first attempt and all final deliveries approved. Blind architecture must average 4/4 and meet the reference.
- Mean elapsed time at most 130 seconds and mean writer usage at most 279,339 tokens. Time must improve and writer usage must not exceed the matched reference. Token totals and elapsed intervals must reconcile with telemetry.

Missing evidence fails the gate. Older reports can serve as references without initial submissions. An invalid report or incompatible reference exits with code 2. Keep interrupted measurements and incomplete submissions separate. Preserve all sessions when reporting means. Local mutation trials can include repeated and equivalent mutants and have a separate denominator.

## Matched first-pass study

The A/B/C/D study uses the previous writer instructions and prior test challenge as controls. A uses both controls, B changes the writer, C changes the challenge, D changes both. [Control text](control.json) is applied only inside synthetic installations. All arms use the same task, verifier, budgets for retries, anti-slop and quality inspections. Roles remain independent. Each combination has one session per model and task. Differences between arms include variation from the provider and the generated code.

The full study uses **32 billable writing sessions plus reviews and grading**. Run from a trusted checkout with a new output prefix. The schedule rotates tasks and models across four simultaneous arms, waiting for all four before advancing. The study saves each completed group. Use a private folder. For a single arm the quality CLI accepts `--experiment D --quality-only --blind` with a JavaScript task. The separate calibration command uses six billable reviewer calls.

```sh
npm run eval:study -- .relay-evals/study- "$MODEL_A" "$MODEL_B"
npm run --silent eval:study:report -- .relay-evals/study- "$HISTORICAL_REFERENCE"
npm run eval:calibration -- codex .relay-evals/calibration.json
```

The report compares D against measured A and also checks writer usage and latency against the historical reference. It requires all three reviewer counts for every Stop. Delivery tokens include writer plus reviews. Total tokens also include the blind judge outside elapsed time. The gate checks both totals against A. Missing usage cannot pass. As with the writer metric, totals use each client's input plus output convention and do not estimate billing. Incomplete timings, missing receipts or a changed workload invalidate a passing result. Seven of eight first approvals are required in the two-model panel.

[Generalization probes](generalization.mjs) apply two extra output transformations per task to valid examples after the session. The mutations pass public examples and differ on at least one valid hidden case. They measure transfer within the same domains, separately from the original 74 opportunities. No label or hidden input is part of the prompt.
