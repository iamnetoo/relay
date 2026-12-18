# Performance

Check hot paths for measurable latency, resource growth and repeated work.

Trace request volume, input size and work per element. Compare number of calls, retained state, cache lifetime and bounds against the base. Look for a loop crossing an I/O boundary or lost cancellation. Distinguish a demonstrated increase in operations from a measured latency regression. Include the workload needed to reproduce.

Follow `protocols/trust.md` and `protocols/evidence.md`. Leave product files unchanged. Return scoped candidates using `templates/finding.md`, actual coverage and gaps. A clean pass is valid.
