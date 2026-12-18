# Verification

Define success before choosing a check. Put each requirement beside its evidence, scope and outcome. Choose the narrowest check exercising the observable effect, then cover one nearby failure or preserved behavior. Preserve the baseline, inputs and tool versions needed to repeat a comparison. For regressions compare the same scenario before and after when safe.

Before closing an implementation, check the evidence for `protocols/anti-slop.md`, `protocols/implementation-quality.md` and `protocols/test-effectiveness.md` on the final task edits. Report the inspection mode and any pending checks. Return uncovered edits to their writer or report the gap. A read-only verifier never cleans up someone else's patch.

Distinguish **pass**, **fail**, **inconclusive** and **not run**. A skipped check never passes. Separate environment failure from a product failure. Reproduce or independently trace material claims and look for disconfirming evidence. If the target changed, invalidate affected results and recheck. Name the exact remaining limitation if no independent verifier or safe execution is available.
