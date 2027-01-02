# TOF3S04c · independent review

The reviewer did not see the work. Read: the brief, Q42.303, the two commits, the migrations 4201, 4202, 4220 and 4240, `procedures/{trials,plan-prices,plans}.ts`, `row-version.ts` and `prices/offer-price.ts` of `packages/server-admin`, the server's `billing/{prices,sale-price,checkout,stripe}.ts`, the staff page's `trials/queries.ts`, the tests beside them, then the report.

## Verdict

**Accepted, with the repairs below made in place.** Must-findings: none. No order of saves sells an offer at another price than the one it names, and no published version changes its price: where a price cannot be sold, the signup sells nothing. What was open is that staff could put such an offer in front of visitors again without a word.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | should | An offer that had ended was opened again by a save with the same content, and nothing was asked about its price. A draft that was ended went the same way: it was published without the question every other draft gets. With a price archived since, the offer stood open and sold nothing. | Opening again asks about the price. Opened by a save that read it before it ended: `stale`. Tests, red before. |
| 2 | should | `trials.offers.reoffer` put an earlier version with a price that cannot be sold in the place of one that sells. The step named this as a deviation. A save that gives the same content as a new version is refused, so the two did not agree. | `reoffer` asks the same question before its transaction; the issue stands at `id`, its only field. For the version that is offered already nothing is asked. Test, red before. |
| 3 | should | The contract and the report said that a published version that gives what it gave is not asked about. Stripe was asked each time and the answer thrown away, so a change of the number of uses waited for a Stripe that did not answer. | It is decided before the question whether one is due, by the same function that decides it under the lock (`planned`). Test, red before: no request. |
| 4 | should (log) | The staff's log of `reoffer` had the two ids of the price and not what they come to; the brief wants the price before and after. | The same `price` as in the log of a save. Test, red before. |
| 5 | should (test) | The part of `take_over_first` could be broken unseen in three ways: asking whether a line is in use in place of whether one ever was, taking the key's price from the five-minute memory, and answering an error of the server when Stripe is silent on the second question. | Three cases added; each of the three changes is red now. |
| 6 | small | The price of a draft was taken away by somebody else during the question: a save that leaves the price out was `stale`, though nothing was left to ask about. | It keeps what is stored, none. Another price is `stale` as before. Test, red before. |
| 7 | small (docs) | `docs/DECISIONS.md` said that `take_over_first` goes beyond Q42.303. The requirement names it. Beyond it are `price_differs`, `not_answered`, `payments_not_set_up` and `invalid_id`. | Corrected. |
| 8 | small (docs) | `docs/RUNBOOK.md` said nothing of an offer's price, its refusals, or what to do when it is archived. | A table and two paragraphs under "Places and prices of an offer". |
| 9 | small (docs) | A staff server of the release before does not know the price: a new version it makes has none. | Written under `Deploy:` in the step's report. No offer has a price before the new server runs. |
| 10 | small | Without `expectedVersion`, a save that names an older version stands on that version, its price too. | Left: TOF1S06b decided it for all content and tests it. The staff page always sends the version. |
| 11 | small | An offer that is out of time or used up gets a later day or more uses without a question about its price. | Left: these are the numbers the step keeps open. Nothing is sold at a wrong price, and the alert comes with the first try to buy. |
| 12 | small | `trials.offers.list` does not say that a price is archived at Stripe. | Left: `plans.prices` says it for each price (`check`), and S05 reads it for the same form. |

## Answers

**A price that is not of the plan, of the other mode, not finished, or different at Stripe.** A new offer, a draft saved or published, a draft that changes its plan, a new version, an ended offer opened again and `reoffer` each ask about the price that is due under the lock, for the plan that is stored with it. A price archived between the answer and the sale is found by the check before every sale. That a price goes out of use changes nothing: an offer may name it.

**Can a published version change its price, or a save change one staff did not name?** No. Other content is a new row, and 4240 refuses the rest. A price left out is that of the version the save names; `null` is the only way to none.

**The comparison under the lock.** Right in every branch now. What is due is worked out twice by one function, before the question and under the lock. Nothing is due: no comparison. Something is due and it is not what was asked about: `stale`, with or without `expectedVersion`. A price the save names itself is always the one asked about.

**No transaction while Stripe is asked.** True by reading, for both procedures. For a save two tests also lock the plan's row from another connection during the question, which fails when the save holds it.

**Refusals.** All nine are reached by a test, at `priceId`. An unknown plan or offer, and a field that is fixed, are said first. No input was found that answers with an error of the server.

**The errors of 4240.** The report is right: none can come. The plan, the mode and the finished id of a line never change and no line goes away; plan and price of a draft are written in one statement; the statement that publishes names neither; a published row is never given another price.

**A published version with an archived price.** Open for its numbers and its end, and that is right: to end it is the first thing staff may want.

**Who reads.** The price stands in answers that need `tenants.read`, as the prices of `plans.prices` do. No Stripe id, seller or maker of the price is in them. Writing needs `plans.write`; tested with support.

**The log.** One row for each save and `reoffer` that ends well, in its transaction: the ids, what they come to, the version before and after. A refusal writes none, as everywhere in this file.

**`docs/THREAT_MODEL.md`** needs no row: no new right, no function of the database, no new reader.

## Files changed by the review

- `packages/server-admin/src/procedures/trials.ts` (findings 1 to 4, 6), `src/prices/{offer-price,index}.ts` (a read that is no longer needed is gone)
- `packages/server-admin/test/trials/offer-price.test.ts` (5 tests added, 3 widened)
- `packages/api-contract-admin/src/contract.ts` (comments)
- `docs/DECISIONS.md`, `docs/RUNBOOK.md`, `autobuild/reports/TOF3S04c.md`

## What was run

- As it came: `offer-price.test.ts`, 12 passed.
- Red first: the widened file against the code of the step: 5 failed (findings 1, 2 with 4, 3, 6, and the offer that ends while a save waits), 11 passed. With the repairs: 16 passed; with the cases of finding 5: 17.
- 23 changes of one condition each (11 in `trials.ts` of the rules of this step, 4 more of its columns and log, 1 in `row-version.ts`, 7 in `offer-price.ts`): 20 red, 3 green. Those three are finding 5 and are red with its cases. The first round of these runs was thrown away: the test tool had kept the first changed file. They were repeated without its memory, with a run of the unchanged code before and after.
- On the final tree: `packages/server-admin/test/trials`, `test/plans` and `test/json-encoding.test.ts`, `packages/api-contract-admin/test`, `packages/server/test/billing-stage/trial-old-form.test.ts`: 16 files, 409 tests passed. `tsc` of `server-admin` and `api-contract-admin`, `biome check` of both, `pnpm check`: each exit 0.

Not verified: the staff page (S05); the whole `pnpm verify` and the browser suites, which this step does not run. Only the stand-in of Stripe was asked, and nothing went online.

No frozen contract file was changed.
