STATUS: DONE

TADYS09b: track TADS can use the prepaid money through `FundsPort`, and `createApp` and `createAdminApp` register it when they start.

Verify: exit 0 in 1613 s

## Done when

1. **`port.test.ts` (server, 21 cases) and `port.test.ts` (staff app, 2 cases)**: `verify-proof.mjs tests TADYS09b '<the eight groups>' ...` with the paths of the plan: 17 files, 172 passed. After it only the formatting of `funds-port.ts` changed; the two port files were then run again (23 passed), and so was everything in the full run.
   - `word for word`: the interface equals the block of Q41.523, kept as text in the test. The plan's own comparison with `SPEC.md` exits 0 too.
   - `view`: null before a ledger row, with and without a funding row; received, adjusted and absorbed less refund and dispute, without fee and tax; while it is held, `for update nowait` is refused (55P03) and `for share` is not.
   - `a shared row`: 100,000, then 90,000 and 85,000 as in contract 17.5. A registered share port that keeps 30,000 open changes nothing and is never asked.
   - `summary`: fee before anything was bought (own fee, plan's fee, 0), null only without a fee, next charge day and amount.
   - `budget in force`: also the renewal of 300 tried again: `paid: true`, and 100 holds until 31 December 23:59:59 UTC.
   - `stop`: 30 and 7 days, a second stop, key off, Stripe silent, an invoice paid just before.
   - `start`: `startFundsPort()` twice, hosted, no Stripe variable: one port, `process.env` not touched, no request; with the key off `setBudget` answers `feature_off`.
   - Both apps are also built with every variable of `.env.example` unset but the database addresses; each replaces a foreign port by ours.
2. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each (lint failed once on the formatting of `funds-port.ts`, fixed), and again inside the full run.
3. **One line `startFundsPort();` in each `app.ts`**: the plan's check exits 0.
4. **Full run**: 1,551 files and 60,312 tests passed, 48 skipped. No source file changed after it.

An earlier full run was cut off after about 20 minutes, when the machine restarted; it gave no result. The database was started again and the test tenants it left were deleted before the run above.

## For the review and the next steps

- **`nextChargeMinor` is the most the next charge can be**: the whole wanted budget and its fee. What is left over is not taken off, because the rule for it (`need`) is built in S10. **S10** may want `fundsSummary` to use its amounts, but `port.ts` is not under its "Owns". TADS should show the amount as "at most" until then.
- **`feeBp` and `feeMinor` go by the fee set now**, which an order made now agrees to; `nextChargeMinor` goes by the lower of agreed and present fee. The two can therefore differ after a rise.
- **`nextChargeOn` is given while a first charge is still unpaid**: it is the day of the renewal that follows if it gets paid. It also does not look at the feature key.
- **S10** needs the day of a renewal too: `RENEWAL_DAYS_BEFORE` is in `port.ts`, and `failure.ts` holds the same five days in `AROUND_MONTH`.
- **S11b** replaces the body of `stop` in `createFundsPort`.
- `stop` for a tenant that never had funds writes a funding row with `stopped_at` and `refund_after`, as `windDown` does.

Deviations:

- `set-budget.ts` is not under "Owns": its `settleVoids` is now exported (one word), so that `stop` settles voids by the same code and also counts an invoice that was paid meanwhile.
- `stop` succeeds when Stripe is silent: collection has ended with the commit, and the void stays unsettled for the job of S10.

Skipped: none. Everything at Stripe was tested against the stand-in only, not against a live account.

Rule 14: no search; the step is the product's own wiring. Used: `setBudget`, `settleVoids`, `bookSpend`, `windDown`, `ledgerOf`, `feeOfTenant`, `chargeableFee`, `inForce`, `changeFunds`, and the form of `share-port.ts`. Nothing was copied, so `THIRD_PARTY.md` is unchanged.

UI deferred: none. The choices are the five `- TADYS09b:` lines in `docs/DECISIONS.md`.
