#!/usr/bin/env bash
set -euo pipefail
umask 077
root=${RELAY_HOME:-"$HOME/.relay"}
version=${RELAY_VERSION:-0.3.0}
source_build=0
local_binary=''
action=install
# A checkout can install before a release exists. Explicit release pins always use downloads.
if [[ $# == 0 && -z ${RELAY_VERSION:-} && -z ${RELAY_SHA256:-} && -n ${BASH_SOURCE[0]:-} ]]; then
  source_dir=$(dirname "${BASH_SOURCE[0]}")
  if [[ -f $source_dir/Cargo.lock && -f $source_dir/src/main.rs && -f $source_dir/Cargo.toml ]] &&
     grep -qx 'name = "relay-engineering"' "$source_dir/Cargo.toml"; then
    source_build=1
  fi
fi
while (($#)); do
  case "$1" in
    --version) version=${2#v}; shift ;;
    --from-source) source_build=1 ;;
    --binary) local_binary=$2; shift ;;
    --uninstall) action=uninstall ;;
    *) echo "Unknown argument $1" >&2; exit 2 ;;
  esac
  shift
done
[[ $root == /* && $root != / && ! -L $root && ! -L $root/bin && ! -L $root/versions ]] || exit 2
bin="$root/bin/relay"
if [[ -e $bin || -L $bin ]]; then
  [[ -L $bin && $(readlink "$bin") == ../versions/*/relay ]] || { echo "Refusing to replace $bin" >&2; exit 1; }
fi
if [[ $action == uninstall ]]; then
  [[ -L $bin ]] || exit 0
  rm "$bin"
  for dir in "$root"/versions/*; do
    if [[ -d $dir && ! -L $dir && -f $dir/.relay-install && ! -L $dir/.relay-install ]] && [[ $(cat "$dir/.relay-install") == relay ]]; then
      rm -f "$dir/relay" "$dir/.relay-install"
      rmdir "$dir" 2>/dev/null || true
    fi
  done
  echo 'Removed managed binaries. Project files and settings were preserved.'
  exit
fi
if ((source_build)) && [[ -n $local_binary ]]; then
  echo 'Choose either --from-source or --binary.' >&2
  exit 2
fi
if [[ $version == latest ]]; then
  version=$(curl --proto '=https' --proto-redir '=https' -fsSL https://github.com/iamnetoo/relay/releases/latest/download/relay-version)
fi
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
mkdir -p "$root/bin" "$root/versions"
stage=$(mktemp -d "$root/.install.XXXXXX")
trap 'rm -rf "$stage"' EXIT
checksum(){
  if command -v sha256sum >/dev/null; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}
if [[ -n $local_binary ]]; then
  cp "$local_binary" "$stage/relay"
elif ((source_build)); then
  cd "$(dirname "${BASH_SOURCE[0]:-./install.sh}")"
  cargo build --locked --release --bin relay
  cp "${CARGO_TARGET_DIR:-target}/release/relay" "$stage/relay"
else
  case $(uname -s) in Darwin) os=apple-darwin;; Linux) os=unknown-linux-gnu;; *) echo 'Use a native build on this OS' >&2; exit 1;; esac
  case $(uname -m) in arm64|aarch64) arch=aarch64;; x86_64|amd64) arch=x86_64;; *) exit 1;; esac
  url="https://github.com/iamnetoo/relay/releases/download/v$version/relay-$arch-$os"
  fetch(){ curl --proto '=https' --proto-redir '=https' -fsSL "$1" -o "$2"; }
  fetch "$url" "$stage/relay"
  if [[ -z ${RELAY_SHA256:-} ]]; then
    fetch "$url.sha256" "$stage/checksum"
    RELAY_SHA256=$(awk 'NR==1 {print $1}' "$stage/checksum")
  fi
  [[ $RELAY_SHA256 =~ ^[a-f0-9]{64}$ && $(checksum "$stage/relay") == "$RELAY_SHA256" ]] || { echo 'Checksum mismatch' >&2; exit 1; }
fi
chmod 755 "$stage/relay"
[[ $("$stage/relay" version) == "relay $version" ]] || { echo 'Version mismatch' >&2; exit 1; }
dest="$root/versions/$version"
[[ ! -L $dest ]] || exit 1
if [[ ! -d $dest ]]; then
  mkdir "$dest"
  printf 'relay\n' > "$dest/.relay-install"
fi
[[ -f $dest/.relay-install && ! -L $dest/.relay-install && $(cat "$dest/.relay-install") == relay && ! -d $dest/relay ]] || exit 1
mv -f "$stage/relay" "$dest/relay"
ln -s "../versions/$version/relay" "$stage/link"
mv -f "$stage/link" "$bin"
printf 'Installed Relay %s. Add this line to your shell profile if needed\nexport PATH=%q:$PATH\n' "$version" "$root/bin"
