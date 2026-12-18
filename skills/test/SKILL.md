---
name: test
description: Design targeted regression tests from public contracts and failure cases.
---

# Test

Use `protocols/test-effectiveness.md` whenever writing tests. Build distinguishing examples for each requirement. Confirm that an incorrect implementation produces a different result.

Translate the contract into a small table of input, prior state, expected observable output and side effects. Prefer the cheapest boundary that exposes the failure. Include the nearest negative case. Use controlled time, seeded data and deterministic scheduling for ordering mistakes.

When authorized to implement, start `protocols/anti-slop.md` before editing. Show that the regression test fails for the expected reason on the broken path and passes after the fix. If there is no safe baseline, state that gap. Assert behavior over implementation details.

For standalone test changes, run the anti-slop inspection before final verification. When nested, include the tests in the parent inspection. Recheck changed assertions against both paths where available. Use `protocols/verification.md` for results.
