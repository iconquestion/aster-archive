#!/usr/bin/env bash
set -euo pipefail

# Only the release lives here. Module resolution must not reach the checkout.
tmp=$(mktemp -d)
cleanup() {
  if [[ -n ${pid:-} ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
mkdir -p "$tmp/releases"
cp -R dist "$tmp/releases/$(cat dist/REVISION)"
ln -s "releases/$(cat dist/REVISION)" "$tmp/current"
export LOGS_DIR="$tmp/logs"
node --no-global-search-paths --env-file=config/.env "$tmp/current/server.cjs" &
pid=$!
url=http://127.0.0.1:8080
curl -fs --retry 5 --retry-connrefused --retry-delay 1 "$url/api/status" -o "$tmp/health" || { cat "$tmp/logs/"*.log; exit 1; }
grep -Fxq '{"message":"ok"}' "$tmp/health"
curl -fsS "$url/" -o "$tmp/home"
grep -Fq 'Last Build' "$tmp/home"
curl -fsS "$url/08-c2x8m5q9nv/" -o "$tmp/index"
grep -Fq 'stack' "$tmp/index"
curl -fsS "$url/bootstrap/dist/css/bootstrap.css" -o "$tmp/css"
cmp "$tmp/css" node_modules/bootstrap/dist/css/bootstrap.css
curl -fsS "$url/js/md5.js" -o "$tmp/md5"
cmp "$tmp/md5" node_modules/js-md5/build/md5-lite.min.js
curl -kfsS --http1.1 --raw https://127.0.0.1:8443/api/17 -o "$tmp/trailer"
grep -Fiq 'X-Never-Be-Apart:' "$tmp/trailer"
timeout 5 node - <<'JS'
const ws = new WebSocket('ws://127.0.0.1:8080/api/15/challenge');
process.exitCode = 1;
ws.onmessage = ({ data }) => {
  if (typeof JSON.parse(data).message === 'string') process.exitCode = 0;
  ws.close();
};
JS
kill -TERM "$pid"
wait "$pid"
pid=
