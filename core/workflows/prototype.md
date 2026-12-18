# Prototype

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Identify the decision, comparator and observable that will settle it. Bound time and avoid production writes.
2. Start `protocols/anti-slop.md` before writing prototypes. Use `skills/compare/SKILL.md` for competing approaches. Isolate artifacts in a disposable location and hold inputs constant.
3. Exercise a representative success and a failure. Run the anti-slop inspection on each task-created variant before accepting results. Preserve the differences under test and name fidelity limits.
4. Return the decision, evidence and remaining unknowns. Keep experimental code out of the product unless explicitly requested.
