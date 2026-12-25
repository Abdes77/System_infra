STATUS: DONE

# TADGS14: Our manager account and the account cap

Built: `packages/ads-wire-google/src/manager.ts`, `src/cap.ts`, with `test/manager.test.ts` and `test/cap.test.ts`; one row in `src/errors.ts` for C17, with a test in `test/errors.test.ts`; four lines in `docs/DECISIONS.md`.

## Done when

1. **The six folders of fixtures pass.** All 47 files: `manager.createAccount` 7, `manager.findAccounts` 10, `manager.closeAccount` 3, `setAccountCap` 3, `googleAds.accountCapFor` 9, `googleAds.readAccountBudget` 15. Each `build*` goes through `expectRequest`, each `answer*` and `error*` through `parse` with `toEqual`, and `unknownNames` is empty for every built request.
   - `pnpm test packages/ads-wire-google`: `Test Files  32 passed (32)`, `Tests  2772 passed (2772)`.
   - The three changed test files, run again after verify: `Test Files  3 passed (3)`, `Tests  266 passed (266)`.
2. **`accountOf` names the manager for the manager's operations and the customer's account for the cap.** Checked for every fixture in both test files, and in "is the account of every request, with the manager above it only as login" (`manager.test.ts`).
3. **No built request can hold an unlimited or a lowered-by-rounding limit; amounts are right for 0, 2 and 3 digits.** `cap.test.ts`: "with %i digits proposes %i minor units exactly"; "always sends the limit spent + more, and never one without an amount" (a grid of amounts, with and without a budget; no limit type and no `INFINITE` in the request); the refused amounts; "with %i digits reads %s and %s" for reading.
4. **`pnpm verify` ran to its end**, once, alone in the container, log `.tmp/TADGS14.log`: `Test Files  1500 passed | 26 skipped (1526)`, `Tests  58356 passed | 48 skipped (58404)`, last line `exit 0 in 1639 s`. No code changed after it.

Verify: exit 0 in 1639 s

That is longer than the 1,000 to 1,400 s the brief calls normal; I raised no limit and did not look for the cause. `packages/server/test/limits/import-start.test.ts` passed alone before it (9 of 9).

Fixture corrections: none.

Existing code: nothing here is generic, and the fixtures and the research document left no request shape open. So nothing was searched, no page was opened, nothing was copied and no dependency was added. The package's own helpers were used.

## For the reviewer

- After a lost answer of `createAccount` (cut or empty body, 302, 408, 499, 5xx, a 200 without a new account's name) the caller sees outcome `unknown`. The wire cannot stop a second account by itself: the caller must look with `findAccounts` first, and an empty answer there does not prove that nothing was made.
- `accountCapFor` cannot tell whether `spentMinor` really came from `readAccountBudget`. A value that is too high raises the cap.
- `madeIn` (existing helper) checks that the proposal in the answer is one of `ctx.accountId`; otherwise the class is `unknown`.

## Deviations:

- `read` returns a `WireAnswer`, as the brief's "From earlier reviews" says.
- `readAccountBudget` reads the amounts as `BigInt` with a small reader in `cap.ts`, not with `numberOr0`: a limit in a currency of small units passes 2^53 millionths. Absent spending is still 0.
- `spentMinor` and `limitMinor` follow C14 (a credit comes off both), not the brief's shorter "from `amount_served_micros`".
- `createAccount` also takes our manager's own number, or that of the manager above it, for an unreadable answer.
- A billing setup of another account, or a time or amount in another form, is unreadable. In a second two budgets share, the later one counts.
- The page loop and the field list of `customer_client` in `manager.ts` resemble the private ones in `src/accounts.ts`. That file is not this step's, and the loop differs: the marker is compared again while the cursor counts every row. `accountOfClient` is reused.
- Not exported from `src/index.ts`; that is a later step, as for the operations before.

## For `WIRE_NOTES`

- `createAccount` sends name, currency and time zone only. `trade`, `billingId`, `identityId`, country, address, website and phone are not sent: Google has no field for them here. Currency and time zone can never be changed.
- A repeated `createAccount` makes a second account. After `unknown` look with `findAccounts`, and when it is empty ask again some minutes later.
- `closeAccount` is refused (`not_supported`): closing is staff work in Google's web interface; pause the campaigns first.
- `setAccountCap` is refused (`needs_account_budget`); `accountCapFor` and `readAccountBudget` do the work, only with monthly invoicing. Google reviews a proposal, usually within an hour: `{ ok: true }` means proposed, not in force. Nothing may rely on it.
- `spentMinor` of `accountCapFor` comes only from `readAccountBudget`, and that value is never the account's cost (`readFigures` gives it).
- **C14: read the budget again after the approval** and compare `limitMinor − spentMinor` with what was meant. When a credit of Google is larger than `moreMinor` or than the amount served, the account may spend more than `moreMinor`, by at most the credit. After `limitMinor` null (no limit) do the same, and propose again if more is left than was meant.
- A first budget that still waits for approval is not in `readAccountBudget` (null); a second `CREATE` is then refused by Google.

Skipped: no test of this step was skipped. No live check exists, because there is no account. Still unconfirmed by Google's pages: that a credit stays on top after an `UPDATE` (C14), that a budget's times are in the account's zone, and the HTTP status of the error codes. `docs/HUMAN_TODO.md` was not changed, because the brief names no line for it.

No screen was left out: the step has none.
