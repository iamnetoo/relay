# Test effectiveness review

Use the [native hooks](hooks.md) through the Relay skill, or the [controlled runtime](runtime.md) with quality checks enabled. The portable [protocol](../protocols/test-effectiveness.md) covers other clients. Direct skill use needs no wrapper command. Reinstall updated bundles and review the longer Stop timeout before enabling them.

## What runs

1. The writer identifies invariants and designs examples that distinguish correct behavior from plausible mistakes.
2. After clean verification, the [review scheduler](performance.md) starts independent checks of the surviving task fragments. With a configured verifier, it tries supported mutations on separate private copies with bounded concurrency. Without a verifier it records `not run` and still runs the independent test review.
3. A fresh reviewer challenges the task tests, including plausible faults beyond the mechanical probes. It must account for every surviving probe. It receives the bounded goal, verification status and optional description, fragment IDs, relative paths, changed text, removal counts, available line numbers and operator trial results. The test review payload excludes committed samples, neighboring source, removed text and verifier output.
4. Confirmed gaps request distinguishing assertions. The writer can strengthen tests within scope. A new edit invalidates earlier reviews. Inconclusive or malformed evidence blocks approval. A final clean verifier run and freshness checks are required when a verifier is configured. Native enforcement ends without approval after three unsuccessful attempts.

When the writer edits only recognized test files, Relay repeats verification and the mutation trials. The new reviewer must revisit each unresolved example, assess all current survivors and look for regressions in the tests. A change to implementation fragments, goal, public contract, verifier or reviewer starts a fresh challenge. The native session retains the unresolved hypotheses as untrusted data. Its optional trace records only counts and review metadata.

A test can match the correct answer by accident. For example, checking only values above and below an inclusive boundary leaves the exact threshold untested. A mutant replacing `>=` with `>` can reveal this gap. A survivor can also be equivalent on the valid domain. The reviewer must explain that case before approval.

## Configuration and trust

By default the test reviewer uses the quality review command. A normal clean implementation uses three reviewer invocations. Corrections can repeat them. The configured verifier can run up to twelve times per attempt, including the clean checks. For a trusted Node project with self-contained tests, set the following variables before starting the client.

```sh
export RELAY_QUALITY_VERIFY='["node","--test","test/limits.test.mjs"]'
export RELAY_QUALITY_VERIFY_DESCRIPTION='Run the boundary checks against the public limit predicate.'
export RELAY_TEST_CONTRACT='The accepted range includes both endpoints.'
```

Use a deterministic test command. Keep network access, credentials and live services away from the verifier. Private copies isolate working files. The verifier still has the operating system permissions of its caller. It can run deliberately changed behavior. Use `RELAY_MUTATIONS=off` or `--no-mutations` when that would be unsafe. Test review remains active. To use an independent adapter, set `RELAY_TEST_REVIEWER` or pass `--test-reviewer` with a CLI name or a trusted JSON argument array. Use `off` for either option to disable the test stage. Disabling the automatic quality layer also disables the test stage.

## Scope and limitations

Relay only replaces a whole supported operator inside a single attributed insertion or replacement. It never applies a reviewer's code, path or offset. A mixed line can contain multiple owned fragments. The current text must match the recorded range. Reverted edits, deletions, pure renames and gaps in edit attribution never become mutation targets. Review-only work and documentation-only changes skip this stage.

The built-in probe selector recognizes comparison boundaries, strict equality, logical conjunction and disjunction, and Math minimum and maximum calls in JavaScript files. It skips common test and fixture paths. The selector uses lexical heuristics and samples up to ten locations from the first 512 candidates. It cannot cover every JavaScript construct. Other languages and test-only edits still receive the independent review.

Each verifier invocation sees a disposable project copy so that unchanged callers and dependencies can work. It can run existing tests as controls. A rejection by that command does not prove which test caught a fault. The external benchmark measures the submitted tests separately. Keep the test command narrow when attributing results to a specific suite.

| Outcome | Interpretation |
| --- | --- |
| `survived` | The verifier returned zero on the mutated copy. The reviewer must show a gap, explain equivalence or report uncertainty. |
| `rejected` | The verifier returned one. This is a command outcome and may include runtime failures. |
| `invalid` | The mutated copy failed the local syntax check. No detection credit is given. |
| `not run` or `no eligible operators` | Mutation execution was disabled, missing a command or unable to find an eligible operator. |

Other exit codes, timeouts, copy modifications or stale evidence prevent approval. The mutation phase budgets up to 45 seconds overall and ten seconds per verifier invocation. A shorter runtime timeout reduces the budget. The native trace stores counts, decisions and review IDs. The [external evaluation](../evals/quality/README.md) reports hidden mutation detection separately.

## Adapter response

The JSON request has kind `test-effectiveness`. Return the current review ID, each fragment ID exactly once in `reviewed`, one or more challenges and one evidence-backed finding per gap. An example response follows.

```json
{
  "reviewId": "request-id",
  "reviewed": ["1", "2"],
  "challenges": [{
    "id": "1",
    "probe": "1",
    "invariant": "The minimum is inclusive.",
    "fault": "A strict comparison rejects the minimum.",
    "example": "At the minimum of 10, eligibility should be true.",
    "verdict": "gap"
  }],
  "findings": [{
    "id": "1",
    "reason": "Assert that a value of 10 is eligible.",
    "evidence": ">= 10"
  }]
}
```

Use the exact fragment text for the evidence excerpt. Empty fragments require empty evidence. Use one `probe` string per surviving mutation and omit it on semantic challenges. Allowed verdicts are `covered`, `gap`, `equivalent`, `unknown` and `na`. A survivor cannot be marked covered or inapplicable. The host checks IDs, survivor coverage and evidence. The semantic judgment is still fallible.

The request's `recheck` array is empty on the first review. On follow-up it holds the key, invariant, fault and distinguishing example for each unresolved case. Echo each key exactly once in the `recheck` field of a challenge using a current fragment ID. A challenge can cover both a recheck and a surviving probe. Skipping an obligation or returning `na` for it blocks approval.

## Calibration and scope

Use the [calibration criteria](../protocols/test-effectiveness.md) when challenging tests. A gap is blocking. For built-in reviewers its challenge must also supply nonempty strings `expected`, `incorrect` and `missedBy`. The runtime checks that the first two differ and that each gap has a matching finding with fragment evidence. The truth of the explanation still requires judgment. Older custom adapters retain their existing schema. A `suggestion` is optional additional coverage and cannot discharge a surviving probe or recheck. Unknowns block. Equivalent probes must still be addressed individually.

The [isolated evaluation](../evals/quality/calibration.mjs) checks six synthetic scenarios independently of writer quality. It treats a missing or malformed response as inconclusive. The scorer distinguishes a genuine blocking gap from an unknown verdict.
