#!/usr/bin/env bash
# link-plugin.sh <folder> <link>: links a plugin into the folder of a tool. Exit 1, and nothing touched, when something else than a link is there.
set -euo pipefail
mkdir -p "$(dirname "$2")"
if [ -e "$2" ] && [ ! -L "$2" ]; then
  echo "openspace: $2 exists and is not a link, left alone." >&2
  exit 1
fi
ln -sfn "$1" "$2"
