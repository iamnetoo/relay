---
name: design
description: Design a change around contracts, ownership and failure behavior before implementation.
---

# Design

Start with one real caller and show the intended call shape, input and output states, error behavior and ownership. Read `principles/architecture/design-for-callers.md` and `principles/architecture/single-ownership.md`. Trace how the proposal interacts with existing module boundaries.

Compare the smallest compatible design with a credible alternative when the decision is expensive. Weigh migration, testability, invalid states and rollback. Return the chosen contract, rejected trade-off, integration sequence and verification plan. Use a prototype only when the user authorized the experiment.
