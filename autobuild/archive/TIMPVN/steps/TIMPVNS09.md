# TIMPVNS09 · Acceptance: the live test file, the readings, the commands

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate runs the short commands of "Commands" below, the live test without its variable **and** with a word in place of a token, a type check, and the phases as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`. It does not repeat K6 or the full verify; it reads their proof.
The full verify comes **once, last, in the background, with no test and no server of yours running**: `node autobuild/steps/gate.mjs full TIMPVNS09 --fresh > .tmp/full.txt 2>&1` makes the test database new and takes 20 to 70 minutes; wait at most ten minutes on one command. Put the line `Verify: exit 0 in <s> s` it prints into your report unchanged, as a line of its own (of the last run, if there were two). It also covers TIMPVNS08.
**The suite `verify` of `pnpm accept:run` is not used**: it stops at 1,000 s, a full run needs more here, and no limit is raised. Write one DECISIONS line that says so, with the time of your run; an overrun of time with every test passing is reported. Never start `pnpm accept:run` without `--only`.
If only tests outside the track fail by time, run them alone, repeat the run once, name both runs; a second failure is reported.

**Reviewer.** Read the live test: can anything leave before the terms line is ticked, and does it print a token, name, title, address or id? Read the rows of the log against the figures. Run no suite, no K6 and no full verify again. If you change the live test, run it both locked ways and the phases, and write **its full path into the step's report** as changed after the run, else the proof fails.

## Outcome

The finished track is measured once more, every acceptance command passes, and a live test exists that cannot run before the owner has answered on the terms.

## Read

- autobuild/SPEC.md Q40.282 and the KPIs; docs/KPI_LOG.md (head, last rows); tools/test/live.mjs; packages/server/test/live/intake-pipedrive.live.test.ts (the pattern); autobuild/reports/TIMPVNS01.md "Not stated" and "Terms", TIMPVNS08.md "Known limits"; packages/server/test/intake/sources/kit.ts lines 595 to 760 (how a test puts the fake behind the gate)

## Owns

- packages/server/test/live/intake-notion.live.test.ts (new); in `.env.example`, after `INTAKE_PIPEDRIVE_TOKEN=`, a comment line ("NOT to be run before Notion's terms are answered, docs/HUMAN_TODO.md TIMPVN-1") and `INTAKE_NOTION_TOKEN=`
- rows in docs/KPI_LOG.md; docs/acceptance/suites.json and autobuild/kpi.json as the commands write them; `- TIMPVNS09:` lines in docs/DECISIONS.md

## Do not change

Any file under a `src` folder, any other test. A failing command is reported, not worked around.

## Interfaces

**The live test** `live intake-notion` has three locks, read before anything else, and one line on stderr for each:
1. no `INTAKE_NOTION_TOKEN`: `live intake-notion: skipped, INTAKE_NOTION_TOKEN is not set`
2. docs/HUMAN_TODO.md has no line that matches `^- \[[xX]\] \*\*TIMPVN-1 \(`, the ticked item itself and not one that only mentions it: `live intake-notion: skipped, the terms are not answered (docs/HUMAN_TODO.md, TIMPVN-1)`. TIMPVNS10 writes that line, unticked; until then it is missing, which locks too. A missing file locks. **The same item must hold a line `Answer: yes`**; TIMPVNS10 writes `Answer:` with nothing behind it, so that a tick after a "no" opens nothing.
3. `ERP_LIVE` is not `1`, which only `pnpm test:live` sets: no line, nothing runs but the locked tests. `pnpm verify` collects this file too, and must never call Notion, whatever stands in the shell.

Skipped means: exit 0, no connection made, no request, no database. The function that decides is tested in the same file with texts for: no line, unticked, ticked, a ticked line of another track, `TIMPVN-10`, a ticked `**TIMPVN-2 (only after TIMPVN-1)**`, ticked without an answer, with `Answer: no`, and `Answer: yes` in another item. **A test named `locked: no request` runs all locked ways with a gate that throws on any request** (`setEgressForTests`); it runs whenever the file runs, also without the variable. Clause 3.1(l) of the terms stands in the file's head.

**Nobody runs it with a real token in this track.** When it may run, it reads through the real gate and runner and prints counts, codes, statuses and lengths only. The runner and the connector do not hand on a status, `request_status` or a cursor our pattern refuses: a wrapper round the gate, given to `setEgressForTests` as `watched` in kit.ts does it, notes these. It settles "Not stated":
- account, tables, the fields and one page of each, users; notices by code
- **an encoded property id in the query string: is it to be encoded once more or twice, tried both ways**; do its values come; 100 ids in one address, and the longest address that is taken
- a cursor used after ten minutes; a second page with a smaller `page_size`; what a query answers for an unknown property id (the vendor says 400 `validation_error`: a check, no open fact)
- **a table with more than 100 columns and several rows of one minute: do two queries with different properties give the same order**
- characters of property ids and cursors that our patterns do not take, and **the longest cursor seen** against our 2,048 (the vendor says length and format may change); `request_status` present on an ordinary answer or not; whether `time_zone` is ever filled (the vendor's pages disagree); whether the items of a rollup carry its id or another, and whether the pieces of one text are one item there; whether times are on the minute
- what stands in place of the 26th mention; whether more than 100 pieces of a text, options or files are cut; whether a rollup over a relation that is not shared stays in the schema, and whether its `relation_property_id` is written like the property's `id`
- how long 100 rows of the widest table take against our 3,000 ms
- only by hand, before a second run: a row archived, a row restored from the trash (does its `last_edited_time` move), a column renamed, a relation whose table is not shared

**Readings** (the day's date, step `TIMPVNS09`): KIMP20, KIMP21, KIMP22, one row each, from `.tmp/intake-sources/notion.json`, with the words "fake only: Notion was not called"; K6 by its command, which writes the row itself. K6 runs **once**; the start is autobuild/kpi.json before this step (navigation p95 139.4 ms, shell 319.4 kB). "Not worse" is judged on the shell's
kB; the p95 of one run moves and is held to its limit of 150 ms. If it alone is over, wait until nothing else runs, repeat once, report both.

**Commands**, each in the report with exit code and time: `env -u INTAKE_NOTION_TOKEN pnpm test:live intake-notion`; `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion`; `pnpm test packages/server/test/intake/sources`; if `git rev-parse --is-shallow-repository` says `true`, `git fetch --unshallow origin` (our own repository), then
`pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`; `pnpm test:e2e e2e/admin/connectors.spec.ts` (the staff page lists our eight operations; that scan broke TIMPV1 at its closing); `K6_STEP=TIMPVNS09 pnpm kpi:k6 --gate`; the phases; last the full run. `check:selftest` is part of the acceptance command: do not run it on its own.

## Done when

- the locked runs of the live test exit 0 and print their line, and `locked: no request` passes
- **its body has run once against the fake**: a temporary copy with a made-up token and `makeNotionFake`, the locks taken out, its gate `createTestEgress` with `api.notion.com` on 127.0.0.1 set before anything else (never `egressFromEnv`), passes and is deleted; its counts are in the report
- docs/KPI_LOG.md has the four rows of this step, and only rows were added
- all commands exit 0, and the report has `Verify: exit 0 in <s> s`, and says which way the suite `verify` went

## Out of scope

A live call, a new acceptance suite, the documents (TIMPVNS10).
