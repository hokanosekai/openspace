#!/usr/bin/env bash
# Installs the openspace daemon for this user: ~/.local/share/openspace, ~/.local/bin/openspaced,
# ~/.local/bin/openspace-hook (the command the Codex and Antigravity hooks call) and a systemd --user unit,
# then starts it. Run it again after a mod update or a bun upgrade.
# Options: --codex adds the Codex plugin, --antigravity adds the Antigravity plugin.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/openspace"
BIN="$HOME/.local/bin/openspaced"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
HOOK_BIN="$HOME/.local/bin/openspace-hook"

WITH_CODEX=0
WITH_ANTIGRAVITY=0
for ARG in "$@"; do
  case "$ARG" in
    --codex) WITH_CODEX=1 ;;
    --antigravity) WITH_ANTIGRAVITY=1 ;;
    *) echo "openspace: unknown option $ARG (known: --codex, --antigravity)" >&2; exit 2 ;;
  esac
done

BUN=""
for CANDIDATE in "$(mise which bun 2>/dev/null || true)" "$(command -v bun || true)"; do
  [ -n "$CANDIDATE" ] && [ -x "$CANDIDATE" ] || continue
  # Ask bun itself: a mise shim answers with the real binary path, a plain bun with its own.
  REAL="$("$CANDIDATE" -e 'process.stdout.write(process.execPath)' 2>/dev/null || true)"
  case "$REAL" in
    */shims/*|"") continue ;;
  esac
  if [ -x "$REAL" ] && [ "$(basename "$REAL")" = "bun" ]; then BUN="$REAL"; break; fi
done
if [ -z "$BUN" ]; then
  echo "openspace: no runnable bun found. Install bun (mise or standalone) and run this again." >&2
  exit 1
fi

rm -rf "$DEST.new"
mkdir -p "$DEST.new"
cp -R "$SRC/daemon" "$SRC/shared" "$SRC/adapters" "$DEST.new/"
find "$DEST.new" -name '*.spec.ts' -delete
rm -f "$DEST.new/adapters/testkit.ts"
"$BUN" build "$SRC/web/main.ts" --outdir "$DEST.new/dist" --target browser --minify
cp "$SRC/web/index.html" "$SRC/web/style.css" "$DEST.new/dist/"
rm -rf "$DEST"
mv "$DEST.new" "$DEST"

# Settings the daemon, `openspaced pair` and the mod must agree on: kept from install time.
WRAP_ENV=""
UNIT_ENV=""
for NAME in CLAUDE_CONFIG_DIR OPENSPACE_PORT; do
  VALUE="${!NAME:-}"
  [ -n "$VALUE" ] || continue
  WRAP_ENV+="export $NAME=$(printf '%q' "$VALUE")"$'\n'
  UNIT_ENV+="Environment=\"$NAME=$VALUE\""$'\n'
done

mkdir -p "$(dirname "$BIN")" "$UNIT_DIR"
{
  echo '#!/usr/bin/env bash'
  printf '%s' "$WRAP_ENV"
  echo "exec \"$BUN\" \"$DEST/daemon/main.ts\" \"\$@\""
} > "$BIN"
chmod 755 "$BIN"

# The command the Codex and Antigravity hooks call. They do not inherit CLAUDE_CONFIG_DIR, so the port and the token file are written into it.
bash "$SRC/scripts/hook-wrapper.sh" "$HOOK_BIN" "$BUN" "$DEST/adapters/hook.ts" "${OPENSPACE_PORT:-7477}" "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/openspace/token"

{
  cat <<UNIT
[Unit]
Description=openspace: live view of local Claude Code sessions

[Service]
ExecStart=$BUN $DEST/daemon/main.ts
Restart=on-failure
NoNewPrivileges=yes
PrivateTmp=yes
UNIT
  printf '%s' "$UNIT_ENV"
  cat <<UNIT

[Install]
WantedBy=default.target
UNIT
} > "$UNIT_DIR/openspaced.service"

systemctl --user daemon-reload
systemctl --user enable openspaced.service
systemctl --user restart openspaced.service

if [ "$WITH_CODEX" = 1 ]; then
  if command -v codex >/dev/null 2>&1; then
    # stdin closed and a timeout: `codex plugin` has been seen to hang
    # marketplace add fails when the marketplace is already there: plugin add decides the outcome
    timeout 60 codex plugin marketplace add "$SRC/agents/codex" </dev/null || echo "openspace: codex plugin marketplace add failed (already added?), trying plugin add anyway." >&2
    if timeout 60 codex plugin add openspace@openspace </dev/null; then
      echo "Codex: plugin added. Open /hooks in Codex and trust the openspace hooks: they stay inert until you do."
    else
      echo "openspace: the Codex plugin could not be added (see above). The daemon is installed." >&2
    fi
  else
    echo "openspace: --codex given but codex is not on PATH, skipped." >&2
  fi
fi

if [ "$WITH_ANTIGRAVITY" = 1 ]; then
  PLUGINS="$HOME/.gemini/config/plugins"
  mkdir -p "$PLUGINS"
  if [ -e "$PLUGINS/openspace" ] && [ ! -L "$PLUGINS/openspace" ]; then
    echo "openspace: $PLUGINS/openspace exists and is not a link, left alone." >&2
  else
    ln -sfn "$SRC/agents/antigravity" "$PLUGINS/openspace"
    echo "Antigravity: plugin linked at $PLUGINS/openspace. Restart Antigravity to load it."
  fi
fi

echo "openspace installed. Open this link once in your browser:"
"$BIN" pair
