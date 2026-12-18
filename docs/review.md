# Reviewing a change

## Scope

From an installed project root, use the optional local helper to inspect the plan.

```sh
relay review --base main --head HEAD --mode deep
relay review --base HEAD --focus security,testing
relay context --head HEAD
```

A pinned head compares the merge base with the named commit. Omitting the head compares the merge base with the final working tree, including staged and unstaged changes and non-ignored untracked files. Renames are represented by deletion and addition. Use `--base HEAD` for local edits only. For a PR, supply its actual base and head. Review a patch directly when its commits are unavailable.

Without a base the helper checks local origin/HEAD, main and master in that order. Without any of them, a working-tree comparison falls back to HEAD, or the empty tree for a new repository. A pinned head without a known default branch requires a base. Inspect the returned scope before relying on a plan.

## Planning

The helper counts paths and lists up to 16 examples per inventory category. It uses names and bounded changed-line samples to suggest role briefs. It examines up to 100 changed files, 128 KiB per untracked file, and around one million characters total. Binary files, sensitive names, oversized changes and unavailable samples can appear in `contentNotScanned`. Filenames and revision IDs are included in the output. Treat them as untrusted, potentially sensitive data.

Only use the optional helper with trusted local Git configuration and a trusted copy of Relay. It disables external diff and text conversion. This is no substitute for isolation. Never execute a PR's code or package scripts just because a reviewer suggests it.

| Mode | Behavior |
| --- | --- |
| adaptive | Default. Use actual risk, evidence gaps and overlap to adjust the initial plan during review. |
| standard | Start with core roles selected by risk and justify additional passes. |
| quick | Combine the selected checks in a single pass. |
| deep | Consider all eight core dimensions and challenge consequential claims independently when possible. |
| focused | Restrict the report to the requested areas. Use `--focus security,testing` with the helper. |

The core dimensions are generalist, compatibility, correctness, architecture, security, performance, maintainability and testing. Medium and higher risk normally add a generalist pass. The compatibility reviewer examines public APIs, flags, configuration, supported callers, serialized formats, migrations and rollback. The planner can add focused questions for access control, payment integrity, delivery order, data rollout, API or consumer contracts, query cost, interface interactions and execution boundaries. The agent can [compose additional reviewers](../skills/compose-reviewers/SKILL.md) for other domains. The helper only proposes coverage. Quick mode combines passes. Independent review requires a separate authorized context.

## Structured review and rendering

All four targets use [the same workflow](../workflows/code-review.md). The human or host investigates the plan, groups symptoms by cause and records the actual challenges and verification. The Rust CLI validates, reconciles and renders the supplied observations. It makes no provider calls, evaluates no commands from input and writes to stdout. A successful CLI exit means the report was processed. For a merge policy inspect the JSON `verdict` and coverage.

1. Run `relay review --base main --head HEAD` in a trusted repository. For local edits omit `--head`. Save observations outside the checkout using the [example JSON](../protocols/review-reporting.md), copying the plan's `reviewId`. Only list actual reviewed paths and roles. Report omissions in `gaps`. A plan alone is insufficient for a clean report.
2. Pass the same scope, mode, focus and previous report to `relay review report`. The token binds these inputs, changed paths and bounded content samples. Changed input requires replanning. If an unpinned file was outside the content scan, it remains a gap. Pin commits for incremental work.
3. To retain state use `--format json`. The JSON contains the verdict, scope, findings, stable IDs, sources, corroborating or dissenting observations, decisions and gaps. For a one-off review, omit the format to return Markdown immediately. Accept regular UTF-8 JSON files or `--input -`, up to 8 MiB.

```sh
# Run after preparing observations.json in a private directory outside the repo.
relay review report --base main --head HEAD --input ../observations.json --format json > ../first.json
relay review render --input ../first.json --format markdown > ../review.md
relay review render --input ../first.json --format text
```

For separate reviewers, repeat `--input` on `report`. Use the same review ID, language and title in every input. Each participant names its own roles, observations and inspected paths. Relay unions coverage and retains declared gaps. Supply only one final verification decision per key. Passing files in a different order yields the same snapshot.

Add `--github OWNER/REPO` when rendering to produce pinned links for head or deleted base lines. Without it, Markdown uses repository-relative links. For local files open the Markdown at the project root or use text mode. Markdown badges use static labels on img.shields.io. A viewer may fetch images. Text mode works fully offline. The JSON digest detects accidental edits. It does not authenticate the reviewer or prove the supplied observations. Treat reports as untrusted, potentially sensitive data.

Use a short stable `key` per cause such as `cli.output-flag-removed`. Keep it independent of reviewer, commit, path and title. Different defects at one line need different keys. Assign matching keys to duplicates after comparing the trigger and remedy. The formatter hashes the key into an ID, sorts deterministically and preserves sources. A conflict on severity, action, risk or a required criterion remains pending until the coordinator supplies an evidence-backed decision and selects the supported observation. See [classification](../protocols/finding-classification.md) and [reconciliation](../protocols/review-reconciliation.md).

## Incremental review

```sh
# After committing the next changes, use the prior JSON snapshot.
relay review --previous ../first.json --head HEAD
# Inspect scope.from..scope.head and prior obligations. Use the new reviewId.
relay review report --head HEAD --previous ../first.json --input ../next.json --format json > ../second.json
relay review render --input ../second.json
```

`scope.base` stays at the original merge base. `scope.from` is the previous head. The current `changes` contains only the new delta. `recheck` supplies prior keys, states and anchors. Even an empty delta can have review obligations. A branch rewrite, changed merge base, changed focus, unpinned snapshot, missing history or incomplete previous file coverage requires a full review. Never overwrite the input snapshot with shell redirection.

Resubmit a current finding to keep it open or show a regression. For partial fixes supply the surviving finding and a `partial` check. For a resolved issue omit that candidate and include a check like the one below in `checks`. Without either, an open finding becomes `needs-recheck` and can prevent a clean verdict.

```json
{
  "key": "queue.completed-reopens",
  "decision": "resolved",
  "reviewer": "verifier",
  "independent": true,
  "level": "tested",
  "evidence": "The completed-job test passed on HEAD for sequence 6 and failed on the previous head."
}
```

Only claim a separate verifier or an executed test if it actually ran. Use `traced` for static proof. A previous resolution remains in the snapshot so a new occurrence can be identified as a regression. This review history has no connection to the implementation inspection cache or `RELAY_INCREMENTAL`.

## Worked review

The [sample contract](../evals/fixtures/contract.md) says completed jobs are final. Compare the baseline and proposal in the [scheduler fixture](../evals/fixtures/scheduler.json). A delivery-order pass investigates late events. The challenger asks whether the sequence guard already excludes them.

> **Request changes · A newer event can reopen a completed job**
>
> **P1 · High confidence · Reproduced** — proposal.mjs, lines 2–4
>
> A running event at sequence 6 changes a completed job at sequence 5. The sequence guard only rejects events at or below 5. The baseline preserves the original job. Another complete event at sequence 6 also replaces the object. Both failures share the removed finality check.
>
> Restore the terminal-state guard and assert identity for both newer events. Equal and older events still preserve the original job. The fixture covers the function contract only. Real queue delivery remains untested.

[Evidence](../protocols/evidence.md) describes what supports a finding. [Severity](../protocols/severity.md) describes its impact. [Findings](../protocols/findings.md) defines the verdict and how to separate confirmed defects from hypotheses. See the [report template](../templates/review.md).
