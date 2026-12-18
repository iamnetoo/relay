# Test effectiveness review

Run this step on code-producing tasks after focused verification, alongside anti-slop and implementation quality, before final verification. Keep the baseline from `protocols/anti-slop.md`. Only surviving, attributable changes are review targets. Read-only requests, reverted edits and documentation alone need no review.

## Design the tests

Build a private test matrix in this pass. For each invariant predict a plausible wrong branch and derive an independent expected output. Isolate boundaries, multiplicity, extreme legal values and interactions. Before submission flip each decision mentally. Identify the failing assertion and differing output or add a witness. Remove a case only if all faults it catches remain covered.

## Challenge

Extract the important invariants of the changed behavior. For each one, try to construct a plausible incorrect implementation that would still pass the submitted tests. Look for accidental agreement caused by chosen values, correlated fields or coincident order. Trace an adversarial input through both implementations and identify the observable difference. Include interactions and separate counterexamples for independent branches. A positive example alone cannot prove that a nearby invalid case is rejected.

Treat surviving mutations as leads. A survivor proves a gap only when a valid input distinguishes the mutated behavior and the task tests miss it. Explain equivalent or unreachable mutations. A verifier rejection alone does not identify the failing assertion. Never infer missing project tests from partial input. Focus findings on testable, material behavior introduced or explicitly tested in the supplied changes. Exclude speculative cases, invalid inputs and unrelated cleanup.

## Calibration

A blocking gap requires a material contract decision with a plausible wrong implementation, a valid witness, correct and incorrect observations and an explanation of why the submitted tests miss it. Compare assertions semantically. Trace interactions and masked effects. Equivalent means no valid input can distinguish a change. Additional examples for a decision already distinguished are suggestions. Exclude speculative faults and unrelated cases. Material uncertainty blocks. Preserve every surviving probe obligation.

## Strengthen and verify

Use the automatic hook or controlled runtime when present. For a confirmed gap, add or refine a focused regression assertion in the task scope. Preserve user changes and keep the expected result independent of production logic. Recheck the clean implementation and rerun the challenge on the final edits. Never weaken a contract or test to make a mutation disappear. Never edit the working tree to try a mutant.

When only tests change, reassess each unresolved example, any new survivors and regressions in the tests. Restart the full challenge if the implementation changes.

On other hosts apply the same questions to the owned fragments. Run mutations only with a trusted verifier in disposable copies. Report unavailable execution, inconclusive findings and self-review explicitly. Never claim a mutation ran based on a prediction.
