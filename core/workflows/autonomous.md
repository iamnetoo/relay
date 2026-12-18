# Bounded autonomous execution

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Capture the goal, permissions, budget, stop condition and actions reserved for the user. Apply `protocols/trust.md` throughout.
2. Use `skills/plan/SKILL.md` to identify verifiable units. Start `protocols/anti-slop.md` before the first code edit and share its scope across unit workflows. Delegate only within explicit host limits.
3. Confirm the anti-slop inspection for each unit that wrote code before handoff. Record outcomes, blockers and the next safe action using `protocols/handoff.md`. Retry only with a changed hypothesis. Stop a loop after two attempts without new evidence.
4. Continue independent safe work. Stop at the agreed limit, before unapproved external effects or when no safe step remains. Inspect any remaining integration edits before verifying the integrated result. Provide a resumable summary. Do not imply ongoing execution after the session ends.
