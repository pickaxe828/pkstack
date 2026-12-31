#!/usr/bin/env bash
# Install all pkstack skills (owned + vendored upstreams) into local agent directories.
#
# Usage: ./install.sh [skills-dir ...]
# Default: ~/.claude/skills and ~/.codex/skills, whichever exist.
#
# Skills already present in a target directory are left alone, so this never
# overwrites your own copies or edits.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

targets=("$@")
if [ ${#targets[@]} -eq 0 ]; then
  for d in "$HOME/.claude/skills" "$HOME/.codex/skills"; do
    [ -d "$d" ] && targets+=("$d")
  done
fi
if [ ${#targets[@]} -eq 0 ]; then
  echo "No skills directory found. Pass one, e.g. ./install.sh ~/.claude/skills" >&2
  exit 1
fi

install_skill() { # src-dir target-dir
  local name dest
  name="$(basename "$1")"
  dest="$2/$name"
  if [ -e "$dest" ] || [ -L "$dest" ]; then
    echo "  skip    $name (already installed)"
  else
    cp -R "$1" "$dest"
    echo "  install $name"
  fi
}

for target in "${targets[@]}"; do
  mkdir -p "$target"
  echo "$target"
  for skill in "$here"/skills/*/; do
    [ -f "${skill}SKILL.md" ] || continue
    install_skill "${skill%/}" "$target"
  done
  if [ -d "$here/skills/upstream" ]; then
    for skill in "$here"/skills/upstream/*/*/; do
      [ -f "${skill}SKILL.md" ] || continue
      install_skill "${skill%/}" "$target"
    done
  fi
done
