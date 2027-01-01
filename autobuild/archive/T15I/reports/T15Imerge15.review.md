VERDICT: APPROVED

Reviewed: 69304a2cdd (parents e41cede9ce = T15I, ebb138158a = main; merge base ac70546eec). By reading only; no test, type check or server was run.

Approved with the two test changes that lie uncommitted on top of the merge (`delete-all.slow.test.ts`, `lost-files.test.ts`); they must be committed with it. The merge commit alone was CHANGES NEEDED: two tests fail on it. The product code of the merge is right as far as reading shows.

NEEDED 1 (repaired, see "Second look"). `packages/server-admin/test/lifecycle/delete-all.slow.test.ts:176` fails on the merge. Main's new line expects the kept books to be exactly `{ adsfunds: 1, adscharges: 1, adsrefunds: 1 }`. The test plants a row in every table (line 64, `plantEveryTable`), and this track added a payment to those rows (`packages/db/test/tenant-rows.ts:603`) and the kind `payments` to what a deletion keeps (`packages/server-admin/src/lifecycle/retained.ts:67-74`). The runner of the test uses that list. So `books` also has `payments: 1`, and `toEqual` refuses it. Git saw no conflict because the track never touched the file. `pnpm verify` does not see it: slow tests run only with `ERP_SLOW_TESTS=1`; the file is in the acceptance suite `lifecycle:slow` (`docs/acceptance/suites.json:820-821`). Repair: add `payments: 1` to the expected value (and name the payments in the comment at line 151), then run that file with `ERP_SLOW_TESTS=1`. This makes the test check more, not less.

1. Conflicts
- `autobuild/kpi.json`: equals the track's file. Right: the file holds the last reading, and the track's covers more (166 tables, 368 procedures, 84 jobs; main 164, 360, 83). Main's K1 and K4 readings are replaced; its K4 row stands in `docs/KPI_LOG.md`.
- `docs/ARCHITECTURE.md:4254`: holds both the payments (kind, 4175, how the years count) and main's lost files. Right.
- `docs/DECISIONS.md`: every added line of both sides is there; nothing of the track was removed. Right.
- `docs/KPI_LOG.md`: every row of both sides is there. Right.
- `docs/OPEN_QUESTIONS.md:11-15`: the track's count and C15I-1, C15I-2, and main's paragraph of 31 December, are there. Right.
- `docs/RUNBOOK.md:4577-4590`: main's new reading instructions and the track's paragraph and half sentence on payments are there. The old sentence is not left twice. Right.
- `e2e/admin/tenants.spec.ts`: equals main's, byte for byte.
- `packages/api-contract-admin/src/contract.ts:1998-2004`: the comment names main's notes in a bundle and the track's kinds. Main's code changes are whole. Right.
- `packages/server-admin/test/lifecycle/delete-support.ts`: the imports are the union (18-26); the track's helpers (`asApp`, `plantPosted`, `plantPayment`, `plantVoid`) and main's (`plantDocument`, `plantDocumentFile`, `settlePlantedRefund`, `settlePlantedCharge`) are all whole. Right.
- Files changed by one side only equal that side. No conflict marker is left.

2. What git merged silently
- Order: `retain` writes the audit log and then the payments, `documents` writes the documents and their files, `objects` passes the line and only then removes (`delete.ts:1550-1569`, `1600-1682`). No payment is removed before it is kept.
- Last look: in the transaction that ends the writes, first the documents and then the kept rows are compared (`delete.ts:1197-1204`). A payment that also changed its invoice sends the deletion back twice, once for each. A new payment changes the row count, a void changes `voided_at` (`kept-tables.ts:29`). None is lost.
- Last pass: documents and payments have their own passes and names (`-pass<n>`, `-rows-<n>`); a new pass of one leaves the other.
- `counted_from`: payments use the same `countedFrom` as documents (`delete.ts:1373-1382`), by the day of recording. Main did not change it.
- Take-over with another `acceptLostFiles`: only that key and the closing change in the cursor (`procedures/delete.ts`, `deletionToRun`). Main's `underNewWord` starts only the documents anew; the payments' pass and standing stay and are compared at the line. Right.
- Certificate: payment files are named like all others; `lost` stands only with bundles (`delete.ts:1313-1315`, `1133`). `documentFilesLost` counts files of documents only.
- A deletion that fails for a lost file after payments were written: nothing is removed, the payment files are registered and expire, and the next deletion writes all rows again under its own id. After a failure past the line the certificate also names the earlier files (`delete.ts:1119-1136`).
- A deletion of an earlier release before its first removal has no standing for payments, so it goes back and writes them (`sameStanding`, a missing one is another).
- `retained.ts`: main's `leaveRetainedFile` and the track's entry do not touch each other; an unfinished payment file goes through it (`delete.ts`, `cleanup`).
- `tools/seed/template-intake.ts`: the track's `legalEntity` is in the list that main's new `isTargetType` reads, and in the type (`packages/intake/src/types.ts:30`). Right.
- `packages/i18n/locales`: both parse; against the track they gain main's six texts and lose nothing.

3. Rules of one side used by the other
- Role writers: `invoicing.*` and its tables store no role id (1520 and 1521 have no such column), so `holdingPublished` and `withCoverage` do not concern them. The new role rules are data that the same functions judge.
- Sign-out and request path: main lets only the exact sign-out call through (`packages/server/src/app.ts`, `LEAVING`). `invoicing.*` keeps every stage.
- `workflows.start` now answers `NOT_FOUND` for another role's workflow: no test of the track expects the old answer.
- `builder.rollback` has an optional input more: the track's callers stay valid, and the assistant's card already leaves `expectedVersion` out (`assistant/card.ts:50`).
- `db.concurrent`: main did not change it. The track's own open finding stays as it was (`autobuild/FINDINGS.md:977`).
- `role-safety.ts`: concerns connections, not tables. The new tables have their grants in `client-role.extras.json:303-304`.
- Lists: `TENANT_TABLES`, row factories, export columns, isolation inputs for all eight procedures, the job's isolation case, `system-importers.allow.json` and the frozen hashes hold the track's entries; all 54 frozen hashes of the merge commit fit. Main added no other such list.
- `pnpm typecheck` now reads `tools` too; the only such file of the track is `template-intake.ts`, which looks right. Not run here.
- What did escape is NEEDED 1.

4. Migration 4175
- It holds `audit`, `documents`, `documentfiles`, `adsfunds`, `adscharges`, `adsrefunds` and `payments`: every kind main has, plus payments.
- The writers of that list in main are 1130, 1517 and 4172; 4175 is above all three. No number clashes.

5. Tests
- No assertion of either side was dropped by the merge, with one exception that was asked for: `e2e/admin/tenants.spec.ts` is main's, so it no longer shows that acme and globex are in the list without a search, as the track's version did by paging. Both are still looked for by hostname.
- NEEDED 1 is a test that fails, not one that checks less.

Second look: the two test changes

The first look missed that `lost-files.test.ts` fails on the merge; the builder's run found it. The test runs and measurements named here are the builder's. I ran no test; I read the code and counted the clock readings in a small model of the slices.

- `delete-all.slow.test.ts:151-152, 177`: `payments: 1` is in the expected books and the comment names the payments. This is what NEEDED 1 asked for. The test checks more than before. The builder reports that it passes with `ERP_SLOW_TESTS=1`.
- `lost-files.test.ts`, "a look longer than a slice": only `budgetMs` (10,000 to 7,000) and the comment changed; every assertion is the same. It does not check less: a smaller slice cuts the look at more places (after 0, 3 and 6 files by my count), and the test still demands more than one place, rising numbers and the right totals at the end.
- The cause is right. In this test every reading of the clock costs 500 ms. Each kept table, also an empty one, takes one reading for the room and one for the save (`delete.ts`, `retain`; `tick.ts`, `checkpoint`). One more table moves the point at which the look begins inside its slice. My count gives the builder's results at every measured budget: with four tables 10,000 and 9,000 cut once, 8,000, 7,000 and 6,000 pass, 5,000 does not end; with three tables 10,000 passes.
- The comment is true: 7,000 / 500 is fourteen readings, and another kept table may move the cut again. By my count 7,000 holds for three to eight kept tables.
- 5,000 is no product fault. A slice that starts again in `retain` asks for room three times before its first save (the phase, the audit log, the first table). At 5,000, after the claim, only two of those answers are yes, so nothing is saved and `maxRuns` ends the test. This comes from the test's fixed price per reading. In the product a reading costs next to nothing, and a slice has 8 s in a request and 20 s in the worker, of which up to 5 s is left to the other parts.
- The fourth table adds no clock reading before the first save: each table is saved on its own, and a later slice starts at the table where the last one stopped. The look also saves after every page.

Open: every deletion that ends for a lost file leaves a whole copy of the payments until its years are over, as it does for documents; the "What remains" point of `docs/THREAT_MODEL.md` speaks of documents only and could name payments.
Open: K1 of the merge was not measured; `autobuild/kpi.json` shows the track's reading from before main's new isolation cases.
Open: at both looks the working tree had uncommitted changes in `docs/DECISIONS.md`, `docs/contracts/permissions.md` and `tools/contract-frozen.json`; they are not part of this commit and were not reviewed.
Open: a slice whose work before its first save took longer than its budget would start again without progress; that was so before this merge. The kept payments add one count to that work, made once per pass (`standingOf`, `delete.ts`).
