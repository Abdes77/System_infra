#!/bin/bash
# The report of TAS12S05 and its rows in docs/KPI_LOG.md hold every reading, and a suite that was over
# its time limit is called "missed on time" there, never "met" or "passed".
REPORT=autobuild/reports/TAS12S05.md
LOG=docs/KPI_LOG.md
FAILED=0
say() { echo "$1"; FAILED=1; }
for WORD in 'KTAS12A:' 'K1:' 'K2:' 'Verify:' 'E2e:' 'Open proof:'; do
  grep -q "^$WORD" $REPORT || say "the report lacks a line $WORD"
done
for KPI in KTAS12A K1 K2; do
  grep -qE "^\| [0-9-]+ \| TAS12S05 \| $KPI \|" $LOG || say "no row TAS12S05 for $KPI"
done
SUITES=$(bash autobuild/checks/accept-apart.sh suites) && [ -n "$SUITES" ] || say 'no acceptance run on this code'
while read -r _ SUITE RESULT; do
  [[ $RESULT == 'missed on time'* ]] || continue
  case $SUITE in
    kpi:k1) LINES='^K1:|\| TAS12S05 \| K1 \|' ;;
    kpi:k2) LINES='^K2:|\| TAS12S05 \| K2 \|' ;;
    verify) LINES='^Verify:' ;;
    test:e2e) LINES='^E2e:' ;;
    *) continue ;;
  esac
  while read -r LINE; do
    grep -q 'missed on time' <<< "$LINE" && ! grep -qiE '\b(met|passed)\b' <<< "$LINE" ||
      say "$SUITE was missed on time, and this line does not say so: $LINE"
  done < <(grep -hE "$LINES" $REPORT $LOG)
done <<< "$SUITES"
exit $FAILED
