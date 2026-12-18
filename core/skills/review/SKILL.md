---
name: review
description: Review a PR, patch, branch or local changes read-only, including incremental rechecks and Markdown findings with badges.
---

# Review

For a direct request, follow `protocols/entry.md` first from the installed plugin root (`../..` from this skill folder).

Follow `workflows/code-review.md` in read-only mode. Accept adaptive (default), quick, standard, deep, focused and incremental requests in natural language. Preserve the requested scope and exclusions. Use `protocols/risk.md` to choose coverage.

- **Branch or PR** — Pin the actual base and target commits using the host. In trusted Git repositories, resolve their merge base and compare it to the target. Inspect paths, hunks, renames and deleted lines. Exclude unrelated working edits.
- **Local edits** — Compare the working files to the requested base or HEAD, including staged, unstaged and relevant non-ignored untracked content. Do not change the index. Record omissions such as binary or inaccessible files.
- **Patch only** — Review the supplied changes and note unavailable context. Never silently substitute the current checkout for a named PR.
- **Incremental** — Read `protocols/review-reconciliation.md` before inspecting the new delta. Accept an explicitly provided earlier review or snapshot. Recheck prior findings even when the delta is empty. If the history cannot be verified, disclose that and review the full available scope.

Use trusted read-only host operations. When using Git disable external diff and text conversion. Check that the comparison did not move during inspection. Before responding, read `protocols/review-reporting.md` and `templates/review.md`. For Markdown with findings, include the badge table and a separate line of action, risk and evidence badges below each finding heading. Keep the Markdown image syntax even offline. Return the report in chat unless the user requests an artifact.
