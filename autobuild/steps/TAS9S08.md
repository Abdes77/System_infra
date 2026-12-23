# TAS9S08 · Acceptance

## Outcome

Every measurement of the track is taken on the final code and written down. You repair nothing. Work in this order, each command to its end before the next, nothing beside it:

1. **Full verify**, outside `accept:run`. Inside it is stopped at 1,000 s, and on this container a full run takes 1,000 to 1,560 s until track TVSP2 is merged (so the
   command differs from the first outline; T14E did the same). The limit stays; GitHub's `verify` on the pull request is the second full run.
2. **The suites** (about 45 minutes): `test:e2e`, `check:selftest`, `frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k4`. The gate does not run them again; it reads
   `docs/acceptance/suites.json` and wants each a `pass` newer than the last commit that touched code. Never call `tools/accept/run.mjs` without `--only`, `--floor` or `--check`: any other
   call, `--help` too, starts every suite.
3. `node tools/accept/run.mjs --floor --raise`: the floor of the browser suite rises to what passed (190 before, one test added).
4. `ASSISTANT_FILES_KPI=1 pnpm test packages/server/test/assistant-files`.
5. The rows in `docs/KPI_LOG.md`, then `node tools/verify.mjs --only lint` and `--only check`.

**When something is red.** Run that suite once more alone. Still red, over its time, or a target missed: write `STATUS: BLOCKED` with the suite, the failing test file, the reading and
the time, never DONE, and change nothing. The track session then plans a repair step (`autobuild/SPEC.md`, "When the acceptance is red").

**Room.** The track adds no suite to `tools/accept/suites.json`: its tests run inside `verify` and `test:e2e`. The time limits already add up to the cap (16,200 s); none is raised.

**Rows** in `docs/KPI_LOG.md`, added lines only, five columns: Date, Step (`TAS9S08`), KPI, Reading, Note (target and "target met"). K4's row is written by its command; the others by hand:

| Id | Reading | Target |
| --- | --- | --- |
| KTAS9A | hostile files that end as a code or valid copy; slowest; memory | 100 % of at least 200; 2 s; 128 MB |
| KTAS9B | photos of 40 that keep place, device or thumbnail | 0 |
| KTAS9C | p95 for a 1.5 MB photo and a 1 MB text without the scan | at most 300 ms |
| K1, K2 | as measured, K1 with its covered counts and time | 0 leaks; 100 % |

## Read

- `tools/accept/run.mjs` lines 1 to 22; `docs/KPI_LOG.md` lines 1 to 8 and the last 5

## Owns

- `docs/KPI_LOG.md` (lines); `docs/acceptance/suites.json`, `autobuild/kpi.json` and `minPassed` in `tools/accept/suites.json`, each written only by the commands above

## Do not change

- All code, tests, checks, limits and documents else.

## Commands

```sh
pg_ctlcluster 16 main start; mkdir -p .tmp/tas9; cat > .tmp/tas9/run.sh <<'SH'
L=.tmp/tas9/$1; shift; rm -f $L.log; s=$(date +%s)
"$@" > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas9/run.sh verify-TAS9S08 pnpm verify > /dev/null 2>&1 &
```

Wait with this, repeated until `VERIFY-END` shows (first with `verify-TAS9S08`, later with `accept-TAS9S08`):

```sh
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S08.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S08.log
```

Then the suites:

```sh
K4_STEP=TAS9S08 nohup setsid bash .tmp/tas9/run.sh accept-TAS9S08 pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict > /dev/null 2>&1 &
```

Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`, `KTAS9A: …`, `KTAS9B: …`, `KTAS9C: …`, `K1: …`, `K2: …`, `K4: …`.

## Done when

- both logs end with `VERIFY-END exit 0`, and `node tools/accept/run.mjs --floor` exits 0
- `node tools/kpi/validate.mjs --pass K1 --pass K2 --pass K4` exits 0
- point 4 passes; the rows are in `docs/KPI_LOG.md`; lint and check pass
- the report has the lines above and one line for each of Q46.160 to Q46.167 that names the test proving it
- no server is left running and `git status` shows only the files under "Owns" and your report

## Out of scope

- Repairs; documents (TAS9S09); merging `main` and the pull request (the track session).

## K1 and the local test database

K1 is measured on a fresh local test database, so that what earlier runs left in `erp_test` plays no part. The time still varies with the container: on fresh databases the same
code took 188 to 263 s on 23 December 2026, and the base without this track 185 to 257 s. The limit of 240 s stays. A run over it is reported with its time, never hidden. Before a K1 run, with no other test running:

```
pg_ctlcluster 16 main start >/dev/null 2>&1; su postgres -c 'dropdb --if-exists erp_test' && pnpm db:setup && pnpm db:migrate --target test
```

Here: prepare the database so after the full verify, then run `pnpm accept:run --only kpi:k1 --strict` first and the other suites in a second `accept:run` without `kpi:k1`.
