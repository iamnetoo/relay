# Relay

**Portable engineering workflows for coding agents.** Give Relay a goal, a branch or a patch. It traces the behavior you care about, selects the checks that fit the risk and reports what the evidence supports.

Relay v0.1.0 ships one public skill, 21 supporting skills, 13 agent roles, 25 engineering principles and 10 workflows. The same Markdown drives Codex, Claude Code, Cursor and manual use in other assistants. The instructions are in English. Relay answers in the language of the request.

## Try a review

From this checkout, install into an existing project. Node.js 20 or later is sufficient. There are no third-party runtime dependencies.

```sh
node scripts/install.mjs --project ../my-project --target codex --dry-run
node scripts/install.mjs --project ../my-project --target codex
```

Open a new session in the target project. In Codex, select the Relay skill and give it the scope and an observable requirement.

```text
$relay review the changes from main to HEAD. A completed job must stay
complete even when a newer event arrives. Check the retry path too.
```

In Claude Code, install with `--target claude` and use `/relay review`. For Cursor, use `--target cursor` and select `relay` from the skills menu. Use `--target all` to support multiple clients in one checkout. For a client that reads files, `--target generic` provides an entry at `.relay/RELAY.md`.

**No installation required for manual use.** Ask an assistant with access to this checkout to read [the router](skills/relay/SKILL.md) and follow its references for the requested project. A text-only client needs the relevant instructions and patch in its context. Tool access, execution and parallel agents depend on the host.

## Implementation quality

The [validation planner](docs/validation.md) selects a minimal, standard, advanced or critical strategy before editing and revisits it for the task's surviving changes. It uses existing checks and can run trusted local adapters for specific risks. To preview without running any checks, ask `$relay validation plan a transfer between accounts` or use the local helper below.

For code changes, Relay [selects engineering principles](docs/quality.md) from the task, project and proposed edits. After focused checks, a separate review looks for defects in architecture, conventions, simplicity, correctness, maintainability, reliability and testing. Findings must point to the task's own changes. Read-only work skips the implementation checks.

When Relay writes code, it [inspects its own edits](protocols/anti-slop.md) after focused checks and before final verification. The [simplification checklist](skills/simplify/SKILL.md) covers unnecessary layers, duplicate logic, speculative options, noisy comments and weak tests. Relay reruns affected checks after cleanup. No extra command is needed.

The agent tracks edits from the actual starting contents, including local changes. A pre-existing wrapper next to a new function stays untouched. If authorship is unclear, Relay leaves that fragment alone and reports the gap. Read-only reviews never trigger cleanup.

**Codex and Claude Code** also install [native hooks](docs/hooks.md). Review and enable them in a trusted project, then use `$relay build …` or `/relay build …` directly. A clean change normally starts three reviews through the authenticated CLI and can incur provider charges. The anti-slop inspector receives only verified fragments. The quality reviewer also receives a bounded goal, project metadata and committed examples. Use `--no-hooks` to install the portable workflow alone.

The [compiled workflow](docs/architecture.md) includes the common implementation steps in the installed skill. Writer guidance adapts the amount of repository evidence, checks test design before submission and narrows corrections to unresolved issues.

The [review scheduler](docs/performance.md) runs built-in reviewers concurrently, reuses validated production evidence for test edits and records stage durations. Fast models and concurrent verifier processes require explicit configuration.

The [test effectiveness review](docs/test-effectiveness.md) challenges the tests with plausible regressions in the task edits. Configure a trusted test command to run actual JavaScript mutations in disposable project copies. The reviewer must explain surviving mutations and request targeted tests for confirmed gaps. Without a verifier, Relay records that mutation execution was unavailable.

To exercise direct skill invocations in disposable repositories, see the [live end-to-end evaluation](evals/live/README.md). Run `npm run eval:live -- --host all --scenario clean --dry-run` for a preflight. Removing `--dry-run` launches authenticated model sessions.

## Require inspection before delivery

Native hooks depend on the events and permissions provided by the client. For isolated editing and verified patch delivery, start a [controlled run](docs/runtime.md) before the first edit. The runtime gives the writer a private project copy and releases a patch only after verification and required reviews pass on the same content.

```sh
node scripts/relay.mjs run --project ../my-project \
  --writer codex --task "Handle duplicate events and add a regression test" \
  --reviewer claude --verify '["node","--test"]'
```

Use trusted, authenticated CLIs or supply your own commands. The default delivers a patch without editing the original project. Add `--apply` to apply a verified result. The [automated evals](evals/README.md) check inspector behavior, including a control that approves every change.

## What a review does

1. Establishes the exact scope, inspects callers and maps the relevant project conventions.
2. Compares the intended behavior with the implementation, including a case that should be refused or ignored.
3. Selects core reviewers and writes short-lived specialist briefs for concrete risks. A queue change might need a check for the interval between a committed effect and a missing acknowledgment.
4. Tries to disprove each candidate using the previous behavior, existing guards and other callers.
5. Reports verified defects in impact order, separates open risks from suggestions, and names untested paths.

A review keeps product files unchanged. When the host cannot run independent reviewers, Relay performs sequential checks and discloses that limitation. Review output is a recommendation. It does not publish comments or merge changes.

| Request | Result |
| --- | --- |
| `$relay context` | Map entry points, decisions, conventions and checks |
| `$relay review quick` | One pass over relevant risks |
| `$relay review deep` | Consider all core roles and justified specialists |
| `$relay review focused security,testing` | Limit conclusions to the selected dimensions |
| `$relay impact removing the customer ID field` | Trace callers and compatibility risks |
| `$relay plan the migration` | Produce a staged plan and rollback checks |
| `$relay debug why retries duplicate receipts` | Isolate the first causal divergence |
| `$relay verify the CSV export preserves time zones` | Compare observable results with the contract |

## Local helpers

From this checkout, inspect an existing Git project without installing anything into it.

```sh
node scripts/relay.mjs context --project ../my-project
node scripts/relay.mjs review --project ../my-project --base main --head HEAD
node scripts/relay.mjs validation --project ../my-project --task "Transfer money between accounts" --file src/ledger.ts
```

These commands print JSON. The review and validation commands produce **plans**. The coding agent reads the actual diff, verifies intent and challenges findings. The helpers make no model calls. See [scope and risk selection](docs/review.md) for defaults, limitations and a worked example.

## Explore

- [Setup and client compatibility](docs/getting-started.md)
- [Review workflow and evidence](docs/review.md)
- [Architecture and command reference](docs/architecture.md)
- [Trust boundaries](protocols/trust.md)
- [Evaluation scenarios](evals/README.md)
- [Contributing and local checks](CONTRIBUTING.md)

Relay stores no review database or learned memory. It includes no CI service or automated PR actions.
