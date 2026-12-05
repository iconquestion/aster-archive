#!/usr/bin/env bash

set -euo pipefail

if [[ $# -ne 2 ]]; then
  printf 'Usage: %s <commit> <output-directory>\n' "$0" >&2
  exit 2
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
revision="$(git -C "$repo_root" rev-parse --verify --end-of-options "$1^{commit}")"
output_dir="$2"
archive="aster-archive-$revision.tar.gz"
staging="$(mktemp -d)"
trap 'rm -rf -- "$staging"' EXIT

mkdir -- "$staging/release"
git -C "$repo_root" archive "$revision" -- \
  src public test status jest.config.js \
  package.json package-lock.json LICENSE LICENSE-CC-BY-NC-SA-4.0 |
  tar -xf - -C "$staging/release"

(
  cd "$staging/release"
  npm ci --include=dev --no-audit --no-fund
  printf '%s\n' "$revision" > REVISION
)
(
  cd "$staging"
  tar -czf "$archive" -C release .
  sha256sum "$archive" > "$archive.sha256"
)

mkdir -p -- "$output_dir"
mv -- "$staging/$archive" "$staging/$archive.sha256" "$output_dir/"
