# Review planning

Start with intent, data flow, authority, compatibility, state and reversibility. Use path signals as leads. Confirm a specialist's relevance from the diff and callers. Include both ends of renames, deleted behavior, generated inputs and tests. A small authorization change can outrank a large mechanical edit.

| Risk | Indicators | Starting coverage |
| --- | --- | --- |
| trivial | Editorial changes without executable consequences | one contract pass |
| low | Local, reversible behavior with limited callers | correctness and nearby tests |
| medium | Shared behavior, public interfaces, multiple interacting components | correctness, tests and relevant design or performance checks |
| high | Identity, durable data, money, concurrency, delivery or irreversible effects | relevant core roles and targeted specialists |
| critical | Plausible severe loss across multiple sensitive boundaries | scrutinize all touched boundaries and independently verify blockers |

Adaptive is the default. Quick combines relevant checks into one pass and names omissions. Standard selects core roles by risk. Deep considers all eight core roles plus justified specialists. Focused takes a list of dimensions and limits conclusions to them. State material excluded risks separately. Risk affects scrutiny, never the verdict by itself. Use `principles/collaboration/proportional-effort.md` to bound work.

Choose the relevant roles from `agents/correctness.md`, `agents/testing.md`, `agents/security.md`, `agents/architecture.md`, `agents/maintainability.md`, `agents/performance.md`, `agents/generalist.md` and `agents/compatibility.md`.

Generalist review covers cross-component behavior for medium, high or critical changes. Use compatibility for interface changes, removals, installation, configuration and data rollout. Fold the consumer-contract brief into compatibility. Escalate only when an actual caller or contract justifies separate work. An editorial change, tiny private refactor or isolated test usually needs no independent generalist. A deep request can explicitly broaden coverage.
