#!/usr/bin/env bash
# SYNQ installer (macOS / Linux / Git Bash).
#   Inside a clone:   ./install.sh [--host claude|codex|agents|all] [--no-build]
#   From anywhere:    curl -fsSL https://raw.githubusercontent.com/ProBob-code/SYNQ/main/install.sh | bash
set -euo pipefail

REPO="https://github.com/ProBob-code/SYNQ.git"
say()  { printf '\033[1;36m›\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31m✗\033[0m %s\n' "$*" >&2; exit 1; }

# Not inside a checkout (e.g. piped from curl)? Clone first, then run the real installer.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)"
if [ ! -f "$HERE/bin/synq.mjs" ]; then
  command -v git >/dev/null || die "git is required: https://git-scm.com/downloads"
  DEST="${SYNQ_HOME:-$HOME/synq}"
  if [ -d "$DEST/.git" ]; then say "Updating $DEST"; git -C "$DEST" pull --ff-only
  else say "Cloning SYNQ into $DEST"; git clone --depth 1 "$REPO" "$DEST"; fi
  exec bash "$DEST/install.sh" "$@"
fi
cd "$HERE"

BUILD=1; PASS=()
for a in "$@"; do case "$a" in --no-build) BUILD=0 ;; *) PASS+=("$a") ;; esac; done

command -v node >/dev/null || die "Node.js 22.13 or newer is required: https://nodejs.org"
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)' \
  || die "Node.js $(node -v) is too old — SYNQ needs 22.13 or newer: https://nodejs.org"

say "Installing dependencies"
npm ci --no-audit --no-fund
if [ "$BUILD" = 1 ]; then say "Building the web app"; npm run build; fi

say "Installing the /synq skill for your coding agents"
node bin/synq.mjs skill install ${PASS[@]+"${PASS[@]}"}

node bin/synq.mjs doctor || true
cat <<MSG

  SYNQ is installed in $HERE

  Try the demo:        cd "$HERE" && npm run synq -- demo     → http://localhost:5173
  In Claude Code:      /synq demo     (or /synq setup, /synq build <feature>)
  All commands:        npm run synq -- help

MSG
