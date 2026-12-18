# Test Effectiveness Review

A green test can miss the decision that matters. The [test effectiveness protocol](../core/protocols/test-effectiveness.md) starts before writing code and is repeated on the final attributable changes.

For each changed invariant, predict a plausible wrong implementation. Choose a valid input for which it disagrees with the contract and identify the assertion that would fail. Derive the expected output independently of production logic.

| Job | Event | Expected result | Fault exposed |
| --- | --- | --- | --- |
| Completed at 4 | Active at 5 | Keep the original job | Checking sequence alone |
| Active at 4 | Completed at 4 | Keep the original job | Accepting equality |
| Active at 4 with metadata | Completed at 5 | Update state and sequence, retain metadata | Rejecting every event or replacing unrelated fields |

An older event on a completed job hides the first defect because both guards reject it. A bug that returns early for every job also passes the first two tests. Keep the positive case.

Use the original [task boundary](quality.md). Read nearby tests as context. Strengthen assertions only in scope. Recheck changed behavior after a correction. If a trusted mutation tool is available and permitted, use disposable copies and a passing baseline. Never try mutants in the working tree. Report an unexecuted thought experiment as reasoning. Unreachable or equivalent changes provide no evidence of a missing assertion.
