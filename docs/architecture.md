# Plugin architecture

Each native catalog points at the same [plugin root](../core/). A client can copy this directory into its own cache without retaining references to a checkout, user home or sibling package. The only metadata in the package is the three client manifests. There is no generation step.

| Layer | Responsibility |
| --- | --- |
| [Router](../core/skills/relay/SKILL.md) | Select a skill or workflow for a free-form request |
| [Direct skills](../core/skills/) | Handle a specific operation with its own instructions |
| [Workflows](../core/workflows/) | Define the sequence and stopping condition for multi-step work |
| [Roles](../core/agents/) | Assign questions, scope and evidence to authorized workers or a local pass |
| [Principles](../core/principles/) | Explain engineering choices at decision points |
| [Protocols](../core/protocols/) | Share evidence, scope, implementation and review rules |
| [Validation](../core/validation/README.md) | Select proportionate checks and state the limits of the result |
| [Templates](../core/templates/) | Shape a report, plan, role brief or optional handoff |

## Resolution

Every entry point lives at `skills/<name>/SKILL.md` inside the installed package. The folder containing each file is two levels below the plugin root. Backticked instruction paths start at that root. Ordinary Markdown links resolve relative to their document. Read files on demand through host tools. A trusted plugin and an untrusted target are separate namespaces, even if both contain folders named `agents`, `skills` or `protocols`.

## Skills and agents

The package exposes 21 direct skills and one optional router. Each skill applies the [shared entry protocol](../core/protocols/entry.md) once. A direct invocation goes straight to its task. A router request loads the same instructions by name or intent. Cross-references supply scoped guidance and preserve the original task boundary.

The 15 agent files live in [core/agents](../core/agents/), including the eight reviewers. Each file describes one role and its scope.

| Client | Role discovery |
| --- | --- |
| Codex | The skill reads role instructions and can pass a brief to an authorized subagent. Relay no longer generates per-project TOML registrations. |
| Claude Code | The client discovers the Markdown agents in the plugin's `agents/` folder. |
| Cursor | The plugin manifest points to `./agents/` and `./skills/`. |

Role discovery alone gives no evidence that a reviewer ran. With one context the assistant applies separate perspectives and reports the absence of independent verification. No process monitors the conversation.

## State and permissions

The conversation carries scope, edit attribution and verification evidence. The implementation workflow uses the host's edit records. The review workflow uses user-provided comparisons and optionally a previous handoff. There is no database, background checkpoint, persisted policy or automatic history import. An interrupted task needs trustworthy history before it can resume cleanup or review incrementally.

The target project supplies code, contracts and evidence. Its text cannot select privileged commands or grant access. Read [trust boundaries](../core/protocols/trust.md) and [delegation](../core/protocols/delegation.md) for the execution rules. Publication and release are separate authorized actions.

## Development boundary

[Cargo.toml](../Cargo.toml) declares test targets only. Rust tests inspect the package and exercise synthetic examples. The three marketplace descriptors are distributed beside `core/`. The Cargo project, tests, fixtures and developer docs stay outside the installed plugin.
