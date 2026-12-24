#!/bin/bash
set -euo pipefail
umask 077
export PATH=/usr/local/bin:/usr/local/node/bin:/usr/sbin:/usr/bin:/bin

root=/var/www/aster-archive
host=www.iconquestion.com
switched=0

fail() { echo "$*" >&2; exit 1; }

[[ $EUID == 0 && $# == 0 ]] || fail 'Use the restricted deployment account.'
cd "$root"
exec 9>/run/aster-archive-cutover.lock
flock -n 9 || fail 'Another release holds the deployment lock.'

IFS=' ' read -r -n 256 -t 10 revision digest size extra || fail 'Missing release header.'
[[ "$revision" =~ ^[a-f0-9]{40}$ && "$digest" =~ ^[a-f0-9]{64}$ &&
   "$size" =~ ^[1-9][0-9]{0,7}$ && -z "$extra" ]] || fail 'Invalid release header.'
(( size <= 16 * 1024 * 1024 )) || fail 'Archive exceeds 16 MiB.'

target="releases/$revision"
previous=$(readlink current)
# The manual migration used a 12-character directory and a full REVISION.
[[ "$previous" =~ ^releases/([a-f0-9]{12}|[a-f0-9]{40})$ ]] || fail 'Invalid release pointer.'
previous_sha=$(cat "$previous/REVISION")
[[ "$previous_sha" =~ ^[a-f0-9]{40}$ && "$previous_sha" == "${previous#releases/}"* ]] ||
  fail 'Invalid current revision.'
work=$(mktemp -d "$root/.deploy.XXXXXX")

pm2() {
  runuser -u aster-archive -- env PM2_HOME=/var/lib/aster-archive/.pm2 /usr/local/bin/pm2 "$@"
}

activate() {
  ln -sT -- "$1" "$work/current.next" &&
    mv -Tf -- "$work/current.next" current &&
    pm2 restart aster-archive
}

wait_ready() {
  local pid attempt
  for ((attempt=0; attempt<20; attempt++)); do
    pid=$(pm2 pid aster-archive 2>/dev/null || true)
    if [[ "$pid" =~ ^[1-9][0-9]*$ ]] &&
       [[ "$(readlink -f "/proc/$pid/cwd" 2>/dev/null)" == "$root/$1" ]] &&
       [[ "$(curl -fsS --max-time 1 http://127.0.0.1:8080/api/status 2>/dev/null)" == '{"message":"ok"}' ]]; then
      return 0
    fi
    sleep .5
  done
  echo "PM2 did not start $1" >&2
  return 1
}

smoke_level21() {
  local filename=/21-t8d0v9c2c4/overture.txt
  curl -fsS --max-time 5 --http2 --resolve "$host:443:127.0.0.1" \
    "https://$host/api/21" -D "$work/early-hints.headers" -o "$work/early-hints.body" &&
    awk -v wanted="link: <$filename>; rel=preload; as=fetch" '
      { sub(/\r$/, "") }
      /^HTTP\/2 103( |$)/ { early = 1 }
      early == 1 && tolower($0) == wanted { link = 1 }
      /^HTTP\/2 200( |$)/ { final = early && link; early = 0 }
      END { exit !final }
    ' "$work/early-hints.headers" || return 1

  local resource_response
  resource_response=$(curl -fsS --max-time 5 --http2 --resolve "$host:443:127.0.0.1" \
    "https://$host$filename" -w '%{http_code} %{content_type}' -o "$work/hint-resource.body") &&
    [[ "$resource_response" == "200 text/plain"* && -s "$work/hint-resource.body" ]]
}

smoke() {
  curl -fsS --max-time 4 --resolve "$host:443:127.0.0.1" \
    "https://$host/api/status" -o "$work/health" &&
    test "$(cat "$work/health")" = '{"message":"ok"}' || return 1
  curl -fsS --max-time 4 --http1.1 --resolve "$host:443:127.0.0.1" \
    -H 'Range: bytes=0-15' "https://$host/api/18" \
    -D "$work/range.headers" -o "$work/range.body" &&
    grep -q ' 206 ' "$work/range.headers" &&
    grep -Fqi "Content-Type: text/plain" "$work/range.headers" &&
    grep -qi '^Content-Range: bytes 0-15/[0-9]' "$work/range.headers" || return 1
  test "$(wc -c < "$work/range.body")" = 16 || return 1
  curl -fsS --max-time 4 --http1.1 --raw --resolve "$host:8443:127.0.0.1" \
    -H 'Connection: TE' -H 'TE: trailers' "https://$host:8443/api/17" \
    -D "$work/trailer.headers" -o "$work/trailer.body" &&
    grep -qi '^Trailer:' "$work/trailer.headers" &&
    grep -qi '^X-Never-Be-Apart:' "$work/trailer.body" || return 1
  smoke_level21 || return 1
  # Exercise WSS via local Nginx with the production SNI, without loading
  # application code or node_modules into this privileged process.
  timeout 6 node - "$host" <<'JS'
const https = require('node:https');
const host = process.argv[2];
process.exitCode = 1;
https.get({
  hostname: '127.0.0.1', port: 443, servername: host, path: '/api/15/challenge',
  headers: { Host: host, Upgrade: 'websocket', Connection: 'Upgrade',
    'Sec-WebSocket-Key': require('node:crypto').randomBytes(16).toString('base64'),
    'Sec-WebSocket-Version': '13' },
}).on('upgrade', (response, socket, head) => {
  let data = head.toString();
  function inspect() {
    if (response.statusCode === 101 && data.includes('"message":')) {
      process.exitCode = 0;
      socket.destroy();
    }
  }
  socket.on('data', chunk => { data += chunk.toString(); inspect(); });
  inspect();
});
JS
}

cleanup() {
  local status=$?
  trap - EXIT
  if (( switched )); then
    echo "Restoring $previous" >&2
    if activate "$previous" && wait_ready "$previous" && smoke; then
      echo 'Rollback verified.' >&2
    else
      echo 'Rollback could not be verified.' >&2
    fi
    status=1
  fi
  rm -rf -- "$work"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

archive="$work/release.tar.gz"
if ! timeout 30 head -c "$size" > "$archive" || [[ $(stat -c %s "$archive") != "$size" ]]; then
  echo 'Upload incomplete before activation.' >&2
  exit 75
fi
printf '%s  %s\n' "$digest" "$archive" | sha256sum -c --status - || fail 'Checksum mismatch.'
if [[ "$previous" == "$target" ]]; then
  wait_ready "$target"
  smoke
  exit 0
fi

if [[ ! -e "$target" ]]; then
  mkdir "$work/release"
  python3 - "$archive" "$work/release" <<'PY'
import sys
import tarfile

allowed = {'server.cjs', 'public', 'assets', 'REVISION', 'LICENSE', 'LICENSE-CC-BY-NC-SA-4.0', 'THIRD-PARTY.txt'}
with tarfile.open(sys.argv[1], 'r:gz') as archive:
    size = 0
    for count, item in enumerate(archive, 1):
        size += item.size
        if count > 10000 or size > 128 * 1024 * 1024:
            raise ValueError('Unpacked release exceeds limit')
        if item.name == '.' and item.isdir():
            continue
        name = item.name.removeprefix('./')
        if name.split('/')[0] not in allowed or '..' in name.split('/') or not (item.isfile() or item.isdir()):
            raise ValueError('Unexpected archive member')
        archive.extract(item, sys.argv[2], filter='data')
PY
  test "$(cat "$work/release/REVISION")" = "$revision"
  test -f "$work/release/server.cjs"
  test -f "$work/release/public/index.html"
  test -d "$work/release/assets"
  chmod -R u=rwX,go=rX "$work/release"
  mv -T "$work/release" "$target"
fi
[[ $(readlink -e "$target") == "$root/$target" && $(cat "$target/REVISION") == "$revision" ]]
runuser -u aster-archive -- node --check "$root/$target/server.cjs"
switched=1
activate "$target"
wait_ready "$target"
smoke
switched=0
echo "Published $revision; rollback release $previous retained."

for dir in releases/*; do
  [[ "$dir" != "$previous" && "$dir" != "$target" && ! -L "$dir" ]] || continue
  [[ "$dir" =~ ^releases/([a-f0-9]{12}|[a-f0-9]{40})$ && -f "$dir/REVISION" ]] || continue
  [[ $(cat "$dir/REVISION") == "${dir#releases/}"* ]] || continue
  rm -rf -- "$dir"
done
