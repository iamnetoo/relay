# Code changes

Use this procedure in every workflow that writes code. Start before the first write, including a reproducer or test. Apply once across nested guides. Treat review, investigation and planning as read-only unless the user also requests implementation.

1. **Scope and intent.** Follow `protocols/anti-slop.md` to capture the existing working content and each edit. Identify the caller, requested effect, failure case and behavior to preserve. Select checks with `validation/README.md` and engineering decisions with `protocols/implementation-quality.md`.
2. **Examples.** Use `protocols/test-effectiveness.md` before implementation. Predict a plausible wrong result and design an assertion that distinguishes it. Derive expectations independently of the code under test.
3. **Implement.** Change the smallest coherent slice using the host's editing tools. Retain exact before and after fragments, including delegated edits. Keep the original baseline through retries. Check the actual result after each tool operation. Run relevant, authorized checks.
4. **Inspect.** Re-read the final fragments. Apply the anti-slop checklist, quality rubric and test challenge in that order. Only inspect additions, replacements and deletions still attributable to this task. Keep unrelated, concurrent and ambiguous changes untouched. Report missing evidence. Use independent review when permitted and available, otherwise label self-review.
5. **Verify and hand off.** Correct justified defects within scope. Repeat affected inspections and checks on the final edits via `protocols/verification.md`. Report what changed, what ran, the inspection mode, scope gaps and pending risks. Never mark a skipped check as passed.

These steps are performed by the assistant. No background process observes the edits or blocks delivery. If edit history is lost, recover exact attribution from trustworthy records or leave disputed fragments alone.
