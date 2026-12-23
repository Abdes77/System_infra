STATUS: DONE

Verify: exit 0 in 1496 s

What is left goes back by one credit note per paid invoice, newest first. The ledger falls before Stripe is called; what did not reach the card is booked back once, staff are told, and only staff try it again.

Attempt 2: the gate refused attempt 1 because `autobuild/steps/TADYS15.md` was changed in the tree, an edit of the orchestrator that is out again. No code or test changed since attempt 1, so the full verify of attempt 1 still stands; this report was deleted by the gate and is written again.

## Done when

- **All 17 titles of the brief**: `verify-proof.mjs tests TADYS11a '<the 17 titles>' <the three test files>`, run in attempt 1: `Test Files 3 passed (3)`, `Tests 111 passed (111)`.
- **`refund-plan.test.ts`**: `refund plan` and `loss: split`, both with a property of 300 runs.
- **`refund.test.ts`**: the eleven titles pass. The crash is tried at `refund_booked` and `credit_note`, each followed by a new call, a webhook and the job, and also before the rows are written.
- **`refund-failed.test.ts`**: the four titles pass, with every event of the stand-in going to the webhook of the whole app, except where a case drops them.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: `verify: ok` each, after the last source change.
- **Full verify**: `exit 0 in 1496 s`, 60,599 passed, 48 skipped, 0 failed. An earlier full run of mine was stopped before its end, because the coordinator asked for the change in the two tests named under Deviations; this run began after that change.
- **`verify-proof.mjs check TADYS11a packages/server/test/advertising/funds/refund.test.ts`**: result in the last section.

No case took over 0.7 s when the three files ran together, so none was run under load.

I broke the code on purpose in twelve places. Nine were caught at once, one of them (no sync before the plan) only by a list of audit rows. Three were not: no look at Stripe before a call, the card's money not kept for a failed refund, a refused credit note counted as made. I added cases for these four and repeated the four breaks: all are caught by behaviour now.

## For the review: who pays what is left

What is left of an invoice is first what failed before, and only what lies above it is for a credit note.

| Paid | Spent | Failed before | Left | Job, tenant | Staff |
| --- | --- | --- | --- | --- | --- |
| 100 | 0 | 0 | 100 | credit note 100 | the same |
| 100 | 40 | 60 | 60 | nothing | refund 60 |
| 100 | 0 (40 came back) | 60 | 100 | credit note 40 | credit note 40, then refund 60 |

In the second row a credit note over the 40 would pay the failed money by another way without staff, and credit money that was spent.

## For the next steps

- **S11b**: `beginRefunds` sets `refund_after` to null in the transaction that writes the rows. When it answers 0 and `isShareOpen: false` because nothing can be refunded, it wrote no refund, so phase 4 must clear `refund_after` itself, under the lock. It throws when Stripe is silent before the rows are written; `refund_after` then stays.
- **S11b**: phase 1 already takes up `sending` and `waiting` refunds, through `syncInvoice`.
- **S12**: `syncInvoice` reads credit notes and refunds only for a charge with a refund row; stage 3 needs them for every charge. `bookBack` and `syncRefunds` in `sync.ts` run inside the one change, so stage 3 goes right after them.
- **S12**: after a partial loss from outside, `splitLoss` can leave the rest of the tax a unit or two off what Stripe works out for the rest of the media and fee. A credit note over the whole rest is then refused, or ends as `tax_above_rest`, with an alarm. Until S12 books outside refunds this cannot come up; it needs a rule there.
- **S13a, S13b**: `refundableMinor` counts failed money too. `openRefunds` takes a reader (`db.read(openRefunds)`).

Deviations:

- `amounts.test.ts` and `shared.test.ts` (asked for by the coordinator during the step): their property tests could not fail, because `fc.assert` of fast-check 5 answers a promise that nobody awaited. Both are awaited now. Both properties hold, so there is no finding and no code was repaired. With `shareUp` rounding down on purpose, the one in `amounts.test.ts` fails as it should; I made no such trial for `shared.test.ts`. The `fc.assert` calls of my own tests are awaited.
- A new file `refund-rows.ts` holds the rows of `ads_refunds`, `findRefund` and `openRefunds`, since `sync.ts` and `refund.ts` both need them.
- `sync.ts` and `refund.ts` import each other, as the contract has each call the other. Only functions cross, so the order of loading does not matter.
- 401 and 403 do not count as a refusal, although contract section 11 says "a definite 4xx, not 409 or 429": with a wrong key every refund would end as failed. The refund stays `sending` and the job's run fails, as `invoice.ts` treats them already.
- `opts` of `syncInvoice` has two members more than the contract: `refusedCode` (for `error_code`) and `sends: false` (the caller is making the refund, so the sync does not).
- Small changes outside "Owns": `invoice.ts` exports `mayPass` and `lineOf`; a comment in `deps.ts` says that the point `credit_note` is also the one after `refunds.create`; `support.ts` got helpers for refunds.

Not confirmed: everything at Stripe was tested against the stand-in only. An invoice paid by several payments is not covered by a test: a second try of a failed refund goes to the first of them.

Skipped: none. This step has no live check, and no screen was left out.

Rule 14: no search, since refunds of this ledger are the product's own and contract section 1 names the code to use. Used: `stripe` 23.2.0 (`creditNotes`, `refunds`, error classes), `roundHalfAway` of `@erp/money`, `shareUp` of `amounts.ts`, `commitChange` through `changeFunds`, `newId`, `fast-check` in tests. Nothing was copied, no dependency added; `THIRD_PARTY.md` is unchanged. The stand-in was not changed.

The choices are the nine `- TADYS11a:` lines in `docs/DECISIONS.md`.

## Proof check

`verify-proof check TADYS11a: ok` (exit 0), run in attempt 2 on this tree.
