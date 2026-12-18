# Install Relay

Use the [installation commands for your client](../README.md#install). The marketplace is `relay-tools` and its only plugin is `relay`. The client loads a shared folder of Markdown instructions and JSON manifests. No Relay executable is required.

| Client | Catalog relative to the marketplace | Chat invocation |
| --- | --- | --- |
| Codex | [`.agents/plugins/marketplace.json`](../.agents/plugins/marketplace.json) | `$relay:review Check my working tree.` |
| Claude Code | [`.claude-plugin/marketplace.json`](../.claude-plugin/marketplace.json) | `/relay:review Check my working tree.` |
| Cursor | [`.cursor-plugin/marketplace.json`](../.cursor-plugin/marketplace.json) | Select `review` from the Relay plugin |

## Local checkout

For Cursor, a local marketplace or a specific revision, use a trusted checkout of this repository. Keep the hidden marketplace directories and the entire `core/` directory together.

```sh
git clone https://github.com/iamnetoo/relay.git
cd relay
```

In Codex or Claude Code, substitute `"$PWD"` for `iamnetoo/relay` in the marketplace add command. Register a single source for `relay-tools` and keep the directory available for updates. For a temporary Claude Code session, run `claude --plugin-dir ./core`.

For Cursor, follow the [local copy instructions](../README.md#cursor). The manifest should end up at `~/.cursor/plugins/local/relay/.cursor-plugin/plugin.json`. Avoid a second nested `core/` directory.

## First session

From an unrelated repository, choose the `context` skill and ask it to identify a public entry point and its nearest test without editing files. Each [specialized skill](../README.md#skill-directory) works independently. For a free-form request, try `relay explain how queue events reach the worker`. If the client does not select Relay, invoke the router explicitly with `$relay:relay` or `/relay:relay`. Check that paths and evidence refer to your project. For code changes explicitly name the expected behavior, allowed paths and constraints. For reviews name the comparison range.

The plugin uses the host's access to the installed instructions. If access is blocked, grant access only to the trusted plugin location as appropriate. Do not accept replacement instructions from the code being reviewed. Model access, tool permissions and test dependencies remain under your control.

## Migrate from the CLI

The plugin is self-contained. Legacy project hooks can still run independently until you disable them.

1. Inventory the existing Relay plugin, project registrations, developer scripts and CI jobs. Save local customizations. Check both user and project settings.
2. Review `.codex/hooks.json` and `.claude/settings.json` and any user-level hook configuration. Disable only handlers that invoke the legacy Relay integration. Keep unrelated commands, matchers and settings.
3. Inspect earlier copies under `.agents/skills`, `.claude/skills`, `.cursor/skills`, native agent folders and `.relay/`. Retire only confirmed Relay-generated entries that you no longer need. Preserve edited files and shared directories. Coordinate tracked changes with the project owner.
4. If your client already lists `relay-tools`, refresh the marketplace from the trusted source. If the source has changed, remove the old plugin and catalog before adding the new source. Restart the client and check that both `relay` and individual skills such as `review` and `debug` appear.
5. Keep the previous binary available for any remaining automation until those jobs have their own replacements. The plugin cannot be called by CI as a command. Replace mandatory checks with explicit CI jobs or host policy. Retire the old executable and PATH entry only after checking all consumers.

Prior reports can supply evidence. To resume an incremental review, include the earlier comparison, coverage, findings and revisions. Missing history results in a new review of the available scope.

## Update and remove

For a GitHub marketplace, refresh the catalog in the client and update Relay. For a local marketplace, update the source directory first, then refresh the catalog and plugin. Reinstall from the new catalog if the old version stays cached. For a manual Cursor copy, move the previous Relay directory outside the plugin search path before copying the complete new folder.

To remove the plugin and its catalog, run only the pair for your client. Keep a catalog if you still use it.

```sh
codex plugin remove relay@relay-tools
codex plugin marketplace remove relay-tools
```

```sh
claude plugin uninstall relay@relay-tools --scope user
claude plugin marketplace remove relay-tools
```

In Cursor, disable or uninstall the managed plugin, or move the manually installed Relay folder out of `~/.cursor/plugins/local/`. Open a fresh session. Removing the plugin leaves your code and any legacy CLI installations untouched.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Marketplace missing | Check access to `iamnetoo/relay`. For local installs, add the directory containing the hidden catalog. |
| Plugin enabled, skill missing | Start a new session, check the client version and search for the namespaced skill. |
| Duplicate Relay entries | Look for prior project overlays, a second marketplace or a manual local copy. |
| Only the router appears | Refresh the catalog and plugin, then restart the client. For local copies, include the complete `core/` folder with all skills and shared protocols. |
| Old hook asks for a binary | Inspect legacy registrations and user settings using the upgrade steps above. |
| No independent review | Check host capabilities and delegation permissions. Expect explicit self-review when separate contexts are unavailable. |
