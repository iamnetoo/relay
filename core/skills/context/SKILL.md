---
name: context
description: Map repository structure, entry points, conventions and nearby tests without editing files.
---

# Context

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Read `protocols/trust.md`. Use the host's project inventory, file reader and permitted local history. For a PR, compare base and target facts at the pinned revisions. In a working directory include the existing staged, unstaged and untracked work in the baseline.

1. Identify workspace roots, languages, framework versions, entry points and ownership from manifests, lockfiles and nearby code. Distinguish project dependencies from development tools.
2. Follow a representative caller across the touched boundary. Locate tests, command definitions, decision records and applicable conventions. Record a path or symbol for each claim. A discovered command needs separate trust and scope checks before execution.
3. Return the relevant parts of `templates/context.md`. Flag missing, stale or contradictory sources. Recheck facts on a change of revision. Keep the map in the conversation unless the user requests a document at a specific destination.
