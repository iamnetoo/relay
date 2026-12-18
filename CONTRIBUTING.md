# Contributing to Relay

Use Rust 1.90 or later, Cargo, Git and a POSIX shell. The lockfile pins builds. The tests run in disposable projects and need no provider account.

```sh
cargo fmt --all --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo run --locked -- validate
cargo run --locked -- eval offline
cargo run --locked -- build
```

The [offline suites](evals/README.md) exercise the native hooks and implementation gates. The client integration test supplies its own executables on a restricted PATH. Keep paid runs outside the default suite. Use the [benchmark guide](evals/quality/README.md) to compare implementations.

Edit the source Markdown and adapters. Cargo embeds them using [build.rs](build.rs). Regenerate disposable overlays in `dist/` with `relay build`. Keep one skill per `skills/<name>/SKILL.md` with matching name and concise description. Add routes to the public router. Place shared behavioral rules in protocols and decision triggers under the relevant principle index.

A role file starts with a heading followed by a one-line description and the role instructions. Every reviewer needs a question, evidence requirement and a way to reject a false positive. When changing behavior add a positive example and a nearby case that should stay clean. Keep fixtures synthetic and runnable without network access.

## Release assets

Run `bash scripts/package.sh` on each supported release host. The script builds a locked release and emits a native executable, its SHA-256 checksum and `relay-version` under `target/release-assets/`. Attach the assets for all platforms to the corresponding GitHub release before advertising the download command. Keep the version in Cargo.toml, Cargo.lock and install.sh aligned.
