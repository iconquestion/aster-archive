#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
revision=$(cat dist/REVISION)
[[ "$revision" == "$GITHUB_SHA" && "$revision" == "$(git rev-parse HEAD)" ]]
archive="aster-archive-$revision.tar.gz"
output="$RUNNER_TEMP/aster-release"
mkdir -p "$output"
tar -czf "$output/$archive" -C dist .
cd "$output"
sha256sum "$archive" > "$archive.sha256"
sha256sum -c "$archive.sha256"
