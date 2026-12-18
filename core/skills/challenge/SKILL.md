---
name: challenge
description: Try to disprove a finding or claim against real callers, guards and counterexamples.
---

# Challenge

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Use `agents/challenger.md`, `protocols/evidence.md` and `protocols/findings.md`. Start from the strongest counterexample to the claim. Inspect upstream validation, alternative paths, feature gates, transaction boundaries and existing guarantees. Compare the same input against base and target. Look for a regression the proposed remedy could create.

Return one decision per candidate with counterevidence. Keep a demonstrated or reproduced violation, downgrade a missing premise to a risk, reject a contradicted or pre-existing claim, or merge a duplicate into its causal finding. Do not discard a concern just because the test environment is unavailable. Distinguish static demonstration from inference.
