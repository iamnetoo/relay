---
name: impact
description: Map the blast radius of a proposed change and identify the smallest useful regression checks.
---

# Impact

Identify the changed contract, including return values, failure modes, timing and persistence. Trace consumers outward, including serializers, background workers, generated clients, fixtures and downstream readers outside the edited files. Check deleted or renamed entrypoints from the base side too.

For each affected consumer state the dependency, failure scenario and test that distinguishes safe from unsafe. Choose one high-leverage compatibility check and use `protocols/verification.md` if safe to run. Name external consumers that could not be inspected.
