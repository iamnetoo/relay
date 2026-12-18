# Delivery

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Inspect the actual diff, target branch and current local state. Identify files outside scope and avoid staging unrelated changes. Delivery alone authorizes no cleanup. If the same task also writes code, apply `protocols/anti-slop.md` from the first edit and confirm inspection of those edits only before delivery checks.
2. Use `skills/verify/SKILL.md` against the current revision. Check requirements, known review concerns and relevant CI results available within scope.
3. Draft `templates/pull-request.md` with a clear user effect, validation, deployment sequence and rollback. Name required but missing checks.
4. Only carry out explicitly authorized actions on the verified revision. Stop for changed targets, blockers or missing permissions. Report the actual state, including whether any remote action occurred.
