# How Relay works

The [router](../skills/relay/SKILL.md) selects a workflow or direct skill from the user's goal. Everything needed for reasoning lives in ordinary Markdown. Each task reads only relevant capabilities, scoped role instructions and applicable decision rules.

| Component | Purpose |
| --- | --- |
| [Skills](../skills/) | Individual tasks with trigger metadata and completion criteria |
| [Workflows](../workflows/) | Sequences of decisions, checks and stopping points |
| [Agents](../agents/) | Roles with a bounded question, scope and expected return |
| [Principles](../principles/) | Engineering decisions with triggers, exceptions and examples |
| [Protocols](../protocols/) | Shared contracts for trust, delegation, evidence and reporting |
| [Validation](../validation/README.md) | Risk-based strategies and evidence for particular engineering questions |
| [Templates](../templates/) | Optional layouts for plans, briefs, findings, context and delivery |
| [Adapters](../adapters/) | Project-specific discovery paths and native file formats |

## Direct commands

Use these after the public `relay` name. Natural-language requests work too. The router interprets them inside the agent session.

| Group | Commands |
| --- | --- |
| Understand | [context](../skills/context/SKILL.md), [trace](../skills/trace/SKILL.md), [impact](../skills/impact/SKILL.md), [explain](../skills/explain/SKILL.md) |
| Decide | [plan](../skills/plan/SKILL.md), [design](../skills/design/SKILL.md), [compare](../skills/compare/SKILL.md) |
| Implement | [build](../skills/build/SKILL.md), [debug](../skills/debug/SKILL.md), [refactor](../skills/refactor/SKILL.md), [simplify](../skills/simplify/SKILL.md) |
| Review | [review](../skills/review/SKILL.md), [intent](../skills/intent/SKILL.md), [risk](../skills/risk/SKILL.md), [compose-reviewers](../skills/compose-reviewers/SKILL.md), [challenge](../skills/challenge/SKILL.md) |
| Verify | [test](../skills/test/SKILL.md), [benchmark](../skills/benchmark/SKILL.md), [verify](../skills/verify/SKILL.md) |
| Coordinate | [dispatch](../skills/dispatch/SKILL.md), [ship](../skills/ship/SKILL.md) |

## Implementation and inspection

Repository intelligence identifies intent, tools and change surface. Engineering principles guide design and execution uses the selected workflow, skills and roles. [Validation](validation.md) informs the design, checks attributed candidates and records gaps. Delivery reports only the evidence available for the final candidate. [Evals](../evals/README.md) exercise Relay separately from the user's task.

Every code-producing route starts the [anti-slop protocol](../protocols/anti-slop.md) before editing. The writer keeps the before and after text or uses the host's edit history. After implementation and focused tests it applies the [automatic checklist](../skills/simplify/SKILL.md) to the surviving changes attributable to this task. The writer repeats affected checks after cleanup, then verifies the final result. This is an agent workflow step, independent of the CLI and Git hooks.

For example, a file may already contain a staged wrapper and a local comment. If Relay adds a new function next to them, only that addition is eligible for cleanup. A later edit by someone else remains outside scope, even on the same line. Writers hand off ownership and coverage so the coordinator can inspect integration edits without repeating completed passes. An explicit request to simplify existing code defines its own refactoring scope.

## Roles and decisions

The coordinator resolves scope, selects independent questions and checks the integrated result. The investigator, designer, engineer and verifier handle a change from diagnosis through proof. The review planner chooses among eight standing reviewers including a generalist and a compatibility reviewer. It composes temporary briefs when a risk is uncovered. The coordinator reconciles findings, the challenger tries to disprove them and the verifier checks surviving claims. Without access to subagents the same questions can be asked sequentially, with reduced independence.

The [Rust report processor](../src/review.rs) binds the observations to the review plan. [Reconciliation](../src/review/reconcile.rs) owns status transitions, evidence checks and verdicts. The [renderer](../src/review/render.rs) builds Markdown or text from the same report. Incremental state lives in an explicit JSON snapshot outside the checkout. The [review guide](review.md) describes the trust boundary and recovery after a rebase.

Use the principle indexes for [fundamentals](../principles/fundamentals/index.md), [architecture](../principles/architecture/index.md), [implementation](../principles/implementation/index.md), [verification](../principles/verification/index.md) and [collaboration](../principles/collaboration/index.md). Each links a decision trigger to a single page.

## Runtime boundary

The [native chat hooks](hooks.md) pair tool events for each task and send verified edits to the same inspector as the controlled runtime. Both use [implementation quality](quality.md) to select principles and assess the resulting edits in a separate process. The [portable protocol](../protocols/implementation-quality.md) supplies its review criteria. Only the host can continue or stop a conversation. Hook processes never apply reviewer replacements. Cursor and generic installations retain the portable workflow.

Alongside implementation review, the [test effectiveness stage](test-effectiveness.md) looks for plausible regressions that the submitted tests would allow. The runtime chooses mutation locations from surviving task edits and runs each trial in a separate disposable copy when a trusted verifier is available. An independent reviewer examines the attributed fragments and classifies surviving probes. The host validates the receipt before final verification.

The Rust CLI commands enumerate local files, compare Git revisions, suggest scoped review questions and generate project bundles. The [controlled runtime](runtime.md) owns task snapshots, change attribution, independent inspection and verification. It launches trusted commands and can deliver a verified patch. The host controls process isolation, permissions and provider access. The [trust protocol](../protocols/trust.md) cannot provide an operating-system sandbox.

The [workflow compiler](../src/bundle.rs) builds the installed entry from the canonical router, trust policy, [writer procedure](../protocols/writer.md) and build skill. A local build can use the inline procedure directly. The generated `.relay/core/compiled/` routes refer back to the shared inspection and retain specialist guidance. Full source instructions remain in `.relay/core` for deeper questions and portable fallback. The compiler takes trusted bundle files only. It runs during installation and build, without a model call.

The generator also renders each role in the target format. Source role names stay short. Native names have a `relay-` prefix. Generated temporary reviewers never become persistent host configuration.
