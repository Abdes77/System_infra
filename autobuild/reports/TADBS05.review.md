# TADBS05: review

Three problems found and repaired. Each has a test that fails on the code as it was handed over (I put the old `src` files back for one run:
4 tests red) and passes now. None is known to happen today: they are answers that Microsoft's pages do not rule out.

1. **Medium: an account could be made twice.** `createAccount` (`src/manager.ts`) looked at the error first. An answer with an error **and** a
   readable `AccountId` was reported as that error, mostly with the outcome `not_applied`, so a caller could have made a second account that
   can never be unlinked. It is now `unreadable` with the outcome `unknown`. A refusal without an account is still `not_applied` (tested).
2. **Medium: "not found" could hide another error.** `getObject` (`src/objects.ts`) used only the first partial error of the one object. With
   1100 ("no such campaign") in front of 516 ("a type we did not ask for") or of an entry that cannot be read, it answered `null`. Now
   `null` needs every partial error to be of class `notFound`. Lists behave as before: any partial error is an error.
3. **Low: `payable` was true for a pause we do not understand.** With `ClearFinancialStatus`, every `PauseReason` but 2 and 4 gave true. The
   page calls the field a flag, so 3 could hold the 2 of the billing service. Now only no reason, 0 and 1 give true; an unknown one gives
   null (`src/accounts.ts`; the note says so). The research document does not cover this case.

`docs/DECISIONS.md` has two new lines for these choices.

## Checked without a finding

- Every campaign type, additional field and ad type against Microsoft's pages, read again today: 8 types, 8 ad types without `Image`, and only
  `LifetimeBudgetFields` and `CpvCpmBiddingScheme` are said to hide campaigns. Statuses, budgets, shared budgets, end days, reviews.
- `markets.json`: compared by script with the table of the research document (207 of 207 equal); that table read against Microsoft's page.
- The address limits, the parent in both places, what is not sent, the refusals, the notes, paging and cursors.
- `idFrom` in `src/request.ts` (text `"0"` is no id): right, and tested.
- The tests assert real behaviour. No fixture changed, so there was no row in `CORRECTIONS.md` to open. Nothing was copied from elsewhere.
- No frozen contract file changed.

## Runs after the repairs

- The package's tests: 1615 passed. `tadb-checks.mjs tests`, `changed`, `wire`, `scope`: ok. `fixtures` (eight operations) and `report`: ok; they
  ran after the repairs in `src`, before a last change of formatting in `test/manager.test.ts`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- **`src` was repaired after the builder's full `pnpm verify`.** I did not run the full one again (the brief leaves it to the builder and to
  TADBS14), so the line `Verify: exit 0` in `TADBS05.md` is about the code before these repairs.

## For somebody else

The builder's first full run was red in `packages/server/test/isolation/oauth.test.ts` ("TOAU attack 1"), a tenant isolation test outside this
package. It passed when run again, and nobody has found the cause. I did not look into it either.
