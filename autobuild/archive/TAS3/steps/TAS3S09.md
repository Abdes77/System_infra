# TAS3S09 · Acceptance

## Outcome

Every measurement of the track is taken once on the final code and written down, met or missed. You repair nothing. The gate runs none of the long suites again: it reads what your runs recorded, and each must be newer than the last commit that touched code.

## Continue from the first attempt (25 December)

The first attempt took every reading on this same code (last code commit 6061e697a) and stopped only because `kpi:k2` ran out of its 100 s. Main's keeper has ruled on that (board, order 327): a suite that misses only on time is run once whole, both readings are recorded, it is reported "not met" on time and never "passed", and the track goes on. So take nothing again:

1. `git apply autobuild/failed/TAS3S09.patch` brings back the readings (docs/KPI_LOG.md, docs/acceptance/suites.json, autobuild/kpi.json). The logs are in .tmp/tas3.
2. Check that `git log -1 --format=%h -- packages apps templates e2e tools package.json pnpm-lock.yaml` is still 6061e697a and nothing there is changed. If not, run the commands below instead.
3. Rewrite autobuild/reports/TAS3S09.md from the first attempt's report: every figure as it was read (check each against its log), the K2 line from its first character `K2: 100 % (23830 of 23830), target met; its time 109 s of 100: not met (...)`, and `For the chain session:` with both suites' times. Say what the slow container did to K4's latency.
4. Add one line to docs/DECISIONS.md at the end of the lines of this track: `- TAS3S09: ...`, the acceptance check of this step now treats K2's time as it treated K1's (order 327), no limit, test or verdict in tools/ changed, both suites stay recorded as timed out in docs/acceptance/suites.json.
5. The "Done when" below, where `accept-TAS3S09` ends with exit 1 for `kpi:k2` alone.

## Read

- autobuild/SPEC.md: "KPIs of this track"; autobuild/steps/tas3-checks.mjs (its head comment); tools/accept/run.mjs lines 1 to 22; docs/KPI_LOG.md lines 1 to 8 and the last 5; docs/HOWTO.md "Check that K3's record index is ready"

## Owns

- docs/KPI_LOG.md (lines); one line in docs/DECISIONS.md; docs/acceptance/suites.json, autobuild/kpi.json and apps/client/dist, written only by the commands below; your report

## Commands (in this order, each to its end, nothing beside it)

```sh
test "$(git rev-parse --is-shallow-repository)" = false || echo "SHALLOW: frozen:reviewed cannot pass, report BLOCKED"
pg_ctlcluster 16 main start; pnpm exec tsx tools/db/prune-test-tenants.mjs --all
mkdir -p .tmp/tas3; cat > .tmp/tas3/run.sh <<'SH'
L=.tmp/tas3/$1.log; shift; rm -f $L; s=$(date +%s)
"$@" > $L 2>&1; c=$?; echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tas3/run.sh verify-TAS3S09 pnpm verify > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas3/verify-TAS3S09.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas3/verify-TAS3S09.log
```

1. **Full verify** (about 30 minutes), as above, outside `accept:run`, which would stop it at 1,000 s. Repeat the last line until `VERIFY-END` shows. Start 2 and 3 in the same way (`nohup setsid … > /dev/null 2>&1 &`, then the waiting line with that log's name):
2. `K4_STEP=TAS3S09 bash .tmp/tas3/run.sh accept-TAS3S09 pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k2,kpi:k4 --strict` (about 6 minutes)
   - **K1:** `bash .tmp/tas3/run.sh k1a-TAS3S09 pnpm accept:run --only kpi:k1` (stops at 240 s). Its entry in docs/acceptance/suites.json has `timedOut`: that stays there as it is, and `bash .tmp/tas3/run.sh k1-TAS3S09 pnpm kpi:k1 --gate` takes the whole reading (about 6 minutes)
   - **Browser:** `node autobuild/steps/tas3-checks.mjs browser` (the track's own journey, always), then once `bash .tmp/tas3/run.sh e2e-TAS3S09 pnpm accept:run --only test:e2e` (stops at 2,400 s; nothing beside it). `timedOut`: it stays there as it is and is not run again
3. `K5_STEP=TAS3S09 bash .tmp/tas3/run.sh accept2-TAS3S09 pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7` (about 4 minutes)
4. `ERP_KAS13=1 pnpm test packages/server/test/voice/latency.test.ts`; `node autobuild/steps/tas3-checks.mjs shell 500`; `pnpm test:live speech` (says "skipped" without a key: KAS13 live is then "not live")
5. K3: `node tools/kpi/k3-ready.mjs`; only on exit 0 `pnpm kpi:k3` and ask again, else "not measured" (right here: the track touches no list and no total)
6. the rows and the report, then `node tools/verify.mjs --only lint` and `--only check`

Never call `tools/accept/run.mjs` without `--only` or `--check`: any other call starts every suite.

**Two suites may run over their own time** (board, orders 96 and 132), and only over their time: `kpi:k1` when the whole run reads 0 leaks with everything covered, its row then says "0 leaks, target met; <n> s of 240: not met"; `kpi:k2` in the same way when the whole run reads 100 % (order 327); `test:e2e`, its line then says `test:e2e: not run whole locally, stopped after 2,400 s; own journey <n> s passed; the proof is GitHub's e2e on the pull request`, never "met". A test that failed is red as ever.

**When something else is red.** Run that suite once more alone. Still red, or a target missed: `STATUS: BLOCKED` with the suite, the failing test, the reading and the seconds. A suite that only ran out of its time, with every test it reached passing, is "container too slow" with its seconds, under `For the chain session:`; the
track session then moves to a fresh container. No limit is raised, no test, check or list changed. The track session plans the repair (`autobuild/SPEC.md`, "When the acceptance is red").

**Rows** in docs/KPI_LOG.md, added lines, five columns (Date, `TAS3S09`, KPI, Reading, Note with the target and "target met"): KAS13 (own share), KTAS3-1 (nothing kept: markers found by `nothing-kept.test.ts` and `harden-traces.test.ts`), KTAS3-2 (the line of `tas3-checks.mjs shell`: main at the merge base, now, at most 500 bytes more), K1, K2. K4 to K7 are written by their commands. Note in the report: `pnpm kpi:k5` measures the time from sign-up to a usable workspace; the size of the first load is KTAS3-2.

## Done when

- both logs `verify-TAS3S09` and `accept-TAS3S09` end with `VERIFY-END exit 0`; `node autobuild/steps/tas3-checks.mjs accept` exits 0
- `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` exits 0
- `latency.test.ts` prints a p95 of at most 200 ms; `tas3-checks.mjs shell 500` exits 0; `pnpm test:live speech` exits 0
- the report has, each from the first character of its line: `Verify: exit 0 in <n> s`, `test:e2e: …` (passed with its count and seconds, or as above), `KAS13: …`, `KAS13 live: …`, `KTAS3-1: …`, `KTAS3-2: …`, `K1: …`, `K2: …`, `K3: …`, `K4: …`, `K5: …`, `K6: …`, `K7: …`, and one line for each of Q46.70 to Q46.80 that names the test proving it
- no server runs any more and `git status --short` shows only the files under "Owns" and your report

## Out of scope

- Repairs; documents (TAS3S10); merging `main` and the closing (the track session)
