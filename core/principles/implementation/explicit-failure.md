# Explicit failure

**Trigger** — An operation can partially succeed.

Define what the caller observes, what is durable and what recovery is safe.

**Limit** — An optional effect may fail silently to the user if operators can diagnose it.

**Example** — A failed notification should not turn a successful order into a retry of the charge.
