#!/bin/bash
# typecheck, lint and check side by side; exit 0 only when all three are. Prints seconds and, of a
# red one, the end of its log.
cd "$(git rev-parse --show-toplevel)" || exit 1
OUT=$(mktemp -d); RED=0
declare -A PID
for P in typecheck lint check; do
  ( S=$SECONDS; node tools/verify.mjs --only "$P" > "$OUT/$P.log" 2>&1; R=$?; echo "$P exit $R, $((SECONDS - S)) s"; exit $R ) &
  PID[$P]=$!
done
for P in typecheck lint check; do wait "${PID[$P]}" || { RED=1; echo "--- $P"; tail -40 "$OUT/$P.log"; }; done
[ "$RED" = 0 ] && rm -rf "$OUT"
exit "$RED"
