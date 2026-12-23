#!/usr/bin/env bash
# opencode-plugin.sh <bun> <source> <out> <port> <token file>: builds the OpenCode plugin into one file, with the port and the path of the token (never the token) next to it.
set -euo pipefail
mkdir -p "$3"
"$1" build "$2/agents/opencode/tui.ts" --outfile "$3/tui.js" --target bun
PORT="$4" TOKEN_FILE="$5" "$1" -e 'await Bun.write(process.argv[1], JSON.stringify({ port: Number(process.env.PORT), tokenFile: process.env.TOKEN_FILE }) + "\n")' "$3/config.json"
