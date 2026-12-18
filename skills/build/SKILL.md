---
name: build
description: Implement a requested capability through the smallest end-to-end change and prove the new behavior.
---

# Build

Follow `workflows/feature.md` and `protocols/implementation-quality.md`.

## Implementation

Start at the observable interface. Keep ownership of state, error mapping and interfaces explicit. Preserve existing consumer contracts outside the requested behavior. Exercise a success path, a refusal or error and an unaffected consumer before claiming completion.
