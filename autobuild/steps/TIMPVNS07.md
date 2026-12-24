# TIMPVNS07 · Acceptance: the live test file, the readings, the commands

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate runs the short commands of "Commands" below, the live test without its variable **and** with a word in place of a token, a type check, and the phases as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`. It does not repeat K6 or the full verify; it reads their proof.
The full verify comes **once, last, in the background, to its end** (20 to 70 minutes; wait at most ten minutes on one command), with no test and no server of yours running. The test database is made new first:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/notion.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/notion-verify-TIMPVNS07.sha
su postgres -c 'psql -c "drop database erp_test"' && pnpm db:setup && pnpm db:migrate
taskset -c 0-2 pnpm verify
cp .tmp/verify/vitest.json .tmp/notion-verify-TIMPVNS07.json
```

Write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. **If it took under 950 s**, run `pnpm accept:run --only verify,check:selftest --strict` too. If it took longer, that suite can only be cut off at 1,000 s: do not start it, report the overrun of time with every test passing, and write one DECISIONS line. The limit is never raised.
If only tests outside the track fail by time, run them alone, repeat the last two commands once, name both runs; a second failure is reported. Never start `pnpm accept:run` without `--only`.

**Reviewer.** Read the live test: can anything leave before the terms line is ticked, and does it print a token, name, title, address or id? Read the rows of the log against the figures. Run no suite, no K6 and no full verify again.

## Outcome

The finished track is measured once more, every acceptance command passes, and a live test exists that cannot run before the owner has answered on the terms.

## Read

- autobuild/SPEC.md Q40.282 and the KPIs; docs/KPI_LOG.md (head, last rows); tools/test/live.mjs; packages/server/test/live/intake-pipedrive.live.test.ts (the pattern); autobuild/reports/TIMPVNS01.md "Not stated" and "Terms", TIMPVNS06.md "Known limits"

## Owns

- packages/server/test/live/intake-notion.live.test.ts (new); in `.env.example`, after `INTAKE_PIPEDRIVE_TOKEN=`, a comment line ("NOT to be run before Notion's terms are answered, docs/HUMAN_TODO.md TIMPVN-1") and `INTAKE_NOTION_TOKEN=`
- rows in docs/KPI_LOG.md; docs/acceptance/suites.json and autobuild/kpi.json as the commands write them; `- TIMPVNS07:` lines in docs/DECISIONS.md

## Do not change

Any file under a `src` folder, any other test. A failing command is reported, not worked around.

## Interfaces

**The live test** `live intake-notion` has two locks, read before anything else, and one line on stderr for each:
1. no `INTAKE_NOTION_TOKEN`: `live intake-notion: skipped, INTAKE_NOTION_TOKEN is not set`
2. docs/HUMAN_TODO.md has no line `- [x] … TIMPVN-1 …` (ticked, `x` or `X`): `live intake-notion: skipped, the terms are not answered (docs/HUMAN_TODO.md, TIMPVN-1)`. TIMPVNS08 writes that line, unticked; until then it is missing, which locks too. A missing file locks.

Skipped means: exit 0, no connection made, no request, no database. The function that decides is tested in the same file with texts for: no line, unticked, ticked, a ticked line of another track, `TIMPVN-10`. Clause 3.1(l) of the terms stands in the file's head.

**Nobody runs it with a real token in this track.** When it may run, it reads through the real gate and runner and prints counts, codes, statuses and lengths only. It settles "Not stated":
- account, tables, the fields and one page of each, users; notices by code
- an encoded property id in the query string: do its values come; 100 ids in one address, and the longest address that is taken
- a cursor used after ten minutes; a second page with a smaller `page_size`; what a query answers for an unknown property id
- `request_status` present on an ordinary answer or not; whether `time_zone` is ever filled; whether times are on the minute
- how long 100 rows of the widest table take against our 3,000 ms
- only by hand, before a second run: a row archived, a column renamed, a relation whose table is not shared

**Readings** (the day's date, step `TIMPVNS07`): KIMP20, KIMP21, KIMP22, one row each, from `.tmp/intake-sources/notion.json`, with the words "fake only: Notion was not called"; K6 by its command, which writes the row itself. K6 runs **once**; the start is autobuild/kpi.json before this step (navigation p95 139.4 ms, shell 319.4 kB). "Not worse" is judged on the shell's
kB; the p95 of one run moves and is held to its limit of 150 ms. If it alone is over, wait until nothing else runs, repeat once, report both.

**Commands**, each in the report with exit code and time: `env -u INTAKE_NOTION_TOKEN pnpm test:live intake-notion`; `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion`; `pnpm test packages/server/test/intake/sources`; if `git rev-parse --is-shallow-repository` says `true`, `git fetch --unshallow origin` (our own repository), then
`pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `K6_STEP=TIMPVNS07 pnpm kpi:k6 --gate`; the phases; last `pnpm verify`.

## Done when

- both runs of the live test exit 0, print their line and make no request
- docs/KPI_LOG.md has the four rows of this step, and only rows were added
- all commands exit 0, and the report has `Verify: exit 0 in <s> s`, and says which way the suite `verify` went

## Out of scope

A live call, a new acceptance suite, the documents (TIMPVNS08).
