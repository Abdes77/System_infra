# TWS9S18: the checks of its gate, run by the track session

25 December 2026, 01:03 to 01:17 UTC, on the committed code (product code as in 729bacfda), each check of the corrected gate once and in its order, one after another. `autobuild/state.json` says `review: dropped` because the third try was discarded before any check ran; the reason is in docs/DECISIONS.md (the last TWS9S18 lines). The review itself is `TWS9S18.review.md`.

`kpi:k1`: **missed on time, complete run passed**. Under its suite limit of 240 s it was stopped twice in the gate of 00:23 UTC (240.1 and 240.2 s, no failed case); run directly to its end it took 265.0 s, 0 leaks. `kpi:k2` stayed inside its 100 s.

```
RESULT exit 0 in 0.0 s (limit 600): grep -q '^- TWS9S18:' docs/DECISIONS.md && test -z "$(git diff --name-only --diff-filter=D HEAD)"
RESULT exit 0 in 1.7 s (limit 300): pg_ctlcluster 16 main start >/dev/null 2>&1; node autobuild/steps/tws9-db.mjs
RESULT exit 0 in 196.1 s (limit 1800): pnpm test packages/server/test/tenant-payments packages/server/test/isolation/payments.test.ts packages/server/test/network packages/server/test/request-path tools/kpi/te
 Test Files  39 passed (39)
      Tests  1090 passed (1090)
RESULT exit 0 in 265.0 s (limit 900): pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm kpi:k1 --gate
K1: 0 leaks (3469 cases, 0 failed; tenant tables covered 126 of 126; tenant procedures covered 297 of 297; tenant jobs covered 69 of 69)
RESULT exit 0 in 89.7 s (limit 400): pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm kpi:k2 --gate
K2: 100% (19895 of 19895 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, key matrix 371, views resolve 165, webhook payloads 150, matrix folder 11594))
RESULT exit 0 in 225.7 s (limit 900): pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm accept:run --only kpi:payments --strict
pass        225.4 s  kpi:payments
RESULT exit 0 in 1.2 s (limit 600): node tools/checks/frozen.mjs --reviewed && node tools/checks/e2e-gate.mjs --reviewed
RESULT exit 0 in 0.0 s (limit 600): for w in 'Tests changed:' 'Met for the first time:' 'For the chain session:'; do grep -q "^$w" autobuild/reports/TWS9S18.md || { echo "the report lacks the line $w"; exit
RESULT exit 0 in 0.0 s (limit 600): test -z "$(git status --porcelain -- e2e)" || { echo 'no browser test in this track'; exit 1; }
RESULT exit 0 in 0.2 s (limit 600): node autobuild/steps/tws9-verified.mjs TWS9S18
RESULT exit 0 in 72.6 s (limit 1200): bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check'
ok: node tools/verify.mjs --only typecheck
ok: node tools/verify.mjs --only lint
ok: node tools/verify.mjs --only check
ALL-END
```

## What the independent review covered

The independent review of 25 December 2026 ran on Fable (read from the transcript of its session) on the tree of be390b6c2, whose code is that of 729bacfda; it read the step (22443240c..b8629ad02), the merge 4cc55fcb5 and the first review's repairs in 729bacfda, which its reviewer had not written. Between 729bacfda and 432d55034 nothing changed outside `autobuild/` and `docs/`: `git diff --stat 729bacfda..432d55034 -- . ':!autobuild' ':!docs'` prints nothing. No further review of code is owed for this step.
