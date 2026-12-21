#!/usr/bin/env bash
# Writes the openspace-hook wrapper. Usage: hook-wrapper.sh <out> <bun> <hook.ts> <port> <token-file>
# The wrapper must `exec` Bun: the hook's parent process is the tool's host (codex app-server, language_server), and the daemon uses its pid for liveness.
set -euo pipefail
[ "$#" -eq 5 ] || { echo "usage: hook-wrapper.sh <out> <bun> <hook.ts> <port> <token-file>" >&2; exit 2; }
OUT="$1"
BUN="$2"
HOOK="$3"
PORT="$4"
TOKEN_FILE="$5"
mkdir -p "$(dirname "$OUT")"
{
  echo '#!/usr/bin/env bash'
  printf 'export OPENSPACE_PORT=%q\n' "$PORT"
  printf 'export OPENSPACE_TOKEN_FILE=%q\n' "$TOKEN_FILE"
  printf 'exec %q %q "$@"\n' "$BUN" "$HOOK"
} > "$OUT"
chmod 755 "$OUT"
