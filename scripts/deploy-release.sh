#!/bin/bash
# 生产服务器接收并上线发布包的入口脚本（安装路径：/usr/local/sbin/aster-archive-deploy）。
# 由 aster-deploy 的 SSH 强制命令以 root 无参调用；修改本文件后需手动同步安装到服务器。
set -euo pipefail
umask 077
export PATH=/usr/local/bin:/usr/local/node/bin:/usr/sbin:/usr/bin:/bin

root=/var/www/aster-archive
switched=0

fail() { echo "$*" >&2; exit 1; }

# 1. 抢占部署互斥锁，并从 SSH 标准输入首行读取 <revision> <sha256> <size>（上限 16 MiB）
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

# 2. 切换软链、重启 PM2、轮询本机 /api/status 验收，以及切换后失败自动回滚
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

cleanup() {
  local status=$?
  trap - EXIT
  if (( switched )); then
    echo "Restoring $previous" >&2
    if activate "$previous" && wait_ready "$previous"; then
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

# 3. 接收压缩包并校验 SHA-256（未切版前上传中断返回 75，供 CI 重试一次）
archive="$work/release.tar.gz"
if ! timeout 30 head -c "$size" > "$archive" || [[ $(stat -c %s "$archive") != "$size" ]]; then
  echo 'Upload incomplete before activation.' >&2
  exit 75
fi
printf '%s  %s\n' "$digest" "$archive" | sha256sum -c --status - || fail 'Checksum mismatch.'
if [[ "$previous" == "$target" ]]; then
  wait_ready "$target"
  exit 0
fi

# 4. 按文件白名单解压到 releases/<SHA> 并预检入口语法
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
# 5. 原子切换 current 软链、重启并验收通过后，仅保留当前版与上一版
switched=1
activate "$target"
wait_ready "$target"
switched=0
echo "Published $revision; rollback release $previous retained."

for dir in releases/*; do
  [[ "$dir" != "$previous" && "$dir" != "$target" && ! -L "$dir" ]] || continue
  [[ "$dir" =~ ^releases/([a-f0-9]{12}|[a-f0-9]{40})$ && -f "$dir/REVISION" ]] || continue
  [[ $(cat "$dir/REVISION") == "${dir#releases/}"* ]] || continue
  rm -rf -- "$dir"
done
