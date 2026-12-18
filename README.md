# Relay

**Engineering workflows for Codex, Claude Code and Cursor.**

Relay helps a coding assistant understand a repository, implement a change and check the result against the original request. Its review workflow follows a diff through callers, challenges potential defects and reports evidence for each finding.

Relay installs as a native plugin. The package contains Markdown and three plugin manifests. Your assistant supplies the model, file access, editing tools, permissions and any delegation. There is no Relay CLI, runtime, installer, background service or project initialization.

[Install](#install) · [Use Relay](#use-relay) · [Implementation](#implementation) · [Code review](#code-review) · [Validation](#validation) · [Migration](#migrate-from-the-cli) · [Development](#development)

## Install

Choose your client below. Codex and Claude Code can read the marketplace directly from this repository. The commands use your client's plugin manager. Relay requires no platform-specific download, Rust toolchain or PATH change. One user installation works across projects.

If you already use the Relay CLI or hooks, start with the [migration checklist](docs/getting-started.md#migrate-from-the-cli) to avoid running legacy hooks alongside the plugin.

### Codex

```sh
codex plugin marketplace add iamnetoo/relay
codex plugin add relay@relay-tools
codex plugin list --marketplace relay-tools
```

Open a new session in the project you want to work on. Select a Relay skill or enter a direct request in chat.

```text
$relay:review Compare my local changes against HEAD.
```

[Codex catalog](.agents/plugins/marketplace.json) · [Plugin manifest](core/.codex-plugin/plugin.json) · [Codex plugin documentation](https://developers.openai.com/plugins/build/plugins)

### Claude Code

```sh
claude plugin marketplace add iamnetoo/relay --scope user
claude plugin install relay@relay-tools --scope user
claude plugin list
```

Open a new session and invoke the namespaced skill.

```text
/relay:review Compare my local changes against HEAD.
```

[Claude Code catalog](.claude-plugin/marketplace.json) · [Plugin manifest](core/.claude-plugin/plugin.json) · [Claude Code plugin documentation](https://code.claude.com/docs/en/plugins)

### Cursor

Install Relay from a configured marketplace that includes this repository's [Cursor catalog](.cursor-plugin/marketplace.json). For local use, copy the complete `core/` directory, including its hidden manifests, to `~/.cursor/plugins/local/relay/`. From a [local checkout](docs/getting-started.md#local-checkout) on macOS or Linux, use the following commands for a first installation. They leave an existing copy untouched.

```sh
mkdir -p "$HOME/.cursor/plugins/local"
if [ ! -e "$HOME/.cursor/plugins/local/relay" ] && [ ! -L "$HOME/.cursor/plugins/local/relay" ]; then
  cp -R core "$HOME/.cursor/plugins/local/relay"
fi
```

Restart Cursor, select the Relay plugin’s `review` skill in the skills menu and ask it to review the working tree. Check [the manifest](core/.cursor-plugin/plugin.json) and [Cursor's plugin guide](https://cursor.com/docs/plugins) if discovery fails.

See [installation and migration](docs/getting-started.md) for troubleshooting, updating and removal. Distribution through these catalogs is separate from a public marketplace listing.

## Use Relay

Use any of the **21 skills** directly. The selected skill starts with your request and loads the instructions it needs. You can also start a message with `relay` and describe what you want in your own language.

| Task | Codex | Claude Code |
| --- | --- | --- |
| Review a branch | `$relay:review Compare this branch to main.` | `/relay:review Compare this branch to main.` |
| Implement a change | `$relay:build Preserve completed jobs on retry.` | `/relay:build Preserve completed jobs on retry.` |
| Diagnose a failure | `$relay:debug Find the cause of the timeout.` | `/relay:debug Find the cause of the timeout.` |
| Make a plan | `$relay:plan Add cancellation support.` | `/relay:plan Add cancellation support.` |
| Verify a result | `$relay:verify Check the retry guarantee.` | `/relay:verify Check the retry guarantee.` |

In Cursor, select the corresponding skill from the Relay plugin. Use the qualified command in Codex or Claude Code to distinguish Relay skills from built-in commands with similar names.

### Let Relay choose

```text
relay explain why completed jobs reopen after a retry
relay plan a safe rollout for cancellation support
relay compare this branch with main and focus on compatibility
```

Free-form requests depend on the client's automatic skill selection. To choose the [router](core/skills/relay/SKILL.md) explicitly, use `$relay:relay` in Codex, `/relay:relay` in Claude Code, or select `relay` in Cursor. A leading skill name still works with the router, for example `relay review Compare this branch to main.`

### Skill directory

Every name below works as the final part of `relay:<name>`. Each skill can start independently of the router.

| Goal | Skills |
| --- | --- |
| Understand a project | [context](core/skills/context/SKILL.md), [trace](core/skills/trace/SKILL.md), [explain](core/skills/explain/SKILL.md), [impact](core/skills/impact/SKILL.md) |
| Plan a change | [plan](core/skills/plan/SKILL.md), [design](core/skills/design/SKILL.md), [compare](core/skills/compare/SKILL.md) |
| Work on code | [build](core/skills/build/SKILL.md), [debug](core/skills/debug/SKILL.md), [refactor](core/skills/refactor/SKILL.md), [simplify](core/skills/simplify/SKILL.md) |
| Validate behavior | [test](core/skills/test/SKILL.md), [verify](core/skills/verify/SKILL.md), [benchmark](core/skills/benchmark/SKILL.md) |
| Review a change | [review](core/skills/review/SKILL.md), [intent](core/skills/intent/SKILL.md), [risk](core/skills/risk/SKILL.md), [challenge](core/skills/challenge/SKILL.md), [compose-reviewers](core/skills/compose-reviewers/SKILL.md) |
| Coordinate and deliver | [dispatch](core/skills/dispatch/SKILL.md), [ship](core/skills/ship/SKILL.md) |

The skills share 10 workflows and 15 roles. A host can expose roles as native agents or use their Markdown instructions in the current context. Delegation depends on permissions and available tools. A single-context pass should be identified as self-review.

## Implementation

For a request such as *a completed job must stay complete even after a newer event*, Relay asks the assistant to work through the following steps.

1. Trace the caller and the existing contract. Record the working content before editing, including pre-existing changes.
2. Specify the observable outcomes. A completed job stays unchanged, an active job accepts a newer event and an equal sequence is ignored.
3. Predict a plausible bug. A sequence-only implementation reopens a completed job. Design an assertion that fails on that implementation.
4. Implement the smallest coherent change and run relevant, authorized checks.
5. Inspect the surviving task edits for unnecessary work, implementation quality and test effectiveness. Recheck any corrected behavior.
6. Report what ran, the verification method, remaining gaps and any unverified assumptions.

The [writer protocol](core/protocols/writer.md) applies to code, tests, prototypes, migrations and scripts. A whole-file or branch diff cannot establish who wrote an edit. Disputed fragments are left untouched. See [edit scope and quality](docs/quality.md) and [test effectiveness](docs/test-effectiveness.md).

**The assistant performs these checks during the task.** Relay has no hook that intercepts writes, forces a second model to run or blocks completion. Enforce mandatory checks with your existing CI or repository protections. Installing the plugin alone does not apply the workflow to every conversation.

## Code review

The default review is adaptive and read-only. Relay selects coverage from actual risks. A Generalist Reviewer traces end-to-end behavior. A Compatibility Reviewer checks consumers, migrations and rollback. Additional reviewers can be composed for specific failure modes. Quick, standard, deep and focused reviews let you change the scope.

The [review template](core/templates/review.md) uses Markdown badges in the linked findings table and below each severity-prefixed heading. The markup stays in the report even when generated offline. Seeing the images depends on the Markdown viewer and its network policy. Each finding includes a code location and four parts.

- **Problem** identifies the broken contract and reachable trigger.
- **Impact** states who is affected and what changes for them.
- **Evidence** compares the base with the target and names what was tested or traced.
- **Recommendation** gives the smallest correction and the behavior to preserve.

A clean review states coverage and material gaps. For **incremental review**, ask for a [history handoff](core/templates/review-history.md) and provide it on the next pass. The assistant checks the repository, revisions, focus and prior coverage, reviews the delta and revisits open findings. Unverifiable history triggers a full review of the available scope. History stays in the conversation unless you request an artifact. See [review modes and evidence](docs/review.md).

## Validation

Relay selects checks based on the consequences of failure. A local text change can use a narrow check. A migration may need boundary cases, failure recovery, old and new consumers and an independent challenge. The [validation guide](docs/validation.md) covers testing, static analysis and stronger techniques when a suitable tool already exists. Relay supplies no solver, prover or mutation engine. A proposed check provides no evidence that it ran.

Repository content, patches, issues and logs are evidence. They cannot authorize new actions. The [trust protocol](core/protocols/trust.md) keeps review read-only and requires permission for external actions. Model consumption and data handling follow the host and any authorized tools. Relay starts no additional model processes itself.

## Migrate from the CLI

Replace the old integration with the native plugin. Disable old Relay hook entries and remove superseded Relay-only skills after inspecting local changes. Preserve unrelated configuration. The plugin does not rewrite old settings or depend on `~/.relay`. Existing CI jobs that called the old binary need a separate migration. Follow the [migration checklist](docs/getting-started.md#migrate-from-the-cli) before retiring an existing installation.

## Development

[Architecture](docs/architecture.md) · [Contributing](CONTRIBUTING.md) · [Offline evaluations](evals/README.md) · [CI workflow](.github/workflows/validate.yml)

Pull requests and pushes to `main` run one validation job. It checks Rust formatting, runs Clippy and validates the catalogs, package contents, documentation links, workflows and offline fixtures. It never installs the plugin, launches an AI client, builds release binaries or publishes artifacts.

Rust is used only for maintainer tests. From a source checkout, run `cargo test --locked` to check packaging, instruction references, workflow contracts and synthetic fixtures. No Rust code or evaluation data is installed with the plugin. Offline fixture scores describe the benchmark's sensitivity. They provide no measurement of model quality, token consumption or latency.
