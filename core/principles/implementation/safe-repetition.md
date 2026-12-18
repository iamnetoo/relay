# Safe repetition

**Trigger** — Delivery, retries or restarts can repeat work.

Define operation identity and the atomic point where effects become durable. Check a duplicate and a crash window.

**Limit** — For inherently non-repeatable effects use reconciliation and explicit recovery.

**Example** — A deduplication flag written after a remote call leaves an interruption window.
