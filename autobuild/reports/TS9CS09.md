STATUS: DONE

# TS9CS09: Independent review of the whole track

I read the product diff of the track against `b0f3c081f` (merge base with `origin/main`), the code around it, and the earlier reports and reviews.
Two faults in the export were repaired, both red first. One gap in the tests was closed. No fault of weight high is open.

Findings:

1. **High, repaired (known before): an export that is too large could run for up to a day.** When the work limit refused the copy's build and the second build then ended with
   its own error, `firstWhole` threw the copy's `TenantBusyError`, which the job tries again without using an attempt. Now the second build has the last word;
   `TenantBusyError` is the export's error only when that build met the limit itself. File: `packages/server/src/reports/export.ts`.
   Test `copy-cap-last-word:` (2 cases: over a limit of paper; at the deadline). Red before: `expected TenantBusyError ... to match object { name: 'ReportExportError' }`.
   The second case replaces the `copy-cap:` case "the second build ends at the deadline without a document", which pinned the old order. All other `copy-cap:` and `copy-cap-other:` cases are unchanged and pass.
2. **High, repaired: a list that fails on the copy gave a finished file with an empty table and no notice.** A failed total already failed the export; a failed list did not. This is TS9C-R1,
   which was left to the keeper as older than the track. I repaired it for report exports because the copy adds causes of its own (its own statement time limit, its own server), and the
   track promises that a copy never costs an export its file. Now any read that fails for a reason that is no refusal of its query leaves the build without a document, with and without a copy;
   the export fails with that error and is tried again. The rule is the loader's own `whyEmpty`, now exported from `packages/server/src/print/load.ts`.
   Test `copy-list-error:` (on the copy, without a copy). Red before, both: `promise resolved "{ ...(3) }" instead of rejecting`.
3. **Low, repaired (test only): nothing pinned the policy given to `buildPrint`.** With `policy: exporting.policy` taken out of `export.ts`, all 320 tests I ran on reports, copy isolation and the
   matrix stayed green. The store still refused the records, so no data was exposed. `copy-export:` now compares the policy of each build; its 4 cases fail with the line taken out.
4. **Low, open:** an export whose only build, or whose build on the database itself, meets the work limit in every run is still tried again until `print.outputs.cleanup` fails its row. That is the job
   runner's rule (T06CS03), and the export really was refused each time. In `docs/DECISIONS.md`.
5. **Low, open:** a list or total that is over the query time limit on a slow copy leaves an empty block **with** its notice, although the database itself might have answered.
   The test `copy-preparing: any other refusal of the copy stays as it was` pins this on purpose.
6. **Open, older than the track, with the keeper:** TS9C-R1 for printed documents and e-mails (`print/render.ts`, `print/email.ts`), and TS9C-R2 to TS9C-R7. I did not examine R2 to R7 again.

What each attack showed ("trial" = I ran it, else by reading):

1. **Wrong policy.** `rollups` is passed by `exportReport` alone, to both of its stores, which share one export access. Only `export.ts` and `csv.ts` ask for a reporting handle. The CSV store has every dependency
   of the request's store but `db`; an API key has none and reads the database itself. Trial: the option taken from the copy's store fails the `stored-*` cases.
2. **Another tenant.** Handles come from the export's own tenant; `trackingAsOf` refuses a second handle of another one; stored rows are read by tenant and rollup id, behind row-level security. The K1 cases hold B with
   the same type ids, definition and output id. I planted no leak between tenants.
3. **Two keys.** A hidden or unknown second key is refused before stored rows are looked at. Trial: the second key left out of the match fails 9 or more tests, among them `thenby-refusals:`, `thenby-policy:` and `thenby-limit:`.
   Half-hour zones go live (`thenby-range-live:`). Trial: the check for a rollup switched off between plan and answer taken out fails both `answer-switched-off:` cases, on both storage settings.
4. **Time.** `computedAt` is cut to `tx.asOf` (trial: without it `computed-at-copy:` fails); the age counts from the later clock; the totals memory and the kept readiness are guarded where they are read; a block shows its
   oldest time; "Data as of" is the earliest time of the reads that gave a result. Every reason of the lifted refusal is covered.
5. **Writes.** A reporting handle is refused in `runWriteTransaction` before any statement; the store of an export allows no write. A copy that fails: finding 2. An unexpected error of a total there is the export's error, by the brief of TS9CS05c.
6. **Staff.** `reporting.status` gives database ids, two flags, a number, a time and a fixed word; `jobs.read` only; the handler copies named members, so no host, URL or error text can pass.
7. **Starting.** No new variable, start check or import with an effect. `.env.example` got comments only.
8. **Honest tests.** The matrix asserts 45 stored answers and 42 stored files, and `stored-each:` asserts `computedAt` of every total, so all-live would fail (trial under 1). The changed older tests are not weaker.
   `memory-separate`: main's structure with this track's one-key query, every assertion of both sides kept.
9. **Two builds.** No mixed file: one build's document is returned unchanged. Timers are cleared, `ended` never rejects, the entry of a read given up goes when the read settles. Trial: without the check on the second build's
   failures the "list only" `copy-cap:` case gives an empty table and fails. The CSV export gets the same times from `trackingAsOf`; its `asOf` is still that of every run that began.

Duplicates: none found. `trackingAsOf` and `stillPreparing` were moved out of `csv.ts`, not copied. My repair uses the loader's `whyEmpty` instead of a second list of refusals.

Not checked:
- A copy behind an address that spreads over several servers (TS9C-R3), and a difference between the clocks of app and database.
- The job run to its end with a really too large report: the tests call `exportReport`; that `report_too_large` fails the row at once I read in `jobs/reports-export.ts`.
- `pnpm kpi:totals`, K3 to K7, `test:legacy` and the browser suites: they belong to the acceptance step. The local standby did run here.

Changed code:
- `packages/server/src/reports/export.ts`
- `packages/server/src/print/load.ts` (one word: `whyEmpty` is exported)
- `packages/server/test/reports/export-reporting.test.ts`
- Documents: `docs/THREAT_MODEL.md` (the row of report files on the copy), `docs/DECISIONS.md` (two added lines, which correct those of TS9CS05e)
- Frozen files: none

Verify: exit 0

The full run began after the last change of code: 2,626 files and 114,397 tests passed, 3,525 s.

## Done when

- **Each finding with weight, repair and test:** above; both of weight high are repaired.
- `pnpm test:rollups`: exit 0, 17 files, 685 tests, `5129 comparisons, 0 differences`.
- `pnpm test:replica`: exit 0 on a real hot standby, 2 + 2 + 6 tests, 41 s.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (3972 cases, 0 failed ...)`, 262 s. That is over the 240 s limit it has in the acceptance suites, as TS9C-common.md expects.
- `pnpm kpi:k2 --gate`: exit 0, `K2: 100% (24026 of 24026 matrix cases pass ...)`, 88 s.
- `pnpm test packages/print packages/server/test/reports packages/server/test/totals packages/server/test/csv packages/server-admin/test/reporting-status.test.ts tools/kpi/test`: exit 0, 107 files, 2,045 tests passed, 1 skipped (`export.replica.test.ts`, which `test:replica` runs).
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.

Reused: `whyEmpty`, `noticing`, `begin`, `firstWhole`; in the tests `holding`, `withOnePlace`, `untilExportAt` and the seams of the file. Platform-specific code, so no outside code was searched for.

Deviations:
- Finding 2 changes what an export **without** a copy does when a list fails: before a done file with a hole, now an error that is tried again. TS9CS05e did the same for the work limit.
- TS9C-R1 in `autobuild/FINDINGS.md` still names report exports; a builder may not write there, so the orchestrator should narrow it to printed documents and e-mails.
- `autobuild/state.json` was already modified when the step began; I did not touch it.

Skipped: none
