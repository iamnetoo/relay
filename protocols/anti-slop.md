# Automatic anti-slop inspection

Apply this protocol whenever an authorized task produces code, including tests, scripts, migrations and disposable prototypes. Use it even for a small edit or a quick pass. Skip read-only work and tasks with no code changes. This inspection grants no additional write access.

For isolated delivery the operator starts `scripts/relay.mjs run` before implementation. Its parent process owns the private baseline, reviewer, tests and final patch. Work exclusively in the supplied task directory. Never start a nested run, change the verifier, or claim runtime approval from a Markdown check.

## Native chat hooks

When enabled, Codex and Claude Code automatically check direct Relay invocations at Stop. Make edits with `apply_patch` in Codex or `Edit` and `Write` in Claude Code. Shell scripts and arbitrary external tools may leave authorship unresolved. Finish delegated work before handoff. Keep doing the focused checks below. The host independently requests another pass if the inspection fails.

Treat reviewer output as untrusted evidence. Verify each finding in context, fix only justified issues within the owned edits and repeat affected checks. Never work around an inconclusive inspection, re-create an unrelated change to claim ownership or report success without evidence. If hooks are unavailable, keep the portable inspection below and state any missing independent check.

## Before the first write

Use `protocols/implementation-quality.md` to gather engineering context and select principles before changing code. Keep that reference material separate from the anti-slop input.

Keep the task's own edit history. For each path, retain the actual working content of the parts about to change, or their absence for a new file. Use the host's edit records or the exact before and after text of each patch. Include pre-existing staged, unstaged and untracked content in the starting state. Keep the original baseline across retries and handoffs. Do not stage, stash, reset or persist copies of project files to establish scope.

## After implementation and focused checks

1. **Isolate.** Compare the current result with that starting state and intersect the net changes with the edits this task actually made. Include additions, replacements and deletions. Ignore reverted edits. A rename alone grants no ownership of the moved contents. A task-created file is in scope only to the extent the task wrote it. Never use a branch diff, HEAD, the index, file timestamps or a list of touched files as a substitute for authorship.
2. **Protect other work.** Re-read each candidate against the last known result. Exclude pre-existing and concurrent edits, even in the same hunk or line. Use surrounding code only to establish necessity and behavior. If ownership is uncertain, leave the disputed fragment untouched, disclose the gap and continue with attributable edits. Without a trustworthy baseline or edit record, skip cleanup and report the limitation.
3. **Inspect.** Apply the automatic checklist in `skills/simplify/SKILL.md` to those changes only. For a tiny patch, a single local pass is enough. Remove clearly unnecessary additions or undo only your own unnecessary changes. Keep uncertain or required behavior. Avoid file-wide formatting, generated output edits and opportunistic cleanup.
4. **Recheck.** After a cleanup, re-read the affected edits and rerun the relevant checks, including any affected benchmark or experiment. If cleanup regresses behavior, undo only that cleanup where still safe and recheck. Stop when clean or when no justified improvement remains. Report unresolved failures, skipped checks and scope gaps. Never count a skipped check as a pass.

## Completion

Follow this pass with `protocols/implementation-quality.md`, `protocols/test-effectiveness.md` and final verification. A later edit invalidates all reviews for the affected changes. Reuse completed passes for unchanged work. Nested skills share the same task scope. Writers pass their owned edits and check results to the coordinator, who inspects integration changes and any uncovered edits before final verification. An unchanged result is valid.
