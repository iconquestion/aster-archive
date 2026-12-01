#!/usr/bin/env bash

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root/wasm/level23"
cargo build --locked --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/aster_level23_archive.wasm \
  "$repo_root/public/23-f6y5v4v0k0/archive.wasm"
