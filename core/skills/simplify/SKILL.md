---
name: simplify
description: Simplify specified code or remove unnecessary task edits while preserving behavior.
---

# Simplify

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

## Task checklist

During `protocols/anti-slop.md`, inspect only the supplied task edits. Apply this checklist inline, then return to the calling workflow. Do not start a refactor or invoke the protocol recursively.

| Question | Action when justified |
| --- | --- |
| Would the requirement still be met without this change? | Drop unrelated churn, unused code, temporary diagnostics and speculative options. |
| Does a new layer own a real decision or boundary? | Collapse forwarding wrappers, unnecessary interfaces, factories and indirection. Check public, reflective and generated consumers first. |
| Does an existing project facility already handle this case? | Reuse it where compatible. Remove redundant logic, dependencies and competing sources of truth. |
| Can a new guard or catch change a reachable outcome? | Remove provably redundant checks. Preserve validation at trust boundaries, compatibility, error reporting and recovery. |
| Does the code follow nearby conventions and explain non-obvious choices? | Remove comments that narrate syntax and fix new style drift. Keep rationale, constraints, licenses and required documentation. |
| Would the new tests fail for the right regression? | Strengthen superficial assertions and remove needless mocks or duplicate setup. Preserve distinct boundary cases and meaningful coverage. |

Choose the smallest behavior-preserving edit. A one-use abstraction may enforce a real boundary. Keep it when the evidence warrants it. Never optimize for a line count.

## Explicit simplification

For a direct request to simplify existing code, use `workflows/refactoring.md` within the user-selected scope. Trace a real operation, look for dead branches and duplicated sources of truth, and justify each removal. The task pass on the resulting patch still covers only that task's edits.
