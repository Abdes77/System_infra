Three problems found and fixed, all low: one in `ledger.ts`, two missing tests. The ledger rules, the lock and the SQL are right.

A source file and a test file changed, so the full run was made again after the last change, as the gate note asks.

Verify: exit 0 in 1520 s

50,786 passed, 46 skipped, 0 failed. `node autobuild/steps/verify-proof.mjs check TADYS03 packages/server/test/advertising/funds/ledger.test.ts`: ok.

## Problems found and fixed

1. **Low: `bookEntry` accepted a day that is no date.** `planSpend` refuses `today` and `2026-12-1`, but the same entry given straight to `bookEntry` was written, `today` as the day the statement ran. The test "a day that is no date is refused, not booked on another day" tried only `2026-02-30` on that path. No code does this today: spending goes through `bookSpend`. `planBooking` now refuses such a day with `bad_entry`; the test covers both spellings, and there is a line in `docs/DECISIONS.md`.
2. **Low: "a key that exists writes nothing" was tested only with rows of the same kind.** With `known` narrowed to the kind of the entry, all 132 tests passed. Added to the test: an adjustment with the key of a payment, and one with the key of an `absorbed` row.
3. **Low: that `ledgerOf` refuses two currencies was recorded as a decision and not tested.** With the refusal switched off, all tests passed. Added the case `rows of two currencies have no totals`.

Each of the three changes was checked by breaking the code again: one test fails each time.

## What was checked

- **Three histories worked out by hand and booked in the database**, one transaction per step, with `left` and `absorbed` compared after every step and the totals at the end; all as expected. The test file was temporary and is removed.
  - A dispute lost on spent money (600 absorbed), repeated, a new payment that does not pay the hole, more spending, the dispute won (600 taken back), a late correction down, a dispute on the second charge.
  - A refund from outside on spent money, a correction that pays part of the hole, the refund failing, a full refund, `over_rest`, an adjustment to 0 and one below it, a day corrected to 0.
  - Two accounts, a day with 0 twice, spending over the money, another currency, a dispute won in part, a gain above what was taken, spending on the next day.
- **State read before the lock:** no path. `bookEntry` and `bookSpend` lock first and read in later statements; the transactions use PostgreSQL's default isolation, so those reads see what the holder before committed. `ledgerOf` and `readFunding` take no lock, by contract.
- **Thirteen mistakes put into `book.ts`, `spend.ts` and `ledger.ts`:** 11 were caught, among them the lock left out of either function. The other two are problems 2 and 3, and are caught now.
- **Contract sections 3 and 4:** signatures, signs, keys, the `absorbed` row and the statement for the state match. `ledger.ts` imports only `types.ts`. The specification files of S02 are unchanged.
- **The step's own tests:** 133 passed in 7.5 s, slowest case 0.7 s. `tsc` on `book.test.ts`: no error.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No frozen contract file changed. No file was copied, so `THIRD_PARTY.md` needs no row.

Before the full run I cleared the closed tenants of the local test database with `tools/db/prune-test-tenants.mjs --all` (2,342 deleted), because they had made the builder's third run time out.

The line for the Fable review is at the end of `autobuild/FABLE_OWED.md`.

Rule 14: nothing searched; the ledger is specific to the product.

## Not changed

- The booking checks `left` and `absorbed` against the safe integers, not the sums of received, fee and tax. If one of those passed 2^53 minor units, the booking would succeed and `ledgerOf` would then refuse with `bad_entry`. No real amount comes near it, and the contract does not ask for more.
- The builder added two lines to `autobuild/FINDINGS.md`, which rule 11 does not list as a builder's file. They are true findings about tests of other tracks, so I left them for the orchestrator.
