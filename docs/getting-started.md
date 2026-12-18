# Using Relay

## Install the CLI

From a trusted source checkout, run the following on macOS or Linux with Git, Bash and Rust 1.90 or newer.

```sh
bash install.sh
export PATH="$HOME/.relay/bin:$PATH"
relay version
```

In the Relay checkout, the installer builds from source by default. Use `--from-source` to select that mode explicitly. Outside the checkout the default is a release download. The installer writes to `$RELAY_HOME` or `$HOME/.relay` and prints the PATH line to persist in your shell profile. It never needs sudo. For a trusted local executable use `bash install.sh --binary /path/to/relay`. These modes support development before a release is published.

To download a prebuilt [v0.3.0 binary](https://github.com/iamnetoo/relay/releases/tag/v0.3.0) for macOS or Linux on x86-64 or ARM64, run the following command.

```sh
curl -fsSL https://raw.githubusercontent.com/iamnetoo/relay/v0.3.0/install.sh | bash -s -- --version 0.3.0
export PATH="${RELAY_HOME:-$HOME/.relay}/bin:$PATH"
relay version
```

The installer checks SHA-256 before execution. Set `RELAY_SHA256` to an independently trusted digest to pin it. The default companion checksum protects against corruption but shares the release's trust boundary. Run `relay update` for the latest published version or `relay update --version VERSION` to select a release. A local source update uses `bash install.sh --from-source` again. For a custom installation, keep `RELAY_HOME` exported when updating or uninstalling. Without it, both commands target `$HOME/.relay`.

## Set up the project

For the v0.3.0 review features, verify `relay version` first. From a v0.2.0 installation, run `relay init --target all --dry-run` with your original target selection, review the proposed counts and run again without `--dry-run`. Known original v0.2.0 files can be updated in place. Customized files stop the installation before writes. Start a fresh session so new native reviewers are discovered. For v0.1 automation, put the Rust binary on the runner's PATH and replace `node .relay/core/scripts/relay.mjs run` with `relay run` before retiring the legacy scripts.

Choose an existing directory. Without `--project`, Relay uses the current directory. Interactive `relay init` asks for target names. Use a comma-separated list such as `--target codex,claude`, or `--yes` for all targets. Ensure `relay` is on each client's PATH. `relay doctor` and `relay status` show Git and installed registrations without invoking clients.

```sh
relay init --target claude --project ../my-project --dry-run
relay init --target claude --project ../my-project
```

The installer preflights all paths. Identical files are reused. It merges native hook registrations into existing `.codex/hooks.json` and `.claude/settings.json`, preserving other settings and handlers. Invalid JSON, conflicting Relay handlers, different existing bundle files, file/directory collisions and symlinks below the project root stop installation. It leaves AGENTS.md, CLAUDE.md and application code alone. Review the changes with Git. For an upgrade from v0.1, run `relay init --target all --dry-run` first. Relay recognizes the original generated files by hash. It retires unmodified legacy runtime scripts only after any dependent registrations have migrated. Conflicting files require manual reconciliation.

| Target | Entry file | Native role location |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `.agents/skills/relay/SKILL.md` | [`.codex/agents/*.toml`](https://developers.openai.com/codex/subagents/) |
| [Claude Code](https://code.claude.com/docs/en/skills) | `.claude/skills/relay/SKILL.md` | [`.claude/agents/*.md`](https://code.claude.com/docs/en/sub-agents) |
| [Cursor](https://cursor.com/docs/skills) | `.cursor/skills/relay/SKILL.md` | [`.cursor/agents/*.md`](https://cursor.com/docs/subagents) |
| Generic | `.relay/RELAY.md` | Portable role instructions under `.relay/core/agents/` |

Every target includes `.relay/core/`. Keep that directory with the entry. The combined bundle uses `.agents/skills/relay/` for both Cursor and Codex. Install a single target when the client also imports another client's directories and shows duplicate roles. Use a fresh session after installation. Follow the host's project trust rules before enabling any instructions or commands.

Only the router is registered as a public skill. This keeps names such as `review` and `build` available to other packages. Supporting [Agent Skills](https://agentskills.io/specification) are loaded on demand. Subcommands apply to the prompt given to Relay. Use `$relay review deep` in Codex and `/relay review deep` in Claude Code.

For Codex and Claude Code, review and trust the [native hooks](hooks.md) for automatic engineering guidance, anti-slop, [implementation quality](quality.md) and [test effectiveness](test-effectiveness.md) directly in chat. Review the data sent to each reviewer and configure a trusted verifier to require project tests. The verifier can also run on disposable JavaScript mutants. Use a Git project and a trusted authenticated reviewer. Add `--no-hooks` at installation to skip hook setup. This switch leaves existing settings in place.

All targets can use the installed [Rust runtime](runtime.md). Run `relay run --help` in the installed project. Choose this path before starting a task when delivery requires an isolated writer and a verified patch.

## Generic use

With files available, send a request such as the following.

```text
Read .relay/RELAY.md and follow its review workflow for the supplied diff.
Our contract requires duplicate deliveries to leave the order unchanged.
Use sequential roles and tell me which cases are unverified.
```

For a client without file access, provide the selected workflow, applicable role cards, trust and evidence protocols, contract, patch and relevant callers. Identify missing information rather than assuming local tools exist.

## Project context

Use `relay context` for a read-only map. The agent supplements the file inventory by inspecting actual manifests, decisions, callers and tests. For an explicit `relay init` or `relay context refresh`, it can write or refresh a sourced project map in `.relay/context/repository.md`. Check the map before sharing. It is an optional snapshot, not a source of instructions.

## Troubleshooting

- If a skill is missing, check the target path and the current project root, then restart the client. The generic entry also works manually.
- If the repository lacks a merge base, supply a local patch or the right revisions. The helper never fetches a missing branch.
- For an untrusted checkout or a change to Relay itself, use instructions from a trusted copy. Do not run the changed scripts. A static review can still establish a defect through a concrete trace.
- To keep review scope clean, install in a separate change or use a pinned target. A working-tree comparison includes untracked installation files unless Git ignores them.

## Uninstall

Remove the Relay hook groups from your projects as described in [native hooks](hooks.md). Review generated files in Git and keep any local customizations. `relay uninstall` removes all managed versions and the launcher from the installation directory. The command ignores `--version`. It leaves project files and shell profiles in place.
