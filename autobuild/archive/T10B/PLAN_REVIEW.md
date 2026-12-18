# Plan review of track T10B

Planned on 11 December 2026 against `claude/final-build-t10b` at 3114635f (T10A merged).

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": T10BS11 (documents) follows T10BS10 (acceptance) on
  purpose, as the spec's step outline and `autobuild/CHAIN.md` order them: the documents copy the
  acceptance readings. T10BS11 changes no code and is checked by `pnpm check`, the report and
  owner-docs checks and its own searches.

## Choices the planner made

- `models` lists `haiku`, `sonnet` and `opus` (round 1): no step, review or retry runs on `fable`
  (owner, 9 December 2026); the retry ladder tops at opus at high.
- The reviews the spec gave to Fable (T10BS01, T10BS04, T10BS05, T10BS08, T10BS09) and the new
  loader step T10BS13 run on Opus at high by an agent that did not see the work; their Fable looks are rows of
  `autobuild/FABLE_OWED.md` (commits filled at closing).
- Checks that compare with the code before the step use the last commit that is not the step's
  (`git log … | grep -v ' <step id>'`), never `HEAD`: the gate runs a step's checks again after
  the build commit, for its review, where `git diff HEAD` is empty (T10AS06's review was dropped
  that way).

## Where the spec and the code differ (settled in the briefs)

1. The spec says T02B's guard "refuses unindexed group fields on large types". In the code and in
   records.md §6.13 a total is never refused, only stopped after the time limit
   (`QUERY_TOO_SLOW`, no field named). T10BS01 applies that guard to `thenBy`.
2. `ProcedureMeta.effect` exists already, so T10BS05 sets `effect` on `reports.export`; T10BS09
   only proves it (the spec's outline gave it to the hardening step).
3. `tools/kpi/k2.mjs` already runs every file of `packages/permissions/test/matrix/`; the spec's
   fallback (add the glob) is not needed.
4. `buildPrint` refuses the root `report` ("not built yet"); the export has its own path
   (`exportReport`) over the same loader, as design 4.3 describes.
5. The loader (`packages/server/src/print/load.ts`) does not pass `thenBy`, refuses a whole totals
   need when one measure is hidden, and labels only ids found in rows; design 5 asks for "an empty
   column with a notice in the file". T10BS04 changes the loader accordingly.
6. `finishOutput` writes the file kind `print_output` only; T10BS04 gives it a `kind`
   (`report_export`). `XLSX_CONTENT_TYPE` is private to `procedures/print.ts`; T10BS04 moves it.
7. The design's notification texts `report.ready.title` and `.failed` need two kinds (a kind has
   one title): `report.ready` and `report.failed` (T10BS04).
8. Neither feature key `reports.pages` nor `reports.export` exists, and the outline names no step
   for them: T10BS02 adds both (`definePrint` refuses an unknown key).
9. The paper texts live in `packages/server/src/print/locales/en.json`, the screen texts in
   `packages/i18n`; notification texts in `packages/server/src/notifications/locales/en.json`.
10. Report definitions need a spreadsheet hook (`sheet`) and the format in the scope
    (`REPORT_FORMAT_KEY`), which the design does not name; T10BS02 defines them.
11. `records.exportCsv` stays `effect: 'read'` with its new audit row: the read-only billing stage
    must still export (`packages/server/test/billing-stage/matrix.test.ts`).
12. `report.list`'s `limit` (1 to 1,000) cannot reach KB2's 10,000 rows: the limit is the screen's
    page size, and exports read up to 1,000 (PDF) or 10,000 (spreadsheet) rows, per the spec's
    default.

## Round 1 (coordinator's plan review, 11 December 2026)

| Finding | What was done |
| --- | --- |
| Plan level: verify timeout, models, attempts | `verify_timeout_s` 1800, `models` without `fable`, `max_attempts` 3 |
| Verify's wall time near the `accept:run` cap of 1,000 s | T10BS08 and T10BS09 record it in their reports (checked) and flag it above about 850 s |
| Bounded waits | `timeout 270` or less in T10BS04, 05, 08, 09, 10 and the new T10BS14 |
| Split T10BS02 | T10BS02 (ranges, walk types and helpers, feature keys, both entries, `report.table`, `buildReportSheets`; opus/high, review opus/high) and T10BS12 (the six other types after the exemplar; sonnet/high, review opus/high) |
| Split T10BS04 | T10BS13 (the loader: `thenBy`, hidden measures per measure, exact counts, key labels, `deadline`, the `empty` counters; opus/high, independent review opus/high, its own FABLE_OWED row) before T10BS04 (export, jobs, kinds) |
| Loader contradiction | Per-measure null and `exactCount` apply only to totals needs with the flag `report: true` (walk types, T10BS02); templates set no flag and keep their behaviour; `thenBy` and the deadline are neutral for templates |
| `COUNT_CAP` | `capped?` on the walk's result, `exactCount` sent for report needs (T10BS13), `groupsTruncated` notice, a 10,050-row exact count asserted in KB2 (T10BS14) |
| File kind `report_export` | Cleanup marks both kinds deleted (so `storageBytes` stays right); report outputs refused by `print.outputAttach` with `report_not_attachable`; test `files.test.ts` (T10BS04) |
| One build path | T10BS04 fills `buildPrint`'s `report` root and owns `build.ts`; `exportReport` has no scope, registry or notice code of its own; the reviewer checks it |
| Both feature keys | `reports.export` procedure `NOT_FOUND` without either key (T10BS05); the job fails with `report_feature_off` and `report.failed` without `reports.pages`; without `reports.export` `@erp/jobs` skips the run and the cleanup fails the row after an hour (tested, T10BS04) |
| World and setups | Both keys reach the isolation world through `ensurePlan`; test setups grant both; each job case has a control proving A's file was made |
| Calculated-column count | `buildReportSheets` returns `{ sheets, leftOut, calculatedInvalid }`, `calculatedIssues(root, walk, ctx)` for a PDF (T10BS03), read by `buildPrint` (T10BS04 check) |
| Unchanged SQL (T10BS01) | `packages/records/test/totals-sql-shapes.ts` prints six query shapes on both sample types; the gate runs it on the code before the step (extracted to `packages/records/.t10b-base/`) and now, and compares with `cmp`; T10BS09 repeats it |
| Defaults in DECISIONS | T10BS01 writes seven `- T10B: ` lines (the six spec defaults and the guard correction); T10BS01 and T10BS11 check them |
| Reviews and K6 | T10BS12 and the walk exports reviewed on opus/high; `docs/KPI_LOG.md` no longer protected in T10BS06, which reads `pnpm bundle:report` first and adds no shell import |
| Dependencies | T10BS07 on T10BS05; T10BS09 on T10BS05, T10BS08 and T10BS14 |
| Right-to-left export | In T10BS04's `export.test.ts` |
| Catalog (T10BS07) | The ar-XB check puts the saved file back and fails on a difference; one key per code of `REPORTS_EXPORT_REFUSALS` (T10BS05) and `REPORT_FAILURE_CODES` (T10BS04), checked by `codes.test.ts`; `error.invalid_vars` dropped; the label example `records:report.table.settings.measures` in T10BS02 and T10BS07 |
| Matrix screen path (T10BS08) | Through the procedures `records.totals` and `records.list` as the person, so the zod schema with `thenBy` is exercised |
| KB1 and KB2 | New T10BS14 (sonnet/high, review opus/medium) copies the KA1 test; KB1 times the whole set of a `report.pivot`'s totals calls under a read condition and states layout and index state; T10BS09 tunes on a miss; T10BS10 records a miss as a finding |
| T10BS09 content | One row in `docs/THREAT_MODEL.md` (unprotected for it), spreadsheet cells such as `=HYPERLINK(...)`, `+1` stay inline strings, the earlier review reports read |
| Reviewer fixes | Every isolation and permission brief and `why` says each reviewer fix comes with a failing-without test, listed in the review report; FABLE_OWED rows include the reviewer's fixes |
| T10BS10 | opus/high, no review (validate allows it: its checks are the acceptance commands); K3 through `node tools/kpi/k3-ready.mjs`, not ready = unchanged or `value` null with `detail` "not measured"; T10BS11's review raised to opus/high |
| T10BS05 row | After line 1428 (the `outputAttach` row); reads lines 1420 to 1430 |
| T10BS11 check | The FABLE_OWED check replaced by a check that the `| T10B | T10BS03 (part) |` row was added to `autobuild/UI_DEFERRED.md` |

## Pending brief corrections (orchestrator, 11 Dec 2026; apply with replan after T10BS03's review, before T10BS13 starts)

```diff
diff --git a/autobuild/steps/T10BS04.md b/autobuild/steps/T10BS04.md
index 9fa36c91..575ab778 100644
--- a/autobuild/steps/T10BS04.md
+++ b/autobuild/steps/T10BS04.md
@@ -137,3 +137,11 @@ branch and the person's store only; every statement on the row names the tenant
 hidden field never reaches the bytes; the notification goes to `user_id` only; report files are
 cleaned up like print files. Each fix you make comes with a test that fails without it, and your
 review report lists the fixes.
+
+## Correction from earlier steps (orchestrator, after T10BS02)
+
+- T10BS02 made `PrintDef.needs` take an optional third argument filled from the new optional
+  `PrintWalk.recordTypes` and `PrintWalk.timeZone`. `buildPrint`'s report branch must set
+  `recordTypes: access.config.recordTypes` (or the equivalent of the person's resolved
+  configuration) and `timeZone` on the walk; without them ranged report blocks export empty.
+  Test that a ranged `report.table` in an export reads the range in the person's time zone.
diff --git a/autobuild/steps/T10BS13.md b/autobuild/steps/T10BS13.md
index c955c908..3f5ef438 100644
--- a/autobuild/steps/T10BS13.md
+++ b/autobuild/steps/T10BS13.md
@@ -79,3 +79,10 @@ Fable look is owed in `autobuild/FABLE_OWED.md`). **For the reviewer:** every re
 the person's store; a hidden field never reaches a value; templates (no flag) behave exactly as
 before. Each fix you make comes with a test that fails without it, and your review report lists
 the fixes.
+
+## Correction from earlier steps (orchestrator, after T10BS12's review)
+
+- `ctx.person` only knows people found in loaded rows. The loader also loads (through the person's
+  store, hidden fields removed) the people named in the scope's page variables of person type and
+  in group keys `key`/`key2` of totals over person fields, so a `report.params` person item and a
+  total grouped by a person field print names, not ids. Test both.
```

## Orchestrator corrections after the pause (17 Dec 2026)

- T10BS04 got two corrections from earlier steps (walk `recordTypes`/`timeZone`; people named in person variables and group keys loaded by name), which needs a change to `packages/server/src/print/load.ts`. So `load.ts` left T10BS04's protect list, and its check "T10A print tests and load.ts unchanged" now checks only `packages/server/test/print` (T10A's tests stay frozen). Not a weakening: the brief now owns that change.
- T10BS03 is listed as not reviewed: its check "ARCHITECTURE.md changed by exactly one line since the commit before the step" compared against the main merge commit after the pause, which already held the change; three reviews found nothing to fix.
