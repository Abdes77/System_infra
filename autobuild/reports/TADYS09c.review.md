No changes needed.

No source or test file was changed, so the builder's full run still stands (`verify-proof.mjs check` passes: ok). I did not repeat the full verify.

What was checked:

- **Three histories booked through the ledger and added up by hand** (minor units). More than is left: 50,000 paid, 20,000 spent, 45,000 shared: left 0, absorbed 15,000; 10,000 paid later does not fill the hole; 5,000 corrected back does: left 10,000, absorbed 10,000. Dispute: 80,000 paid, 30,000 shared before it and 5,000 after: absorbed 35,000; won: left 45,000, absorbed 0. After a stop: 100,000 paid, 25,000 spent, 15,000 shared, 60,000 refunded, then 700 shared: absorbed 700; a new 20,000 less 4,000 shared: left 16,000.
- **`paidThrough`**, worked out from the SQL for a stop and a new start in one month: null after the stop (no budget in force); null while the new `first` is unpaid; then only charges from the new `first` on, so a renewal from before the stop does not count. Late money of a void `first` and charges of 0 follow contract 17.3. `created_at` is written from the caller's clock, with the id as tie-break.
- **`PAID_FOR`** is the old condition of `PAID_BUDGETS`, only with columns named by the alias `c`; `isZero`, the order and the walk back are untouched.
- **The oracle**: two lines, the kind in the sum of received and its shape. Nothing else. The ledger cases, properties and existing tests are unchanged.
- **Queries that name kinds one by one**: `STATE` and `VIEW` in `book.ts`, `BOOKED` in `spend.ts`, `PAID_FOR`, `hasShare`, `ONLY_ADJUSTED`. All are right for `shared`; no reader of the table was found outside the funds folder.
- **Port**: the interface equals Q41.529; the claim is asked with the present month alone; bad answers throw; no port with a `shared` row or the key is `open`; the key is read outside the transaction, also for a closed tenant.
- **Migration 4107**: additive, the form of 3723, the same list as the schema; 4105 is untouched.
- **Tests**: they assert real figures against the database and the oracle, and the generated property fails when it meets too few holes.
- **Rules**: nothing copied, no screen, no frozen contract file changed.

Commands run: the plan's named test groups (22 files, 855 passed); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (exit 0 each); the plan's three small checks (exit 0 each).

The line for the second look was added at the end of `autobuild/FABLE_OWED.md`, as the brief asks.
