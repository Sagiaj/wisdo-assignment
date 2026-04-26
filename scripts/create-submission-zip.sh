#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUTPUT_NAME="${1:-wisdo-assignment.zip}"
STAGING_DIR="$(mktemp -d)"
PACKAGE_DIR="$STAGING_DIR/wisdo"

cleanup() {
  rm -rf "$STAGING_DIR"
}

trap cleanup EXIT

mkdir -p "$PACKAGE_DIR"

INCLUDE_PATHS=(
  "README.md"
  ".env.example"
  "Dockerfile"
  "docker-compose.yml"
  "nginx.conf"
  "package.json"
  "package-lock.json"
  "tsconfig.json"
  "src"
  "test"
  "scripts"
)

for path in "${INCLUDE_PATHS[@]}"; do
  if [[ -e "$ROOT_DIR/$path" ]]; then
    cp -R "$ROOT_DIR/$path" "$PACKAGE_DIR/"
  fi
done

(
  cd "$STAGING_DIR"
  rm -f "$ROOT_DIR/$OUTPUT_NAME"
  zip -rq "$ROOT_DIR/$OUTPUT_NAME" "wisdo"
)

echo "Created $ROOT_DIR/$OUTPUT_NAME"
