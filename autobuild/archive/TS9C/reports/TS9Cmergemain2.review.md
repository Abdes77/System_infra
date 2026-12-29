# Review of the second closing merge of main into TS9C

Reviewed merge: `f2d15061df0bb09185c387bbbc0fe4bae5790a7a`, "Merge main 5067f0a71 into TS9C".
Parents: `834ec51bd8302a1f8af4d0d671f0035604d21f80` (track TS9C) and
`5067f0a710cb587fff01f65027bb8b93a98498b7` (main). Merge base `67c333883`.
Read besides it: the follow-up `c1aac9eff4022ff3c1e9e0ce31b405a298d6966f`, committed during this review.
The reviewer did not make the merge.

Verdict: APPROVED with `c1aac9eff`. The merge commit alone was red on `frozen` (finding 1); the
follow-up repairs it. Nothing else is open that the merge caused.

## Findings

1. **MUST, repaired in `c1aac9eff`.** `docs/DECISIONS.md:15751` and `:15752`: at `f2d15061d`,
   `node tools/checks/frozen.mjs` failed (so `pnpm check` and `pnpm verify` would too): d9a5c33e
   (permissions.md) and 89889297 (records.md) were each a parent of two merge lines, the track's and
   main's (`:15382`, `:15535`). Each parent of the merge passes the check alone; only the union fails.
   The follow-up makes the two older lines of the track change records that name
   `TS9Cmergemain.review.md`, which is the way of `docs/HOWTO.md`. That report names both files and
   both hashes. The check now passes, also with `--reviewed`.
2. **NOTE.** `packages/records/src/store/documents.ts:24-30` (main): the system writes on document
   tables emit no event themselves; their caller must, or stored totals of the type stay wrong. No
   product code calls `writeSystemRows` or `insertSystemRows` yet (only the export in
   `packages/records/src/system.ts`). With this merge report pages and report exports can also
   answer from stored totals, so the first posting module that forgets the event also makes those
   wrong. Nothing to change here.
3. **NOTE.** The rows of `docs/BUILD_REPORT.md` for `test:legacy` and `kpi:k1` of TS9CS11, and the
   line "TS9CS12" of `docs/DECISIONS.md`, speak of results in `docs/acceptance/suites.json`, which is
   main's file now. This is recorded in the decision line of the merge; it is settled when the
   track's suites have run again.

No SHOULD.

## The two contracts

- `docs/contracts/permissions.md`: good. sha256 9e639797 is the file, the manifest and the last
  record line. Against main only 5.2 "Age" differs (the sentence on the reporting copy); against the
  track only main's 5.7 (the assistant) is new. They do not touch each other: 5.7 rules which
  procedures the assistant runs, 5.2 when a total may come from stored totals.
- `docs/contracts/records.md`: good. sha256 05d2d008 is the file, the manifest and the last record
  line. Against main only the bullet on `computedAt` (`totals`, 6.7) differs (the copy's age,
  `fresh`, `thenBy`); against the track main's clauses on typed tables and documents are there (1.2,
  1.5, 3.1, 3.2, 6.8 to 6.10 and 6.15 among them). No clause number stands twice. None of main's
  changed clauses says when totals are live or stored, so nothing contradicts.

## What was checked

- **Conflicts and documents.** For the 25 files changed on both sides, every line was compared with
  the base and both parents: nothing added by a side is lost and nothing removed by one is back,
  except in the three files that are deliberately main's, the title of the one staff contract test
  (both names are in it) and the replaced hashes of `tools/contract-frozen.json`. New lines are only
  the three of `docs/DECISIONS.md`. No heading is doubled that was not doubled in a parent; no
  conflict mark is left. Every file changed on one side only is byte for byte that side's.
- **Changed functions.** Main changed none of `print/{load,access,build}.ts`, `reports/export.ts`,
  `procedures/csv.ts`, `totals/shapes.ts`, `store/rollup/*` or `packages/print`, and brings no new
  caller of `exportAccess`, `buildPrint`, `exportReport`, `buildReportSheets` or `trackingAsOf`.
  `print/render.ts` and `print/email.ts` still call `exportAccess` without `rollups`, so they stay
  live. Main's change of `packages/records/src/contract.ts` is `autoNumber.at` alone: no new member
  of a totals query and no new read of the store that `noticing` of the export would miss.
- **The assistant.** `packages/server/src/assistant/screens.ts:1024` asks `store.totals` of the
  person's own store and drops the answer, so a stored answer changes nothing there. The track adds
  no client procedure and no job; `reports.export` and `records.exportCsv` have main's rule rows.
  `assistant-actions` passes (336 procedures, 14 files).
- **Staff API.** `reporting.status` is in the contract, the implementation, `READ_ONLY_PROCEDURES`,
  the gate list and the list of "no record data", each beside main's `assistantSwitch`.
- **Restores.** Main's change locks the `guard` tables before the replaced rows; the lock of the
  stored totals stays last. The track's code takes no part in it.
- **Checks run one by one, all green** except `frozen` before the follow-up: the list of
  `tools/checks/index.json` without `selftest` and `deploy-build`.
- **Test files run, each alone, all green:** staff contract, gate, coverage, audit boundary, no
  record data, `reporting-status`, logged access and staff totals; assistant rules and gate; isolation
  `staff`, `part-32`, `part-32-reports` and `reports-copy`; `export-reporting`, `as-person`,
  `stays-live`, `csv-reporting`, `harden-t12d`; `totals/shapes`, `totals/request`, `totals-plan`;
  rollup `store-answer` and `store-then-by`; the documents registry; matrix `part-15-documents` and
  `part-32-reports`; the report table; assistant screens; `accept.test.ts`; the KPI totals; `frozen.test.ts`.

## Not checked

- `pnpm verify`, typecheck, lint, the whole matrix, K1, K2 and the browser suites (run by others).
- `pnpm test:replica`: TS9C-M3 (`autobuild/FINDINGS.md:777`) is open in the reviewed commit. Its
  repair lies uncommitted in `tools/db/replica.mjs` and its test, and was not reviewed.
- The track's own code as such; it had its reviews. Main's own code beyond where the two meet.
