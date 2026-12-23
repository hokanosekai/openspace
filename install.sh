#!/usr/bin/env bash
# Installs the openspace daemon for this user: ~/.local/share/openspace, ~/.local/bin/openspaced,
# ~/.local/bin/openspace-hook (the command the Codex and Antigravity hooks call) and a systemd --user unit,
# then starts it. Run it again after a mod update or a bun upgrade.
# Without an option it installs the daemon alone, and says which agents of this machine are not followed yet.
# One option per agent to follow: --claude, --codex, --antigravity, --opencode. None needs another. --all: every agent found.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="${XDG_DATA_HOME:-$HOME/.local/share}/openspace"
BIN="$HOME/.local/bin/openspaced"
UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
HOOK_BIN="$HOME/.local/bin/openspace-hook"
STATE="${OPENSPACE_DIR:-$HOME/.local/state/openspace}"

WITH_CLAUDE=0
WITH_CODEX=0
WITH_ANTIGRAVITY=0
WITH_OPENCODE=0
for ARG in "$@"; do
  case "$ARG" in
    --claude) WITH_CLAUDE=1 ;;
    --codex) WITH_CODEX=1 ;;
    --antigravity) WITH_ANTIGRAVITY=1 ;;
    --opencode) WITH_OPENCODE=1 ;;
    --all)
      while read -r AGENT _; do
        case "$AGENT" in
          claude) WITH_CLAUDE=1 ;;
          codex) WITH_CODEX=1 ;;
          antigravity) WITH_ANTIGRAVITY=1 ;;
          opencode) WITH_OPENCODE=1 ;;
        esac
      done < <(bash "$SRC/scripts/agents.sh")
      ;;
    *) echo "openspace: unknown option $ARG (known: --all, --claude, --codex, --antigravity, --opencode)" >&2; exit 2 ;;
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
# Built at every install: a link made by an earlier --opencode follows.
bash "$SRC/scripts/opencode-plugin.sh" "$BUN" "$SRC" "$DEST.new/opencode" "${OPENSPACE_PORT:-7477}" "$STATE/token"
rm -rf "$DEST"
mv "$DEST.new" "$DEST"

# Settings the daemon and `openspaced pair` must agree on: kept from install time.
WRAP_ENV=""
UNIT_ENV=""
for NAME in OPENSPACE_DIR OPENSPACE_PORT; do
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

# The command the Codex and Antigravity hooks call. They do not inherit our settings, so the port and the token file are written into it.
bash "$SRC/scripts/hook-wrapper.sh" "$HOOK_BIN" "$BUN" "$DEST/adapters/hook.ts" "${OPENSPACE_PORT:-7477}" "$STATE/token"

{
  cat <<UNIT
[Unit]
Description=openspace: live view of the coding agent sessions on this machine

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
systemctl --user stop openspaced.service 2>/dev/null || true # it saves the office when it stops
bash "$SRC/scripts/move-state.sh" "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/openspace" "$STATE"
systemctl --user enable openspaced.service
systemctl --user restart openspaced.service

if [ "$WITH_CLAUDE" = 1 ]; then
  if command -v claude >/dev/null 2>&1; then
    # marketplace add fails when another one has the name: plugin install decides the outcome
    timeout 60 claude plugin marketplace add "$SRC" </dev/null || echo "openspace: claude plugin marketplace add failed (already added?), trying plugin install anyway." >&2
    if timeout 60 claude plugin install openspace@openspace </dev/null; then
      echo "Claude Code: plugin installed. Run /reload-plugins in the sessions that are already open."
    else
      echo "openspace: the Claude Code plugin could not be installed (see above). The daemon is installed." >&2
    fi
  else
    echo "openspace: --claude given but claude is not on PATH, skipped." >&2
  fi
fi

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
  LINK="$HOME/.gemini/config/plugins/openspace"
  if bash "$SRC/scripts/link-plugin.sh" "$SRC/agents/antigravity" "$LINK"; then
    echo "Antigravity: plugin linked at $LINK. Restart Antigravity to load it."
  fi
fi

if [ "$WITH_OPENCODE" = 1 ]; then
  LINK="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/openspace"
  if bash "$SRC/scripts/link-plugin.sh" "$DEST/opencode" "$LINK"; then
    echo "OpenCode: plugin linked at $LINK. Restart the terminals that are already open to load it."
  fi
fi

echo "openspace installed. Open this link once in your browser:"
"$BIN" pair

FOUND=0
OPTIONS=""
NAMES=""
while read -r AGENT FOLLOWED NAME; do
  FOUND=1
  if [ "$FOLLOWED" = no ]; then
    OPTIONS+=" --$AGENT"
    NAMES+="${NAMES:+, }$NAME"
  fi
done < <(bash "$SRC/scripts/agents.sh")
if [ "$FOUND" = 0 ]; then
  echo "No agent found on this machine: the office stays empty until you install Claude Code, Codex, Antigravity or OpenCode, then run this again with --all."
elif [ -n "$OPTIONS" ]; then
  echo "Found on this machine but not in the office: $NAMES. To add: $SRC/install.sh$OPTIONS"
fi
