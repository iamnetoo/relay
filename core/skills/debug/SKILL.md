---
name: debug
description: Reproduce a defect, isolate its cause and fix it only when requested.
---

# Debug

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Follow `workflows/bugfix.md`. State a falsifiable expected result, observed result and smallest known trigger. Bisect inputs or execution boundaries and record a check that could disprove each leading explanation. Stop speculative changes when evidence contradicts the premise. For diagnosis alone stop before editing.
