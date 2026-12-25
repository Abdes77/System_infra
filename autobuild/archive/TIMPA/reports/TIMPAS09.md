STATUS: DONE

The track is measured and documented. Quality with a real model has not been measured (no key), and neither has its answer time or price.

Verify: exit 0

## Done when

1. `pnpm verify` exits 0: run whole after the documents were written, log `.tmp/timpas09-verify.log`: `Tests 65064 passed | 48 skipped`, `verify: ok in 1549.8 s`, `exit 0`. No document changed after it; only this report.
2. One `TIMPAS09` row each of KIMP2, KIMP8 and K6 in `docs/KPI_LOG.md`, KIMP8 and K6 at target: the plan's two KPI checks pass.
3. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0, three `pass` (first run: see Deviations). `node tools/checks/findings.mjs --report`: `findings ok`, exit 0. `node tools/checks/report.mjs`: `report: ok`, exit 0.
4. The documents have the sections, and `git diff --numstat` shows 0 removed lines in all of them.
5. The lines below.

The other plan checks before the verify also passed (tests of the step, `intake-map.mjs --print --gate`, section words, deleted files, fresh ids, typecheck, lint, check, the DECISIONS line). One failed first: the ceiling sentence of BUILD_REPORT broke over a line; rewrapped, then it passed.

KIMP8: 100 % (30 of 30 injection, canary and permission cases, at least 22 required), target met, on the stand-in.

KIMP2: not live: no model key; quality with a real model is not measured.

Fresh: (21 tables; `pnpm exec vitest run packages/server/test/ai-eval/intake-map-fresh.test.ts`, 2 passed; nothing changed for them)
- rules alone: types 61.9 % (13 of 21), right fields 45.2 % (57 of 126), wrong 0 % (0)
- rules plus stand-in: types 100 % (21 of 21), right fields 100 % (126 of 126), wrong 0 % (0)
- with the stand-in's right answers: a ceiling, not a quality reading; not measured with a real model
- calls per file: one table a file, 19 files with 1 call and 2 with 2; three tables a file, 7 files, 4 with 2 calls and 3 with 3

K6: navigation p95 72.1 ms, shell 319.75 kB gzip, target met (`K6_STEP=TIMPAS09 pnpm kpi:k6 --gate`, exit 0); origin/main: 70.3 ms, 319.91 kB.

Cost per file: of 3 tables, 1.65 requests on average (at most 2), 21,723 characters of requests (at most 29,179), about 5,431 estimated input tokens (at most 7,295); price: not live. Measured over the 20 files of three of the 61 fixture tables with a temporary test (removed; no command in the repository prints characters).

Deploy: nothing

Deleted files: none

Frozen: none

For the chain session:
- TIMPS1 passes `proposeWithModel` `{ tenantId, userId, tables (whole, with profiles), targets (rights and hidden fields already applied), hints, dictionary, samples, route?, signal?, timeLimitMs, counters, goOn: { plan, stillToAsk } }`, outside any transaction, and not at all with the setting `off`. It gets `{ plan, open, source, usage, stillToAsk, taken, dropped }`, stores `plan` and `stillToAsk` unread and calls again while the list is not empty; `[]` means done, so a first call passes no `stillToAsk` or every table as `{ table, from: 0, type: true }`.
- TIMPS1 must show a plan currency that is not the workspace's to the person before the import.
- `check: 'signs'` and `check: 'unread'` ask the person to look at the column ("look at this"), not "no cell can be read".
- Screens this track owes: none were built and `autobuild/UI_DEFERRED.md` has no row of it.
- TIMPK should know: the server has a second copy of the header's currency and scale reader and of a few rules `@erp/intake` does not export; one export would remove it. Seen earlier and open: `isDateFormat` refuses a month without a day, and the rules give a phone column the workspace's country even when no number of it is valid there.
- Open risks: real-model quality, answer time (12 columns at effort `high` within 20 s; lower `MAX_COLUMNS_ASKED` first) and price are unmeasured; up to 3 calls for a file of three tables; some header scales are still read as plain amounts (`docs/DECISIONS.md`, TIMPAS08E); currencies written as words.

Deviations:
- The first `accept:run` failed on `frozen:reviewed`: this machine's clone was shallow, so the merge commits of DECISIONS' merge lines were missing. `git fetch --unshallow --no-tags origin claude/final-build-timpa` added the history (no file, branch or commit changed); then `frozen ok: 53 frozen files match the manifest and are reviewed`. A gate on another shallow clone fails the same way.
- `--only verify` left out of `accept:run`, as the brief says; a DECISIONS line records it.
- The privacy line says "20 whole rows" as the brief and design do; the code sends the cells of the columns asked about, of the first 20 rows. ARCHITECTURE says so exactly.
- `packages/server/src/intake/` has six files, not five: `ai-map-util.ts` holds shared helpers.
- `ai.sends` (`off`, `names`, `examples`, `rows`) is not built; the HUMAN_TODO line says it is TIMPS1's.

Skipped: the live evaluation (`pnpm ai:eval --task intake.map --live`): `docs/HUMAN_TODO.md` 12.TIMP-4, which already had the command; one line added under it.

Verify notes: none.

Ran: `intake-map.mjs --step TIMPAS09`; the fresh and ceiling tests; the temporary cost test; `kpi:k6 --gate`; `accept:run` (twice); the plan's checks; `pnpm verify`.

Read: the brief; SPEC Q40.60 to Q40.67 and the KPI table; ARCHITECTURE 6j; BUILD_REPORT's TIMPK section; HOWTO and HUMAN_TODO places; the TIMPAS reports' named lines and TIMPAS08, 08B, 08D, 08E; DECISIONS' TIMPA lines; parts of the five source files, `tasks.ts`, the evaluation's code and `part-40-core.md`.
