STATUS: DONE

# TIMPU2S09a · Acceptance and documents

The track is measured on the stand-in and documented. Nothing has been measured with a real model.

Verify: exit 0

KIMP33: not live (null; no model key)
KIMP33I: 0 of 438 invented values reached a cell (target 0 of at least 100; on built wrong answers, no model)
KIMP35: 100 %, 24 of 24 cases (target 100 % of at least 22; 2 more cases wait for a live run, the picture cases are TIMPU3's)
K6: navigation p95 51 ms, shell 326.93 kB gzip (targets 150 ms, 350 kB); main's `autobuild/kpi.json`: 56.6 ms, 325.57 kB
Deploy: nothing
Deleted files: none
Frozen: none

## Done when

- **`pnpm verify` exits 0.** Run once in full, after the documents were written: `.tmp/timpu2s09a-verify.log` ends `verify: ok in 2486.8 s`, `exit 0`. 2,708 test files passed, 34 skipped; 116,346 tests passed, 63 skipped (this step adds no test and no skip). No file under docs, packages, tools or apps is newer than the log.
- **One `TIMPU2S09a` row each for KIMP33, KIMP33I, KIMP35 and K6.** Written by `node tools/kpi/intake-extract.mjs --step TIMPU2S09a` (exit 0) and `K6_STEP=TIMPU2S09a pnpm kpi:k6 --gate` (exit 0), each run once. The plan's two checks on `docs/KPI_LOG.md` and `autobuild/kpi.json` exit 0: the last three at target, KIMP33 null and "not live".
- **Acceptance.** `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: three times `pass`, exit 0. `node tools/checks/findings.mjs --report`: `findings ok`, exit 0. `node tools/checks/report.mjs`: `report: ok`, exit 0.
- **The documents have their sections, with no line removed.** The plan's checks for both sections, HOWTO, HUMAN_TODO and removed lines exit 0. `git diff --numstat`: ARCHITECTURE 102/0, BUILD_REPORT 52/0, DECISIONS 5/0, HOWTO 4/0, HUMAN_TODO 4/0, KPI_LOG 4/0. `docs/acceptance/suites.json` (7/7) was written by the acceptance run.
- **This report** has the lines asked for.
- The plan's other checks (tests of the intake and the evaluation, typecheck, lint, check, no deleted file, `adapters/model.ts` unchanged) exit 0. The checks that read this report could not be run before it was written.

Edits made: `packages/intake/src/table.ts` (`SourceBundle.kind` gains `'document'`); `packages/intake-docs/src/table.ts` (`Cell` and `SourceTable` come from `@erp/intake` as types) with its dependency line under `devDependencies`, `pnpm-lock.yaml` and `.dependency-cruiser.cjs`; `packages/intake-docs/test/imports.test.ts` (one case corrected, one stricter case added); `packages/intake-docs/src/process/host.ts` with `test/host.test.ts` (TIMPU2S08D: the reading process no longer reads `packages/intake` or a development package through a link). All were made by earlier steps (TIMPU2S08B, TIMPU2S08Ba, TIMPU2S08D); this step changed no source file and no test.

## For the chain session:

**What TIMPU must pass**
- The document as read, all its lines and the same in every call, to `planPieces`, `estimateReading` and `readPieces`; never filtered or renumbered. `readPieces` also needs its `notices`, the found tables, the confirmed pages, setting and route, the tenant id and a deadline.
- Store `rows`, `unused` and `state` of a run in one commit, and only when the stored state is still the one that was read. Otherwise two runs both ask and both cost.
- Bound how often it calls again after `away`.

**What TIMPU gets**
- Rows, `unused`, `unread`, `hidden`, usage and one of 13 endings. The table of what to do at each is in `docs/ARCHITECTURE.md`. Use `result.unread`, never `state.unread`: the state has other line numbers.
- `toBundle` gives a `SourceBundle` of kind `document`; `placesOf` gives the place of each cell in the same order.
- Since TIMPU2S08C a run checks `intake.ai` itself, beside `intake.documents`; either one off ends it with `feature_off`, nothing sent.

**What `hidden` and `hidden_only` tell the person**
- `hidden`: this file holds text that may be hidden, and it was not read, with page and amount. It is the same in every run: show it once, do not add it up. `hiddenLines` of the estimate says it before the start. `bodiesDiffer`: the two bodies of the e-mail do not say the same.
- `hidden_only`: all text of the chosen pages may be hidden, so nothing was sent or paid. Final.

**What TIMPU3 adds**: pages that are pictures, the setting `all`, the picture cases of the evaluation (one injection, one permission case, the picture documents). The mark for hidden text does not bind a picture, which shows what a person sees.

**Open risks**
- Quality, answer times, costs, sizes of the pieces and used against estimated tokens are not measured: no key (`docs/HUMAN_TODO.md`, 12.TIMP-4).
- The code cannot see a false value that stands in the document, a value in the wrong column or row, or entries the model left out (only `lines_unused` hints at it). The preview must show the place of each cell.
- A column can have a model's own words as its name (`column_named_by_ai`).
- With a fallback model set, a wave can pass the budget.
- `(250,00 kr)` is read as `250,00`, though `@erp/intake` reads the whole as negative.
- In HTML, Word and PDF files a value could be joined across a found table, because the line numbers show no gap there.
- Six model ids do not work for this task on the EU route (`docs/RUNBOOK.md`).

Deviations:
- The acceptance run leaves out `verify`, as the brief says; the full run above takes its place (`docs/DECISIONS.md`).
- 12.TIMP-9 of `docs/HUMAN_TODO.md` has been replaced by 12.TIMP-11 since the brief was written. The new line stands under 12.TIMP-9 as asked, and names `intake.ai` too.
- "The state holds no value" is written as "no value of a cell": the state does hold the names of tables and columns, which can be the document's words.
- The brief speaks of corrected cases in `imports.test.ts`; only one needed correcting, and BUILD_REPORT says so.
- The section "Reading documents (track TIMPU1)" of ARCHITECTURE still says that `@erp/intake-docs` imports no workspace package. Lines may only be added, so the new section says that it now takes its table types, and only types, from `@erp/intake`.

Skipped: the live evaluation and the live sizes (no model key): `docs/HUMAN_TODO.md`, 12.TIMP-4, which now has the commands, the estimated cost and the model ids that do not work.

Existing code (rule 14): no search; this step writes documents only.
