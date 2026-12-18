# Native implementation hooks

Use the Relay skill directly in Codex or Claude Code. For each explicit Relay prompt the client runs local commands around supported tools and before the agent finishes. An independent reviewer checks the surviving edits. The writer cannot satisfy that check by saying it ran a review.

## Install and enable

Start from the Relay checkout. Choose one target or use `all` for both hosts plus the portable adapters.

```sh
node scripts/install.mjs --target all --project ../my-project --dry-run
node scripts/install.mjs --target all --project ../my-project
```

Install at the Git root. Use Node.js 20+, Git, a shell with POSIX command expansion and a compatible authenticated reviewer CLI on the hooks' PATH. Start the client in this project. Check the installed scripts in `.relay/core/scripts/hooks/`, the runtime and the generated configuration before trusting the project. The installer never grants trust or changes your home directory.

| Client | Project file | Enable | Example prompt |
| --- | --- | --- | --- |
| [Codex](https://developers.openai.com/codex/hooks/) | `.codex/hooks.json` | Trust the project, then review each definition in `/hooks`. Review changed definitions again. | `$relay build a parser and test an empty input` |
| [Claude Code](https://code.claude.com/docs/en/hooks) | `.claude/settings.json` | Trust the project, check the commands in `/hooks` and start a new session. | `/relay build a parser and test an empty input` |

The installer appends missing registrations and preserves other JSON settings and hooks. It rejects conflicting Relay commands. Use `--no-hooks` for an installation without new registrations. To remove the integration, remove only groups invoking `.relay/core/scripts/hooks/entry.mjs` from both settings files before removing the scripts.

## What runs

1. `UserPromptSubmit` starts a task for an explicit skill invocation. Claude Code also supports `UserPromptExpansion` and the `Skill` tool. The hook supplies [engineering context](quality.md) before implementation and refreshes it on relevant `PreToolUse` events. A new prompt resets the scope. A continuation requested by Relay keeps the original baseline.
2. `PreToolUse` reads the actual working text just before the edit. The hook predicts the requested change and records a reversible delta and hashes. `PostToolUse` accepts only a matching tool call and resulting file. Staged, unstaged and untracked text already present is part of the baseline. The hook never stages files or uses a branch diff to assign ownership.
3. Delegated tool calls in the same project and session use the parent scope. `SubagentStart` and `SubagentStop` track unfinished workers. Separate worktrees or sessions need their own coverage.
4. `Stop` rechecks the files and sends only the attributable fragments to the [inspector](runtime.md). The request includes the checklist, a fresh review ID, fragment IDs, relative paths, change kinds, inserted text and removal counts. Unchanged context and removed text stay local. Renames and deletions can be represented by metadata alone. Reverted edits, ordinary documentation files (`.md`, `.rst`, `.txt`, `.adoc`) and turns without code edits need no model call.
5. With complete attribution, syntax checks and the optional verifier run before anti-slop. The [scheduler](performance.md) can run anti-slop, [quality review](quality.md) and the [test effectiveness](test-effectiveness.md) branch concurrently. Each reviewer must return its own matching ID and cover its assigned fragments. Reused production evidence is bound to the same task and inputs. Only the quality reviewer receives committed references. Relay repeats any configured verifier and rechecks hashes before approval.
6. A finding, inconclusive assessment, invalid receipt, reviewer failure or coverage gap requests continuation with `decision: "block"`. The agent can make scoped fixes and repeat affected tests. On the third unsuccessful Stop, Relay ends the loop with an explicit incomplete result. The hook never writes fixes into the checkout or rolls back a change.

## Scope and limits

Use Codex `apply_patch` or Claude Code `Edit`, `MultiEdit` and `Write`. Exact updates, creations and Codex moves and deletions are supported. Mixed replacements are compared at character granularity. File changes that disagree with the requested operation are excluded. After a later concurrent edit, the hook can still show previously verified text that uniquely survives at the same offset. The task remains incomplete. Keep working on other verified paths.

For shell, notebook and MCP calls the hook compares metadata for Git-visible paths, including ordinary untracked files. A detected change raises a coverage warning. A timestamp, tool log or list of file names cannot prove who wrote a fragment. Use structured editors for source changes. Ignored files, asynchronous writers and tools that bypass hook events can escape observation. Binary files, symlinks, sensitive paths, files over 4 MiB, oversized mixed hunks and ambiguous patches can prevent inspection.

The default reviewer starts a fresh `codex` or `claude` process in an empty temporary directory with restricted tools. It may send fragments to that service and incur charges. Treat the reviewer executable, PATH, project hooks and client configuration as trusted code. The inspector inherits process permissions. Do not use these scripts from an untrusted checkout or rely on path filtering to remove secrets embedded in source.

Session state is local to the current user and keyed by project root, client and session. It can contain the bounded goal, rejected findings, inserted and deleted text, committed repository samples and temporary tool fingerprints. Keep the operating system's temporary directory private. New prompts replace old state. Interrupts, session end and Claude Code StopFailure clear it. New prompts also prune state files idle for over a day. Reviewer subprocesses inherit a recursion guard.

## Options

The [live evaluation](../evals/live/README.md) sets `RELAY_HOOK_TRACE` to the absolute path of an existing private file outside its test project. The hook appends one JSON record per event. It hashes session and tool identifiers and omits source text, prompts and reviewer explanations. Writer diagnostics include event timestamps, broad tool categories, context budget, cache hits and repetition flags. Claude Read, Glob and Grep events supply advisory telemetry only. Review changes to tool matchers before enabling an updated installation. Leave tracing unset for normal use. A missing trace cannot satisfy the live evaluator.

Set these environment variables before starting the client. Leave them unset for the default behavior.

| Variable | Default | Other values |
| --- | --- | --- |
| `RELAY_HOOK_REVIEWER` | Same CLI as the host | `codex`, `claude` or a trusted JSON argument array such as `["node","/absolute/path/to/reviewer.mjs"]` following the [reviewer protocol](runtime.md) |
| `RELAY_QUALITY` | On | `off` keeps only the automatic anti-slop check. |
| `RELAY_QUALITY_REVIEWER` | Same as `RELAY_HOOK_REVIEWER` | CLI name or trusted argument array implementing the separate [quality contract](quality.md). Set this for a custom inspector that handles only anti-slop. |
| `RELAY_TEST_REVIEWER` | Same as `RELAY_QUALITY_REVIEWER` | CLI name or trusted argument array implementing the [test review contract](test-effectiveness.md). Use `off` to skip this stage. |
| `RELAY_TEST_CONTRACT` | Unset | Optional public behavior requirements for the test reviewer, limited to 2,400 characters. Keep credentials, private code and hidden evaluations out of this text. |
| `RELAY_MUTATIONS` | On | `off` disables mutation trials and keeps the independent test review. |
| `RELAY_QUALITY_VERIFY` | Unset | Trusted JSON argument array to run on clean copies and up to ten disposable JavaScript mutants per attempt. |
| `RELAY_QUALITY_VERIFY_DESCRIPTION` | Unset | Describe the verifier's scope for the quality reviewer. Omit credentials. |
| `RELAY_HOOK_MODE` | `enforce` | `advisory` reports issues without requesting continuation. `off` skips these hooks. |
| `RELAY_HOOK_SCOPE` | `relay` | `project` covers every prompt in the installed project, including implicitly selected workflows. |

Each reviewer has 120 seconds inside a 510-second Stop hook. A clean candidate can incur three model calls. When a hook is missing, disabled, interrupted by the host or unable to start, there is no independent approval. Check the client's hook list and logs. For a private workspace and control over patch delivery, use the [controlled runtime](runtime.md). The native hooks run in a live checkout and cannot prevent a commit or merge.
