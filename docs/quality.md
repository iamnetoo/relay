# Implementation quality

Use `$relay build …` in Codex or `/relay build …` in Claude Code after installing and enabling [native hooks](hooks.md). The same [protocol](../protocols/implementation-quality.md) applies to every route that produces code, including fixes, tests and refactoring. The hooks provide independent execution for supported edits. Cursor and generic clients can follow the protocol directly or use a [controlled run](runtime.md) with compatible commands. Disclose any self-review or missing check.

## How a change is checked

The [validation planner](validation.md) adapts the questions and optional tools to the task. Its recommendations are separate from the evidence collected on the candidate.

1. **Before writing**, the prompt hook supplies project languages, example paths, tooling, selected rules and committed samples. The writer identifies a user-visible success case, a failure case and a behavior to preserve.
2. **During editing**, the hook uses the proposed edits, paths and goal to refresh that guidance. For example, a queue retry selects safe repetition and explicit failure. An API change adds caller compatibility. Selection is heuristic. The writer still needs to inspect the real caller and tests.
3. **At Stop**, Relay reconstructs the surviving task edits. With complete attribution it checks syntax and runs the configured verifier. The [anti-slop inspector](../protocols/anti-slop.md) receives only the task fragments. A finding requests a correction. A coverage gap prevents approval even if the attributable fragments look clean.
4. **Alongside anti-slop**, a fresh process reviews architecture, conventions, simplicity, correctness, maintainability, reliability and testing. Only changes attributable to the task can receive findings. The reviewer can consult read-only evidence. It cannot apply changes.
5. **Challenge the tests.** The [test effectiveness review](test-effectiveness.md) examines the same owned edits and probes eligible JavaScript operators on disposable copies when a trusted verifier is available.
6. **Before approval**, Relay repeats the configured verifier and checks the file and context hashes. A stale result, invalid receipt, unresolved finding or material uncertainty prevents approval. An unchanged rejected candidate cannot earn a pass by repeatedly asking the same quality reviewer. A correction triggers another inspection. Native enforcement stops after three unsuccessful attempts.

The [review scheduler](performance.md) coordinates parallel calls, incremental review and the final decision. Each clean candidate normally incurs three independent reviewer invocations. A separate process may run the same model and share its blind spots. Receipt validation proves coverage of the supplied IDs. It cannot establish that the reviewer understood every failure mode.

## Project checks

The built-in checks parse changed JSON files, except TypeScript and JavaScript config files that commonly use JSON with comments. They check JavaScript syntax with the embedded Boa parser using module mode for `.js` and `.mjs` and script mode for `.cjs`. The check reads the whole affected file locally, so a pre-existing syntax error can prevent approval. Other languages need a project verifier for executable checks.

To make a trusted regression suite mandatory, set these variables **before starting the client** in a trusted Node project with self-contained tests.

```sh
export RELAY_QUALITY_VERIFY='["node","--test","tests/jobs.test.mjs"]'
export RELAY_QUALITY_VERIFY_DESCRIPTION='Test stale events and completed jobs through the public handler.'
```

The operator chooses an argument array. Relay never selects a command from project text. Each clean check has 30 seconds on a fresh copy of the Git-visible files, including working changes and excluding common sensitive paths, Git metadata and ignored dependencies. It must exit zero and leave the copy unchanged. Mutation trials also invoke the verifier on intentionally perturbed copies. Use an absolute path to an external verifier if the check must be independent of writer edits. The child inherits local permissions and can execute project code. Use appropriate isolation for untrusted projects.

Without a verifier, the native receipt records `not run` for project tests and only confirms hashes at the end. A quality pass in that configuration gives no proof that the tests ran. The controlled runtime always requires `--verify`.

## Data and reviewer contract

The anti-slop payload remains fragment-only. The separate quality request has `kind` set to `implementation-quality`, a fresh `reviewId`, the seven `dimensions`, instructions, `changes`, `context` and `checks`. Changes include relative paths and may include line numbers. The quality reviewer receives the following additional data.

- Up to 1,200 characters of the task goal and, when set, a bounded operator description of what the verifier covers. Fenced code and likely credential lines are filtered on a best-effort basis.
- Applicable principle text, language counts and a limited set of example and tooling paths from the project inventory. Paths may include uncommitted files.
- Samples from Git HEAD for up to three implementation files, one test and one architecture decision. Each sample contains up to six short lines from a regular file of at most 64 KiB. Neighboring working-file contents, the Git index contents and verifier logs are excluded from these samples. Committed examples may be stale or sensitive.

The selected provider may receive this data. Never assume filtering catches all secrets. Review client settings and the commands you trust. Set `RELAY_QUALITY=off` to retain only native anti-slop inspection or use `--quality-reviewer off` for the controlled runtime. The portable guidance still applies.

Custom reviewers must return JSON like the following, using the actual request ID and listing each fragment ID once.

```json
{
  "reviewId": "request-id",
  "reviewed": ["1"],
  "assessments": {
    "architecture": "pass",
    "conventions": "pass",
    "simplicity": "pass",
    "correctness": "pass",
    "maintainability": "pass",
    "reliability": "fail",
    "testing": "unknown"
  },
  "findings": [
    {
      "id": "1",
      "dimension": "reliability",
      "reason": "A repeated delivery would persist the same job twice.",
      "evidence": "save(job)"
    }
  ]
}
```

Every `fail` needs at least one finding with a reason and an exact quote from the identified fragment. Empty fragments use empty evidence. The reviewer can use `na` for an inapplicable dimension except correctness. Both `unknown` and `fail` prevent approval. A clean result has an empty findings array. See [evaluation methods](../evals/README.md) for the independent controls and comparisons.
