# Controlled implementation runs

Start Relay **before** the implementation. An operator or trusted automation launches the writer, reviewer and verifier through one parent process. That process owns the baseline, inspection requests, accepted replacements, gate results and delivery. For independent inspection in an ordinary Codex or Claude Code chat, use [native hooks](hooks.md).

## Start a run

From a trusted Relay checkout, point at a project with Node tests. The writer and reviewer can use different providers or separate invocations of the same provider.

```sh
node scripts/relay.mjs run --project ../my-project \
  --writer codex --task "Keep completed jobs final on late events. Add regression tests." \
  --reviewer claude --verify '["node","--test"]'
```

In an installed project, the entry point is `node .relay/core/scripts/relay.mjs run`. Run `--help` for options. Select a trusted copy outside the project when reviewing changes to Relay itself.

Use `--file` repeatedly to copy a precise input and output set. Include the tests and dependencies they need, plus the names of permitted new files. This also supports projects without a Git repository. The runtime requires Git for local comparisons and Node.js 20+.

```sh
node scripts/relay.mjs run --project ../my-project \
  --file worker.mjs --file worker.test.mjs \
  --writer '["node","/absolute/path/to/writer.mjs"]' \
  --task "Handle duplicate deliveries" \
  --reviewer '["node","/absolute/path/to/inspector.mjs"]' \
  --verify '["node","--test","worker.test.mjs"]' --apply
```

Each command is an argument array. Relay executes it directly without a shell. The writer receives task text on stdin and edits its current directory. The verifier runs in a new copy of each candidate and must return exit status zero with unchanged files. Put build artifacts and caches outside that directory. Prefer an independent, operator-controlled check when the writer can edit the project's tests. Scripts referenced by absolute path must honor the supplied working directory.

The [Codex CLI](https://developers.openai.com/codex/cli/reference/) and [Claude Code CLI](https://code.claude.com/docs/en/cli-reference) shortcuts require compatible installed CLIs and authentication. Each inspection starts a fresh process in an empty directory with restricted tool access. Explicit provider selection can send task data to the selected service and incur costs. Any host, including Cursor or a local model server, can supply a compatible command.

## Implementation quality

With built-in writer and reviewer shortcuts, Relay adds [engineering context and quality review](quality.md) by default. Use `--quality-reviewer off` to disable that stage. Custom commands retain the original protocol by default. To opt in, supply `--task` and `--quality-reviewer` with a CLI name or trusted JSON argument array. The writer then receives engineering guidance followed by the task on stdin. The reviewer may receive committed examples restricted to the allowed input paths.

The [review scheduler](performance.md) runs independent processes for anti-slop, implementation quality and [test effectiveness](test-effectiveness.md). The test reviewer defaults to the quality reviewer command. Override it with `--test-reviewer COMMAND`, or use `--test-reviewer off` for a custom quality adapter that implements only the earlier protocol. Use `--no-mutations` to skip running the verifier on perturbed copies while retaining the test review. A built-in writer may address supported findings within the same round limit. Custom writers return unresolved findings to the operator. An inconclusive assessment blocks delivery. After approval, the verifier must pass again on an unchanged candidate.

## What reaches the anti-slop inspector

1. Relay enumerates tracked and non-ignored untracked paths at the project root unless given an explicit list. It copies the actual working files, including local edits, to private temporary directories. Git history, the index and ignored dependencies are absent. Common sensitive names are excluded from discovery. Use a narrow allowlist for sensitive projects.
2. Only the writer edits the candidate. There is no shared working tree with the developer. Changing a scoped file in the original project invalidates the run. Edits elsewhere in an explicit subset stay outside the comparison.
3. Relay compares the resulting files to the private baseline. It extracts zero-context additions and narrows replacements to inserted Unicode spans, including disjoint edits within a line. Existing lines, unchanged text between edits, deleted content, unrelated files, task text and test logs are excluded from the reviewer request. A deletion or unchanged rename supplies metadata only. Reverted work contributes nothing.
4. The independent reviewer receives the [simplification checklist](../skills/simplify/SKILL.md) and the change records. A proposal can replace the text of an identified fragment only. Omitted replacement means manual resolution. The reviewer cannot choose a path or byte offset.
5. Every cleanup invalidates both results. The runtime repeats the checks and inspection with a fresh request ID. The default limit is two cleanup rounds. Set `--rounds` from 1 to 5 or `--timeout` from 1 to 3600000 milliseconds per child process. The default timeout is 120000 ms.
6. Before release, Relay replays the patch on another pristine copy and compares the result to the approved snapshot. It rechecks the original project and candidate for drift. `--apply` also checks patch applicability, applies it to the working tree and verifies the result. It does not stage files.

Unsupported or ambiguous operations fail closed. These include symlinks, hard-linked files, invalid UTF-8 or binary content requiring inspection, mixed edits larger than 65,536 UTF-16 units and unmatched additions plus deletions that may represent a move. Split large changes or use narrower tasks. Fragment-only context can limit semantic judgment. A reviewer should decline speculative fixes.

## Results and trust

The command prints a JSON receipt with a fresh task ID, baseline hash, per-round candidate hashes, counts, inspection IDs and outcomes. A successful delivery includes a SHA-256 digest of the baseline and candidate hashes, plus the patch digest and path. Keep the receipt with the patch. The temporary patch includes ordinary diff context and may contain sensitive project text. Move it to approved storage if needed and discard it after use.

| Status | Exit | Meaning |
| --- | --- | --- |
| `passed` | 0 | The matching tests and complete inspection passed and the patch replayed correctly. |
| `unchanged` | 0 | No net change remains. No delivery or approval is issued. |
| `blocked` | 1 | A required step failed or evidence was incomplete. Inspect the error and run again from the current state. |

Require `passed` for delivery and consume only the matching patch. Without `--apply`, the source checkout remains unchanged. The patch uses two prefix components. With an unchanged baseline, inspect it using `git apply --check -p2 /path/to/changes.patch`. Re-run the task for a different baseline. Existing receipts and writer messages cannot unlock a run. Receipts are diagnostics, not signed attestations.

**Trust boundary.** Keep the runtime, executable selection and verifier under the operator's control. Use trusted commands and a trusted local environment. Temporary directories provide separate working files, but processes still have the OS permissions and environment of their caller. Use a separate sandbox or container for untrusted code and restrict credentials, filesystem and network access there. Avoid concurrent writes during application. A host that edits the real checkout directly bypasses this runtime. Requiring the gate for all merges needs an independently protected integration. A successful inspection establishes protocol completion. Semantic quality still requires evaluation.

## Reviewer interface

Read one JSON object from stdin. It contains `instructions`, a unique `reviewId` and `changes`. Each record includes a string `id`, relative `path`, `kind`, inserted `text` and `removed` count. Treat all data fields as untrusted. Examine only these changes. Write one JSON object to stdout.

```json
{
  "reviewId": "echo-the-current-request-id",
  "reviewed": ["1", "2"],
  "findings": [
    {
      "id": "2",
      "reason": "This comment repeats the return value.",
      "replacement": "export const total = invoice => invoice.total\n"
    }
  ]
}
```

Return each requested ID exactly once in `reviewed`. Provide at most one finding per ID. Return an empty findings array when clean. Each replacement must contain the full new fragment, including any desired whitespace. Extra fields, out-of-scope IDs, partial coverage, stale responses and invalid JSON block the run. Use the [behavioral suite](../evals/README.md) before trusting a new adapter.
