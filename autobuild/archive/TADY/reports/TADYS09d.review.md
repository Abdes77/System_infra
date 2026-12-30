No changes needed.

No source or test file was changed, so the builder's full run still stands (`verify-proof.mjs check TADYS09d` passes: ok). I did not repeat the full verify.

What was checked, by reading unless a command is named:

- **`paidDays` against contract 17.3.** I worked these out from the contract's words and compared them with the code and the expected values of the tests (December, January):
  1. first made and paid 10 December: 22, 0
  2. made on the 10th, paid on the 14th: 18, 0
  3. paid 28 December, through January: 4, 31
  4. the same, paid 2 January (after the turn of the month): 0, 30
  5. renewal of January paid 27 December: 22, 31
  6. that renewal paid 8 January: 22, 24
  7. that renewal paid 31 January (last day): 22, 1
  8. stopped on 5 January: 0, 0
  9. new start on 12 January, paid on the 13th: 0, 19; with a charge of 0: 0, 20
  10. a stop on 28 December and a new start on the 29th in one month, with January paid before the stop: 0, 0 while unpaid; paid on the 30th: 2, 0
  11. a void `first` whose money came with or after the newest `first`: counts; before it: does not

  All agree.
- **The query**: one statement, bound to the tenant in every joined table; a tenant without a charge has one row; days are taken in UTC; order by `created_at`, then id.
- **`paid_at`**: only `applyPaid` and `countVoid` write it. Both use the `now` of the change, under the lock, and only where it is null. In `countVoid` it stands before the first return, so also after a stop. A charge of 0 goes through `applyPaid`. Money that never came leaves it null.
- **Migration 4108**: additive, no default, no rows filled; the schema equals the table (tested).
- **Port**: the plan's comparison of the block and the head with Q41.529 passes; `view` is called once, with the present UTC month.
- **Tests**: they assert real figures against the database; the `paid at` cases go through `syncInvoice` and the Stripe stand-in. What was removed with `coverage.test.ts` tested `paidThrough`, which is gone; what still holds is in `paid-days.test.ts`. `charges.test.ts` changed by two lines.
- **Rules**: nothing copied, no screen, no frozen contract file changed.

Notes, not changed:

- **For S10 (low)**: when late money of a void charge replaces the unpaid newest `first` by a cheaper `raise` (contract section 7), that raise never counts in `paidDays`, as 17.3 says. If the void charge does not itself cover the month (it was a `raise`, or a `first` of an earlier month), the month has 0 days although the raise is paid. By section 8 the month is then not covered, so the renewal job should make a renewal for it, and the days count once that is paid or 0. S10 should have a test for this case; I reasoned it from the text, since the job does not exist yet.
- One comment line above `applyPaid` in `charges.ts` is longer than its neighbours. Style only.

Commands run:

- `vitest run` of `paid-days`, `share-port`, `charges`, `sync` and `ads-funds-tables` tests: 5 files, 271 passed. The rest of the advertising folder I did not run again.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The plan's checks of the port text, of 4108 and the schema, and the size check of `charges.test.ts`: exit 0. The size check compares with `HEAD`, so after the step's commit it says nothing; the diff itself shows 2 lines.
- `grep` for `shareMonths` in the funds folder: nothing. The other grep (`paidThrough`, `monthMedia`) was not run by me; the builder reports it empty.

The line for the second look was added at the end of `autobuild/FABLE_OWED.md`, as the brief asks.
