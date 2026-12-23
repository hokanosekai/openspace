#!/usr/bin/env bash
# agents.sh: the agents found on this machine, one per line: "<option> <yes|no> <name>", yes when its openspace plugin is there. Only looks: no agent is started, no file is written.
set -euo pipefail
CLAUDE="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
has() { command -v "$1" >/dev/null 2>&1; }
names() { grep -qsF -- "$1" "${@:2}" && echo yes || echo no; } # a plugin the user turned off is named too: not one to suggest again
linked() { if [ -e "$1" ] || [ -L "$1" ]; then echo yes; else echo no; fi; }

if has claude; then echo "claude $(names '"openspace@openspace"' "$CLAUDE/settings.json" "$CLAUDE/plugins/installed_plugins.json") Claude Code"; fi
if has codex; then echo "codex $(names '[plugins."openspace@openspace"]' "${CODEX_HOME:-$HOME/.codex}/config.toml") Codex"; fi
if has antigravity || [ -d "$HOME/.gemini/antigravity" ]; then echo "antigravity $(linked "$HOME/.gemini/config/plugins/openspace") Antigravity"; fi
if has opencode; then echo "opencode $(linked "${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/openspace") OpenCode"; fi
