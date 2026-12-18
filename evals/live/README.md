# Direct skill evaluation

The [Rust harness](../../src/evals/live.rs) installs Relay into temporary Git projects. It asks the client to use `$relay` in Codex or `/relay` in Claude Code. The controlled `relay run` command is never invoked.

```sh
relay eval live --host all --scenario clean --scenario reinspect --dry-run
```

This prepares projects, registrations and protected snapshots. It starts no provider processes and cannot validate authentication or client behavior. `cargo test --test client` exercises the complete CLI protocol with private, local client doubles and a restricted PATH.

## Opt-in paid sessions

Only replace `--dry-run` with `--live` when you want to run authenticated CLIs. Each writing session may trigger multiple independent reviewer calls. Choose `--host codex`, `--host claude` or `--host all`. The default reviewer is the same client. `--reviewer all` adds both reviewer choices. Narrow a run by repeating `--scenario NAME`. Without a scenario the [full suite](scenarios.json) runs. `--model`, `--reviewer-model`, `--repeat`, `--timeout` in milliseconds and `--report FILE` are optional.

| Scenarios | Evidence |
| --- | --- |
| build, clean, early-stop | A task armed by the skill, a paired edit and a successful Stop |
| dirty, same-line | Only attributable fragments reach inspectors |
| wrapper, comment, reinspect | Clean final content and a distinct reinspection for the forced draft |
| guard | The authorization guard survives |
| concurrent, reviewer-failure | The injected failure prevents approval |
| delegated | A worker edit reaches the parent |
| read-only, hooks-off | No reviewer request |

The skill contains a random identifier absent from the prompt. The fixture also contains staged, unstaged and untracked work. The observer checks fragments against the expected delta, rejects leaks before forwarding and records request IDs and coverage. An independent check compares protected files, HEAD, index and the final export. The cases impose a narrow synthetic format. Equivalent implementations can fail this fixture.

On real Codex runs, host discovery uses a disposable configuration and trusts only matching project commands, matchers and hashes. Claude uses project settings. Errors in discovery, invalid receipts and missing evidence invalidate the run. A prepared session is never evidence of a successful model invocation.
