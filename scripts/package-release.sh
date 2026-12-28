#!/usr/bin/env bash
# 将 dist/ 归档为 $RUNNER_TEMP/aster-release/aster-archive-<SHA>.tar.gz 并生成自检通过的 .sha256，
# 打包前核对 dist/REVISION 与 GITHUB_SHA、git HEAD 三者一致。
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
