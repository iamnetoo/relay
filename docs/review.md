# Reviewing a change

## Scope

From an installed project root, use the optional local helper to inspect the plan.

```sh
node .relay/core/scripts/relay.mjs review --base main --head HEAD --mode deep
node .relay/core/scripts/relay.mjs review --base HEAD --focus security,testing
node .relay/core/scripts/relay.mjs context --head HEAD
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
| deep | Consider all six core dimensions and challenge consequential claims independently when possible. |
| focused | Restrict the report to the requested areas. Use `--focus security,testing` with the helper. |

The core dimensions are correctness, architecture, security, performance, maintainability and testing. Built-in specialist prompts cover access control, payment integrity, delivery order, data rollout, API compatibility, query cost, interface interactions and execution boundaries. The agent can [compose additional reviewers](../skills/compose-reviewers/SKILL.md) for other domains. A specialist needs a specific question, scope, check and disproof. The helper is a starting point. It cannot establish presence or absence of a defect.

## Worked review

The [sample contract](../evals/fixtures/contract.md) says completed jobs are final. Compare the [baseline](../evals/fixtures/scheduler.mjs) with the [proposal](../evals/fixtures/proposal.mjs). A delivery-order pass investigates late events. The challenger asks whether the sequence guard already excludes them.

> **Request changes · A newer event can reopen a completed job**
>
> **P1 · High confidence · Reproduced** — proposal.mjs, lines 2–4
>
> A running event at sequence 6 changes a completed job at sequence 5. The sequence guard only rejects events at or below 5. The baseline preserves the original job. Another complete event at sequence 6 also replaces the object. Both failures share the removed finality check.
>
> Restore the terminal-state guard and assert identity for both newer events. Equal and older events still preserve the original job. The fixture covers the function contract only. Real queue delivery remains untested.

[Evidence](../protocols/evidence.md) describes what supports a finding. [Severity](../protocols/severity.md) describes its impact. [Findings](../protocols/findings.md) defines the verdict and how to separate confirmed defects from hypotheses. See the [report template](../templates/review.md).
