#!/bin/bash
# guard.sh <folder with files/> [<install-1 folder>]: run in the root of the repository, changes nothing.
# Says whether each file about to be replaced is still the one the draft was made from
# (a34c17c52, or the first install when its folder is given). Exit 1 names those that are not.
new=$1/files; first=${2:+$2/files}; bad=0
for p in $(cd "$new" && find . -type f | sed 's|^\./||' | sort); do
  if [ -n "$first" ] && [ -f "$first/$p" ]; then cmp -s "$first/$p" "$p" && continue
  elif git cat-file -e "a34c17c52:$p" 2>/dev/null; then git show "a34c17c52:$p" | cmp -s - "$p" && continue
  else [ ! -e "$p" ] && continue; fi
  echo "changed since the draft: $p"; bad=1
done
[ $bad = 0 ] && echo "nothing changed since the draft: safe to copy"
exit $bad
