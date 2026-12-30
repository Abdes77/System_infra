# TADYS09b: review

Verify: exit 0 in 1472 s

No source file needed a change. One test was extended, so the full run was made again after it: 60,312 tests passed, 48 skipped.

## Found and changed

1. **The next charge day was not proven for void charges and raises (low, tests).** `summary` finds the last month that has a charge of its own and leaves out void charges and raises (contract section 8, "covered"). The code is right. But with either condition taken out of the query, every test still passed.
   - Now: `port.test.ts`, "with a budget: what is left, the fee of a month, and the next charge five days before the month". January's renewal becomes void and a raise through January is there; the next charge day goes back to 29 December. The test fails without either condition.

## Checked without a finding

- **Each member against its sentence in Q41.523:**
  - `view`: takes the funding row `for share`, then reads the totals in a statement of its own; `ledgerOf`, no list of kinds; null without a ledger row; does not ask the share port. Both comments the brief asks for are there.
  - `setBudget`: passed on unchanged, errors too. The comments say that `paid` is no word on the budget in force.
  - `summary`: null only without a fee; `feeMinor` by the wanted budget, 0 without one; `nextChargeMinor` without tax; next day in UTC, also when that day has passed.
  - `stop`: `windDown` in one commit, then the voids. It succeeds when Stripe is silent, and nothing can start collection again by itself.
  - `bookSpend`: the function of the ledger itself.
- **Interface text**: the plan's comparison with `SPEC.md` exits 0.
- **Start of both apps**: one import and one line each, just before `return app;`. The port is made of plain functions: no client, no variable read, nothing that can throw. Both apps start in a test with every variable of `.env.example` unset but the database addresses, and hosted without a Stripe variable.
- **Tests bite**: ten small faults were put into `port.ts` one after the other and taken out again. Eight were caught by the builder's tests; the other two are the ones above.
- **Rules**: nothing copied, no screen, no secret, no tenant boundary crossed, no frozen contract file changed. Exporting `settleVoids` (one word in `set-budget.ts`) is a fair deviation: a second copy would be worse.

## Left as it is

- **`nextChargeMinor` is the most the next charge can be**, not what it will be: money left over is not taken off, since that rule (`need`) comes with S10. Q41.523 says only "media + fee without tax", and the builder recorded the choice. TADS should show it as "at most", and S10 should decide whether `fundsSummary` uses its amounts.
- **An invoice paid just before a stop with `refundNow` moves the refund from 7 to 30 days.** Q41.519 says that money arriving after a stop sets the day again, and `syncInvoice` (S07a) does so. S11b may want to keep the 7 days when the tenant asked for them.
- **For TADS**: `view` holds the row only `for share`. A transaction that calls `view` and then `bookSpend` asks for the stronger lock, and two of them at once can block each other. TADS should call `bookSpend` first, or not both in one transaction, unless its own locks already keep them apart (contract 17.2 says the same of the share port).

## Not proven

Everything at Stripe was tested against the stand-in only, not against a live account.

## Commands

- `verify-proof.mjs run TADYS09b`: exit 0 in 1472 s; `verify-proof.mjs check TADYS09b packages/server/test/advertising/funds/port.test.ts`: ok. Before my run the check failed: this container had no kept run, and the later repair of `tools/kpi/test` differs from the step's commit.
- `verify-proof.mjs tests` with the eight groups and the paths of the plan: 17 files, 172 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The plan's checks of the interface text and of the one line in each `app.ts`: exit 0.

The line for the second look was added at the end of `autobuild/FABLE_OWED.md`, as the brief asks.

Rule 14: no search; a test was extended. Nothing was copied, so `THIRD_PARTY.md` is unchanged.
