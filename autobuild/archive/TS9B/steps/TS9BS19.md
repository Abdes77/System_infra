# TS9BS19 · Documents

## Outcome

Somebody who runs or changes this later finds in the shared documents what stored totals are, how to switch them on, what to do when something is wrong, and what a new block or an erasure must do.

## Read

- autobuild/steps/TS9B-common.md (all of it), autobuild/reports/TS9BS15.md, TS9BS16.md, TS9BS17.md, TS9BS18.md
- the code named in common section 3, packages/server/src/jobs/totals-*.ts, packages/server/src/totals/plan-tenant.ts: write what the code does, not what the design said
- docs/ARCHITECTURE.md: only the section `## Stored totals: the matcher (track TS9M)` (`grep -n` its line, then `sed`); docs/HUMAN_TODO.md headings, "Notes kept from the build" and the section "Advertising (part 41)" (the form of an item with a track id); docs/BUILD_REPORT.md section "Final build, track TADF" (the form)
- docs/THREAT_MODEL.md "The change feed (track T06A)" (the form of a row)

## Owns (added lines only; nothing existing is changed or removed)

- docs/ARCHITECTURE.md, docs/RUNBOOK.md, docs/HOWTO.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/THREAT_MODEL.md, docs/DECISIONS.md

## Do not change

- code, tests, tools, docs/design, docs/plan, docs/contracts

## What to write

- **ARCHITECTURE**, section `## Stored totals in the record store (track TS9B)`: the three tables and what they hold; the key hash; when an answer comes from them (`matchRollup`, freshness, epoch) and the meaning of `computedAt`; the three jobs, the lock, rebuild and its reasons; what ends the copies; the entry `rollup-maintenance` and its
  check; staff procedures; computed fields are never in them; that `kpi_rollup` of docs/plan/DATA_MODEL.md is built as these three tables.
- **RUNBOOK**: switching `totals.rollups` on for one workspace and what happens within a day; reading `totalsRollups.tenant`; what `totals.mismatch` means and what to do; `totalsRollups.rebuild`; switching off (ignored at once, deleted within a day); after a database restore the epoch step already there makes them rebuild.
- **HOWTO**: a new block type that asks for totals registers its shape with `defineTotalsShapes`; code that changes record values without a version or a change-log row calls `rebuildRollups` in the same change; the commands `pnpm test:rollups` and `pnpm kpi:totals`.
- **HUMAN_TODO**: `**TS9B-1**` when the first dashboard over a record type with 50,000 or more records appears, switch the key on for that workspace, how, and that the tenant's stored totals should read `live` within a day; `**TS9B-2**` measure the answer time on the hosted database once, and where to write it. `**TS9B-3**` a proposal, for the owner's decision: `CLAUDE.md`, "Data", says a copy of record data is returned only after the record store re-checked the ids; stored totals are the one exception (permissions.md §5.2), and the proposed sentence is "Stored totals (`tenant.totals_*`) answer only through the record store's `totals`, at most 120 seconds old (permissions.md §5.2)." `CLAUDE.md` itself is not edited. Plain words, ordered, nothing already asked for.
- **BUILD_REPORT**, section `## Final build, track TS9B`: what it adds, what people notice (nothing while the key is off; with it a figure can be up to two minutes behind and, until the mock-ups are built, does not say so on screen; after an own save the figure is computed live and, on a very large type, can answer "too slow" for that moment as it does today), any suite that ran over its own limit, each KPI with target, reading and verdict, what is not verified.
  `node tools/checks/report.mjs` also wants, in the suites table of that document, a row `| <suite id> | <command> | <result> | ... |` for each suite of `docs/acceptance/suites.json`: today it lacks `kpi:ai` (another track's), and `test:rollups` is new. It reads the first row with an id only: where a result differs from the first row there is, insert the new row above that one; change none.
- **THREAT_MODEL**: a row for the new copy of record data (`totals_rollup_members`, `totals_rollup_rows`): the threat, what closes it, the tests.

English of these documents: short sentences, exact names, no marketing.

## Done when

- `node autobuild/steps/ts9b-checks.mjs docs` and `scope TS9BS19` pass
- `node tools/checks/report.mjs`, `node tools/checks/findings.mjs --schema`, `node tools/checks/runbook.mjs` and `node tools/verify.mjs --only check` pass
- the report has `Shared documents:` (file and heading of each addition) and `For the chain session:` (TS9C's spec still says KT1 and KT2, now TS9B-KT1 and TS9B-KT2; what T12I must call)

## Out of scope

- Screens; `docs/acceptance`; the pull request text.

## Note from the review of TS9BS01

- The `transient` line of `docs/HOWTO.md` does not name the two new transient tables: add them.
  (`docs/contracts/tenancy.md` is changed in TS9BS06.)
