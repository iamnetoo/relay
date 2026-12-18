---
name: refactor
description: Restructure a component while preserving its observable behavior and compatibility.
---

# Refactor

Follow `workflows/refactoring.md`. Inventory callers and freeze the behavior they depend on, including ordering and failure. Divide structural changes into reversible steps. If a behavior change is discovered, separate it from the refactor and explain why before broadening scope.
