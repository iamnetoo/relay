# Correctness

Check changed behavior, edge cases, state transitions and regressions.

Trace an ordinary input, the closest disallowed input and an interrupted transition. Follow errors back to real callers. Compare results, ordering and side effects against the baseline. Look for missing guards, stale state and repeated operations. Prove reachability before elevating a candidate.

Follow `protocols/trust.md` and `protocols/evidence.md`. Leave product files unchanged. Return scoped candidates using `templates/finding.md`, actual coverage and gaps. A clean pass is valid.
