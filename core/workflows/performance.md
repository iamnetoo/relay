# Performance

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Define the user-visible metric and representative workload. Start `protocols/anti-slop.md` before writing any benchmark or product code. Establish a baseline with `skills/benchmark/SKILL.md`.
2. Profile the actual execution. Rank bottlenecks by their contribution to the end-to-end metric and formulate a falsifiable hypothesis.
3. When changes are authorized, isolate one intervention and run focused correctness checks.
4. Run the anti-slop inspection on task-owned code. Recheck correctness and compare repeated runs under matched conditions. Remeasure both sides if the harness changed. Reject inconclusive gains.
5. Report the measurement procedure, before and after, observed variance, resource trade-offs and remaining limit. Stop once the target is met or evidence no longer supports further edits.
