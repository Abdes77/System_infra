# Review of TADMS01a · What TikTok's pages say about transfers, balances and closing

What is quoted is right: every quotation, all 13 types and their sentences stand on the pages. Seven problems were found in what
the document concludes from them, all mended in `docs/research/advertising-managed-tiktok.md`. Three new lines at the end of
`docs/DECISIONS.md` replace what differs.

1. **Medium, the request for the room was not the page's.** It sent `fields: ["min_transferable_amount"]`. The page says that the
   additional fields come "together with other fields" when `fields` holds all six values and `page_size` is 1; for a shorter list
   it says nothing. If `transferable_amount` were then missing, `maxBackMinor` would be null, and TADMS18b then takes the balance
   alone as the limit, which is more than TikTok gives back. Now all six are sent.
2. **Medium, a contradiction was guessed away.** "Take the value without its sign" turned -5 with `POSITIVE` into +5. A number below
   0 under `POSITIVE` is now `answer_incomplete`; under `NEGATIVE` it stays minus.
3. **Medium, entries could vanish.** The table passed unclear and unknown types on without a condition, the text left out every entry
   with `amount_type` `OTHER`. Now `OTHER` leaves out only the two card verification types; on any other type it is
   `answer_incomplete`.
4. **Medium, the dangerous mistake was not named.** Only the harmless direction was written down (our transfer listed as
   `ADD_BALANCE`). If TikTok lists cost or tax as `DECREASE_BALANCE`, it counts as money come back and frees it to be sent again. The
   verdict stays, because Q41.1212 names the type, but the danger and the look before `deposits.on` are now in the document.
5. **Low, more said than the page says.** "A transfer can carry tax" rested on a portfolio entry the page does not call a transfer,
   and that tax, which speaks against the reading, was not mentioned. That a bill moves no balance is not on the page either; it is
   left out because the brief of TADMS07 says so. Both are now worded so.
6. **Low, times.** In which zone the query's times are written was not said, so "one day wider" proved nothing. Now: in UTC, one day
   wider, hence at most 363 days between `from` and `to`. A missing or unreadable `timezone` or `create_time` is
   `answer_incomplete`.
7. **Low, gaps.** The default of `owner_of_account` was missing (accounts only shared with us are not listed, so an empty list
   proves nothing for them). An id in both or in neither list of the closing answer is now `answer_incomplete`. The directions of
   rounding are given.

Changed: `docs/research/advertising-managed-tiktok.md`, `docs/DECISIONS.md`. No code was changed.

What was checked:
- The five pages of the brief, the two older transaction pages (1739939116353538, 1739939140408322) and the help article, fetched
  again on 23 December 2026. A script compared the quotations and the type sentences with the page text and parsed the 11 JSON
  blocks. It could not match two quotations because of markup (balance page, help article); those were read by eye and are right.
- Not read again: the Balance Sharing guide the builder names; the document quotes nothing from it.
- By hand: `transaction_type`, `amount_type`, both transaction examples and the portfolio one, the transfer page's note on two
  records, the balance fields, the conditions and reasons of closing, the industry example, and the times and amounts worked out
  under the examples.
- No page says which type a transfer has, or how money returned at a closing is listed. The document says so in both places.
- Tests: the step has no code, so no test would fail if a fact of the document were changed. That comes with the fixtures of
  TADMS07.
- No frozen contract file changed, nothing was copied (no `THIRD_PARTY.md` row needed), no secret, no call of the interface.

Commands, through `lane.sh main`: `tadm-checks.mjs free`, `contract`, `scope TADMS01a`: exit 0 each. `phases.sh`: typecheck, lint
and check exit 0 each. No full `pnpm verify`.

For later steps:
- TADMS07: build the fixtures from the document as it is now, and give each rule above a refusing case: below 0 under `POSITIVE`,
  `OTHER` on an unknown type, a missing `timezone`, an id in neither list of the closing answer, a range over 363 days.
- TADMS07: the page also gives `max_transferable_amount.cash_amount`, "from the ad account to the Business Center", and it now
  comes with the same answer. Q41.1212 settles `transferable_amount`; the lower of the two would be the stricter limit.
- TADMS20c, TADMS24: Q41.1240 reads the list again "from the account's first day". TikTok gives at most 365 days in one request, so
  an account older than 363 days needs several reads, and the read is complete only when all are.
- TADMS08b: the simulated list needs a `DECREASE_BALANCE` that is no transfer, and money back at a closing under `DECREASE_BALANCE`,
  `REFUND` and `RETURN_OF_REMAINING_BUDGET`. No page says which it is.
- Before `deposits.on`: look at one real transfer each way and at an account that has spent, in TikTok's list. Two things must hold:
  our transfers are `INCREASE_BALANCE` and `DECREASE_BALANCE`, and cost and tax never are.
