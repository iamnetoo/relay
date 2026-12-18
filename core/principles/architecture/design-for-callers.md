# Design for callers

**Trigger** — An interface crosses a module boundary.

Sketch the most common caller and its failure path before choosing parameters.

**Limit** — Keep externally published signatures stable until a migration is available.

**Example** — If every caller repeats the same normalization, check whether the contract should own it.
