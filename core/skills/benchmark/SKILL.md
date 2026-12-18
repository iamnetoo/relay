---
name: benchmark
description: Measure a performance claim against a reproducible baseline and comparable workloads.
---

# Benchmark

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Use `principles/verification/measure-before-optimizing.md`. Pin the input, target, baseline, environment, relevant build flags and warm-up. Confirm both paths finish the same work with equivalent outputs and no hidden errors. Alternate run order and report sample count, median, spread, units and major confounders.

If authorized to write a harness, follow `protocols/writer.md` and apply `protocols/anti-slop.md` from the first edit and inspect the harness before collecting final measurements.

Separate end-to-end latency from a microbenchmark. Tie a delta to the limiting resource. Return inconclusive if the difference is within noise or conditions differ materially. Never infer a speedup from code shape alone.
