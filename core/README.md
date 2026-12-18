# Relay

Relay is a set of engineering workflows for Codex, Claude Code and Cursor. Use it to understand a repository, plan an implementation, challenge tests or review changes. A single skill selects the relevant workflows. The host supplies permissions, tools and model access.

Select `relay` in the client or use `$relay:relay` in Codex and `/relay:relay` in Claude Code. Write your request in your preferred language.

- `context Trace the path from a queue event to a persisted job.`
- `plan Add a cancelled state without breaking existing readers.`
- `build Keep completed jobs final even when newer events arrive. Add regression tests.`
- `review Compare this branch to main and include a handoff for the next review.`
- `review Recheck the attached findings against the latest commit.`

[Reviews](workflows/code-review.md) are read-only. For implementation, the assistant follows the [writer protocol](protocols/writer.md) and checks the edits it can attribute to the task. No executable or automatic hook enforces these checks. The [entry skill](skills/relay/SKILL.md) lists all routes.

The complete installed folder is required. No separate runtime, credentials or setup for Relay are needed. For installation and upgrade instructions see the [project](https://github.com/iamnetoo/relay).
