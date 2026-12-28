#!/usr/bin/env bash
# 为 CI 测试准备临时环境：生成 7 天自签名 TLS 证书（config/.ci-tls/）并写入 config/.env（8080/8443）。

set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

mkdir -p "$repo_root/config/.ci-tls"

openssl req \
  -x509 \
  -newkey rsa:2048 \
  -nodes \
  -keyout "$repo_root/config/.ci-tls/key.pem" \
  -out "$repo_root/config/.ci-tls/cert.pem" \
  -days 7 \
  -subj "/CN=localhost"

cat > "$repo_root/config/.env" <<EOF
HTTP_PORT=8080
HTTPS_PORT=8443
APP_ORIGIN=https://localhost:8443
TLS_KEY_PATH=$repo_root/config/.ci-tls/key.pem
TLS_CERT_PATH=$repo_root/config/.ci-tls/cert.pem
EOF
