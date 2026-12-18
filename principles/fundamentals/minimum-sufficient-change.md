# Minimum sufficient change

**Trigger** — The diff touches code beyond the causal path.

Justify each change with a requirement or verification need. Separate opportunistic cleanup.

**Limit** — A shared invariant can require several coordinated edits.

**Example** — For a timezone regression fix the conversion boundary and test both sides of midnight.
