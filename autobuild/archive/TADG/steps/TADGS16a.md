# TADGS16a · Acceptance: licences, KPI readings, the full verify

## Outcome

The finished track is measured: every KPI has a reading, the licences are checked, and the full `pnpm verify` has run to its end. This step measures
and reports; it changes no code. A missed target is reported, not hidden.

## Read

- autobuild/SPEC.md: "KPIs of this track", "What changes for people using the app", "Frozen clauses changed"
- autobuild/CHAIN_C.md: differences 5, 8 and 9; docs/KPI_LOG.md: its first 8 and last 4 lines (the row format); autobuild/kpi.json: `K6`

## Owns

- docs/KPI_LOG.md (added rows); docs/acceptance/suites.json (written by `pnpm accept:run`); autobuild/kpi.json (written by `pnpm kpi:k6`);
  docs/DECISIONS.md (lines at the end); THIRD_PARTY.md only if a file was copied

## Do

1. Read `K6` of autobuild/kpi.json before anything runs; it is the reading "before".
2. `pnpm test packages/ads-wire-google --reporter=default` (the usual reporter hides printed lines): take the line `KAD14 … of 33 operations` and the result of the test `personal data: no plain e-mail or phone in a built request`.
3. `pnpm check:licences`. Look through the package for a copied file: `v26-fields.json` holds names only, made by our script; `languages.json` and `currency-digits.json` are
   typed facts. If you find a copied file, it gets its row in THIRD_PARTY.md.
4. `K6_STEP=TADGS16a pnpm kpi:k6 --gate`, once; the gate only compares your `K6:` line with autobuild/kpi.json. No app imports the package, so a change of K6 is noise or `main`'s.
5. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`, once; the gate reads the result from docs/acceptance/suites.json.
6. One row in docs/KPI_LOG.md, once: `| <date> | TADGS16a | KAD14 | <n> of 33 operations with build, answer and error fixture; <m> plain e-mail or phone in built requests | <target met or missed>; pnpm test packages/ads-wire-google |`.
   KAD14 is not written to autobuild/kpi.json: five wire tracks use the same id. K1 and K2 are not run: no table, procedure or job.
7. Last: the full `pnpm verify`, as below.

## How to prove it

- First: `pg_ctlcluster 16 main start` (safe to repeat). `node_modules` and the databases are there; if not:
  `pnpm install --frozen-lockfile`, `pnpm db:setup`.
- While you work run only `pnpm test packages/ads-wire-google` and `pnpm exec biome check --write packages/ads-wire-google`.
- Known failure on a fresh or rebuilt test database: `packages/server/test/limits/import-start.test.ts`. Run it alone before
  verify; if it fails, run `pnpm test tools/seed/platform.test.ts` once, then verify. Never touch those files.
- Last, when no file will change any more, run the full verify in the background:
  `mkdir -p .tmp; s=$(date +%s); pnpm verify > .tmp/TADGS16a.log 2>&1; echo "exit $? in $(( $(date +%s) - s )) s" >> .tmp/TADGS16a.log`
  and wait in calls of under ten minutes, printing only the log's last line. 1,000 to 1,400 s is normal here; raise no
  limit. Write into the report, as a line of its own: `Verify: exit 0 in <seconds> s`.
- At most three full runs, each alone in the container (no second run, browser or server beside it). Another run is due when one failed, or when code
  changed after it. If a run fails only on a test outside this package that passes when run alone, add the finding to `autobuild/FINDINGS.md` (id
  `TADG-F<n>`, file, test, how many runs, that it passes alone) and to the report, change neither the test nor a limit, and run again. If the third run
  also fails that way, stop: report `STATUS: BLOCKED` with the tests' names and results. `Verify: exit 0` is written only after a run that ended so.

The gate does not run the full verify again: it takes about as long as its limit of 1,000 s here, and three tracks lost their acceptance step to that (`docs/DECISIONS.md`, T14C, T15V, T18P;
`autobuild/CHAIN_C.md` differences 5 and 8). Write one `- TADGS16a:` line in docs/DECISIONS.md that says so. The full suites run again at closing.

## Done when

- The report has these lines: `KAD14:`, `maxResults:` (the measured number and its test), `Personal data:`, `K6:` (before and after; after as `navigation p95 <n> ms, shell <n> kB` with the numbers of autobuild/kpi.json), `Licences:`, `Exports:` (the four values), `Packages importing @erp/ads-wire-google:` (none, by
  `git grep`), `Deploy: nothing`, `Deleted files:` (the output of `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'`, expected empty),
  `Not confirmed:` (from section 7 of docs/research/advertising-wire-google.md), `For the chain session:`
- docs/KPI_LOG.md has exactly one row of TADGS16a for KAD14; `node tools/checks/kpi-log.mjs KAD14` exits 0
- `cmp autobuild/specs/part-41/wire.ts.txt packages/ads-wire-google/src/wire.ts` is silent
- `pnpm verify` ran to its end and the report has the line `Verify: exit 0 in <seconds> s`

## Out of scope

Repairs: a failing check of this package is reported with `STATUS: BLOCKED` and the test's name. Documents other than those above (TADGS16b). Archiving
and "Ready" are the orchestrator's.
