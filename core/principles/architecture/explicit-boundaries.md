# Explicit boundaries

**Trigger** — Untrusted data enters typed or privileged code.

Validate and normalize at entry. State which guarantees downstream consumers can rely on.

**Limit** — Revalidate when trust or ownership changes.

**Example** — A validated HTTP request can still become stale by the time a job runs. Check mutable authority again.
