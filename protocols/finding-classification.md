# Classify each finding

Use `protocols/severity.md` for P0 through P3 and confidence. Severity measures consequence. Risk estimates exposure given reach, likelihood, mitigations and recovery. Do not copy the planner's change-wide risk onto every finding. Category names the domain, such as correctness, compatibility, security, performance, reliability, architecture, maintainability or testing.

| Action | Use |
| --- | --- |
| request-change | Demonstrated defect requiring correction |
| breaking-change | Supported consumer needs a migration decision |
| suggestion | Optional concrete improvement |
| question | Decision or premise still missing |
| note | Relevant context without a requested change |
| praise | Specific valuable practice worth preserving, never a quota |

Use `protocols/evidence.md`. Reproduced needs an observed failing interaction. Tested needs a test actually run and its discriminating result. Traced needs the contract, reachable path and baseline comparison. Unverified names a missing premise and the cheapest discriminating check. A proposed test cannot be called tested. Low confidence or unverified evidence stays pending. Treat unsupported allegations as questions. Use P3 for informational items, never claim a blocker through them.
