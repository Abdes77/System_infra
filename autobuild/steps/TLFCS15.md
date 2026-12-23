# TLFCS15 · Measure and accept

## Outcome

The track is proven as a whole: the search is fast enough (KLF13), an import killed twenty times by a real signal ends in the same files, no tenant sees another's data, and every suite of the repository passes.

## Read

- autobuild/SPEC.md "KPIs of this track"; docs/design/part-39.md section 10, row KLF13
- tools/kpi/limits.mjs lines 1 to 60 and its use of children (`node --import tsx …`), tools/kpi/lib.mjs (`record`, `kpiVerdict`), `logRow` in tools/kpi/k3.mjs, tools/kpi/test/limits.test.ts
- tools/finder/invented/README.md, tools/finder/places-import.mjs (`runImport`, points), packages/server/src/finder/catalogue/index.ts; docs/research/finder-places.md; the reports of TLFCS01 to TLFCS14, their `Deviations:` and `Not confirmed:`

## What to build

`node tools/kpi/finder-catalogue.mjs [--gate] [--only search,kill]`, with `tools/kpi/finder-catalogue-child.ts`:

1. **Search (KLF13).** Files in a temporary folder: the invented catalogue and one country more, made of 400,000 invented places with a city of 60,000, so that the index has the size of a real country's. The store answers each read after 40 ms, a stand-in for S3 (no bucket exists). After one warm-up, 300 seeded searches of a
   city, `count` and first page together, with other categories and salts, 4 at once. The reading is p95 in ms, target `<= 2000 ms`; also p50, the slowest, files read per search, and one cold figure. It says that the catalogue is invented and the 40 ms are assumed.
   The fill rates per country come from `tools/finder/measured/places.json`, with its word: `release` or `sample, not a measurement of the release`. They have no target.
2. **Kill.** The import of the invented release runs as a child process against a database of its own (`createFromScratchTemplate`, removed at the end) and is killed with SIGKILL 20 times at moments spread over its run (seed printed), then runs to its end. Reading: files that differ from an
   undisturbed run (target 0), times a release was `active` or `ready` too early (target 0).
3. Both write `autobuild/kpi.json` (`KLF13`, `KLF13b`) and rows of `docs/KPI_LOG.md`; a measurement that breaks is `value: null, pass: false`; `--gate` exits 1 on a miss. Children and folders are gone at the end, also after an error. `tools/kpi/test/finder-catalogue.test.ts` tests the arithmetic and the verdicts
   without running a measurement.

If KLF13 misses: find the largest part, improve the reader (never the target), measure again; at most three rounds, each reading in the log.

Then run, one after another, each in the background with its log under `.tmp/tlfc/`: `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k4 --gate` (two migrations), `node tools/checks/frozen.mjs --reviewed`,
`node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/findings.mjs --report`. K3, K5, K6 and K7 are not measured: no record path, sign-up, client file or migration of a tenant changed; prove it with `git diff --stat origin/main...HEAD -- apps packages/records packages/runtime packages/ui packages/db/migrations/tenant`, which
must be empty. If `pnpm verify` ends on time alone with every test passing, `autobuild/CHAIN_C.md` difference 5 says what to do; no limit is raised.

## Owns

- tools/kpi/finder-catalogue.mjs, tools/kpi/finder-catalogue-child.ts, tools/kpi/test/finder-catalogue.test.ts; readings in autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance/**
- Repairs in files of this track, each with a test and a line in the report

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that leaves a row in `platform.finder_catalogues` or
  `platform.finder_changes` holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) while it runs, or
  works in a transaction that is rolled back.
- Decisions: lines `- <step id>: ...` at the end of docs/DECISIONS.md under the heading `## Final build, track TLFC` (add the
  heading at the end of the file if it is missing). No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- `node tools/kpi/finder-catalogue.mjs` is named in the design; TLFZ runs it again. TLFCS16 copies the readings from this step's report.

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test tools/kpi tools/finder packages/server/test/finder`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS15 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS15.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS15.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- `node tools/kpi/finder-catalogue.mjs --gate` exits 0, and `node tools/checks/kpi-log.mjs KLF13` finds its row
- 20 real kills are counted in the output (a child that ended before its signal does not count), 0 files differ
- `pnpm verify` and `pnpm test:e2e` exit 0 on the final code; the report has `Verify: exit 0` and the counts of the browser suite
- K1 is 0 leaks, K2 100 %, K4 0 failed; the two `--reviewed` checks pass
- a table in the report: each requirement Q39.201 to Q39.210 with the test that proves it, and what is not verified (a real bucket, S3's speed, a real release imported whole, the register, the workflow on GitHub)
- the report has the lines `Deploy:` (what a merge does: migrations 3900 and 3901 run on the hosted database by the `migrate` job of CI; no new variable; no start-up check) and `For the chain session:`
- the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` is in the report and empty

## For the reviewer

You did not see the work. Run `node tools/kpi/finder-catalogue.mjs --gate` once yourself. Is the search measured what a tenant would do, or something easier (one file, a cached answer)? Are the kills real? Does a figure claim more than was measured?
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS15
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- Documents apart from the KPI log (TLFCS16), merging `main` and the closing run (the track session), a new browser test or acceptance suite.
