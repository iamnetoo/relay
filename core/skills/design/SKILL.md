---
name: design
description: Design interfaces, state ownership, failure handling and migration boundaries before coding.
---

# Design

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Start with one real caller and show the intended call shape, input and output states, error behavior and ownership. Read `principles/architecture/design-for-callers.md` and `principles/architecture/single-ownership.md`. Trace how the proposal interacts with existing module boundaries.

For shared interfaces use `agents/designer.md` to check ownership and rollout. Compare the smallest compatible design with a credible alternative when the decision is expensive. Weigh migration, testability, invalid states and rollback. Return the chosen contract, rejected trade-off, integration sequence and verification plan. Use a prototype only when the user authorized the experiment.
