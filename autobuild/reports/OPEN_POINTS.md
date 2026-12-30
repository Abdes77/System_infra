# Open points of track T18L, step by step

Written by the orchestrator from each closed step's report and review; read by T18LS20, T18LS21 and T18LS26.

- T18LS01: T18LS02 must show that the real posting trigger passes `ledger_balances_guard`; so far only a temporary trigger shows it.
- T18LS01: the guard's trigger-depth condition holds only while the app roles have no `TEMP` privilege (migration 0095, `packages/db/test/security/temp-privilege.test.ts`).
- T18LS01: decision and CONTRACT lines go under the last heading of `docs/DECISIONS.md` ("Final build, track T18L (steps)"): `frozen.mjs` counts the last record line of a file.
- T18LS05: `entries.check` answers plain numbers, not safe integers, so that unsafe sums can answer `out_of_range`; no test of a handler shows it yet (T18LS09, T18LS14).
- T18LS05: a NUL character or lone surrogate in `description`, and `constructor` as a role key, pass the contract: refused in T18LS10 and T18LS13 (added to their briefs).
- T18LS05: `__proto__` in `accounts` is dropped by zod, not refused; harmless, held by a test.
- T18LS07a: `vat_role` follows design D17 literally: a VAT settlement account of kind `asset` with a tax code counts as `purchase_base`.
- T18LS07a: `LedgerNotInstalled` has no API answer yet; T18LS14 maps it to `NOT_FOUND`.
- T18LS07a: hidden account fields `active` and `pack` must answer `ledger_fields_hidden` in `checkEntryFor` (added to the brief of T18LS09).
- T18LS04a: a formula corpus test keeps an old copy of the option id pattern (review, minor).
- T18LS04a: dotted option ids in CSV and in printing were checked by reading only, not by a test.
- T18LS04a: an assertion for a dotted id in `apps/admin/test/upgrade-choices.test.ts` (`option:a.b/label/en`) was not added: `apps` was protected in that step.
- T18LS13: `isRealDay` of `packages/server/src/money/rates.ts` is exported now (one word outside "Owns").
- T18LS13: with `expectedVersion` left out, two writers at once both succeed, the second on top of the first; one `CONFLICT` only when both send a version.
- T18LS13: the settings page must send only changed roles: a role whose account was switched off since is refused with `inactive_account` (for `autobuild/UI_DEFERRED.md`, T18LS26).
- T18LS12a: `fullLedgerReader` ignores named actions: T18S (ledger files) must call it with `actionPolicy(policy, 'export')`, or a person who may read but not export counts as a full reader. To be named in the part "interfaces" of `docs/ARCHITECTURE.md` and in the closing message.
- T18LS12a: a needed field that is computed or has `autoNumber` makes every reader fall to the records engine (closed on purpose; no needed field is one today).
- T18LS02: the database does not compare an entry's currency with the base currency of its legal entity; T18LS09 must (added to its brief); T18LS20 and T18LS21 check it through every path that posts.
- T18LS02: a month whose sum passes the largest bigint answers SQLSTATE 22003, not a ledger code.
- T18LS02: the restore proof uses the engine's stage and swap functions on posted and reversed entries, not a whole restore run with journal entries.
- T18LS02: the entry's document guard is `rt_ledger_entry_a_guard`, so that the legal entity is locked before the accounts.
- Closing (chain session, 23 December 2026, order 79): the ready report lists T18L's rows of `autobuild/UI_DEFERRED.md`; those screens are built by part 59 (TUI01 to TUI25). Only once the chain session writes "159 is in main" do steps not yet built build their screens with the feature and add no new deferred row.
- Closing (same message): `main` 4f3f199ba repairs by cause request-path 402, the permissions matrix, ai-eval/builder, calendly-sync, signin-pending, signup-code and tools/kpi kpi.test.ts. Still unsteady and not ours: inbox/send/window.test.ts KINB5, ads-wire-tiktok createAdGroup, runtime feed.test.ts "backs off 30, 60, 120", inbox KINB9, K1's run time.

## T18LS03 (build)
- `document_line_guard`, `document_guard` (a draft) and `period_guard` let a row change `tenant_id` when the statement changes `app.tenant_id`. T15D confirmed it (23 December, 18:46 UTC) and repairs all three in its migration 1515, built with its step T15DS07. After that merge: run the attack tests again; `1804` stays, it does no harm beside 1515. Until then the ledger relies on its own refusal in 1804 for lines and accounts.
- To check when 1515 is merged: a draft or posted `rt_ledger_entry` moved to another tenant is refused.
- `ledger_balances_guard` asks for trigger depth 2; it relies on the app roles having no TEMP right (0095).
- T18LS03 (review): for `erp_admin` the guarantee holds for its own statements, not for a restore or `purge_tenant` (they run as the owner; documented design). To be said in the ledger's documentation (T18LS26).
- T18LS03 (review): the mark `posted` on a line is tied to the entry's state only when the entry is posted: T18LS09 sets both in one transaction.

## Merge of T15D dd8c54001 (23 December, 4c461e42d)
- It turned three tests red, repaired by T18LS04c. The next merge of T15D must again be followed by the wide test run before a step is built.
- The review of T15D's own merge says: a later step that writes audit rows about documents under a new object kind must add that kind to `aboutOf` in `packages/server/src/procedures/audit.ts` (for T18LS07b, T18LS09, T18LS10, T18LS13's `ledger_settings`, T18LS21).
- Merge review (`T18LmergeT15D.review.md`), problem 1, OPEN: `packages/server/src/money/numbering.ts` line 112 has its own `SCOPE_ID` with the old option-id pattern; a counter per dotted option is missing from `money.numbering.list` and refused by `setNext`. One shared pattern from `@erp/records`, with a test. In the brief of T18LS04.
- Problem 2, for T18LS25: `docs/acceptance/suites.json` has no result of `access-delegation`; run `pnpm accept:run --only access-delegation`. Problem 3, for T18LS25: K1 and K4 are the other side's readings; run both again.
- Not reviewed: code that copies or moves a whole tenant between databases, against the ledger tables and their guards. For T18LS21.

## T18LS04c
- For T18LS04: `sru_code` and `active` of an account are `not null` with a default; an update that clears such a field writes NULL, which the database refuses with 23502 (read in `store/write.ts`, not tried). Its error map lists no 23502. To be carried into the brief of T18LS04 before it is built.
- `pack_id` is guarded by the record store alone, by no trigger (for T18LS21).

## T18LS04b (carry into the briefs of T18LS07b, T18LS09, T18LS10, T18LS12b before they are built)
- A database error inside `systemReads` (the guard's 2 s stop on a type of 25,000 records or more too) rolls the whole change back, even when the caller caught it.
- Await each read before the next write on the same `tx`: a write sent while a read runs would be undone without an error (read in the code; no test).
- T18LS04b (review): `docs/contracts/permissions.md` 6.2 says `computed.ts` uses the system policy for two things; `systemReads` is a third. Corrected by the next step that may change it (T18LS12b).
- T18LS04b (review): `system read 7` lists the exports of `system.ts` exactly; T15DS08 and T18LS12b must add theirs. After the merge of T15DS08: expect that test red until its names are added.
- Older bug in main, reported to the chain session on 23 December, not repaired here: `totalsKey` in `packages/records/src/store/totals.ts` leaves out `thenBy`.
- The `totalsKey` defect is order 161, repaired outside this track: do NOT repair it here. Reproduction: `autobuild/reports/T18L-totals-key-repro.test.ts.txt` (moves to `autobuild/archive/T18L/reports/` at closing; name it in the ready report). A test of ours that reads totals with `thenBy` uses a tenant or type of its own per case, never the order of the reads, and its report says so (T18LS12b, T18LS11, T18LS20).

## From T15DS06 (merged 23 December)
- `databaseRefusal(type, error)` knows no caller and names a hidden field too: posting and reversal (T18LS09, T18LS10) and chart accounts (T18LS08b) pass its answer through `forCaller` before a person sees it.
- `packages/i18n/locales` has no text for `document_posted`, `document_parent`, `number_taken`, `period_locked`, `system_column`; the ledger's codes need texts too (screens are deferred).
- The dry run of the CSV import does not know system fields or posted documents (T15D's own open point).

## From the chain session, 24 December 00:26 UTC (orders 165, 166)
- Orchestrator: rebuild `erp_test` in the gap before each build and review (drop, `pnpm db:setup`, `pnpm db:migrate --target test`), nothing running meanwhile. Note whether the full verify gets shorter (before: 1,250 to 1,700 s).
- At the next merge of main: await every promise in test code, never silence the lint rule; a new isolation test file (T18LS15) goes into a list of `tools/kpi/k1-selftest.mjs` or `LEFT_OUT` with a reason; `.dependency-cruiser.cjs` keeps main's structure, our entries in the folder's rule; run ALL of packages/server's tests (field types hold `legalEntity`).

## T18LS04
- For T18LS08b (brief): until it fills `pack_id`, a `create` of an account through the store ends in a raw 23502.
- For T18LS09 and T18LS10 (briefs): `DOCUMENT_TRANSITION` is NOT mapped; T15D throws it on as a raw error. Their own checks must refuse a wrong state first; a race has to end in a clean code.
- `packages/builder/src/schema-editor/model.ts` keeps an equal copy of the option-id pattern `OPTION_ID` (for T18LS21).
- Next merge of main (from the chain session, 02:27 UTC; main 3dc414200 or later, never in the middle of a step): new required input `calendarBusy` in tests that call the audit or schedule procedures; main's restore kinds are 56 restore, 59 keep, 2 counters, 3 transient, 3 guard, ours are added to them (3 restore, 2 guard, with T15D's 1 keep and 4 guard); `connectors/uses.ts` names every table with a `connection_id`; a fake that a test closes gives the shared one back; tenancy.md has 6.8 and 6.9; `afterAnswer()` for every sign-in mail; a stored import line carries only commandId, cells and version. Then the whole of packages/server's tests on a rebuilt `erp_test`.
- T18LS04 (review): full verify 1,910 s on a rebuilt `erp_test`, so no shorter here (before 1,428 to 1,695 s). The merge of T15DS07 will meet our changes in `computed.ts` (`computedPatch`, `writeComputed`), `links.ts` and `numbering.ts`: keep both, run the ledger refusals and T15D's background-writes tests.

## T18LS06
- T18LS06 and T18LS17 ship together only: between them a CRM admin loses three counts in the audit log. T18LS17 may drop the extra role from `packages/server/test/procedures/audit.test.ts`.
- Another unsteady test, not ours: `packages/server/test/isolation/schedule.test.ts` "TSCH attack 10" when a half hour passes between seeding and the case (`autobuild/reports/T15DS05.review.md`).
- A person who may customize sees the five types in the builder's list of types without `ledger.core` (types carry no feature key; read, not tested). For T18LS21 to judge.
- `ledger_line.partner` blocks the removal of a company a line names (also a draft line). For T18LS21 and the documents (T18LS26).
- T18LS06 (review, by reading): a receipt cannot be attached to a journal entry once it is posted, because `attachments` is part of the posted record. For T18LS26: a line in `docs/OPEN_QUESTIONS.md` with the default "attach before posting; a posted entry stays as it is".

## Review rule of 24 December (order 231)
- Looked at the reviews of all 12 closed steps: each ran the step's tests; 3 to 4 minutes and no attempt to break anything: T18LS05 and T18LS13. Both are reviewed again in the next gap, with one report `autobuild/reports/T18Lsecond.review.md`. The rule goes into the briefs of the open steps in the same gap.
- Unsteady "TSCH attack 10" and the merge of T15DS07/T15DS08 (writeComputed, links, numbering, `system read 7`) wait for the same gap.

## Notes for the next merge of main (chain session, 24 December 06:34; main 6eb2b25d1)
- Order 255: after the merge read `fingerprint` in `packages/server/test/isolation/world.ts`: it must be main's, whole, with only our fixtures added to the file; a silent join can return before the tenant tables are read, and K1 then compares nothing. Look back once: did our merges of main or T15D already do this? `pnpm kpi:k1` needs `--gate`, or its last line read.
- Order 250: after the merge, before any run: `git diff <merged head> origin/main --stat`, and for every file that was in conflict read what was removed from main's side; explain each line in the merge note or put it back.
- Order 261: `packages/server/test/sso/entry.test.ts` "the code is mailed only once the answer has been sent" is red by chance on main; main's own, not ours.
- Order 270 (main cc4631227): a real merge commit between two steps. New `ab.mjs` (protect path by path; changes of protected files in a review are named; "nothing decided" = run the same gate again). `world.ts`: main's version whole, `fingerprint` is wrapped by `whole.ts` and throws when a table is missing; add only our fixtures and platform tables. `pnpm check`: a test named in `docs/security/findings.json` must exist, unskipped. Red after this merge is a finding, tell the chain session: `sso/entry.test.ts`, `tools/test/e2e-shards.test.ts`, the reply test's, alert-rules and snapshot races. Actions pinned to commit ids. Lint on promises nobody waits for holds for all code; the local test database rebuilds itself at the start of a run.

## Merge of T15D at 20fa276b6 (T15DS07 to T15DS09, 24 December)
- Both sides kept in `links.ts`, `numbering.ts`, `system-fields.ts`, `system.ts` (T15D's `system.mts` holds `systemPolicy`), `computed.ts`. Ours on top: `formulasOf` in `documents.ts` uses `computedPatch`; needs a test (empty formula result on a not-null column in a system write).
- Found: `insertSystemRows` refuses `rt_ledger_account` (`typeOn`): one change in T18LS07b, told to T15D.
- To rerun after it: the attack tests of T18LS03 against 1515 and 1804 together.

## Second review of T18LS05 and T18LS13 (done 24 December, `autobuild/reports/T18Lsecond.review.md`)
- No hole today. Its 11 tests are in `packages/server/test/ledger/settings-second.test.ts`. Findings 2 to T18LS07b, 3 and 4 to T18LS14.
- For T18A (put into the ready report): `loadAccountMap` compares each account's kind with `ACCOUNT_ROLES` and takes a misfit as not mapped (finding 1); the start day may move back without limit, and an archived entity's settings can be changed (finding 5): refuse or warn when the day moves before an opening entry.
- For T18LS25: no test holds the two lines that keep `ledger.core` out of the test plans (`packages/server/src/testing.ts`, `packages/server/test/billing/support.ts`).

## T18LS07b
- To T18LS14's brief (next gap): map `ForbiddenError`, `LedgerNotInstalled`, `MoneyEntityNotFound`, `ValidationError` of `installChart`; the isolation world applies a pack, which queues about 97 events per tenant, so suites that run `runJobsUntilIdle` on it may pass 200 passes. No limit is raised.
- To T18LS09's brief: `accountsByIds(c, ids)` answers a `Map` of id to `PostingAccount`; a removed account is missing from it.
- For the ready report: applying a pack now makes an event per account (about 97), and `tax_code` is filled from the chart.

## Parked on 24 December 2026, 11:10 UTC (chain session, the owner's order 317)
- State: 13 of 28 closed; T18LS07b built, not reviewed. Woken by "T18L, go on".
- On waking: `git status`; `pg_ctlcluster 16 main start`; `pnpm install`; `node autobuild/ab.mjs resume` and `next`. If the review counts as issued already, start its agent with the printed prompt (diff 7f534dded to 1bfbc2523); an earlier agent is gone. A patch of its first tests: `autobuild/wip/T18LS07b.patch`. In a new container the runner may ask for `takeover`.
- Then, between steps: merge T15D's head (its T15DS08b, a batch form of the system write for postings near 1,000 lines) before T18LS09 and put that function into the briefs of T18LS09 and T18LS10; the two notes under "T18LS07b" above go into the briefs of T18LS09 and T18LS14.
- Helpers of the orchestrator: `autobuild/wip/helpers/` (rebuild of `erp_test`, merge scripts, the protect check). `autobuild/wip/` is deleted before the track closes.
- The hourly check-in `trig_01FSZpaTYVT8u2FtZeSdp4rj` is switched off; switch it on again on waking.

## The open briefs follow `main` 4117a9995 (29 December 2026)
- Every note above that names an open step stands in that step's brief now. T15DS08b's batch write is `writeSystemRows` (T18LS09, through it T18LS10; T18LS11 needs no repair in `packages/records` any more; size case in T18LS21).
- T18LS16 left the plan (`docs/design/part-60.md` D11, R-A; to TUI15). K6 against the start is measured in T18LS25 only; T18LS26 writes the list for TUI15 and the DECISIONS line.
- New step T18LS08c (Q18.37): the merge review found that a kept line of a deleted tenant names its account only by id. The files of a kept table expire by the month a row was **made**, so the chart would go before its entries: the step repairs that too.
- For the coordinator: files attached to a journal entry by hand (receipts) are deleted with the tenant, as those of invoices are in `main`; bookkeeping law may ask for them. T18LS08c documents it and keeps none.
- The merge of `main` renamed: `clearedToDefaults` is `withDefaults`; `savedEvents` makes the events of system writes (in the briefs of T18LS09 and T18LS10).
- Repaired in `main` since: `totalsKey` with `thenBy`; `request-path` "a locked tenant answers 402" and `inbox/ai/kpi.test.ts` KINB9, so a failure of these is no longer excused in the gate notes.
- `main` has private copies of the check for texts PostgreSQL cannot store (`money/entities.ts`, `finance/periods.ts`, `connectors/store.ts`) beside the shared `unstorableText` of `packages/server/src/storable-text.ts`; ours uses the shared one, theirs are not ours.
- For T18LS25, before it starts (coordinator): in `main` the last entries of `docs/acceptance/suites.json` for `kpi:k2` (limit 100 s) and `test:e2e` (2,400 s) ended on time. The gate asks both to pass within their limits and has an answer for time
  only for `kpi:k1`. Nothing was loosened here; a decision like that for K1 is the coordinator's.
- K6: the shell of `main` (about 344 kB) is above our start (320 kB) plus 1.0 kB, so T18LS25 will need its ceiling line; navigation in `main` read 95 ms against our bound of 98.2 ms.

## Merge of main at 4117a9995 (29 December 2026; reviewed in `T18LmergeMain.review.md`)
- The merge review's finding 1 (the chart of accounts is not kept at a deletion) is step T18LS08c.
- For T18LS18: the CRM template has more than 200 objects now, and two upgrade tests send it in parts. Prove that the way a real tenant takes the upgrade does so too and does not meet the limit.
- Seen once in five runs, not ours: `packages/server/test/trials/lock-order.test.ts` (422 `no_trial`), a race in the test by reading; its files are main's to the byte. For the closing report.
- `node tools/test/count.mjs --compare` names six retitled cases as missing; the review lists them.
- The question on files attached to an entry is T18L-1 in `docs/OPEN_QUESTIONS.md`; the closing report names what TUI15 has to build.

## One whole run per step, joined steps (30 December 2026, order 1031)
- `t18l-checks.mjs`: `verified` answers "full verify due after the review" in the build phase of a step with a review and is strict everywhere else; `T18L_RUNS` names the folder of the records and logs. Tried on a copy of the state, with a stand-in for `pnpm`.
- T18LS11 is in T18LS10, T18LS23 in T18LS18. Points above that name T18LS11 or T18LS23 are for the joined step; the point on templates of more than 200 objects stands in the brief of T18LS18.
- For the coordinator: `takeLock` also refuses when any process of the machine runs vitest, and it sees those of another network namespace. While a whole run goes on in the second worktree, `beside`, `alone` and `kl` in the main tree are refused, and the other
  way round a whole run does not start while tests run here. The lock was not changed. A repair would compare `/proc/<pid>/ns/net` with the own one before it refuses.
- For the coordinator: a review that `ab.mjs` drops after three attempts closes its step without a gate, so without the whole run (`NEEDS.md`, "The full verify", 4).

## For the next merge of `main` (order 1079, 30 December 2026)

`main` since e7da8fba17 carries the run files of another track outside the archive (`autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps`, `reports`), until that track takes them out. In the merge keep OUR `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md`, look at each of them afterwards, and take no step brief or report of the other track over one of ours.

## From T18LS09 to T18LS15 and their reviews (30 December 2026)

- **T18LS09.** `checkEntryFor` does not say that a period is closed; the posting does. A person whose rules no longer show the entry once it is posted gets `NOT_FOUND` although it is posted (documented above the function). For T18A: a refusal of `createSystemEntry` ends the change, so look at the row of the source first; two entries of different entities in one change can deadlock with a change of the default entity.
- **T18LS09, a gap of our checks.** The closed list of number patterns in `packages/config/test/format/field-options.test.ts` was not among the step's tests; a step that changes `templates/crm` runs `packages/config` too.
- **T18LS12b.** `ledgerSums` for a restricted reader on a very large line type can meet the store's time limit (`QueryLimitError` passes through). Its re-reading leans on posted lines only becoming more.
- **T18LS10.** An entry of about 1,000 lines costs about 6,000 single inserts to reverse (in the brief of T18LS21). `reverseSystemEntry` does not compare the given `source` with the original's: T18A takes it from the entry it reverses. The description of a reversal names the original's number, also for a role from which `number` is hidden: T18LS26 says so.
- **T18LS08b.** A CSV file cannot name a legal entity, so accounts cannot be imported in a workspace with several packs (`pack_required` per row). The assistant's check before a proposal does not ask for the pack; the save refuses.
- **T18LS14.** The language given to `reverseEntry` has no test, because there is one catalog. The world of K1 applies the country pack: its cost is in the report as `K1 seconds:`.
- **T18LS15.** `ledger.chart.install` tells a person who may customize but reads no accounts which account numbers are taken: judge it in T18LS21.
