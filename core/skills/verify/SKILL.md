---
name: verify
description: Check a specific observable result against its contract and report evidence and gaps.
---

# Verify

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Use `agents/verifier.md`, `protocols/trust.md`, `protocols/verification.md` and `protocols/evidence.md`. Match the check to the claim. Drive a CLI through its public command, a UI through the affected flow, a persistence change through a write and read in a disposable store, or a migration with old and new readers. For analysis-only work, trace the proof without executing unsafe code.

Use `validation/README.md` to match unresolved risks to available evidence. Return one outcome per claim, exact safe reproduction details and residual uncertainty. Distinguish a planned check from one that actually ran. Never describe a self-check as independent.
