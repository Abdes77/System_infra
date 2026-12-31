# TS9CS05b · Report exports use stored totals

## Outcome

For a tenant with `totals.rollups` a report export answers its totals from stored totals, on the reporting copy or on the database itself, and says "Figures as of {time}" (TS9CS01 prints it). A
stored figure read on a copy never claims to be newer than the copy, and the two contracts say so.

## Read

- autobuild/steps/TS9C-common.md (section 2, items 2 to 5)
- packages/server/src/reports/export.ts and packages/server/test/reports/export-reporting.test.ts as TS9CS05a and the merge of main left them (both stores come from `exportAccess`; `EXPORT_WON_ROLE`); packages/server/src/print/access.ts, `exportAccess`; autobuild/reports/TS9CS05a.md, `Deviations:`
- packages/records/src/store/index.ts (whole: the head comment and the guard `!readsCopy(ctx)`), `readsCopy` in packages/records/src/store/computed.ts; `reporting-handle-live:` in packages/records/test/rollup/store-answer.test.ts; `grep -n 'ST-4 (TS9B)' docs/THREAT_MODEL.md`
- packages/records/src/store/rollup/store-totals.ts (`computedAt`, `isBehind`), directory.ts (`rollupsOf`: `now`, `trusted`), `rollups` and `explainTotals` in `RecordStoreDeps`
- docs/contracts/permissions.md §5.2, the paragraph "**Age.**"; docs/contracts/records.md §6.7, the point "A result may carry `computedAt`"; docs/HOWTO.md "How to change a frozen contract"
- packages/records/test/rollup/store-support.ts (how a test builds and syncs a rollup), packages/server/test/reports/export.replica.test.ts, packages/db/test/replica-support.ts, tools/db/replica.mjs
- packages/server/test/procedures/reports.test.ts (the request `reports.export`, the job and the download)

## Owns

- packages/records/src/store/index.ts (the guard and its sentence in the head comment), packages/records/src/store/rollup/store-totals.ts (the one line of `computedAt`), packages/records/src/contract.ts (the comments of `computedAt`, `rollups` and `fresh`, no type)
- packages/server/src/print/access.ts (the option of `exportAccess`), packages/server/src/reports/export.ts (its use)
- docs/THREAT_MODEL.md, the row `ST-4 (TS9B)` only
- added cases in packages/server/test/reports/export-reporting.test.ts and packages/records/test/rollup/store-answer.test.ts; packages/records/test/rollup/store.replica.test.ts (new) and its place in `TEST_FILES` of tools/db/replica.mjs, before packages/db/test/reporting.replica.test.ts, which promotes the standby and stays last (tools/db/replica.test.ts checks it)
- docs/contracts/permissions.md §5.2 and docs/contracts/records.md §6.7 (the sentences below), tools/contract-frozen.json (by `pnpm contract:record`), their record lines in docs/DECISIONS.md

## Do not change

- packages/server/src/context.ts, `recipientAccess`, `printAccess`, packages/server/src/jobs, every other job; the expectations of TS9CS05a's and TS9B's tests, but for `reporting-handle-live:` as below; any other clause of docs/contracts

## Interfaces

- **First: the record store refuses stored totals on a reporting handle.** `createRecordStore` takes `totalsWithRollups` only when `!readsCopy(ctx)`, because a copy that is behind would call its stored totals complete up to now. The next point removes that reason, so in the same change the guard goes. Everything else `readsCopy` does stays: on a reporting handle neither the kept readiness of computed fields nor the totals memory is read or filled.
- `reporting-handle-live:` pins the old rule. It keeps its tag and now proves what stays live there: with `rollups`, `explainTotals` and a totals memory on a handle with `copy: 'reporting'`, a total over a stored computed field is computed on the records, asks for the field's state on that handle (`FieldNotReadyError` while it is not ready), and no answer, stored or live, reads or fills the memory. The row ST-4 says the new rule and names `computed-at-copy:` too. Give the reason in the report.
- The row ST-4 keeps its sentence about the known case left open (TS9B-16-2: records made visible without a change-log row).
- `exportAccess(db, access, actor)` gets an optional fourth argument `{ rollups?: boolean }` that it passes to `createRecordStore`. `exportReport` sets it on both stores it may read with (the copy's, and after a refusal "still preparing" the one on the database itself), when the tenant's `features` (read there already) hold `totals.rollups` (`TOTALS_ROLLUPS_FEATURE` of ../context.ts); never `explainTotals`. The other callers (print/render.ts, print/email.ts, procedures/print.ts) pass nothing and stay live. No other job gets it.
- `records.exportCsv` copies the request's `storeDeps`, `rollups` included, to its reporting handle. It asks no totals: nothing to change.
- **`computedAt` on the copy** (`complete` in `totalsWithRollups`). In a transaction with `tx.asOf`, `computedAt` is the earlier of what it is today and `tx.asOf`: a copy three minutes behind cannot know that nothing happened since. Without `tx.asOf` nothing changes.
- **The contracts.** They promise an age of at most 120 seconds; a usable copy may be `REPORTING_MAX_LAG_SECONDS` (300) behind. Add after "Such an answer may be up to 120 seconds old." in permissions.md, and after "`computedAt` is at most 120 seconds ago" in records.md: "Read on the reporting copy (tenancy.md §4.1), the age counts from the copy's `asOf`, and `computedAt` is never later than it." In records.md the paragraph also says that with `fresh: true` a stored answer "holds every change committed before the call", which a copy that is behind cannot promise (nor can its live answer): there the added sentence ends "..., `computedAt` is never later than it, and `fresh` holds the changes committed up to it." Nothing asks with `fresh` on a reporting handle today. One record line per file: clause, reason, review `autobuild/reports/TS9CS05b.review.md`.

## Tests, names with these tags

- in export-reporting.test.ts `stored-export:` (the API-level proof of Q32.56) through the request `reports.export`, the job and the downloaded file, with the stand-in and a live, synced rollup with two dimensions: a table grouped by one of them, with a total row, has the figures of the file made with the feature off, and says "Figures as of" and "Data as of"; with two groupings the same (TS9CS04 is built); without the feature no "Figures as of"
- `stored-no-copy:` the same without a copy: "Figures as of", no "Data as of"; `stored-hidden:` a person with a hidden measure and a read condition gets the figures of the live file, and so does one who may export fewer records than they read (`EXPORT_WON_ROLE`): only the exportable records count
- `stored-hidden:` must really be answered from stored totals. The fixtures of the file go live (`CONDITIONAL_ROLE` has a range on a number, `HIDDEN_PAGE` sums the computed field `AGAIN`), so it uses a page without `AGAIN`, a rollup that holds its measures, a read rule by choice with the amount hidden, and `EXPORT_WON_ROLE`. For both persons, in pdf and xlsx: "Figures as of" is there, the figures equal the file with the feature off, and for `EXPORT_WON_ROLE` neither the group of the other records nor their sum appears
- `stored-copy-rerun:` a read cancelled on the copy and run again on the database itself, with a live rollup and a copy that says 50 minutes ago: no "Data as of", and "Figures as of" is the time of the second run (`computedAt` comes from the `tx` of the run that answered)
- in store-answer.test.ts `computed-at-copy:` a store on a reporting handle answers from stored totals, equal to the live figures; nothing pending and `tx.asOf` three minutes ago: `computedAt` is `tx.asOf`; pending changes and an older pass: the time of the pass; on a normal handle it is as before
- in store.replica.test.ts `replica-two-keys:` on the real standby, once caught up: `totals` with `rollups: true` and two keys on `{ copy: 'reporting' }` ran in recovery, carries `computedAt` not after `asOf`, and equals the live answer. Helpers: `caughtUp` of replica-support.ts; `*.replica.test.ts` runs only under `pnpm test:replica`. The stand-in is the writable database itself, so only this shows that TS9B's guards (the horizon, the epoch, `now()`) and statements work on a standby

## Done when

- `pnpm test packages/print packages/server/test/reports packages/server/test/csv packages/records/test/rollup` passes
- `pnpm test packages/permissions/test/matrix/part-10b.test.ts packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts` passes unchanged
- `pnpm test:replica` passes under its suite's 120 s, all its files run. If the sandbox refuses the standby (exit code 3): the line `TS9CS05b: the local standby could not run in this sandbox` with the output in docs/DECISIONS.md, and it is reported as not run
- `node tools/checks/frozen.mjs` and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Frozen files:`, `Replica:`

## Out of scope

- The handle, "Data as of" and the fall-backs (TS9CS05a). Other jobs, lists, print templates.

## For the reviewer

Check that a stored answer in a file is decided by the person's own rule at run time, that no other job and no other caller of `exportAccess` got `rollups`, that nothing the guard in store/index.ts protected is open now, and both contract sentences against the code. Name docs/contracts/permissions.md and docs/contracts/records.md by full path in your report.
