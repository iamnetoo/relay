# Local reasoning

**Trigger** — A reader must reconstruct state across many files.

Keep ownership, transition and invariant close together. Make external dependencies explicit.

**Limit** — Separate code when platform or trust boundaries require it.

**Example** — Move state transitions out of an implicit listener chain into one owner and test ordering.
