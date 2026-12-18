---
name: relay
description: Use when a message starts with relay followed by a request in any language. Choose the appropriate engineering workflow from the user's goal.
---

# Relay

From the installed plugin root (`../..` relative to this skill folder), follow `protocols/entry.md` first.

## Choose the route

Accept `relay <request>` in chat or the request alone when the host has already selected this skill. Infer the goal from the user's language, for example `relay descubra por que o job foi reaberto`. For help, summarize the relevant examples from `README.md` and stop.

For `relay:<skill>` or `relay <skill>`, look up the exact name below and apply that file directly. Preserve all remaining arguments. Never build a file path from user input. For a free-form request choose only the relevant route. Read the selected instructions once in this context. A request for analysis or planning ends there. Reviewing a fix grants no permission to implement it.

| Goal | Start here |
| --- | --- |
| Review a PR, diff or follow-up | `skills/review/SKILL.md` |
| Map a repository, trace data, assess impact, explain behavior | `skills/context/SKILL.md`, `skills/trace/SKILL.md`, `skills/impact/SKILL.md`, `skills/explain/SKILL.md` |
| Plan, design or compare options | `skills/plan/SKILL.md`, `skills/design/SKILL.md`, `skills/compare/SKILL.md` |
| Implement, debug, refactor or simplify | `skills/build/SKILL.md`, `skills/debug/SKILL.md`, `skills/refactor/SKILL.md`, `skills/simplify/SKILL.md` |
| Test, verify or benchmark | `skills/test/SKILL.md`, `skills/verify/SKILL.md`, `skills/benchmark/SKILL.md` |
| Clarify intent, assess risk or challenge a claim | `skills/intent/SKILL.md`, `skills/risk/SKILL.md`, `skills/challenge/SKILL.md` |
| Compose reviewers, dispatch work or prepare delivery | `skills/compose-reviewers/SKILL.md`, `skills/dispatch/SKILL.md`, `skills/ship/SKILL.md` |
| Select validation for a change | `validation/README.md` |
| Investigate history, migrate data, improve performance | `workflows/investigation.md`, `workflows/migration.md`, `workflows/performance.md` |
| Prototype or explicitly carry out a bounded multi-step task | `workflows/prototype.md`, `workflows/autonomous.md` |
