---
name: refactor
description: Restructure existing code while preserving behavior and compatibility.
---

# Refactor

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Follow `workflows/refactoring.md`. Inventory callers and freeze the behavior they depend on, including ordering and failure. Divide structural changes into reversible steps. If a behavior change is discovered, separate it from the refactor and explain why before broadening scope.
