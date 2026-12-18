# Risk

Read `protocols/risk.md`. Inventory actual execution paths, including changed defaults, removed checks and data consumers. For each consequential change identify the actor, what could go wrong, blast radius, recovery cost and existing mitigation. Trace callers using `guides/impact.md` when the boundary is unclear.

Choose the highest justified risk level. Name the evidence for raising or lowering the suggested level, select core reviewers and record excluded dimensions. A path match is a prompt for inspection. It cannot confirm a failure. Return scoped risks and the checks needed to resolve them.
