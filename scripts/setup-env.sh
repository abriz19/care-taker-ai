#!/usr/bin/env bash
# Creates each app's .env from its .env.example. Existing files are kept.
set -euo pipefail
cd "$(dirname "$0")/.."

for app in backend web mobile; do
  target="apps/$app/.env"
  if [ -e "$target" ]; then
    echo "kept    $target"
  else
    cp "apps/$app/.env.example" "$target"
    echo "created $target"
  fi
done
