# Delegation

First decide whether separate contexts could materially improve coverage. Select only necessary roles and record their scopes. Respect the host and user's delegation limits, including allowed models and concurrency. A role description never grants a capability. Limit active workers to four by default, queue the rest and reduce when constrained.

Use a native `relay-<role>` agent when available, otherwise give a generic worker the corresponding role file and a handoff. For a contextual reviewer, use a temporary brief. Use a separate context for verification when possible. Without delegation, execute each role as a distinct checklist in the current context. Report actual execution mode, skipped roles and reasons.

Readers may overlap. Writers need disjoint ownership and an explicit integration order. Never assign two writers the same working tree paths. Stop a stalled pass after two attempts yielding no new evidence, return the blocker and continue other scopes. Do not silently reassign failed work as completed. The coordinator checks returned evidence and owns the final conclusion.
