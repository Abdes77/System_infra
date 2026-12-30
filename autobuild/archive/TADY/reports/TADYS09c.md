STATUS: DONE

TADYS09c: the ledger holds what lead finding used (kind `shared`), part 39 has its port (`packages/server/src/advertising/share-port.ts`) and can ask which month is paid (`paidThrough`).

Verify: exit 0 in 1748 s

## Done when

1. **The named groups**: `node autobuild/steps/verify-proof.mjs tests TADYS09c 'shared: the ledger|shared: in the database|share port: word for word|share port: nothing registered|share port: registered|funds readers: paidThrough|ads funds tables: checks' <the paths of the plan>`: exit 0, 22 files, 855 passed.
   - `shared.test.ts`: six histories added up by hand, run through the pure ledger, the oracle and the database; the refused shapes; the property over 300 histories of S02 with `shared` rows in between. The property also fails when it met too few holes, holes paid back, or refusals.
   - `share-port.test.ts`: the port's text is pinned in the test, not read from `autobuild/SPEC.md`, which will be archived.
   - `coverage.test.ts`: every case of the brief, with fixed dates. Charges are made with `insertCharge`, `applyPaid` and `windDown`; Stripe is not involved.
2. **`ads-funds-tables.test.ts`** accepts `shared` and still refuses `gift`. The list in `schema/tenant.ts` equals `pg_get_constraintdef`, in every test tenant database (case in `shared.test.ts`, see Deviations).
3. **`ledger.reference.ts`** has the kind (2 lines). `ledger.test.ts`, `ledger.selftest.test.ts` and `book.test.ts` are unchanged and pass.
4. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. After them only the order of lines in `share-port.ts` changed; the full run covers that.
5. **Full run**, made once: 60,185 passed, 48 skipped, exit 0. No source file changed after it began. The three small checks of the plan (port text, kind in 4107 and the schema, size of the oracle change) exit 0. `verify-proof.mjs check TADYS09c packages/server/test/advertising/funds/shared.test.ts` reads this report, so it is run right after writing it.

**Mutations.** Six single changes, all caught by the three new files: the claim asked with two months; `paidThrough` without "since the newest first"; charge and `adjusted` joined by "or"; a void renewal counted; an account allowed on `shared`; `shared` never absorbed.

## Readers of `ads_funds.kind` in `packages/server/src/advertising/funds/`

| Reader | For `shared` |
| --- | --- |
| `ledger.ts` `ledgerView`, `stateFor`, `absorbedBy` | right: received is everything but `spent` and `corrected`; `rest` and `taken` go by the charge; any kind but `received` and `adjusted` is absorbed |
| `ledger.ts` `isWellFormed` | changed: new case |
| `ledger.ts` `planBooking` (`over_rest`) | right: asks only `refunded` and `disputed` |
| `book.ts` `STATE` | right: `rest` lists kinds of a charge, and `shared` has none; `left` sums all |
| `book.ts` `VIEW` | right: `not in ('spent', 'corrected')` |
| `spend.ts` `BOOKED` | right: names `spent` and `corrected`, by account; tested with a `shared` row of the same day |
| `charges.ts` `PAID_FOR` (was in `set-budget.ts`) | right: asks for `received` |
| `share.ts` `hasShare`, `coverage.ts` `ONLY_ADJUSTED` | new: ask for `shared`, and for `adjusted` |

`sync.ts` writes `received` rows and reads the ledger only through `book.ts`.

## For the review and the next steps

- `ledgerView`, `stateFor`, `absorbedBy` and the SQL of `book.ts` needed no change.
- `PAID_FOR` is the old condition with its columns named by the alias `c`; whoever uses it must call `ads_charges` `c`. `isZero`, the order and the walk back in `paidBudgets` are untouched.
- `paidThrough` for a stop and a new start in one month: null after the stop, null while the new `first` is unpaid, then the month of the new `first`, even when a renewal from before the stop reached further.
- A registered port cannot be taken away again (the block has no way to). Tests of later steps that need "no port" must run in a file, or before a case, that registers none.
- `finder.core` is not in `FEATURES`; it is compared as text and answered by a stand-in platform in the tests.

Deviations:

- The comparison of the schema's kinds with the database stands in `shared.test.ts`: "Done when" puts it beside `ads-funds-tables.test.ts`, but "Owns" allows only the new kind in that file.
- Stricter than the contract: `shareView` checks both members of both answers, and `settleShare` throws when the port answers neither `settled` nor `open`.
- "Holds `adjusted` money" is read as a sum above 0. The contract does not name money put in and taken out again.

Skipped: none. No live check belongs to this step.

Rule 14: no search; the step is platform-specific (contract section 1). Used: `bookEntry`, `lockFunding`, `readFunding`, `inForce`, `monthOf`, `nextMonth`, `platformApi`, and `fast-check` in the tests. Nothing was copied. No screen was left out.

The choices are the four `- TADYS09c:` lines in `docs/DECISIONS.md`.
