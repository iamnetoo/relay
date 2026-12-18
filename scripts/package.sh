#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
target=$(rustc -vV | awk '/^host:/ {print $2}')
case "$target" in
  aarch64-apple-darwin|x86_64-apple-darwin|x86_64-unknown-linux-gnu|aarch64-unknown-linux-gnu) ;;
  *) echo "Unsupported release host $target" >&2; exit 2 ;;
esac
cargo build --locked --release --bin relay --target "$target"
dir=${CARGO_TARGET_DIR:-target}
out="$dir/release-assets"
mkdir -p "$out"
cp "$dir/$target/release/relay" "$out/relay-$target"
cd "$out"
"./relay-$target" version | awk '{print $2}' > relay-version
if command -v sha256sum >/dev/null; then
  sha256sum "relay-$target" > "relay-$target.sha256"
else
  shasum -a 256 "relay-$target" > "relay-$target.sha256"
fi
