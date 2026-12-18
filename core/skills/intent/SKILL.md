---
name: intent
description: Check a change against its requirements, acceptance criteria and preserved behavior.
---

# Intent

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Read `protocols/evidence.md`. Build a small traceability table with requirement ID, source, actor and trigger, expected result, actual path, test or trace, and status. Prefer the user's requirements and cited acceptance criteria. Use documentation, PR text and tests as evidence. Label inferred expectations separately and resolve conflicts explicitly.

For each changed behavior examine both an allowed case and its nearest excluded case. Follow the condition through callers and persisted effects. Mark each requirement met, violated or unknown. Check for missing work and behavior introduced outside scope. For an undocumented refactor compare the observable contract to the base. Do not turn an assumed preference into a requirement. Pass violations to challenge and unknowns to the report.
