# TIMPVDS05a · Acceptance: the live test file, the readings, the commands

## Gate note

The chain session has merged `main` before this step, so the full run below is also the closing run. If `git merge-base origin/main HEAD` is not the main of today, say so in the report and go on.
`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.

**The full verify, once, last, alone**, when all of that passes. It takes 55 to 75 minutes here, so start it with `run_in_background` and
`timeout: 7200000` (the default stops it after 30 minutes):

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/monday.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/mo-verify-TIMPVDS05a.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
(cd / && runuser -u postgres -- psql -d erp_test -c 'vacuum analyze')
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/mo-verify-TIMPVDS05a.json` and write `Verify: exit 0 in <s> s` at the start of a line of your report, only if
that was its exit code. The gate reads the copy: at least 90,000 tests in 2,150 files (90,259 were recorded on main 42dad6d6b, docs/BUILD_REPORT.md), none failed,
every monday test file in it, begun after the first line above and after the last commit of the step before, the shared files unchanged since.
Write `uptime`, `free -m` and the tenants in erp_test before the run beside the result. **Red in a file of this track:** repair the cause and run again.
**Red only outside the track:** run those files alone up to three times, write each reading down (file, test, what it measured), end with
`STATUS: BLOCKED`, and start no second full run: never repeat until it is green. Raise no limit and change no other test. Stop what you started.

**Reviewer.** Run the live test without its variable and the gate's quick checks; plant one fault in the live test's guard (it must make no request without its variable, and print no name, id or token) and one wrong figure in docs/KPI_LOG.md, and see the check go red; compare each reading with its file.
The report lists what you ran and read. Rerun no K6 and no full verify.

The suite `verify` of `pnpm accept:run` that autobuild/SPEC.md names is not used: it stops at 1,000 s and no limit is raised. Never start `pnpm accept:run` without `--only`: it then runs every suite for hours. No new acceptance suite is added.

## Outcome

The finished track is measured, every acceptance command passes, and the live check exists and is skipped. **No request to `api.monday.com`** (its schema file included), no account, no key: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its public documentation may be read.

## Read

- autobuild/SPEC.md Q40.292 and its table of KPIs; autobuild/reports/TIMPVDS01a.md "Not confirmed"; autobuild/reports/TIMPVDS04.md
- packages/server/test/live/intake-pipedrive.live.test.ts (the pattern); packages/server/src/intake/sources/monday.ts, its head; docs/KPI_LOG.md, its last rows

## Owns

- packages/server/test/live/intake-monday.live.test.ts (new); after `INTAKE_PIPEDRIVE_TOKEN` in .env.example a comment and `INTAKE_MONDAY_TOKEN=`
- added lines in docs/KPI_LOG.md; `- TIMPVDS05a:` lines in docs/DECISIONS.md; docs/acceptance/suites.json and autobuild/kpi.json as the commands write them

## Do not change

Any file under a `src` folder, any other test, the other documents (05b). A failing command is reported, not worked around.

## Interfaces

**Live test** `live intake-monday`: skipped with one line on stderr without `INTAKE_MONDAY_TOKEN`; its head says it must not be run before the terms are answered. **Nobody runs it with a token in this track.** It reads through the real runner and prints counts, codes and lengths only: the account, the boards by kind, the fields and two pages of each of the first boards,
subitems against `subitems_ids`, the users, and each point of "Not confirmed" that reading can settle: a cursor made with 100 rows and used with 500, no row lost or twice; the length of a cursor; boards by 100 a page; `boards(ids:)` for a sub-item board; `items_count` against the rows, on a multi-level board against its top rows too; one group paged by itself; on the first multi-level board, how many `key`s of leaf items are no `id` in the column's settings. Not to be settled by reading, so left for the person of 12.TIMPVD-4: whether `updated_at` moves with a change of group or place.

**Commands**, each quoted in the report with exit code and time: `env -u INTAKE_MONDAY_TOKEN pnpm test:live intake-monday`; `pnpm test packages/server/test/intake/sources`; if `git rev-parse --is-shallow-repository` says `true`, `git fetch --unshallow origin`;
`pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `K6_STEP=TIMPVDS05a pnpm kpi:k6 --gate` **once**; the three phases; last `pnpm verify` as above.

**Readings** in docs/KPI_LOG.md, step TIMPVDS05a, one row each: KIMP20, KIMP21, KIMP22 with the figures of .tmp/intake-sources/monday.json and the words "fake only: monday.com was not called"; K6 writes its own. The gate compares the shell with that of `git show $(git merge-base origin/main HEAD):autobuild/kpi.json`: at most 2 kB gzip more, for the texts of the connector and its notices and one feature key.
State the difference. More than that is a finding, not a new allowance. The p95 of one run is held to its limit only.

## Done when

- the live test runs without its variable, makes no request and exits 0; .env.example has the empty line
- docs/KPI_LOG.md has the four rows; all commands above exit 0
- the report has the line `Verify: exit 0 in <s> s` of the last full run

## Out of scope

A live call; code; the documents of 05b; any screen.
