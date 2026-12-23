#!/usr/bin/env bash
# move-state.sh <old folder> <new folder>: until 0.11 the token and the saved office lived in the folder of Claude Code. Moves them once; a new folder that has a token is left alone.
# A link to the token stays in the old folder: a Claude Code plugin that is still at 0.11 looks for it there only.
set -euo pipefail
[ -f "$1/token" ] && [ ! -L "$1/token" ] && [ ! -e "$2/token" ] || exit 0
mkdir -p "$2"
chmod 700 "$2"
for FILE in state.json token; do
  if [ -f "$1/$FILE" ]; then mv "$1/$FILE" "$2/$FILE"; fi
done
ln -s "$(cd "$2" && pwd)/token" "$1/token" || true
echo "openspace: the token and the saved office moved from $1 to $2"
