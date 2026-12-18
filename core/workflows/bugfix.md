# Bug fix

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Read `principles/verification/reproduce-first.md`. Pin an observable failure and distinguish the first cause from later symptoms. Start `protocols/anti-slop.md` before any authorized code edit, including a reproducer. Capture the smallest safe reproducer or a static trace with its limitations.
2. Use `agents/investigator.md` to eliminate hypotheses. Check the history of affected callers. A diagnosis-only task ends with cause, evidence and uncertainty.
3. For an authorized fix, use `skills/test/SKILL.md` where a cheap regression test exists. Apply the smallest justified change at the boundary responsible. Remove temporary instrumentation.
4. Run the anti-slop inspection on the task's fix and regression tests. Preserve the failure trigger.
5. Use `skills/verify/SKILL.md` against the original trigger and a nearby unaffected case. Report before and after outcomes and any unverified assumptions.
