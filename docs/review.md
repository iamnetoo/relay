# Reviewing changes

Invoke Relay with a local comparison, a branch and its base, a PR accessible to the host, or a supplied patch. The [review workflow](../core/workflows/code-review.md) is read-only. It records the actual base, head, exclusions and relevant callers. A branch comparison excludes unrelated working edits. A local comparison includes relevant unstaged, staged and untracked work.

## Scope and roles

| Mode | Coverage |
| --- | --- |
| Adaptive | Default. Choose questions from caller impact, state, authority and reversibility. |
| Quick | Cover the highest-value questions in one pass and report omissions. |
| Standard | Select core roles by risk. |
| Deep | Consider all eight review roles and justified specialists. |
| Focused | Limit conclusions to requested dimensions. |
| Incremental | Inspect new changes and revisit previous obligations across verified revisions. |

The Generalist Reviewer follows a complete user journey and a failure or rollback path. Compatibility checks existing consumers when contracts, configuration, rollout or deletion can break them. A [temporary reviewer](../core/templates/contextual-reviewer.md) addresses a specific uncovered failure scenario. A role assignment alone proves no coverage.

## Evidence and output

For a queue change, compare a completed job at sequence 4 with an active event at sequence 5. If the new guard checks only ordering, trace how the completed job can reopen. Inspect upstream filtering and persisted-state constraints before reporting a regression. A demonstrated trace, a test and an observed reproduction are distinct evidence levels.

Reconcile overlapping causes, challenge candidate findings and keep material doubts visible. Follow [severity](../core/protocols/severity.md), [classification](../core/protocols/finding-classification.md) and the [report template](../core/templates/review.md). A finding includes a stable anchor, location and the four parts in [the finding template](../core/templates/finding.md). Markdown findings include badges in each table row and a separate action, risk and evidence badge line below each heading. Incremental reviews add a status badge. Keep the image syntax when working offline. Use text labels only for a plain-text request or a destination that prohibits external images. No private values belong in image URLs. The verdict is a local recommendation.

## Recheck a branch

Ask for a [history handoff](../core/templates/review-history.md) with the first review. Provide it in the follow-up alongside the current target. Verify the repository, comparison base, focus, complete coverage and ancestry of the previous head. If any premise is unavailable, state the gap and perform the full available review.

Inspect the delta, including renames and deletions, then retry prior counterexamples even on an empty delta. Use the same key when a cause moves lines. [Reconciliation](../core/protocols/review-reconciliation.md) distinguishes New, Still Open, Partially Fixed, Resolved, Regression and Needs Recheck. Only explicit current evidence closes a finding. The assistant returns the report in chat unless asked to save it. It never posts a comment as part of review alone.
