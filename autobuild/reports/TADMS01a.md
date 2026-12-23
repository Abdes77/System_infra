STATUS: DONE

TADMS01a: `docs/research/advertising-managed-tiktok.md` says what the four paths of Q41.1212 send and answer, and which
transaction types count as transfers. All five pages were read (23 December 2026, TikTok's JSON form of each). No call of the
interface.

## Done when

- **Every type has its verdict and its sentence.** "Transactions" > "The types": all 13 values of `transaction_type`, plus the row
  for an unknown value. transfer: `INCREASE_BALANCE`, `DECREASE_BALANCE` (named by Q41.1212; the page says it of no type). not
  said: `ADD_BALANCE`, `CANCELLATION`, `REFUND`, `RETURN_OF_REMAINING_BUDGET`. not a transfer: the other seven.
- **The four paths have request and answer examples:** transaction list (1 request, 2 answers), balance for the room (1, 2),
  disable (1, 2), industry list (1, 1). The disable page has no example of an answer: its two are built from its table of fields.
- **The report has `Not confirmed:`** (below).
- Commands, through `lane.sh run 5`:
  - `node autobuild/steps/tadm-checks.mjs free`: exit 0
  - `node autobuild/steps/tadm-checks.mjs contract`: exit 0
  - `node tools/verify.mjs --only typecheck`: exit 0
  - `node tools/verify.mjs --only lint`: exit 0
  - `node tools/verify.mjs --only check`: exit 0
  - `node autobuild/steps/tadm-checks.mjs scope TADMS01a`: exit 0

Rule 14: no code and no new package in this step. Reused TADT's `advertising-wire-tiktok.md` (pointed to, not copied); it records
that TikTok's official SDK is not used.

Not confirmed: which type a transfer is listed as, how returned money is listed, the sign, the zones and some balance fields:
- `INCREASE_BALANCE` and `DECREASE_BALANCE` being what our transfer is listed as (the page's account-level example shows only
  `ADD_BALANCE`, with invoice and tax).
- Under which type money returned at a closing or suspension is listed, if at all.
- The sign: amounts are unsigned in the examples, so `amount_type` is read as the sign, from the account's side.
- `create_time` being local to `timezone`; the zone of the query's `start_time` and `end_time`; tax on a transfer against the balance.
- That `transferable_amount` comes with `fields: ["min_transferable_amount"]`; the form of `min_transferable_amount.cash_amount`.
- The form of the answer of closing.

Deviations:
- Also read, beyond the brief's five pages: TikTok's help article on adjusting a balance (the three hours without spending), the
  Balance Sharing guide and the two older transaction pages (1739939116353538, 1739939140408322), to look for a statement on which
  type is a transfer. There is none.
- Choices for TADMS07 that no page or spec settles are written as ours in the document (see the decision lines).

Also changed: none

Provides: no code. `docs/research/advertising-managed-tiktok.md`, sections "Transactions", "Room for a transfer", "Closing",
"Trades", each with requests and answers to make fixtures from, and "Not confirmed" for `WIRE_NOTES`.

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS01a: only INCREASE_BALANCE and DECREASE_BALANCE are transfers, on Q41.1212's naming; ADD_BALANCE, REFUND, CANCELLATION and RETURN_OF_REMAINING_BUDGET are "not said" (`transfer: false`), because TikTok's page gives only their names.
- TADMS01a: the sign of a transaction is read from `amount_type` with the unsigned value (the page's NEGATIVE example has a positive number); BILL_PAYMENT and `amount_type` OTHER are left out as moving no balance; a transfer type whose `amount_type` contradicts it is `answer_incomplete`.
- TADMS01a: the list is asked one day wider at each end and filtered after converting, since TikTok does not say in which zone `start_time` and `end_time` are read.
- TADMS01a: a balance row with any `payment_portfolio_id` gives no `maxBackMinor`, since the balances are then the portfolio's.

Lines for autobuild/FINDINGS.md:
- TADM (TADMS01a, open, for TADMS07 and the live check): TikTok's page of `/bc/account/transaction/get/` does not say which `transaction_type` a transfer between Business Center and account has; its account-level example shows ADD_BALANCE. If our transfers come under that name, none is matched and each goes to staff. Settle with a live transfer before real money.
- TADM (TADMS01a, note): TikTok's balance page also has `max_transferable_amount.cash_amount`; Q41.1212 takes `transferable_amount`, which may count vouchers (not said), while `/bc/transfer/` is sent `cash_amount`.

Verify: exit 0 in 1672 s (1560 test files, 59703 tests)
