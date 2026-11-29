#!/usr/bin/env bash
set -euo pipefail

# Resolve the checkout root even when called from another directory.
project_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "$project_root"

if [[ $# -gt 1 || ( $# -eq 1 && "$1" != "--dry-run" ) ]]; then
  echo "Usage: bash scripts/setup-skills.sh [--dry-run]" >&2
  exit 2
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Install Node.js and npm (including npx) before setting up skills." >&2
  exit 1
fi

if [[ ! -f skills-lock.json ]]; then
  echo "Missing skills-lock.json in the repository root." >&2
  exit 1
fi

skill_names="$(node --input-type=module -e '
  import { readFileSync } from "node:fs";
  const names = Object.keys(JSON.parse(readFileSync("skills-lock.json", "utf8")).skills);
  if (names.length === 0 || names.some((name) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))) {
    throw new Error("Expected valid skill names in skills-lock.json");
  }
  console.log(names.join("\n"));
')"

# Restore missing bundles through the pinned installer. Linking existing
# bundles needs no registry access.
while IFS= read -r name; do
  if [[ ! -f ".agents/skills/$name/SKILL.md" ]]; then
    if ! command -v npx >/dev/null 2>&1; then
      echo "Install npm (including npx) to restore missing skills." >&2
      exit 1
    fi
    npx --yes skills@1.7.6 experimental_install --frozen-lockfile "$@"
    break
  fi
done <<< "$skill_names"

# Link each complete bundle so its supporting files stay available in Claude.
status=0
while IFS= read -r name; do
  bundle=".agents/skills/$name"
  link=".claude/skills/$name"
  target="../../$bundle"

  if [[ $# -eq 0 && ! -f "$bundle/SKILL.md" ]]; then
    echo "Missing restored skill: $bundle/SKILL.md" >&2
    status=1
  elif [[ -L "$link" && "$(readlink "$link")" == "$target" ]]; then
    continue
  elif [[ -e "$link" || -L "$link" ]]; then
    echo "Existing Claude skill at $link conflicts with the shared bundle. Move it aside to use the locked version." >&2
    status=1
  elif [[ $# -gt 0 ]]; then
    echo "Would link $link -> $target"
  else
    mkdir -p -- .claude/skills
    ln -s -- "$target" "$link"
    echo "Linked $link -> $target"
  fi
done <<< "$skill_names"

exit "$status"
