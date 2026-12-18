# Refactoring

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Inventory public behavior and hidden callers through `skills/impact/SKILL.md`. Preserve return shapes, errors, ordering, timing guarantees and observable side effects.
2. Start `protocols/anti-slop.md` before editing. Establish characterization checks. Trace ownership and choose a single source of truth. Follow `principles/implementation/prefer-deletion.md`.
3. Move one boundary at a time. Migrate callers before removing the old path. Keep compatibility where external readers still require it.
4. Run the anti-slop inspection on the task's edits. Exclude unchanged code moved between files.
5. Compare identical inputs and outputs with `skills/verify/SKILL.md`. Report what became simpler and which equivalence claims lack coverage.
