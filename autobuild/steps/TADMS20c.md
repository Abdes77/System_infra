# TADMS20c · Doubt about money, and the list

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1242. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1242`.

## Outcome

A transfer without an answer is looked for and never repeated; every line of TikTok's list is given to a row or shown to staff; and
silence is never taken for proof.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.14
  6.16 6.39 7.look-times 7.deposit-match 7.deposit-settle 8`
- with `req`: Q41.1242
- `packages/server/src/advertising/managed/{deposit-match,look-times,deposit-store,deposit-job,find}.ts`
- `packages/server/src/advertising/sync/pages.ts`

## Owns

- `packages/server/src/advertising/managed/deposit-find.ts`,
  `packages/server/src/advertising/managed/{deposit-job,deposit-store}.ts`
- `packages/server/test/advertising/managed/deposit-find.test.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The list is read with `readPages`; only a complete read is given to
  `applyTransfers`, with the instant the read began. The currency and the zone come from the account's row.
  `ForeignEntry`: nothing of the list is used, alarm `wrong_account`.
- `applyReading`, `applyTransfers`, `listedFrom` and `settleDeposit` are built (TADMS20d, `deposit-settle.ts`) and used unchanged;
  `applyTransfers` corrects the losses itself. `long` says truly whether the read began 35 days back.
- **The long read that staff wait for:** while a deposit in waits for their word (`deposit_unclear`), the list is read from 35
  days back as soon as `listedFrom` has passed, not only by the week. The task has `accountId` and is put after the transaction.
- An entry without a row: `outside`, `done`, the task with the external id as subject. The time without a permitted read goes to
  `paused_seconds`.

## Done when

- `an unpaid account's lost transfer is found` (contract section 6, point 39; through the runner): a deposit in doubt when the
  account becomes `shut`: the list is read, the row ends
- `deposit-find.test.ts`: the timelines 1, 2, 3 and 5 through database and simulator; `tax hides nothing`: money put in by hand
  beside a balance that tax lowered by as much is found by the list, though `unexplained` says 0; a list that breaks off
  concludes nothing; an entry of another account in the list is not used and raises the alarm; the same list read twice inserts
  nothing; an entry of an unclear type becomes `outside` with `is_transfer` false, and -60 of it frees nothing; two readers at
  once; a deposit that waits for staff gets its long read on the day `listedFrom` names, once
- `attacks --step TADMS20c` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/deposit-find.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS20c`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS20c`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS20c` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Losses (TADMS21).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Let the same money appear twice, late, taxed, and under another
account's id. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20a: early complete reads followed only by broken ones answer `wait` without end: a list that has not been read completely for long opens a task for staff.
- TADMS01a (review): Q41.1240 reads the list again "from the account's first day". TikTok gives at most 365 days in one request, so an account older than 363 days needs several reads, and the read is complete only when all of them are.
- TADMS00: take `instant`, `MIN_READS` and `isDayAfter` from `look-times.ts`. An instant that comes from the database must be turned into ISO text with `Z` first, or `millis` throws.
- TADMS07 (review): `answer_incomplete` or `answer_ambiguous` on any page of `listTransfers` makes the whole reading incomplete: throw away the pages before it and begin at `cursor: null`. Never count such a reading as complete.
