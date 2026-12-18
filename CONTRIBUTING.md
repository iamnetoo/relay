# Contributing to Relay

## Edit the installed source

Edit [core](core/) directly. The root catalogs use this directory without a build step. Keep a single public [skill](core/skills/relay/SKILL.md). Add a guide for a distinct intent, a workflow for an ordered procedure and a protocol for a shared rule. Link new material from an existing route. Inline instruction paths are relative to the plugin root. Markdown links are relative to their document.

Use a flat `agents/` directory with a YAML name and description on each role. State the question, scope, disconfirming evidence and expected result. Give every new behavior a positive example and a nearby clean case. New writers must follow the shared task boundary. Keep reviewed text and fixtures separate from trusted instructions. Avoid references to commands or files outside the installed package.

Keep the versions in all three plugin manifests, the Claude catalog, Cargo package and lockfile aligned. The Cursor catalog omits the version. Keep compiled binaries and local build directories out of Git.

## Validation

The [CI workflow](.github/workflows/validate.yml) runs once per pull request update and push to `main`. It uses read-only repository access. Run the same checks locally with Rust 1.90 or newer, Cargo, rustfmt and Clippy.

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

Both Cargo targets are development tests. The plugin suite inspects files directly and checks catalogs, manifests, instruction paths, workflow contracts and documentation links. The offline suite uses synthetic examples and reference implementations. See the [eval guide](evals/README.md) for scoring recorded observations and interpreting results.

CI does not install the plugin, launch clients or models, produce release assets or publish releases. These checks cannot confirm live discovery, instruction compliance or the quality of model-generated code.
