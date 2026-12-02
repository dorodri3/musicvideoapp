#!/usr/bin/env bash
# Repeatable push of the LIGHT SHOW app to dorodri3/musicvideoapp.
# Safe to re-run. Does not print credentials.
# Uses scripts/sync-to-push.py (excludes audio, backups, logs, tunnel files, review folders).
#
# DO NOT RUN until Works Tester SIGN-OFF. This script commits and pushes.
#   CONFIRM_PUSH=1 /workspace/light-show/scripts/push-to-github.sh "commit message"
#
# To stage or preview files without committing or pushing:
#   python3 /workspace/light-show/scripts/sync-to-push.py --dry-run
#   python3 /workspace/light-show/scripts/sync-to-push.py --dest /tmp/pages-preview
set -euo pipefail

if [[ "${CONFIRM_PUSH:-}" != "1" ]]; then
  echo "Refusing to push. Set CONFIRM_PUSH=1 only after Works Tester SIGN-OFF." >&2
  echo "Preview the publish set with: python3 /workspace/light-show/scripts/sync-to-push.py --dry-run" >&2
  exit 2
fi

APP="${APP:-/workspace/light-show}"
DEST="${DEST:-/workspace/musicvideoapp-push}"
REMOTE_URL="https://github.com/dorodri3/musicvideoapp"
MSG="${1:-LIGHT SHOW public beta}"

if [[ ! -d "$DEST/.git" ]]; then
  echo "missing git repo at $DEST" >&2
  exit 1
fi

python3 "$APP/scripts/sync-to-push.py" --app "$APP" --dest "$DEST"

# GH_TOKEN / GITHUB_TOKEN (a fine-grained PAT without write access here) override gh's stored
# login, which has repo scope -> 403. Push with those unset and gh's stored login as the helper.
GH_BIN="$(command -v gh || true)"
[[ -x /usr/local/bin/gh ]] && GH_BIN=/usr/local/bin/gh
if [[ -z "$GH_BIN" ]]; then
  echo "gh not found; cannot authenticate push" >&2
  exit 1
fi
git_push() {
  env -u GH_TOKEN -u GITHUB_TOKEN git -c credential.helper= -c "credential.helper=!$GH_BIN auth git-credential" push origin main
}

cd "$DEST"
git add -A
if git diff --cached --quiet; then
  echo "nothing to commit"
else
  git commit -m "$MSG"
fi

git_push

echo "pushed $REMOTE_URL"
echo "HEAD $(git rev-parse HEAD)"
