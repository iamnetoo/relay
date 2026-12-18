# Reviewable changes

**Trigger** — Several concerns share one patch.

Group changes by independently checkable behavior and separate mechanical edits where useful.

**Limit** — Do not split atomic migrations into unsafe intermediate states.

**Example** — Land a reader that supports both versions before switching independent writers.
