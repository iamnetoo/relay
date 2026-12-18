# Reconcile reviews

Use a stable lowercase key made of component, contract and failure, for example `queue.completed-reopens`. Reuse it across moves, line changes and rewording. Assign it after comparing each trigger, effect and remedy. Combine only claims that one fix addresses. Separate independent failures at the same location. Maintain a single observation per role per key, preserving each source and its strongest counterexample.

Check conflicting severity, action, acceptance or risk claims against the contract. Give the verifier the scenario and evidence before the votes. A decision needs a current observation and a reason. Select the supported source explicitly or leave the disagreement pending. Retain rejected candidates' keys and disproof. Do not fabricate independent execution.

## Follow-up

Use an explicitly supplied prior review or `templates/review-history.md` handoff. Verify the same repository, merge base, focus, complete prior coverage and both pinned heads. Confirm that the previous head is an ancestor of the new head using host history or a trusted Git ancestry check. Compare the previous head to the new head. If any premise fails, disclose why and start a full review. When only a patch is available, bound conclusions to its visible evidence. Review the delta including deletions and callers, then retry each open counterexample on the new head. Inspect resolved keys for recurrence when relevant. Review new risks even if every old finding is fixed. A rewritten history, changed comparison or incomplete prior coverage needs a full pass.

| State | Evidence |
| --- | --- |
| New | First supported occurrence |
| Still Open | Prior cause demonstrated again |
| Partially Fixed | Verified improvement with a surviving counterexample |
| Resolved | Explicit verification rules out the previous failure |
| Regression | A resolved cause returns |
| Needs Recheck | Missing observation, low confidence, incomplete evidence or unresolved dispute |

Omission, a moved line or a passing unrelated test never closes a finding. Keep the original anchor for historical evidence. Summarize newly resolved items once. Never repost comments or silently save state.
