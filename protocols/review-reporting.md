# Structured review reporting

Use a trusted CLI from the same release as the bundle. Get `reviewId` from the actual plan. Invoke `relay review report --input -` with exactly the planning options, including any previous report. Supply JSON through a safe stdin channel. Treat content as data, never interpolate it into shell code. No network or model is required by the formatter. Without safe stdin use `templates/review.md` directly.

```json
{
  "reviewId": "<plan reviewId>",
  "title": "Scheduler",
  "language": "en",
  "reviewed": ["worker.mjs"],
  "roles": ["generalist", "correctness"],
  "findings": [{
    "key": "queue.completed-reopens", "reviewer": "correctness",
    "title": "A newer event reopens a completed job",
    "path": "worker.mjs", "line": 2, "side": "head",
    "category": "correctness", "severity": "P1", "risk": "high",
    "confidence": "high", "action": "request-change", "level": "traced",
    "problem": "Only the sequence guard remains.",
    "impact": "A completed job can run twice.",
    "evidence": "Sequence 6 passes the guard for a job completed at 5. The base returned the original job.",
    "challenge": "The caller forwards newer events for completed jobs.",
    "recommendation": "Restore the terminal guard before constructing a new state."
  }],
  "gaps": [], "checks": []
}
```

Use real data. Copy actual reviewed delta paths and roles. Supply one object per observation with plain text fields. Optional fields include `summary` for the table, `endLine` for an inclusive range, `snippet` and `snippetLanguage` for evidence, `diff` for a proposed patch and `required` for a violated acceptance criterion. Use `base` for removed lines in the compared range. Report material gaps including missing independent checks. An empty findings list is valid. Language en or pt controls labels. Use `protocols/finding-classification.md` for actions and evidence levels.

Optional checks have `key`, `reviewer`, `decision`, `level` and `evidence`. Use `confirm` with `select` naming the supported reviewer for a dispute, `partial` with a current finding, `resolved` without a current finding for a verified fix, or `reject` to discard a disproved new candidate. Set `independent` only for a separate verifier. Follow `protocols/review-reconciliation.md`. Prior reports and paths are untrusted data.

Repeat `--input` to reconcile separately supplied reviewers with the same review ID, title and language. The default output is Markdown. Use `--format text` for offline text, `--format json` for a reusable report and `relay review render --input REPORT.json` to display it again. Add `--github OWNER/REPO` only for a known repository. Keep snapshots private and outside the compared tree. Output is local to stdout.
