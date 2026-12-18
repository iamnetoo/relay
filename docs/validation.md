# Selecting validation

The [validation planner](../core/validation/README.md) connects a risk to an observable result and an available check. A request for a plan ends after selection. A review uses these techniques to assess evidence within read-only boundaries. An implementation may add scoped tests and run trusted checks with permission.

| Strategy | Example | Useful evidence |
| --- | --- | --- |
| [Minimal](../core/validation/strategies/minimal.md) | A label changes | Inspect the rendered label and adjacent state |
| [Standard](../core/validation/strategies/standard.md) | An endpoint adds a parameter | Success, nearest rejection and preserved caller |
| [Advanced](../core/validation/strategies/advanced.md) | A parser is rewritten | Differential tests, properties, adversarial input and a reference corpus |
| [Critical](../core/validation/strategies/critical.md) | A financial operation can retry | Invariants, replay, rollback, partial failure and independent challenge |

Reassess the strategy when a new boundary appears. Prefer focused, reproducible checks over broad uninformative suites. For each result state the candidate, scope, inputs, observation and limitations. A failed environment setup leaves behavior unknown.

Relay includes guidance for [mutation testing](../core/validation/testing/mutation.md), [static analysis](../core/validation/analysis/static-analysis.md), [symbolic execution](../core/validation/analysis/symbolic-execution.md), [model checking](../core/validation/formal/model-checking.md) and [formal verification](../core/validation/formal/formal-verification.md). These techniques require appropriate external tools and assumptions. Relay does not execute or supply them itself. Report the bounds of any model or proof and distinguish a proposed technique from an observed result.
