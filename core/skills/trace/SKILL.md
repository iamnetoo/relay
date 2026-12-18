---
name: trace
description: Follow an operation through callers, state transitions and outputs using source and history.
---

# Trace

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Start from the caller or user action and one concrete input. Locate the public boundary, follow dispatch and data transformations to the observable effect, then trace errors or cancellation back. Identify ownership changes and any asynchronous handoff.

Use symbol references, tests and locally available history to explain why a surprising branch exists. Attribute intent only to recorded evidence. Stop when all edges relevant to the question are accounted for. Return a short path with file and symbol references, plus unresolved edges.
