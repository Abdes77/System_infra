#!/bin/bash
# Did the whole verify pass on exactly this code? `verify-check.sh <label>` reads what verify-run.sh
# wrote to verify-<label>.txt: exit 0 only when the run ended with 0, the code was the same before
# and after it, and it is the code that lies here now. `verify-check.sh --hash` prints the hash alone.
#
# The hash is git's own of the working tree: every tracked and every untracked file (but what
# .gitignore names) with its mode, deleted ones left out. autobuild/ and docs/ do not count,
# docs/contracts does. A commit alone does not change it. It is made in a copy of the index and with
# an object folder of its own, so neither the real index nor .git is written.
set -uo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd) || exit 1
ROOT=$(git -C "$HERE" rev-parse --show-toplevel) || exit 1
cd "$ROOT" || exit 1

tree_hash() (
  set -e
  T=$(mktemp -d)
  trap 'rm -rf "$T"' EXIT
  mkdir "$T/objects"
  cp "$(git rev-parse --git-path index)" "$T/index"
  OBJECTS=$(realpath "$(git rev-parse --git-path objects)")
  export GIT_INDEX_FILE="$T/index" GIT_OBJECT_DIRECTORY="$T/objects"
  export GIT_ALTERNATE_OBJECT_DIRECTORIES="$OBJECTS"
  git add -A -- . ':(exclude)autobuild' ':(exclude)docs' 2> /dev/null
  git add -A -- docs/contracts 2> /dev/null
  git ls-files -z -- autobuild docs ':(exclude)docs/contracts' |
    git update-index -z --force-remove --stdin
  git write-tree
)

if [ "${1:-}" = --hash ]; then tree_hash; exit; fi
L=${1:-}
[[ $L =~ ^[A-Za-z0-9_-]+$ ]] || { echo "usage: verify-check.sh <label> | --hash" >&2; exit 2; }
R="$HERE/verify-$L.txt"
[ -f "$R" ] || { echo "verify-check: there is no $R" >&2; exit 1; }
said() { sed -n "s/^$1: //p" "$R" | head -1; }
CODE=$(said 'exit code'); BEFORE=$(said 'tree before'); AFTER=$(said 'tree after')
[ "$CODE" = 0 ] || { echo "verify-check: $L did not end with 0 (exit code: ${CODE:-none})" >&2; exit 1; }
[[ $BEFORE =~ ^[0-9a-f]{40,64}$ ]] || { echo "verify-check: $L names no tree" >&2; exit 1; }
[ "$BEFORE" = "$AFTER" ] || { echo "verify-check: the code changed while $L ran" >&2; exit 1; }
NOW=$(tree_hash) || { echo "verify-check: no hash of the tree here" >&2; exit 1; }
[ "$BEFORE" = "$NOW" ] || { echo "verify-check: $L ran on $BEFORE, here lies $NOW" >&2; exit 1; }
echo "verify-check ok: $L, exit 0 on $NOW"
