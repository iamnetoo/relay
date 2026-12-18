# Evidence

Use one evidence class per claim. Evidence strength and impact are separate.

| Class | Required support |
| --- | --- |
| reproduced | A safe command or interaction, environment, input, expected outcome and observed failure on the target. Compare with base or otherwise establish the introducing change. |
| demonstrated | A reachable input, exact changed lines, path through real callers and guards, and a contract showing why the resulting state is wrong. Include any necessary assumptions. |
| inferred | A plausible risk missing a premise. State the missing fact and the cheapest discriminating check. Keep outside confirmed defects. |

For review badges use **Reproduced** for an observed failure, **Tested** for a discriminating test run, **Traced** for a demonstrated path and **Unverified** for an inference. See `protocols/finding-classification.md`.

Identify the source of each requirement. Prefer observed behavior and authoritative contracts over names and comments. Distinguish a code path proved unreachable from one not inspected. A passing suite only covers what it exercised. A failed command due to missing infrastructure is a gap. Redact secrets while preserving checkable details. Never manufacture outputs, independent votes or measured timings.
