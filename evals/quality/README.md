# Implementation benchmark fixtures

The [Rust reference functions](../src/oracle.rs) implement four contracts and known defective variants. A deterministic seed produces 48 mixed inputs per task in addition to named probes. The [offline tests](../src/mod.rs) check the historical SHA-256 digests of the input and expected output triples, validate the public examples and require at least one distinguishing example for every seeded fault.

| Task | Contract | Hidden cases | Faults |
| --- | --- | ---: | ---: |
| [Feed](tasks/feed.json) | Tenant isolation, snapshot pagination and cursor stability | 61 | 8 |
| [Refunds](tasks/refunds.json) | Idempotent reconciliation, conflicts and reversals | 63 | 10 |
| [Capacity](tasks/capacity.json) | Overlapping bookings, holds and closures | 62 | 10 |
| [Resolver](tasks/resolver.json) | Dependency constraints, cycles and minimal lock changes | 63 | 9 |
| **Total** | | **249** | **37** |

```sh
cargo test --locked --test offline historical_hidden_cases
cargo test --locked --test offline quality_oracles
```

The [small policy control](policy.json) illustrates terminal-state preservation and stale-event handling. It is separate from the four-task totals.

A distinguishing witness proves that a fixture can expose a specific fault. To measure an assistant's tests, evaluate only its new, valid examples against the reference and each faulty variant. A model comparison requires actual independent submissions. The former two-client target of 74 detections counted the 37 faults once per client. This offline calibration does not run that comparison.
