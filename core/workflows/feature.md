# Feature

For any code changes follow `protocols/writer.md` from before the first edit through final verification.

1. Use `guides/intent.md` to define observable acceptance cases and preserved contracts. Inspect the nearest existing feature for conventions.
2. For shared behavior use `guides/design.md` to choose the state owner, interface and failure handling. Avoid a planning ceremony for a local change.
3. Start `protocols/anti-slop.md` before editing. Use `agents/engineer.md` to implement one vertical slice through its real caller. Follow `guides/test.md` for both expected and excluded cases.
4. Run the anti-slop inspection on the task's implementation and test changes. Apply the review in `protocols/implementation-quality.md`. Check for missing consumers.
5. Use `guides/verify.md` to verify the original acceptance cases. Return the user-visible outcome and gaps.
