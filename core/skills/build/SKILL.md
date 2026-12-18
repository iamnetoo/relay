---
name: build
description: Implement a requested feature with focused tests and review only the edits made during this task.
---

# Build

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Start `protocols/writer.md` before the first authorized edit. Follow `workflows/feature.md` and `protocols/implementation-quality.md`. Respect plan-only and analysis-only requests.

## Implementation

Start at the observable interface. Keep ownership of state, error mapping and interfaces explicit. Preserve existing consumer contracts outside the requested behavior. Exercise a success path, a refusal or error and an unaffected consumer before claiming completion.
