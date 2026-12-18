---
name: trace
description: Trace the implementation and history of a behavior through callers, state changes and observable outputs.
---

# Trace

Start from the caller or user action and one concrete input. Locate the public boundary, follow dispatch and data transformations to the observable effect, then trace errors or cancellation back. Identify ownership changes and any asynchronous handoff.

Use symbol references, tests and locally available history to explain why a surprising branch exists. Attribute intent only to recorded evidence. Stop when all edges relevant to the question are accounted for. Return a short path with file and symbol references, plus unresolved edges.
