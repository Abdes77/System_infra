# TADMS20c · Doubt about money, and the list

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1242. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1242`.

## Outcome

A transfer without an answer is looked for and never repeated; every line of TikTok's list is given to a row or shown to staff; and
silence is never taken for proof.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.14
  7.look-times 7.deposit-match 8`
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

- The list is read with `readPages`; only a complete read is matched, all of it in one transaction with the rows locked;
  `transfers_read_at`, and for a read of 35 days `transfers_long_read_at`, is the instant the read began. An entry that
  `matchTransfers` calls `outside` is inserted with its `transaction_id` and `is_transfer` as the entry's `transfer`, so that the
  next read knows it; an entry known by its id changes nothing in an `outside` row, also when staff made it `failed`.
- `settleDeposit(tx, { depositId, was, note })` for the staff (TADMS27), with `failed_how` `staff` and the column `note`. It takes a
  deposit in doubt or `failed` by `silence`, and an `outside` row with `is_transfer` false (contract section 6, point 14); every
  other row is refused.
- An entry without a row: `outside`, `done`, the task with the external id as subject. The time without a permitted read goes to
  `paused_seconds`.

## Done when

- `deposit-find.test.ts`: the timelines 1, 2, 3 and 5 through database and simulator; a list that breaks off concludes nothing; an
  entry of another account in the list is not used and raises the alarm; the same list read twice inserts nothing; an entry of an
  unclear type becomes `outside` with `is_transfer` false, and -60 of it frees nothing; two readers at once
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

By an agent that did not see the work, on Opus at high effort. Let the same money appear twice, late, taxed, and under another
account's id. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20a: early complete reads followed only by broken ones answer `wait` without end: a list that has not been read completely for long opens a task for staff.
- TADMS01a (review): Q41.1240 reads the list again "from the account's first day". TikTok gives at most 365 days in one request, so an account older than 363 days needs several reads, and the read is complete only when all of them are.
- TADMS00: take `instant`, `MIN_READS` and `isDayAfter` from `look-times.ts`. An instant that comes from the database must be turned into ISO text with `Z` first, or `millis` throws.
- TADMS07 (review): `answer_incomplete` or `answer_ambiguous` on any page of `listTransfers` makes the whole reading incomplete: throw away the pages before it and begin at `cursor: null`. Never count such a reading as complete.
