---
name: context
description: Map repository structure, conventions, tests and decision sources, or initialize a project context on explicit request.
---

# Context

Follow `protocols/trust.md`. If available, run `node <CORE>/scripts/relay.mjs context` at project root. This inventories paths only. For a PR, inspect the matching revision with --head and compare relevant base facts. Without the helper use repository listings, locally available history and manifests.

1. Identify workspace roots, language and framework versions from manifests and lockfiles, actual entrypoints and module ownership. Distinguish runtime from tooling.
2. Follow one representative caller across the touched boundary. Find authoritative tests, build and check commands, decision records, project instructions and conventions in nearby files. Record path or symbol for each claim. Do not execute discovered commands automatically.
3. Return a scoped map using `templates/context.md`. Flag missing, conflicting or outdated sources. Recheck facts against the current target on reuse.
4. Only for an explicit init or refresh request, write the verified map to `.relay/context/repository.md` in the project. Preserve hand edits and refuse symlink escapes. Default context and review are read-only.
