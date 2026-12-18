# Relay

Relay is a set of engineering workflows for Codex, Claude Code and Cursor. Use it to understand a repository, plan an implementation, challenge tests or review changes. Choose a specific skill or let the router select a workflow. The host supplies permissions, tools and model access.

Use `$relay:<name>` in Codex or `/relay:<name>` in Claude Code. In Cursor, select the skill from the Relay plugin. Each operation has its own entry point.

- `$relay:trace Follow a queue event to the persisted job.`
- `/relay:plan Add a cancelled state without breaking existing readers.`
- `$relay:build Preserve terminal states and add regression tests.`
- `/relay:review Compare this branch to main and include a handoff.`
- `$relay:review Recheck the attached findings against this commit.`

For natural language, try `relay explain why retries reopen a job`. Automatic selection depends on the client. Choose the router explicitly with `$relay:relay` or `/relay:relay` when needed.

[Reviews](workflows/code-review.md) are read-only. For implementation, the assistant follows the [writer protocol](protocols/writer.md) and checks the edits it can attribute to the task. No executable or automatic hook enforces these checks. The [router](skills/relay/SKILL.md) lists all routes.

The complete installed folder is required. No separate runtime, credentials or setup for Relay are needed. For installation and upgrade instructions see the [project](https://github.com/iamnetoo/relay).
