# TADMS18a · review

No exported name, type, signature or behaviour changed: `deposit-amount.ts` is as the builder left it. TADMS18b, TADMS20a and
TADMS20b need nothing. Only the test file changed.

Changed after the full run: packages/server/test/advertising/managed/deposit-amount.test.ts

## Problems found

1. **Medium, a missing test, fixed.** Q41.1240 sends the platform's smallest amount only when `month` and `free` both allow it. Only
   the half about `free` was tested: with the check of `month` taken out of `amountIn`, all 44 tests passed. A later edit could so
   have sent money above the account's limit unseen. New test: "sends the smallest amount only when the month and what is left both
   allow it".
2. **Low, a missing test, fixed.** The builder's decision that money back which is `failed` by `silence` has not returned at a reading
   (`outAtReading`) had no test; the opposite rule passed. One expectation was added to the test of a reading.
3. **Low, a narrow property, fixed.** "One row more that is `failed` by `answer` changes nothing" was tried for money in only; it now
   covers refused money back too.

## Judged, not changed

- `outAtReading`, money back `failed` by `silence`: the brief names `silence` for money in only, and Q41.1242 allows `silence` for money
  back only when no balance since was lower by the amount. So "not returned" is the better reading. Should such money leave after all
  and be found in the list later, the base of that month is too high by that amount until the next month. That touches the month's
  limit only while figures are late, never I1.
- `outAtReading` takes the spending plus the balance of the reading as third count, not the kept `seenMinor`. Right: the kept one
  holds claims in doubt.

## What was checked

- Five histories, worked out on paper first; all 17 figures came out equal:
  1. Late: 200 in (210 with tax), 100 in by silence, 50 back unknown, spent 90, seen 180: `putIn` 310; at a balance of 40 out is 120.
  2. Lost: 300 in, 100 in unknown, loss 80, 30 of it reversed, spent 150, seen 250: 350; losses added back 400; out at 70 is 180.
  3. Refused: 100 in, 100 refused by answer, 50 failed by staff, 40 back refused, 20 back done (25 by TikTok), 500 ready: 80; with
     spending 85: 85; with 95 seen: 95, of which 10 unexplained.
  4. Silence, then found: 500 in, 200 back by silence: 500. Found with 190, and outside rows -60 and +40 (45 by TikTok) that are no
     transfers, -30 that is one, -60 failed by staff: 325.
  5. Found with tax, then a second one on its way: 100 in (119), 100 sending: 219; free 31, month -9, nothing goes in, held 129.
- 13 deliberate faults put into `deposit-amount.ts` one at a time and taken out again: 10 were caught before the review. Two of the
  other three are problems 1 and 2 and are caught now. The third (a `loss` that is not `done` counts) cannot occur: 4120 has
  the check `ads_deposits_loss_done`.
- The signatures against section 7 of the contract, the rows against the checks of 4120, the `fast-check` lines against TADY's branch
  (the same), the lockfile (only `fast-check` and `pure-rand`), `expected/` unchanged, nothing copied, no frozen contract file changed.

## Commands, after the change

All exit 0: `tadm-checks.mjs free`, `contract`, `tests …/deposit-amount.test.ts` (45 tests), `scope TADMS18a`;
`pnpm install --frozen-lockfile`; `pnpm check:licences`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
The full `pnpm verify` was not run, as section 1 of the contract says for a reviewer.
