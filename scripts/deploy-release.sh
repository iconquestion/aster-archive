#!/bin/bash

set -euo pipefail
umask 077
export PATH=/usr/local/node/bin:/usr/bin:/bin

root=/var/www/aster-archive
service=aster-archive.service
host=www.iconquestion.com
switched=0
healthy=0

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

[[ $EUID == 0 && $# == 0 ]] || fail 'Run this entry point through the deployment account.'
exec 9>/run/aster-archive-cutover.lock
flock -n 9 || fail 'Another release holds the deployment lock.'

# The workflow allows two receiving attempts, each capped at 30 seconds.
upload_seconds=30
IFS=' ' read -r -n 256 -t 10 revision digest size upload_limit extra ||
  fail 'Expected a release header on stdin.'
[[ "$revision" =~ ^[a-f0-9]{40}$ &&
   "$digest" =~ ^[a-f0-9]{64}$ &&
   "$size" =~ ^[1-9][0-9]{0,8}$ &&
   ( -z "$upload_limit" || "$upload_limit" == "$upload_seconds" ) &&
   -z "$extra" ]] || fail 'Invalid release header.'
(( size <= 134217728 )) || fail 'Release archive exceeds 128 MiB.'

previous=$(readlink -- "$root/current")
[[ "$previous" =~ ^releases/[a-f0-9]{40}$ ]] || fail 'Invalid current release pointer.'
test "$(cat "$root/$previous/REVISION")" = "${previous#releases/}"
systemctl is-active --quiet "$service"
work=$(mktemp -d "$root/.deploy.XXXXXX")

point_current() {
  ln -sTf -- "$1" "$work/current.next" &&
    mv -Tf -- "$work/current.next" "$root/current"
}

wait_ready() {
  local expected="$1" pid attempt
  for attempt in {1..24}; do
    pid=$(systemctl show "$service" -p MainPID --value)
    if [[ "$pid" =~ ^[1-9][0-9]*$ ]] &&
       [[ "$(readlink -f "/proc/$pid/cwd" 2>/dev/null)" == "$root/$expected" ]] &&
       [[ "$(curl -fsS --max-time 1 http://127.0.0.1:8080/api/status 2>/dev/null)" == '{"message":"ok"}' ]]; then
      return 0
    fi
    sleep .25
  done
  printf 'Release %s did not become healthy.\n' "$expected" >&2
  return 1
}

smoke_level21() {
  local target="$1" filename=guest-guide.md resource=/api/guest-guide.md preload=fetch media=text/markdown
  if [[ -f "$root/$target/public/21-t8d0v9c2c4/overture.txt" ]]; then
    filename=/21-t8d0v9c2c4/overture.txt
    resource="$filename"
    media=text/plain
  elif [[ ! -f "$root/$target/src/levels/21/guest-guide.md" ]]; then
    # Preserve the smoke check for the previous same-origin release on rollback.
    filename=analytics.js
    resource=/api/analytics.js
    preload=script
    media=application/javascript
  fi

  curl -fsS --max-time 5 --http2 --resolve "$host:443:127.0.0.1" \
    "https://$host/api/21" -D "$work/early-hints.headers" -o "$work/early-hints.body" &&
    awk -v wanted="link: <$filename>; rel=preload; as=$preload" '
      { sub(/\r$/, "") }
      /^HTTP\/2 103( |$)/ { early = 1 }
      early == 1 && tolower($0) == wanted { link = 1 }
      /^HTTP\/2 200( |$)/ { final = early && link; early = 0 }
      END { exit !final }
    ' "$work/early-hints.headers" || return 1

  local resource_response
  resource_response=$(curl -fsS --max-time 5 --http2 --resolve "$host:443:127.0.0.1" \
    "https://$host$resource" -w '%{http_code} %{content_type}' -o "$work/hint-resource.body") &&
    [[ "$resource_response" == "200 $media"* && -s "$work/hint-resource.body" ]]
}

smoke() {
  local target="$1" media="$2"
  curl -fsS --max-time 4 --resolve "$host:443:127.0.0.1" \
    "https://$host/api/status" -o "$work/health" &&
    test "$(cat "$work/health")" = '{"message":"ok"}' || return 1
  curl -fsS --max-time 4 --http1.1 --resolve "$host:443:127.0.0.1" \
    -H 'Range: bytes=0-15' "https://$host/api/18" \
    -D "$work/range.headers" -o "$work/range.body" &&
    grep -q ' 206 ' "$work/range.headers" &&
    grep -Fqi "Content-Type: $media" "$work/range.headers" &&
    grep -qi '^Content-Range: bytes 0-15/[0-9]' "$work/range.headers" || return 1
  if [[ "$media" == text/plain ]]; then
    test "$(wc -c < "$work/range.body")" = 16 || return 1
  fi
  curl -fsS --max-time 4 --http1.1 --raw --resolve "$host:8443:127.0.0.1" \
    -H 'Connection: TE' -H 'TE: trailers' "https://$host:8443/api/17" \
    -D "$work/trailer.headers" -o "$work/trailer.body" &&
    grep -qi '^Trailer:' "$work/trailer.headers" &&
    grep -qi '^X-Never-Be-Apart:' "$work/trailer.body" || return 1
  smoke_level21 "$target" || return 1
  timeout 6 node - "$root/$target" "$host" <<'JS'
const WebSocket = require(process.argv[2] + '/node_modules/ws');
const ws = new WebSocket('wss://' + process.argv[3] + '/api/15/challenge', {
  handshakeTimeout: 3500,
  lookup(_hostname, options, callback) {
    if (options.all) callback(null, [{ address: '127.0.0.1', family: 4 }]);
    else callback(null, '127.0.0.1', 4);
  },
});
ws.once('message', (data) => {
  if (typeof JSON.parse(data.toString()).message !== 'string') process.exitCode = 1;
  ws.terminate();
});
ws.once('error', (error) => { console.error(error.message); process.exitCode = 1; });
JS
}

cleanup() {
  local status=$?
  trap - EXIT
  if (( switched && ! healthy )); then
    printf 'Release %s failed; restoring %s.\n' "$revision" "$previous" >&2
    if point_current "$previous" && systemctl restart "$service" &&
       wait_ready "$previous" && smoke "$previous" "$previous_media"; then
      printf 'Rollback verified.\n' >&2
    else
      printf 'Rollback could not be verified.\n' >&2
    fi
    status=1
  fi
  if [[ "$work" == "$root/.deploy."* && "$(readlink -e -- "$work")" == "$work" ]]; then
    rm -rf -- "$work"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

if timeout "$upload_seconds" python3 - "$size" "$upload_seconds" "$work/release.tar.gz" 3<&0 <<'PY'
import os
import select
import sys
import time

size, budget = map(int, sys.argv[1:3])
started = time.monotonic()
deadline = started + budget
last_sample = started
sample_bytes = received = slow_samples = 0
sample_interval = 10

with open(sys.argv[3], 'wb', buffering=0) as archive:
    while received < size:
        now = time.monotonic()
        if now >= last_sample + sample_interval:
            print(f'Release upload: {received} of {size} bytes in {now - started:.1f}s.', file=sys.stderr, flush=True)
            rate = (received - sample_bytes) / (now - last_sample)
            slow_samples = slow_samples + 1 if rate * (deadline - now) < size - received else 0
            if slow_samples == 2:
                print('Upload is too slow for the receiving deadline.', file=sys.stderr)
                sys.exit(75)
            last_sample, sample_bytes = now, received

        ready, _, _ = select.select([3], [], [], max(0, last_sample + sample_interval - now))
        if not ready:
            continue
        chunk = os.read(3, min(65536, size - received))
        if not chunk:
            print('Upload ended before the declared size was received.', file=sys.stderr)
            sys.exit(75)
        if archive.write(chunk) != len(chunk):
            raise OSError('Short write to the temporary release archive')
        received += len(chunk)

print(f'Release upload: {received} of {size} bytes in {time.monotonic() - started:.1f}s.', file=sys.stderr)
PY
then
  :
else
  upload_status=$?
  if [[ "$upload_status" == 75 || "$upload_status" == 124 ]]; then
    received=$(stat -c '%s' "$work/release.tar.gz")
    printf 'Release upload stopped: %s of %s bytes received (limit %ss).\n' "$received" "$size" "$upload_seconds" >&2
    printf 'Retryable upload failure before activation: %s\n' "$revision" >&2
    exit 75
  fi
  fail "Release upload failed with exit status $upload_status."
fi
printf '%s  %s\n' "$digest" "$work/release.tar.gz" | sha256sum -c --status - ||
  fail 'Release archive checksum mismatch.'

target="releases/$revision"
if [[ -e "$root/$target" || -L "$root/$target" ]]; then
  test "$(readlink -e -- "$root/$target")" = "$root/$target"
  test "$(cat "$root/$target/REVISION")" = "$revision"
else
  mkdir "$work/release"
  python3 - "$work/release.tar.gz" "$work/release" <<'PY'
import os
import sys
import tarfile

os.umask(0o022)
with tarfile.open(sys.argv[1], 'r:gz') as archive:
    def bounded_members():
        size = 0
        for count, member in enumerate(archive, 1):
            size += member.size
            if count > 20000 or size > 512 * 1024 * 1024:
                raise ValueError('Unpacked release exceeds the deployment limit')
            yield member

    archive.extractall(sys.argv[2], members=bounded_members(), filter='data')
PY
  test "$(cat "$work/release/REVISION")" = "$revision"
  test -f "$work/release/src/index.js"
  test -d "$work/release/node_modules"
  test ! -e "$work/release/config" && test ! -L "$work/release/config"
  test ! -e "$work/release/logs" && test ! -L "$work/release/logs"
  chmod 0755 "$work/release"
  install -d -m 0755 "$work/release/config"
  ln -s /etc/aster-archive/production.env "$work/release/config/.env"
  ln -s /var/log/aster-archive "$work/release/logs"
  mv -T -- "$work/release" "$root/$target"
fi
/usr/sbin/runuser -u aster-archive -- test -r "$root/$target/src/index.js"
/usr/sbin/runuser -u aster-archive -- test -r "$root/$target/node_modules/express/package.json"

if [[ "$previous" == "$target" ]]; then
  wait_ready "$target" && smoke "$target" text/plain ||
    fail 'The current release failed its checks.'
  printf 'Release %s is already healthy.\n' "$revision"
  exit 0
fi

previous_media=$(curl -fsS --max-time 4 --resolve "$host:443:127.0.0.1" \
  -H 'Range: bytes=0-15' -w '%{content_type}' -o /dev/null "https://$host/api/18")
case "$previous_media" in
  'text/plain'*) previous_media=text/plain ;;
  'application/json'*) previous_media=application/json ;;
  *) fail 'Existing Range response failed the release check.' ;;
esac
smoke "$previous" "$previous_media" || fail 'The current release failed its checks.'

switched=1
point_current "$target"
systemctl restart "$service"
wait_ready "$target"
smoke "$target" text/plain || fail 'The new release failed its protocol checks.'
healthy=1
printf 'Published %s; rollback release %s retained.\n' "$revision" "${previous#releases/}"
