#!/bin/bash
# After the review of a step of TWS3 (autobuild/SPEC.md, "Gates"): runs the commands under "After the
# review" of its brief, one after another, on a new erp_test, and adds the line the gate asks for to the
# review report (to the step's own report where the plan has no review), only when every command ended
# with 0 and the code is the same as before. Only this script writes "Verify:" and "Package tests:".
# A line "GitHub verify: exit 0, code <hash>, run <id>" of the orchestrator for this very code stands in
# for `pnpm verify` and for nothing else: GitHub runs no KPI. Use: after-review.sh <step id>...
# Several ids are a stack (order 1214), the last one last: one whole `pnpm verify` stands for the package
# tests of all, every other command of each brief runs, and each review report gets the line.
# A command that ended with 0 is noted in .tmp/after-green with the hash of the code it ran on (taken before and
# after it); a run that was cut off goes on from there, on the same code only. KWS9 alone takes 75 minutes.
cd "$(git rev-parse --show-toplevel)" || exit 1
ID=${!#}; B=autobuild/steps/$ID.md; R=autobuild/reports/$ID.review.md; RS=()
for i in "$@"; do [ "$i" = "$ID" ] && continue; f=autobuild/reports/$i.review.md; [ -f "$f" ] || { echo "no report $f"; exit 1; }; RS+=("$f"); done
[ -f "$B" ] || { echo "no brief $B"; exit 1; }
[ "$ID" = TWS3S18 ] && R=autobuild/reports/$ID.md
[ -f "$R" ] || { echo "no report $R: the agent has not ended"; exit 1; }
code() { git ls-files -coz --exclude-standard -- ':!autobuild' ':!docs' | xargs -0 sha256sum 2>/dev/null | LC_ALL=C sort | sha256sum | cut -c1-16; }
cmds() { for i in "$@"; do awk '/^## After the review/{p=1;next} /^## /{p=0} p' "autobuild/steps/$i.md" | sed -n 's/^  - `\(.*\)`$/\1/p'; done; }
if [ $# -gt 1 ]; then mapfile -t CMDS < <(echo 'pnpm verify'; cmds "$@" | grep -vE '^pnpm verify$|pnpm test (packages|tools)' | awk '!s[$0]++'); else mapfile -t CMDS < <(cmds "$ID"); fi
[ ${#CMDS[@]} -gt 0 ] || { echo "no command under \"After the review\" in $B"; exit 1; }
# KPIS=1 (order 1574): GitHub runs the tests, here only the KPI commands of the briefs; the line is "KPIs: ...".
[ -n "$KPIS" ] && { mapfile -t CMDS < <(cmds "$@" | grep -vE '^pnpm verify$|pnpm test (packages|tools)' | awk '!s[$0]++'); RS=(); [ ${#CMDS[@]} -gt 0 ] || { echo "no KPI command"; exit 1; }; }
FROM=; C=$(code); S=$(date +%s); mkdir -p .tmp; O=.tmp/after-$ID.out; grep -q "^$C " .tmp/after-green 2>/dev/null || : > "$O"
W='Package tests'; for c in "${CMDS[@]}"; do [ "$c" = 'pnpm verify' ] && W=Verify; done; [ -n "$KPIS" ] && W=KPIs
pg_ctlcluster 16 main start 2>/dev/null
{ su postgres -c "psql -c 'drop database if exists erp_test'"; pnpm db:setup; pnpm db:migrate
  pnpm test apps/client/test/page-data-settings.test.tsx; su postgres -c "psql -d erp_test -c 'vacuum analyze'"; } > ".tmp/after-$ID.prep" 2>&1
for c in "${CMDS[@]}"; do
  if [ "$c" = 'pnpm verify' ]; then
    OLD=$(grep -lE "^Verify: exit 0, code $C," autobuild/reports/TWS3S*.md 2>/dev/null | head -1)
    [ -n "$OLD" ] && { echo "pnpm verify: taken over from $OLD, same code $C"; FROM=", pnpm verify from ${OLD##*/}"; continue; }
    RUN=$(sed -nE "s/^GitHub verify: exit 0, code $C, run ([0-9]+).*/\1/p" "$R" | tail -1)
    [ -n "$RUN" ] && { echo "pnpm verify: GitHub run $RUN, same code $C"; FROM=", pnpm verify by GitHub run $RUN"; continue; }
  fi
  grep -qxF "$C $c" .tmp/after-green 2>/dev/null && { echo "green before on the same code $C: $c"; FROM="$FROM, in more than one run"; continue; }
  echo "\$ $c" | tee -a "$O"
  CI=${CI:-true} bash -c "$c" >> "$O" 2>&1; E=$?
  echo "exit $E" | tee -a "$O"
  [ $E -eq 0 ] || { grep -E '^ FAIL|AssertionError|error TS|^verify: ' "$O" | sort -u | tail -40; tail -n 30 "$O"; echo "RED: $c"; exit 1; }
  [ "$C" = "$(code)" ] && echo "$C $c" >> .tmp/after-green
done
[ "$C" = "$(code)" ] || { echo "RED: the code changed while it ran ($C, now $(code))"; exit 1; }
printf '\n%s: exit 0, code %s, %s s, %s UTC, %s commands of the brief%s\n' "$W" "$C" "$(($(date +%s)-S))" "$(date -u +'%F %H:%M')" "${#CMDS[@]}" "$FROM" | { if [ ${#RS[@]} -gt 0 ]; then tee -a "${RS[@]}"; else cat; fi; } >> "$R"
echo "GREEN: $W, code $C, written into $R"
