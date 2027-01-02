# TOF3S12 · the one independent review of the whole track

Track TOF3, steps S01 to S10, read at `aa4f630c73` against `main` `95b113c9f6`, on 2 January 2027, by a reviewer who saw none of the work. S11 (its pages, migration `6191`) and S12 (documents) are not in it: their diff is read afterwards.

Read: `autobuild/SPEC.md` (Q42.301 to Q42.306), `docs/design/part-42.md` 3, 4 and 8, the brief of S12; then the code of the diff whole (migrations `4240` to `4249` and `6190`, `packages`, `apps`, `tools`), the tests by what they demand, the documents by whether they are true; the reviews of the steps only after that.

## Verdict

**Accepted, with the repairs below, made in place. No must.** In no path that was read or tried is a company billed a higher price without having been shown or told it before, opened when it should be shut, shut when it should be open, or deleted while it goes on. One small fault was in what staff hear (finding 1); one rule of what a former customer pays stood in the code and was held by no test (finding 2).

## Findings

| # | Weight | Problem | What was done |
| --- | --- | --- | --- |
| 1 | should | A company was told of a lower price "from your next bill". When its period ended between the sweep's reading of the subscription and its change, the bill came at the price of before, the price was put on right after it, and the row counted as done: nobody heard that the company had paid more than its mail said | `price-grant.ts` looks at the period that Stripe names in its answer, too, and raises `billed_before` before the row is done. New case in `price-grant.test.ts`, red before; with a price that is not lower nobody hears anything |
| 2 | should (test) | "After a subscription that ended, the company buys at the price of now" was not tested for a company that had gone on with an offer with a price of its own, neither before its first plan nor after one. The code is right | A case in `price-for-one.test.ts` and one more life in `offer-after-plan.test.ts`; both red when the rule is taken away |
| 3 | small (test) | The mail "that price does not come" must not go out when another price was given while it waited in the queue. Nothing held that | A case in `price-grant.test.ts`, red without the rule |
| 4 | small (test) | A price given without a subscription is not answered while one is overdue: only `active` was tried | The case has `active`, `trialing` and `past_due` |
| 5 | small | The company's own log showed `billing.price` as a code, in no words, and the filter did not offer it | `audit-words.ts`, the two catalogues; the test was red before |
| 6 | small | Was the row of the log of an offer taken after a plan not written at once, a later look writes it, and then names the plan of the offer before as the plan of before, not the one that ended | Left: who, when and which offer are right; the plan that ended stands in the rows of the purchase |
| 7 | small (documents) | For S12. What older servers do with offers and prices after a step back stands in the reports of S06 and S07 and not in the runbook; the chain session has the list. `autobuild/SPEC.md` calls `4248` and `4249` free, the hand-over `4249`: both are used, `4250` is the next one | Named here, not changed: the documents are being written |

## Answers

1. **Charged what was shown or told.** Signup: what is compared with `seen` is what is stored, the price of an offer only together with the offer, and a payment page is made only from what the signup stored and while its place holds; a refused trial leads to the plan's own terms and never to a page at the offer's price. `/billing`: `toPay`, the plans and the payment page all ask `priceFor`, and a price given, of an offer or of a signup come from one function in that order. Plan or users: the preview and the change read the price again and compare it, and a change of ours and one of the company on the same state have one key at Stripe. The sweep: nothing before the mail; a higher price never for a period that begins before the day in the mail; `none`, so nothing for the present period. A page that was open before is honoured at what it says; a price given in the meantime then counts for that subscription and is told anew. The one bill that can be above what a mail said is the known one: a lower price was told "from your next bill", and the bill came before it could be put on. Staff have the alert `billed_before` then and give the difference back (finding 1).
2. **Open, shut, deleted.** The rule without a clock holds in `billing_state`, `workspace_end`, the token meter, the price held, the events of the payment service and the staff server. Every function of the database that reads a subscription's end was listed from a migrated database and looked at: those not replaced ask these, or decide only about a debt. A deletion that waits is withdrawn, one that has begun refuses the offer, the automatic one finds no such company. A subscription that runs again ends the offer for good.
3. **Twice or lost.** One count under the lock of the family for places; one open price per company by an index, and every writer holds the company's row; one use per company and family. A release beside a payment, two starts of one person, two servers with one row, two takings of one offer: each has a case, and the mutations of their conditions are red.
4. **The process dies.** Before the mail: nothing is told. After the mail and before its note: the same key, no second mail. Between Stripe and our row: the next sweep reads the subscription, or the same key answers the same. Between closing a place, ending its page and giving it back: the page that can be paid keeps its place. Between the offer that is taken and its row of the log: the next look writes it (finding 6). Between two transactions of a signup: no page and no code was handed out yet.
5. **The joins.** `4240` to `4249` and `6190` against the bodies before them: only the changes their heads name. In `events.ts`, `checkout.ts`, `change.ts`, `advance-job.ts`, `billing.ts`, `index.ts` of the billing and the contracts no line of `main` is gone but those replaced on purpose. Every line that the diff takes out of `docs/DECISIONS.md` stands in it at another place.
6. **Rights.** All new functions have `pg_temp` last, are revoked from public and granted by name; `erp_client` has no right on `tenant_prices` nor on a helper of `platform`. By id of the company and of the row together, a row of another company is none. Staff: `tenants.price.get`, `trials.running` and the figures read with `tenants.read`; giving needs `billing.override` and `plans.write`. The price to come, the offer that follows and its taking are for the billing user signed in by themselves: not for other members, a support session, an API key or a portal user; whoever stopped being the billing user is refused under the lock. No new feature key; `billing.offers` stays off. The reason staff give is in no answer to the company, no mail, no log of its own and no export.
7. **The rules of the house** hold: the company's log by `commitChange`; no statement over both schemas; ids, minor units, UTC; texts from the catalogues; staff code in the staff packages; prices, lengths and limits come from data. The 14 days, the 48 hours and the numbers of places are each one function of a migration, as the specification has them.
8. **Older servers and a step back.** The functions an older server calls keep name, arguments and answers. What a company holds and whether it is open is decided in the database, so both stay after a step back. See finding 7.
9. **Tests.** No older expectation is weaker. Those that changed ask for the new rule (the last place goes to one; a plan that is over answers "not ended" in place of "has a subscription"; staff need the second permission) or for more. Mutations: below.

## Mutations

56, each alone: 26 in the code of the servers, changed while the file is loaded and without the cache of modules, no source file touched; 30 in the functions of the database, in the test databases and in the template the tests copy, each put back. The first of each kind, which had to be red, was. 52 red at once. Three were gaps and are findings 2, 3 and 4, red now. One changes nothing that can come to pass: a subscription that runs again takes the list of those left behind away in the same statement.

They cover `billedBefore` and every place that calls it, the key and `none` of the change, the second permission, the price held, the stored price at the payment page, the place that is lost or closed, who takes the offer, the debt, the end, the deletion and the day from which an offer is told, the region, the days before a higher price, the counts of places, and who is told of a price to come.

## Frozen files

- `docs/contracts/tenancy.md`, sha256 `a6ba5ba1d54ac6ea08f2ee8fbcd44286e6aa1cd812bbea72c6d1e40ad015c05f`. Read whole where it changed: the rows `trial_offer_resolve`, `signup_set_offer`, `signup_mark_trial`, `billing_state` and `workspace_end`, and the new rows `signup_offer_mine`, `signup_offer_release`, `signup_take_place`, `signup_offer_close`, `signup_offer_undo` and `signup_place_lost`. Each says what its function does. Not changed by this review.
- No file under `packages/*/test/contract` is changed by the track or by this review.

## Files changed by this review

- `packages/server/src/billing/price-grant.ts`
- `apps/client/src/views/access/audit-words.ts`, `packages/i18n/locales/en.json`, `packages/i18n/locales/ar-XB.json`
- Tests: `packages/server/test/billing/price-grant.test.ts`, `packages/db/test/platform/price-for-one.test.ts`, `packages/db/test/platform/offer-after-plan.test.ts`, `apps/client/test/audit-words.test.ts`
- This report. No migration, no contract, nothing of `apps/client/src/views/billing`, `apps/admin/src/routes/plans` or `next-offer.ts`.

## Runs

- Red first: `price-grant.test.ts`, "the period ends between our reading and our change": no alert where one was due; `audit-words.test.ts`: no text for `billing.price`. The cases of findings 2 to 4 hold code that was right: seen red with the condition taken away.
- On the final tree, on databases made anew: 29 files, 699 tests passed: `packages/db/test/platform/` `offer-after-plan`, `price-for-one`, `price-for-one-sweep`, `offer-places` and `offer-price`; `packages/server-admin/test/` `tenants/price` and `plans/prices`; `packages/server/test/billing/` `price-grant`, `given-price`, `left-behind` and `offer-after-plan`; `packages/server/test/signup` whole; `apps/client/test/audit-words`.
- Typecheck, lint, `pnpm check` and `node tools/checks/frozen.mjs`: exit 0.

## Not verified

- Stripe itself: the stand-in only. What only its test mode shows is `5.TOF3-1` of the brief.
- The packages' tests as a whole, the browser suites and the slow tests: GitHub's run on the last head. No KPI was measured again.
- Two servers of different age at the same moment, and a step back with companies on an offer after their plan: read, not run.
- S11 and S12: they came later, see below.

## S11 and S12

Read on 2 January 2027 at `99239bae6f` by the same reviewer: `aa4f630c73..HEAD` without this review's own commit. That is S11 (migration `6191`, `next-offer.ts`, `billing.status.offerAfterEnd`, the staff side, the pages, the browser file), the last repairs of S11 that nobody had read (`85eb86e8bf..313f45e8ca`, `97dc2ff80b`), and the first half of S12 (the sentence of the mail, the added cases, the documents).

**Accepted, with the repairs below. No must; nothing in the code was wrong.**

| # | Weight | Problem | What was done |
| --- | --- | --- | --- |
| 1 | should (documents) | The new runbook part on a step back also listed prices given to companies without a subscription, and said to change each at Stripe. An older server shows and charges those too, and there is nothing at Stripe to change. It did not say how a price is changed by hand without charging at once or too early | The list has only prices for a subscription, with its id and the one of the price; the text says without proration, and a higher one not before its day |
| 2 | small (test) | A company that is held open without a day is named no offer before it cancels. The code has it, no test did | One state more in `offer-after-end.test.ts`, red without the condition |
| 3 | small (documents) | "A company on the offer writes: we were deleted" spoke of every such workspace as open; one that staff closed, or that owes, may not be | Both are said, and the query shows the debt |
| 4 | small (documents) | `offer_not_offered` is also the answer when the offer's own plan is retired; a place is free 30 to 40 minutes after its page ended, not 30 | `docs/RUNBOOK.md`; `docs/HUMAN_TODO.md` 5.TOF3-1 |

**Answers**

- **Is anybody promised what they cannot take, or told of what they may not see?** No. The question before the end asks the rules by which the offer is told after it. It leaves out a debt, an offer that runs out before access would end, one whose places or whose plan are gone, and a company that has it elsewhere. It says "as things stand now", and the numbers where the people do not fit. Only the billing user, signed in by themselves, with the feature `billing.offers`, is told.
- **Is the question true, above all about the data?** Yes. Until when the data is kept, and that it can be deleted after that, stands there as before and in front. The new point says that the company has to choose by itself, and from when until when it can. Without such an offer the question is the one of before, word for word. After the last day the page still names the day of the data, and buying stays the first and main action.
- **Does `tenant_next_offer` answer what it did?** Yes. The body of `6190` and the one that goes on as `platform.tenant_offer_told` were compared line by line: new are the early end and the branch for a cancellation made now, and one comment. The test compares the answers, now over 280 companies.
- **The repairs nobody had read** are right: after a lost answer success is said only when the company is on that very offer, and an offer that an older list lacks is not called gone while the list cannot be read. `97dc2ff80b` takes the setting for the token meter out again; the expectation of `offer-state.test.ts` is then the one of before.
- **Rights.** `tenant_offer_after_end` takes a company, only reads, and is granted by name to the two servers; what it shares with `tenant_next_offer` nobody may call. It stands in the isolation inputs, in the list of functions and in the case that swaps the company. Staff read `offerAfterPlan` with the right of `overrides.get`.
- **The documents** are true and plain after findings 1, 3 and 4. The three queries of the runbook that were new or changed were run.

**Mutations:** 10, each alone, made as above: 4 in `platform.tenant_offer_told`, 6 in the code (who is told, and with which feature; success after a lost answer; the list that cannot be read; the offer staff read of a company that pays again; a retired plan). Nine were red at once, the tenth is finding 2.

**Frozen files:** none changed in this part. `docs/contracts/tenancy.md` is as named above.

**Files changed:** `packages/db/test/platform/offer-after-end.test.ts`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, this report. No code, no migration.

**Runs:** `offer-after-end.test.ts`, 26 passed. Typecheck, lint, `pnpm check` and `node tools/checks/frozen.mjs`: exit 0 (the first run of lint was ended by the machine for lack of memory, beside the typecheck; alone it passed).

**Not verified:** the browser files (GitHub's run), Stripe itself, K4 to K6 and the whole run, which the second half of S12 brings.
