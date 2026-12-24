#!/usr/bin/env bash
# Build Glass Lines from GitHub and publish it to Apache.
# Run on the web server:  sudo ./deploy.sh   (or as a user who can write WEB_DIR)
#
# Override any of these:  WEB_DIR=/var/www/html/glasslines ./deploy.sh
set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/SudusRebootus/glass-lines.git}"
BRANCH="${BRANCH:-main}"
SRC_DIR="${SRC_DIR:-/opt/glasslines}"                   # build checkout, not served
WEB_DIR="${WEB_DIR:-/var/www/html/glasslines}"         # served at https://turds.biz/glasslines/

if [ ! -d "$SRC_DIR/.git" ]; then
  git clone --branch "$BRANCH" "$REPO_URL" "$SRC_DIR"
fi

cd "$SRC_DIR"
git fetch --quiet origin "$BRANCH"
git checkout --quiet "$BRANCH"
git reset --quiet --hard "origin/$BRANCH"   # this checkout only mirrors GitHub

npm ci --no-audit --no-fund
npm run build

mkdir -p "$WEB_DIR"
if command -v rsync >/dev/null; then
  rsync -a --delete dist/ "$WEB_DIR/"
else
  find "$WEB_DIR" -mindepth 1 -delete
  cp -a dist/. "$WEB_DIR/"
fi
echo "Deployed $(git rev-parse --short HEAD) to $WEB_DIR"
