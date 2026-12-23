#!/usr/bin/env bash
# move-state.sh <old folder> <new folder>: until 0.11 the token and the saved office lived in the folder of Claude Code. Moves them once; a new folder that has a token is left alone.
set -euo pipefail
[ -f "$1/token" ] && [ ! -e "$2/token" ] || exit 0
mkdir -p "$2"
chmod 700 "$2"
for FILE in state.json token; do
  if [ -f "$1/$FILE" ]; then mv "$1/$FILE" "$2/$FILE"; fi
done
rmdir "$1" 2>/dev/null || true # something else in it: not ours to delete
echo "openspace: the token and the saved office moved from $1 to $2"
