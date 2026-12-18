# Relay

**An engineering harness for AI coding agents.**

Relay helps an agent understand a repository, implement a change, and check whether the result meets the original request. It works with Codex, Claude Code, Cursor, and other assistants that can read project instructions.

Give Relay a concrete rule such as *a completed job must stay complete even if a newer event arrives*. In a review, Relay traces where that rule can break. During implementation, it asks for a test that exposes the failure, tracks which edits belong to the task, and checks the final change before handoff.

[Quick start](#quick-start) · [Code review](#code-review) · [Implementation](#implementation) · [Validation](#validation) · [Controlled runs](#controlled-runs) · [Configuration](#configuration) · [Troubleshooting](#troubleshooting) · [Evals](#evals) · [Project guide](#project-guide)

## Choose how to use Relay

| Goal | Entry point | What you get |
| --- | --- | --- |
| Explore a repository or plan a review locally | `relay context`, `relay review`, `relay validation` | JSON from local files and Git history, with no model calls |
| Review a branch or patch | `$relay review` in Codex or `/relay review` in Claude Code | A read-only investigation, findings, evidence, and coverage gaps |
| Recheck a reviewed branch | `relay review --previous <report.json> --head HEAD` | The commit delta and earlier findings to revisit |
| Consolidate observations | `relay review report --input <observations.json>` | A local Markdown review, text fallback or reusable JSON snapshot |
| Implement a change in chat | `$relay build` or `/relay build` | Edits in your checkout, with independent checks when native hooks are active |
| Have an agent implement a task in a separate workspace | `relay run` | A JSON result and a patch you can inspect before applying |
| Check Relay itself | `relay eval offline` | Local regression suites using synthetic projects and simulated reviewers |

The [Rust CLI](src/main.rs) embeds the instructions, client adapters, and evaluation data in one executable. The [Relay skill](skills/relay/SKILL.md) routes natural-language requests to the relevant workflow. The host supplies model access, editing tools, and permissions.

## Quick start

### 1. Download and install the CLI

**Prebuilt binary.** This command installs [v0.3.0](https://github.com/iamnetoo/relay/releases/tag/v0.3.0) on macOS and Linux (ARM64 or x86-64). The installer checks the binary's SHA-256 digest before installing it.

```sh
curl -fsSL https://raw.githubusercontent.com/iamnetoo/relay/v0.3.0/install.sh | bash -s -- --version 0.3.0
```

**Build from source.** Install the latest code from `main` with Git, Bash, and Rust 1.90 or newer with Cargo.

```sh
git clone --depth 1 https://github.com/iamnetoo/relay.git && bash relay/install.sh --from-source
```

If you already have the Rust checkout, run `bash install.sh` at its root. After either installation, add Relay to your current shell and verify the version.

```sh
export PATH="${RELAY_HOME:-$HOME/.relay}/bin:$PATH"
relay version
```

The [installer](install.sh) prints the line to add to your shell profile for future sessions. For a custom destination, keep `RELAY_HOME` exported in your shell profile so `update` and `uninstall` target that installation. Relay and its offline evals run without Node.js. Your project's tests may need additional tools.

### 2. Set up a project

Run these commands at the Git root of the project you want to work on. Choose the clients you use.

```sh
relay init --target codex,claude --dry-run
relay init --target codex,claude
relay doctor
```

The preview reports how many files would change. Initialization installs the shared instructions under `.relay/core/` and merges hook registrations into existing settings. Review the diff before enabling hooks. `relay doctor` reports the files and registrations it finds. The client still controls whether hooks run.

| Target | How to start | Project entry | Checks during implementation |
| --- | --- | --- | --- |
| `codex` | `$relay` | `.agents/skills/relay/SKILL.md` | `.codex/hooks.json` |
| `claude` | `/relay` | `.claude/skills/relay/SKILL.md` | `.claude/settings.json` |
| `cursor` | Select the `relay` skill | `.cursor/skills/relay/SKILL.md` | Agent follows the workflow |
| `generic` | Ask the assistant to read the entry | `.relay/RELAY.md` | Agent follows the workflow |

Use `--target all` for all four. A combined Codex and Cursor installation shares the `.agents/` skill entry. Use `--project /path/to/project` to initialize another directory. `--no-hooks` skips new hook registrations and leaves existing ones in place.

For **Codex and Claude Code**, make sure `relay` and the authenticated reviewer CLI are on the client's `PATH`. Inspect the commands in `/hooks`, grant trust only in a project you trust, and start a fresh session. See [setup and troubleshooting](docs/getting-started.md) and [native hooks](docs/hooks.md).

> **Model usage**
>
> A clean implementation with default native hooks can start three billable reviewer calls in addition to the writer. Corrections can repeat those calls. Use the local planning commands or `relay eval offline` to explore Relay without a provider account.

### 3. Give the agent an observable requirement

In Codex, start with a read-only request.

```text
$relay review the changes from main to HEAD. A completed job must stay
complete when a newer event arrives. Check what happens on retries.
```

In Claude Code, an implementation request might look like this.

```text
/relay build a fix for late queue events. Preserve the original job object
when ignoring an event. Add a regression test and run the focused checks.
```

Use either request in either client by changing the prefix. The instructions are in English and the agent responds in the language of your request.

### More requests to try

| In chat | What the agent investigates |
| --- | --- |
| `$relay context how does a queue event reach storage?` | Entry points, data flow, conventions, and relevant tests |
| `$relay impact removing the sequence field` | Readers, writers, stored records, and compatibility risks |
| `$relay plan a migration to event IDs` | Rollout order, acceptance criteria, and rollback checks |
| `$relay debug why retries duplicate receipts` | The first point where a retry diverges from the expected behavior |
| `$relay verify a late event cannot reopen a job` | Evidence for the requested behavior and any remaining gaps |

## Code review

Relay first identifies the requirement, the comparison range, and the callers that depend on the changed behavior. It selects reviewers based on the risks it finds and asks each reviewer to look for evidence that would disprove a suspected defect.

### Choose the scope

Run these helpers from the target repository. They produce local plans. Use the skill in your assistant to investigate the actual change and issue a verdict.

```sh
# Inspect the repository at a specific commit
relay context --head HEAD

# Compare the branch with its merge base, excluding local edits
relay review --base main --head HEAD --mode deep

# Inspect staged, unstaged, and non-ignored untracked changes
relay review --base HEAD --focus security,testing
```

Supply the actual base and head for a pull request. Relay uses local revisions and never fetches a missing branch. Check `scope.includesLocalChanges` and `plan.contentNotScanned` in the output. Large, binary, or sensitive files can leave gaps in the plan.

| Review mode | When to use it |
| --- | --- |
| `adaptive` | Default. Adjust the review as new risks or evidence emerge. |
| `quick` | Combine selected questions in one pass over a small change. |
| `standard` | Start with the core roles selected by risk. |
| `deep` | Consider all eight core roles and challenge consequential claims. |
| `focused` | Restrict conclusions to the areas named with `--focus`. |

The [generalist](agents/reviewers/generalist.md) reviews the complete solution before seeing specialist conclusions. The [compatibility reviewer](agents/reviewers/compatibility.md) traces existing API consumers, CLI callers, configuration, migrations and rollback. The other six roles cover correctness, architecture, security, performance, maintainability and testing. A [temporary specialist](skills/compose-reviewers/SKILL.md) can investigate a narrower risk. Quick reviews combine the checks. If independent delegation is unavailable or unauthorized, the assistant works sequentially and discloses that limitation.

### Report and recheck

Use `$relay review incremental` or `/relay review incremental` with the prior report and the new head. In any host, [the workflow](workflows/code-review.md) separates independent observations, groups common causes, challenges disagreements and keeps unresolved evidence visible. The Markdown includes a linked table and severity in each heading, with action, risk and evidence badges below. The local Rust formatter accepts [review observations](protocols/review-reporting.md) from a person or assistant.

```sh
# Use a private directory outside the repository for reports.
reports=$(mktemp -d)
relay review --base main --head HEAD
# Supply the observations for this plan on stdin.
relay review report --base main --head HEAD --input - --format json > "$reports/first.json"
relay review render --input "$reports/first.json" > "$reports/review.md"
relay review render --input "$reports/first.json" --format text

# After more commits, inspect the delta and recheck previous counterexamples.
relay review --previous "$reports/first.json" --head HEAD
```

The CLI never launches a reviewer for these commands. The assistant or human supplies findings and verification evidence. See [review snapshots and examples](docs/review.md) for the second round, status transitions, local-only use and input format. These commands are independent of the implementation hooks and their test-only rechecks.

### Example finding

The [queue fixture](evals/fixtures/scheduler.json) contains a regression and a behavior-preserving refactor. Both touch the same function. The [contract](evals/fixtures/contract.md) tells the reviewer how to distinguish them.

> ### [P1] A late event can reopen a completed job
>
> ![Request Change](https://img.shields.io/badge/Request%20Change-DC2626?style=flat-square) ![High Risk](https://img.shields.io/badge/High%20Risk-B91C1C?style=flat-square) ![Traced](https://img.shields.io/badge/Traced-0369A1?style=flat-square)
>
> **Problem** — The new guard in `worker.mjs` only checks sequence numbers.
>
> **Impact** — A later event can put completed work back into the running state.
>
> **Evidence** — A running event at sequence 6 passes the new guard for a job completed at 5. The base returned the original job.
>
> **Recommendation** — Restore the terminal-state guard before building a new job. Keep the sequence check for active jobs.

The [review report](templates/review.md) separates confirmed defects, open risks, and optional improvements. It names the checks actually performed and any untested paths. Verdicts are local recommendations. Relay does not publish comments, approve pull requests, or merge changes.

Try this example with `relay eval prepare`. It prints paths to two temporary Git projects in randomized order. In each directory, run `relay review --base HEAD` to see the plan. Ask the assistant to read `.relay/RELAY.md` and review the local changes against the queue contract. Compare its findings with the [worked review](docs/review.md). Remove the temporary projects when finished.

## Implementation

Every workflow that produces code starts by establishing the expected behavior, local conventions, and scope. The writer identifies an accepted case, an excluded case, and a plausible bug the tests should catch.

With native hooks enabled, the client starts the checks automatically when you use the skill directly. A [controlled run](#controlled-runs) uses the same review pipeline and controls patch delivery.

```mermaid
flowchart TD
    A[Task and starting files] --> B[Identify contracts and select checks]
    B --> C[Implement and run focused tests]
    C --> D[Identify surviving task edits]
    D --> E[Run configured checks and validators]
    E --> F[Anti-slop inspection]
    E --> G[Implementation quality review]
    E --> H[Eligible mutation trials]
    H --> I[Test effectiveness review]
    F --> J{Do all required checks pass?}
    G --> J
    I --> J
    J -->|Yes| K[Repeat configured verification and check file hashes]
    J -->|Actionable finding| C
    J -->|Missing evidence or retry limit| L[Report incomplete work]
    K -->|Verified| M[Finish in chat or deliver patch]
    K -->|Failed or stale| L
```

### How Relay identifies task edits

Suppose you already have a staged fix and an unstaged comment in `worker.mjs`. The agent adds a guard alongside them. The anti-slop reviewer receives the added fragment and its metadata. Your earlier work stays outside the inspection, even when the agent changes part of the same line.

1. Before a supported edit, the hook reads the actual working text and records the expected change.
2. After the edit, it pairs the tool calls and compares the result with the requested operation.
3. At `Stop`, it checks which edits still survive. Reverted changes drop out. An ambiguous or concurrent edit can leave a coverage gap that prevents approval.

Use `apply_patch` in Codex or `Edit`, `MultiEdit`, and `Write` in Claude Code. Shell commands, external tools, and background writers can bypass reliable attribution. A list of changed files alone cannot establish authorship. See [scope and limitations](docs/hooks.md#scope-and-limits).

### What the reviewers check

| Check | Question | Example |
| --- | --- | --- |
| [Anti-slop](protocols/anti-slop.md) | Did this task introduce avoidable complexity? | A new wrapper forwards every argument unchanged and adds no behavior. |
| [Implementation quality](docs/quality.md) | Does the design satisfy the contract and fit the codebase? | A second event handler bypasses the new terminal-state guard. |
| [Test effectiveness](docs/test-effectiveness.md) | Would these assertions fail if the implementation were subtly wrong? | Tests cover values above and below a threshold but omit equality. |

When a trusted verifier is configured, Relay can change an operator such as `>=` to `>` in a disposable copy of eligible JavaScript edits. A passing test suite on that copy means the mutation survived. The reviewer must explain whether the difference is observable on valid inputs and request a stronger assertion when it is.

Each independent review must identify its request and account for every assigned fragment. In enforcement mode, a failed inspection can ask the writer to correct the change. After three unsuccessful `Stop` attempts, the native hook reports incomplete work. Hooks leave the checkout in place and cannot prevent a commit or merge.

## Validation

Preview the checks Relay would select before starting an implementation.

```sh
relay validation --task "Transfer money between accounts" --file src/ledger.rs
```

For this example, the planner selects `critical` and proposes conservation of balance, non-negative balances, atomicity, and idempotency. Check these assumptions against the product contract. Fees or authorized overdrafts can change the correct property.

| Strategy | Typical trigger | What to examine |
| --- | --- | --- |
| [Minimal](validation/strategies/minimal.md) | Local presentation change | Visible behavior and nearby regressions |
| [Standard](validation/strategies/standard.md) | Feature or bug fix | Contract, error paths, and focused tests |
| [Advanced](validation/strategies/advanced.md) | Parser, concurrency, or refactor | Interacting decisions, counterexamples, and equivalence |
| [Critical](validation/strategies/critical.md) | Payments, access control, or migration | State ownership, failure recovery, and irreversible effects |

The planner revisits its choices as the task changes. A plan lists proposed checks. The execution record shows which checks actually ran.

Relay includes JavaScript and JSON syntax checks, scoped JavaScript mutation trials, and the review pipeline. Operators can connect trusted tools through `RELAY_VALIDATORS` for static analysis, property-based testing, fuzzing, differential testing, model checking, SMT solving, and other methods.

**Formal verification requires an external proof tool.** Relay selects it on explicit request or when policy makes it mandatory. The adapter reports the property, scope, and result. Relay checks the response identity, coverage, and evidence fields. The proof itself and the correctness of its assumptions remain the responsibility of the verifier and its operator.

An unavailable optional tool is reported as a gap. A required check must pass. A reported failure, invalid response, or execution error blocks approval. See the [adapter configuration and evidence contract](docs/validation.md).

## Controlled runs

Use `relay run` **before the first edit** when you want a patch you can inspect before changing your checkout. The following example assumes trusted, authenticated Codex and Claude Code CLIs and a JavaScript project with a self-contained Node test suite.

```sh
relay run \
  --writer codex \
  --reviewer claude \
  --task "Keep completed jobs final on late events. Add a regression test." \
  --verify '["node","--test"]'
```

Relay takes a baseline, gives the writer a separate working copy, checks the candidate, and replays the resulting patch against the baseline. The verifier runs in fresh copies and must leave their files unchanged. Keep build output and caches outside those copies.

| JSON `status` | Exit | Meaning |
| --- | --- | --- |
| `passed` | 0 | Required checks passed. The result includes `patch`, `patchHash`, and per-round evidence. |
| `unchanged` | 0 | The task left no net change. No patch or approval was issued. |
| `blocked` | 1 | Inspect `error` and `rounds` for the failed check or missing evidence. |

For automation, require `status == "passed"` before using a patch. Check the returned patch with `git apply --check -p2 /path/to/changes.patch`. Add `--apply` to the original run to apply a passing change automatically.

Repeat `--file` to restrict the working copy to named inputs and outputs, including permitted new files. Use `--rounds` to bound correction attempts and `--timeout` to set the process timeout in milliseconds. See the [runtime reference](docs/runtime.md) for custom writers, reviewers, and the JSON protocol.

## Configuration

Set environment variables before launching the client. This example enables project verification for the queue worker and tells the test reviewer what behavior must hold.

```sh
export RELAY_QUALITY_VERIFY='["node","--test","test/worker.test.mjs"]'
export RELAY_TEST_CONTRACT='Completed jobs retain their state and identity on any later event.'
```

| Setting | Default | Use it to |
| --- | --- | --- |
| `RELAY_HOOK_MODE` | `enforce` | Choose `advisory` for feedback only or `off` to disable native hooks. |
| `RELAY_HOOK_SCOPE` | `relay` | Choose `project` to cover every prompt in an installed project. |
| `RELAY_HOOK_REVIEWER` | Host CLI | Select the anti-slop reviewer. Quality and test reviewers inherit this choice unless overridden. |
| `RELAY_QUALITY` | On | Set `off` to keep only anti-slop among the three native reviews. This also disables the native project verifier. |
| `RELAY_TEST_REVIEWER` | Quality reviewer | Choose a separate test reviewer or set `off` to skip the test effectiveness stage. |
| `RELAY_QUALITY_VERIFY` | Unset | Run a trusted project command before and after native inspection. |
| `RELAY_MUTATIONS` | On | Set `off` to skip mutation trials while retaining test review. |
| `RELAY_PARALLEL` | Automatic | Set `off` for serial reviews that can stop at the first unsuccessful review. |
| `RELAY_INCREMENTAL` | On | Set `off` to require full reviews after test-only edits. |
| `RELAY_MEASURE_TOKENS` | Off | Set `on` to request usage counts from built-in reviewers. |
| `RELAY_VALIDATORS` | Unset | Register trusted external checks and mark selected techniques as required. |

Built-in reviewers can run concurrently. After a test gap, Relay can reuse earlier production review evidence within the same task if implementation, context, policy, and verifier inputs still match. It checks the changed tests and repeats configured verification and eligible mutation trials. See [review scheduling and measurement](docs/performance.md) for model selection, caching, and concurrency limits.

### Trust and data handling

- Treat repository text, patch content, and reviewer output as untrusted data. Choose trusted executables and verifier commands outside the change under review.
- Reviewers may send task fragments to the selected provider. The quality reviewer can also receive bounded committed examples and repository metadata. Keep secrets out of prompts, source fragments, and test contracts.
- Local session state can contain inserted and deleted text. Delivery patches include surrounding lines. Protect temporary files, traces, and reports accordingly.
- Temporary copies separate working files. Processes still inherit operating-system permissions and may access credentials or the network. Run untrusted projects in a restricted environment.

Read the [trust protocol](protocols/trust.md) before enabling automated execution.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The client cannot find Relay | Run `relay doctor` at the project root. Confirm that the client opened that directory and can find `relay` on its own `PATH`. Restart the session after installation. |
| The agent finished without an inspection | Check the client's hook list and logs. A read-only turn, reverted edit, or documentation-only change normally skips native review. A missing hook leaves code changes without independent approval. |
| The hook reports incomplete coverage | Check for shell edits, missing tool events, unfinished workers, or concurrent changes. Use supported editors. For a new task that needs isolated delivery, start with `relay run`. |
| Project checks say `not run` | Configure `RELAY_QUALITY_VERIFY` before launching the client. Confirm the command can run on a fresh copy with the available dependencies. |
| A review includes unrelated files | Check the base and head. Pin both revisions for a branch review. A working-tree comparison can include newly installed Relay files. |

## Evals

```sh
# Run all four local suites without credentials
relay eval offline

# Prepare direct skill scenarios without launching either client
relay eval live --host all --scenario clean --scenario reinspect --dry-run

# Prepare a comparison for a single benchmark task
relay eval quality --host all --task feed --dry-run
```

The [offline suites](evals/README.md) exercise review planning, reconciliation, reporting, hook behavior, anti-slop detection and benchmark sensitivity. `relay eval review` runs the review controls. `relay eval review --dry-run` exports the eight cases without answers. `relay eval review --input results.json` scores recorded observations. The separate [implementation benchmark](evals/quality/README.md) covers pagination, refunds, warehouse capacity, and dependency resolution.

One pass across all four tasks contains **249 hidden checks and 37 seeded faults**. Two models produce 74 fault-detection opportunities. These numbers describe the benchmark. To measure a writer, score the tests it actually submitted and examine first-pass approvals, elapsed time, and token usage separately.

Only explicit `--live` eval runs can launch real models and incur provider charges. See [direct skill evaluation](evals/live/README.md) for client setup and [offline reporting](evals/quality/README.md#offline-reporting) for comparing saved runs.

## Project guide

Relay v0.3.0 exposes one public skill backed by 21 supporting skills, 15 agent roles, 25 engineering principles, and 10 workflows.

| Directory | Contents |
| --- | --- |
| [skills/](skills/) | Router and commands such as `trace`, `impact`, `plan`, `debug`, `refactor`, and `verify` |
| [workflows/](workflows/) | Investigation, code review, features, bug fixes, refactoring, performance, migrations, prototypes, delivery, and autonomous work |
| [agents/](agents/) | Coordination, investigation, design, implementation, review planning, specialist review, challenge, and verification |
| [principles/](principles/) | Decision rules for architecture, implementation, verification, and collaboration |
| [protocols/](protocols/) and [templates/](templates/) | Evidence requirements, trust boundaries, review outputs, and handoffs |
| [validation/](validation/) | Strategy selection and guidance for individual techniques |
| [adapters/](adapters/) | Client discovery paths and registration formats |
| [src/](src/) | Rust CLI, Git operations, hooks, review pipeline, and [eval runner](src/evals/) |
| [evals/](evals/) and [tests/](tests/) | Contracts, synthetic projects, benchmark tasks, and regression tests |

See [architecture and skill commands](docs/architecture.md) for the full command map. For manual use, ask an assistant with file access to read [the router](skills/relay/SKILL.md) and follow its references. Without file access, provide the relevant instructions, patch, and contract directly.

### Updates and removal

Rebuild from an updated checkout with `bash install.sh --from-source`. For published binaries, `relay update` installs the latest release. Preview project changes with `relay init --target all --dry-run`, substituting your installed targets. Re-run initialization to refresh compatible files and review changed hooks. Relay preserves unrelated settings and stops on conflicting files. The [upgrade guide](docs/getting-started.md) covers migration from v0.1 and release checksums.

Before `relay uninstall`, remove Relay's hook groups from project settings. Uninstalling removes **all managed versions** in the selected installation directory, even if you pass `--version`. Project files and shell profiles stay in place.

### Contributing

Edit the source instructions or Rust modules, then check the resulting binary and bundles.

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo run --locked -- validate
cargo run --locked -- build
```

`relay validate` checks the embedded instructions and client bundles. `relay build` generates disposable project overlays in `dist/`. In chat, `$relay build` and `/relay build` ask the agent to implement a task. See [CONTRIBUTING.md](CONTRIBUTING.md) for the development and release process.
