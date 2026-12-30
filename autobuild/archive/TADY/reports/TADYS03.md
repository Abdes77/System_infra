STATUS: DONE

TADYS03: the ledger: view, booking, spending, absorbed.

Verify: exit 0 in 1600 s

## Done when

1. **`ledger.test.ts` runs `ledgerCases` and `ledgerProperties` (300 runs) against `ledger.ts`.**
   `node autobuild/steps/verify-proof.mjs tests TADYS03 'ledger: cases|ledger: properties|booking: database|booking: two at once|booking: tenants apart|booking: funding row' <both files>`: exit 0, `Tests 132 passed (132)`; `ledger: cases` 96, `ledger: properties` 14. The specification files of S02 are unchanged.
2. **`book.test.ts` passes** (22 tests, same command):
   - `booking: database` (8): 60 generated steps, each booked with `bookEntry` or `bookSpend`; after each one the rows equal those of the reference ledger, `readState` equals `stateFor` for three probes (the booked key, a new key, a dispute of the same charge) and `ledgerOf` equals `ledgerView`. The 60 steps run in four transactions of 15. A case of its own asserts that they contain all seven kinds, with both signs of `refunded`, `disputed`, `corrected` and `absorbed`.
   - `booking: two at once` (11): nine races, one rollback, and eight bookings started together. In the races and the rollback the second booking starts while the first transaction is open, and the first ends only once `pg_locks` shows the second waiting.
   - `booking: tenants apart` (1): B books and commits while A holds its lock, with the same keys and charge id.
   - `booking: funding row` (2): `lockFunding`, `readFunding`, `saveFunding`.
3. **Under 12 s together, no case over 2 s.** 8.0 s with vitest's global setup, 3.1 s without; slowest case 0.8 s (0.5 s inside the full run).
4. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The repository does not type-check test files, so I also ran `tsc` on the two new ones: no error.
5. **Full run:** `exit 0 in 1600 s`, 50,785 passed, 46 skipped, 0 failed; no source file changed after it.
   `node autobuild/steps/verify-proof.mjs check TADYS03 packages/server/test/advertising/funds/ledger.test.ts`: ok.

## Full runs: four started, the last one green

No source file changed between them, and I edited none of the failing tests.

| Run | Result | Cause |
| --- | --- | --- |
| 1 | exit 1 in 1339 s, 2 failed | `packages/server/test/procedures/number-pattern-access.test.ts`, "the role without the date: records.get and records.list …" and "… the CSV export …". They forbid the text `2019` anywhere in the output, and the random record id was `…a184-f49201928e63`. Passes alone (18 of 18). |
| 2 | no result | The machine rebooted and killed it after about 15 minutes; no failure in its log up to then. |
| 3 | exit 1 in 1634 s, 1 failed | `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, …", over its limit of 120 s. It deletes every closed tenant of the test database, and the earlier runs had left thousands. Passes alone (40 of 40, 28 s). |
| 4 | exit 0 in 1600 s | |

- **The gate note allows "at most twice more". Three were started after the first.** I did not count run 2, because it gave no result. If it counts, run 4 is one too many.
- `pnpm db:setup` only creates what is missing, so it does not rebuild a test database that exists. Before run 4 I also ran the repository's `tools/db/prune-test-tenants.mjs --all` (local test databases only): 2,357 closed tenants deleted, none failed.
- The first test can fail again for any step by the same chance. Its owner could compare the values instead of searching the whole text.

## For the reviewer

- **State read before the lock:** none in `book.ts` or `spend.ts`. I broke the code on purpose to see whether the tests notice: reading the state before the lock fails 5 tests, dropping `for update` fails 8, and dropping the lock of `bookSpend` fails 1 ("same day, another total").
- `ledgerOf` and `readFunding` take no lock, by contract. A later step that decides by them must call `lockFunding` first, and read afterwards in a statement of its own.
- The state is one statement that adds up all ledger rows of the tenant. I did not measure it on a long ledger.

## Deviations:

- `readState` (`book.ts`) is exported too, so that the test can compare it with `stateFor`; `toMinor` (`ledger.ts`) and `readMinor` (`book.ts`) are the one helper that refuses unsafe integers.
- `planSpend` also refuses a day that is not written `YYYY-MM-DD`; the cases of S02 do not ask for it.
- `book.test.ts` uses the seed `SEED + 3`: the first 60 steps of `SEED` itself have no `absorbed` row.
- The choices are in `docs/DECISIONS.md`, seven lines `- TADYS03:`.

## Rule 14:

Nothing searched: the ledger is specific to the product (contract section 1, "not found on `main` or npm"). Used from the repository: `commitChange`, `getTenantDb`, `newId`, the lock pattern of `schedule/holds.ts` and `workflows/usage.ts`, `createTestTenant` and `pollUntil`, and `fast-check` (already in the catalog) in the test. No file copied, no row in `THIRD_PARTY.md`.

## Skipped:

None; the step has no live check. No screen was left out.
