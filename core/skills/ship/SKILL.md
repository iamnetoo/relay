---
name: ship
description: Prepare a delivery summary, verification evidence and rollback plan. External actions need explicit approval.
---

# Ship

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Use `workflows/delivery.md` and `templates/pull-request.md`. Compare the final revision against the intended base, exclude unrelated local changes and identify remaining blockers. Prepare the handoff locally. Treat each external operation as a separate permission boundary.
