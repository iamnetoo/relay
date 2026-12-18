# Validation inside an engineering task

The [portable planner](../validation/README.md) is part of the writing procedure. It selects checks for the current risk, then uses existing inspections and trusted local tools. Relay does not ship a theorem prover or claim end-to-end formal verification.

## Preview

```sh
node scripts/relay.mjs validation --project ../my-project \
  --task "Transfer money between accounts" --file src/ledger.ts
```

In an installed project use `node .relay/core/scripts/relay.mjs validation` with the same arguments. Repeat `--file` for more targets. The preview uses task text, paths, repository metadata and operator settings. It runs no adapter, reads no working diff for attribution and makes no model call. A path in the preview grants no ownership. The output contains a proposed workflow, strategy, risks, candidate invariants, principles, phases and estimated adapter cost.

For instance, the transfer suggests conservation, non-negative balances, atomicity and idempotency. Confirm fees, overdraft rules and retry semantics against the actual contract before using these as oracles. A local layout change normally gets minimal checks. CRUD starts at standard, a parser or equivalent rewrite at advanced, and a distributed state machine at critical. The [strategy table](../validation/README.md) describes the selection. The rules are heuristics using English and Portuguese signals, complexity, file count, languages and tooling hints. A missed signal can omit an optional check. Make non-negotiable checks required.

## Execution

- **Before editing**, [native hooks](hooks.md) and quality-enabled [controlled runs](runtime.md) give the writer a short plan. Intent, invariants and design by contract guide the work. They are engineering questions, without an automatic proof claim.
- **During implementation**, refine the plan when an edit reveals new risks. Write distinguishing tests and run focused checks. The native pre-tool hint uses proposed edits. Only verified task fragments can reach the inspection gate.
- **At each candidate**, the runtime recomputes the plan from surviving edits. It runs eligible syntax and configured project checks, then selected adapters before independent reviews. Each adapter gets a fresh run ID. Adapter results are checked again on a changed candidate. Unchanged production reviews can still be reused under the [existing rules](performance.md). Advanced and critical plans ask the quality reviewer to challenge candidate invariants without another model call.
- **At delivery**, check the actual inspection, verification and [mutation results](test-effectiveness.md) separately from the plan. Native Stop reports strategy and adapter statuses. The private trace and controlled rounds include `validation`, an evidence fingerprint for each completed adapter and case counts for testing. Planned phases describe intent. Only the recorded executions count as evidence. Report missing tools and any unresolved risk.

Direct Codex and Claude Code invocations use the installed hooks. Existing hook modes and quality switches still apply. Cursor and generic hosts follow the portable procedure, or can use the controlled runtime for enforcement. Read-only requests, ambiguous ownership and reverted edits never authorize an adapter. Configured adapters remain independent of the quality reviewer switch.

## Trusted adapter configuration

Set `RELAY_VALIDATORS` in the operator's launch environment. Values are JSON argument arrays inside a map of technique IDs. For example, for a trusted local transfer harness adapted to the project, use a setting like the following.

```json
{
  "property-based-testing": {
    "argv": ["node", "/trusted/transfer-properties.mjs", "transfer.mjs"],
    "workspace": true,
    "languages": ["JavaScript"],
    "costMs": 1500
  }
}
```

The [executable example](../evals/fixtures/transfer-properties.mjs) targets the synthetic module in the evals. It checks 528 positive transfers against their expected balances. It assumes a specific export and contract. Use a harness maintained outside the candidate for your own project.

- Accepted keys are `design-by-contract`, `static-analysis`, `property-based-testing`, `differential-testing`, `metamorphic-testing`, `fuzz-testing`, `symbolic-execution`, `abstract-interpretation`, `model-checking`, `smt-solving` and `formal-verification`. Built-in inspection, syntax checks and JavaScript mutation probes keep their existing controls. No command is inferred from a repository script.
- Use `required: true` to force the technique on **every** code candidate, including a minimal change. A required entry without `argv` explicitly blocks for missing tooling. Otherwise a configured command runs when selected. Formal verification requires an explicit task request or a required entry.
- Optional `languages` and `frameworks` are lists of labels from the preview. Each supplied list must overlap the detected labels. Detection uses file extensions and tooling names. The adapter must still establish that its harness applies to the supplied changes.
- `costMs` defaults to 2000. Required tools get priority. `RELAY_VALIDATION_BUDGET_MS` defaults to 30000 and accepts 1 through 30000. The budget covers the adapter batch, subject to the runtime timeout. The scheduler uses at most two simultaneous adapters when parallel reviews are enabled. Each process must finish within the remaining time.
- The default working directory is empty. Only explicitly trusted `workspace: true` adapters receive a disposable candidate copy, like the verifier. This can include pre-existing local content in the execution scope. Use it only when dependencies or integration tests require it. The adapter may inspect only supplied targets for findings. Changing the copy invalidates the check. Copies and direct argv execution provide no OS sandbox. Use a restricted environment and trusted tool paths. Do not supply secrets or trust code under review.

## Receipt contract

Relay sends JSON on stdin with `runId`, `technique`, candidate `invariants` and `changes`. Each change carries `id`, `path`, `kind`, `start`, `text` and `removed`. The text may be part of a token. Deleted code, project context and the raw task prompt are excluded. Exit zero and write one JSON receipt to stdout.

```json
{
  "runId": "echo-the-request-id",
  "technique": "property-based-testing",
  "reviewed": ["1"],
  "status": "passed",
  "evidence": {
    "scope": "Affordable positive transfers from 1 through 32",
    "result": "Conservation and both individual balances checked",
    "cases": 528
  }
}
```

Echo the exact technique and each change ID once. A passed or failed check requires a nonempty scope and result. Testing requires a positive integer case count. Methods under [formal](../validation/formal/) require a named `property`. Keep raw proof artifacts and reproducible counterexamples in the operator's evidence store. The runtime validates receipt structure, identity and coverage and trusts the adapter's interpretation. It cannot independently certify a proof or a solver encoding.

Return `unknown` for inconclusive work. Unknown, unavailable, incompatible or over-budget optional checks are disclosed and confer no approval for that technique. Required checks must pass. A reported failure, malformed receipt, changed snapshot, execution error or timeout blocks delivery even for optional commands. Hook enforcement depends on host support and mode.
