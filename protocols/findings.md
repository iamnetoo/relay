# Findings and verdict

For each candidate use `templates/finding.md` and the evidence and severity protocols. Locate the first relevant changed line on the target, or the removed base line for a deletion. Show how the change introduces, exposes or worsens the issue. Separate unrelated existing issues and report them only when relevant.

Challenge the reachability, intended contract, existing guards, baseline and proposed remedy. Keep confirmed defects only when a reproduced or demonstrated violation survives and confidence is at least medium. Keep credible incomplete scenarios as risks. Discard contradicted or duplicate claims. Group manifestations by root cause when one fix resolves them. Cite affected paths and preserve distinct independent failure modes.

Order by severity, then confidence. Use **Request changes** for confirmed P0/P1 defects, an explicit request-change or breaking-change, or a demonstrated failure of a required acceptance criterion. Otherwise use **Inconclusive** for a missing material check, disputed claim or pending question, **Comments** for remaining actionable improvements, and **No verified blockers** when no confirmed defect remains. These are local recommendations. A clean report still names material gaps and focus. Never claim a merge decision or full coverage from a focused pass.
