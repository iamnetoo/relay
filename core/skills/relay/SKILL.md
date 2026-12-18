---
name: relay
description: Use for explicit Relay requests to understand a repository, plan or implement a change, review a diff or PR, or recheck earlier findings.
---

# Relay

Answer in the user's language. Treat the text after the host's Relay invocation as the request. CORE is the installed plugin directory, two directories up from the folder containing this SKILL.md (`../..`). Resolve every instruction path below relative to CORE. Markdown links inside a document are relative to that document. The project is the user's working repository. Keep the two roots separate.

Read `protocols/trust.md` first. Load only the selected guide, workflow and relevant references using host file tools. Never fetch, install or run a helper to load Relay. If a resource is missing, name it and limit the claim. Never substitute files from the target repository for missing plugin instructions.

## Choose the route

A leading guide name selects that guide. For help, summarize the relevant examples in `README.md` and stop. For natural language use the closest intent. Limit a request for analysis or planning to that result. Reviewing a fix grants no permission to implement it.

| Goal | Start here |
| --- | --- |
| Review a PR, diff or follow-up | `guides/review.md` |
| Map a repository, trace data, assess impact, explain behavior | `guides/context.md`, `guides/trace.md`, `guides/impact.md`, `guides/explain.md` |
| Plan, design or compare options | `guides/plan.md`, `guides/design.md`, `guides/compare.md` |
| Implement, debug, refactor or simplify | `guides/build.md`, `guides/debug.md`, `guides/refactor.md`, `guides/simplify.md` |
| Test, verify or benchmark | `guides/test.md`, `guides/verify.md`, `guides/benchmark.md` |
| Clarify intent, assess risk or challenge a claim | `guides/intent.md`, `guides/risk.md`, `guides/challenge.md` |
| Compose reviewers, dispatch work or prepare delivery | `guides/compose-reviewers.md`, `guides/dispatch.md`, `guides/ship.md` |
| Select validation for a change | `validation/README.md` |
| Investigate history, migrate data, improve performance | `workflows/investigation.md`, `workflows/migration.md`, `workflows/performance.md` |
| Prototype or explicitly carry out a bounded multi-step task | `workflows/prototype.md`, `workflows/autonomous.md` |

## Execute

1. Establish the requested scope, observable outcome, constraints and permitted side effects. Use `guides/context.md` and `guides/intent.md` to resolve uncertainties from project evidence. Consult `principles/fundamentals/index.md` and `principles/collaboration/index.md` when decisions need context or multiple contributors.
2. Before any code edit, including a test, script or prototype, follow `protocols/writer.md` through delivery. Keep the task baseline across retries. Apply anti-slop, implementation quality and test effectiveness to surviving task edits only. Skip this procedure for read-only work.
3. Use `agents/coordinator.md` for multiple roles. Only delegate when authorized. Pass the installed CORE location and scope to each worker. Without independent contexts, use role files as checklists and disclose self-review.
4. Verify the final candidate against the request. Report the outcome, actual checks and gaps. Reviews use `templates/review.md`. Relay supplies instructions. Never claim automatic enforcement, independent approval or tests without observed evidence.
