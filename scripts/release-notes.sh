#!/usr/bin/env bash
# Prints the CHANGELOG section of a tag (v1.2.3). Fails when a plugin.json has another version or the section is missing.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
VERSION="${1#v}"
for FILE in .claude-plugin/plugin.json agents/antigravity/plugin.json agents/codex/plugins/openspace/.codex-plugin/plugin.json; do
  FOUND="$(jq -r .version "$FILE")"
  if [ "$FOUND" != "$VERSION" ]; then echo "$FILE is at $FOUND, the tag says $VERSION" >&2; exit 1; fi
done
NOTES="$(awk -v title="## $VERSION" '$0 == title { on = 1; next } /^## / { on = 0 } on' CHANGELOG.md)"
if [ -z "${NOTES//[[:space:]]/}" ]; then echo "CHANGELOG.md has no section $VERSION" >&2; exit 1; fi
printf '%s\n' "$NOTES" | sed '/./,$!d'
