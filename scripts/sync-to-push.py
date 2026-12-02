#!/usr/bin/env python3
"""Sync the LIGHT SHOW app into a GitHub Pages push clone — copy only, never commit or push.

Usage:
  python3 scripts/sync-to-push.py                  # write to /workspace/musicvideoapp-push
  python3 scripts/sync-to-push.py --dest /tmp/x    # write to another folder
  python3 scripts/sync-to-push.py --dry-run        # print actions only

Leaves out backups, review folders, audio, logs, tunnel/env/secrets, and
internal LATEST_*/CREW-PROCESS notes. See EXCLUDE comments below.
"""
from __future__ import annotations
import argparse, fnmatch, os, shutil, sys

APP = os.environ.get("APP", "/workspace/light-show")
DEFAULT_DEST = os.environ.get("DEST", "/workspace/musicvideoapp-push")

AUDIO_EXT = {".wav", ".mp3", ".flac", ".m4a", ".ogg", ".aac", ".opus"}

# Path (relative, posix) patterns. Matched against the full relative path and the basename.
EXCLUDE_PATTERNS = [
    # Required
    "*.pre-*",
    "*.pre-beta1.jpg",
    "**/bg.pre-beta1.jpg",
    "review",
    "review-*/**",
    "**/review/**",
    "**/review-*/**",
    # Audio / media that is not a painted plate
    "*.wav", "*.mp3", "*.flac", "*.m4a", "*.ogg", "*.aac", "*.opus",
    # Secrets, local-only, logs
    "CURRENT_TUNNEL.txt",
    "**/CURRENT_TUNNEL.txt",
    "*.log",
    ".env", ".env.*", "*.pem",
    "secrets/**",
    # Internal crew / checkpoint pointers — not part of the public app
    "CREW-PROCESS.md",
    "LATEST_*.txt",
    "LATEST_*.TXT",
    # Tooling caches
    "node_modules/**",
    "__pycache__/**",
    ".cache/**",
    ".cloudflared/**",
    "tmp/**",
    ".DS_Store",
    "serve.log",
]

# Always keep these if present (created here if missing)
KEEP = {".gitignore", ".nojekyll"}

GITIGNORE_BODY = """node_modules/
.DS_Store
*.log
.env
.env.*
*.pem
secrets/
__pycache__/
.cache/
.cloudflared/
tmp/
*.wav
*.mp3
*.flac
*.m4a
*.ogg
*.aac
*.opus
CURRENT_TUNNEL.txt
*.pre-*
bg.pre-beta1.jpg
"""


def excluded(rel: str) -> bool:
    rel = rel.replace(os.sep, "/")
    base = rel.split("/")[-1]
    parts = rel.split("/")
    if any(p == "review" or p.startswith("review-") for p in parts):
        return True
    if os.path.splitext(base)[1].lower() in AUDIO_EXT:
        return True
    if base == "CURRENT_TUNNEL.txt" or base == "CREW-PROCESS.md":
        return True
    if base.startswith("LATEST_") and base.endswith(".txt"):
        return True
    for pat in EXCLUDE_PATTERNS:
        if fnmatch.fnmatch(rel, pat) or fnmatch.fnmatch(base, pat):
            return True
        # also match basename-only globs already covered; '** /pat' handled by fnmatch with rel
    # *.pre-* on any path segment
    if ".pre-" in base:
        return True
    return False


def walk_files(root: str):
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames[:] = [d for d in dirnames if d not in {".git", "node_modules", "__pycache__", ".cache"}
                       and d != "review" and not d.startswith("review-")]
        for name in filenames:
            src = os.path.join(dirpath, name)
            if os.path.islink(src):
                # Do not follow or copy symlinks (CURRENT_TUNNEL, CREW-PROCESS)
                continue
            rel = os.path.relpath(src, root)
            yield src, rel


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dest", default=DEFAULT_DEST)
    ap.add_argument("--app", default=APP)
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--prune", action="store_true", default=True,
                    help="remove dest files that are not in the published set (default on)")
    ap.add_argument("--no-prune", action="store_false", dest="prune")
    args = ap.parse_args()
    app, dest = os.path.abspath(args.app), os.path.abspath(args.dest)
    if not os.path.isdir(app):
        print(f"missing app dir {app}", file=sys.stderr)
        return 1

    published = []
    skipped = []
    for src, rel in walk_files(app):
        posix = rel.replace(os.sep, "/")
        if excluded(posix):
            skipped.append(posix)
            continue
        published.append((src, posix))

    # Ensure Pages markers
    extra_text = {
        ".nojekyll": "",
        ".gitignore": GITIGNORE_BODY,
    }

    print(f"app={app}")
    print(f"dest={dest}")
    print(f"publish={len(published)} skip={len(skipped)}")
    if args.dry_run:
        for _, rel in published:
            print("  copy", rel)
        for rel in skipped:
            print("  skip", rel)
        return 0

    os.makedirs(dest, exist_ok=True)
    copied = set()
    for src, rel in published:
        target = os.path.join(dest, rel)
        os.makedirs(os.path.dirname(target) or dest, exist_ok=True)
        shutil.copy2(src, target)
        copied.add(rel.replace(os.sep, "/"))

    for name, body in extra_text.items():
        target = os.path.join(dest, name)
        if name == ".nojekyll" or not os.path.exists(target):
            with open(target, "w") as f:
                f.write(body)
        copied.add(name)

    pruned = []
    if args.prune:
        for dirpath, dirnames, filenames in os.walk(dest, topdown=False):
            rel_root = os.path.relpath(dirpath, dest)
            top = "" if rel_root == "." else rel_root.split(os.sep)[0]
            if top == ".git":
                continue
            # do not walk into a leftover versions/ notes dump — prune it
            for name in filenames:
                rel = os.path.relpath(os.path.join(dirpath, name), dest).replace(os.sep, "/")
                if rel in copied or rel in KEEP:
                    continue
                os.remove(os.path.join(dirpath, name))
                pruned.append(rel)
            if rel_root != "." and top != ".git" and not os.listdir(dirpath):
                os.rmdir(dirpath)

    print(f"copied={len(copied)} pruned={len(pruned)}")
    if pruned:
        for rel in pruned[:40]:
            print("  pruned", rel)
        if len(pruned) > 40:
            print(f"  … {len(pruned) - 40} more")
    return 0


if __name__ == "__main__":
    sys.exit(main())
