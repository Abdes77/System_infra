# Plan review of track T10B

Planned on 11 December 2026 against `claude/final-build-t10b` at 3114635f (T10A merged).

## Warnings of `node autobuild/ab.mjs validate`

- "the last step should be kind accept": T10BS11 (documents) follows T10BS10 (acceptance) on
  purpose, as the spec's step outline and `autobuild/CHAIN.md` order them: the documents copy the
  acceptance readings. T10BS11 changes no code and is checked by `pnpm check`, the report and
  owner-docs checks and its own searches.

## Choices the planner made

- `models` lists the four tiers (as `autobuild/kit/plan.example.json`), but no step and no review
  runs on `fable` (owner, 9 December 2026). The retry ladder's strongest tier (attempt 4, review
  try 3) is `fable`: by `autobuild/CHAIN.md` "Fable reviews wait for the owner", the session starts
  such an agent on `opus` at `high` instead.
- The five reviews the spec gave to Fable (T10BS01, T10BS04, T10BS05, T10BS08, T10BS09) run on
  Opus at high by an agent that did not see the work; their Fable looks are rows of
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
