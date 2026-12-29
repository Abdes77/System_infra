#!/bin/bash
# Runs each argument as a command beside the others; prints the output of those that fail and exits 1.
DIR=$(mktemp -d)
trap 'rm -rf "$DIR"' EXIT
N=0
for COMMAND in "$@"; do
  bash -c "$COMMAND" > "$DIR/$N" 2>&1 &
  PIDS[N]=$!
  N=$((N + 1))
done
FAILED=0
for I in "${!PIDS[@]}"; do
  wait "${PIDS[I]}" && continue
  FAILED=1
  echo "FAILED: ${@:I+1:1}"
  tail -n 60 "$DIR/$I"
done
exit $FAILED
