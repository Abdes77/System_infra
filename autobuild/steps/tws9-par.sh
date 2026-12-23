#!/usr/bin/env bash
# bash autobuild/steps/tws9-par.sh '<command>' '<command>' ...: runs the commands at the same time
# and waits for all. Only for commands that share no database and no port. Prints one line for each
# and the end of the output of those that failed; exit 1 when one failed.
cd "$(dirname "$0")/../.." || exit 1
dir=$(mktemp -d); trap 'rm -rf "$dir"' EXIT
pids=(); n=0
for cmd in "$@"; do
  bash -c "$cmd" > "$dir/$n" 2>&1 & pids+=($!); n=$((n + 1))
done
bad=0; n=0
for cmd in "$@"; do
  if wait "${pids[$n]}"; then echo "ok: $cmd"; else
    echo "FAILED: $cmd"; tail -n 60 "$dir/$n"; bad=1
  fi
  n=$((n + 1))
done
exit $bad
