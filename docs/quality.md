# Quality during implementation

The [writer protocol](../core/protocols/writer.md) covers feature work, bug fixes, refactoring, migrations, performance work, prototypes, bounded autonomous work and any code produced during delivery. A standalone test or benchmark receives the same treatment. A read-only investigation or review never enters the writer procedure.

## Establish ownership before editing

Record the original working fragments or absence of each file, including staged, unstaged and untracked work. Keep the assistant's actual before and after edits across retries. A delegated writer returns its edits and evidence. The coordinator checks the integrated result.

For example, if a user has changed a timeout and the assistant adds a validation branch on the same line, only the new branch belongs to the task. Exclude a concurrent change to the timeout. If attribution becomes ambiguous, preserve the whole disputed fragment and state the gap. A new file can also contain concurrent contributions. A rename alone grants no ownership.

## Inspect the final changes

1. [Anti-slop](../core/protocols/anti-slop.md) removes needless layers, repeated comments, unused code or unrelated edits only when they are attributable to the task. Preserve required compatibility and validation.
2. [Implementation quality](../core/protocols/implementation-quality.md) follows the changed behavior through its caller, contracts, state owner, failure paths and existing conventions.
3. [Test effectiveness](test-effectiveness.md) challenges assertions with a plausible regression. Add a focused case when a valid input exposes a gap.
4. [Final verification](../core/protocols/verification.md) checks the actual candidate. Revisit affected evidence after any later edit.

Report which checks ran, which were reasoned about, review independence and unresolved scope gaps. The plugin cannot enforce these steps or reconstruct lost edit history. Use CI for checks that must block a merge.
