---
name: debug
description: Reproduce a defect and isolate its first causal divergence before proposing or implementing a fix.
---

# Debug

Follow `workflows/bugfix.md`. State a falsifiable expected result, observed result and smallest known trigger. Bisect inputs or execution boundaries and record a check that could disprove each leading explanation. Stop speculative changes when evidence contradicts the premise. For diagnosis alone stop before editing.
