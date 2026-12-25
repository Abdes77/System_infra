# TADMS14a · Review

Verdict: the three tables are right and nothing in them was changed. No answer that may have been carried out is read as "not done", neither by the tables
nor with the real wires in front of them. One comment was added. Two things that no table can settle are for the chain session to rule on before TADMS19b
and TADMS14 (`Open:`).

Changed: packages/server/src/advertising/managed/answers.ts (a comment at `afterTransfer`: it does not know the direction, and `center_empty` is meant for money in only). No test changed, no frozen contract file, nothing copied, no package added.

## The questions

Twice: no. 1,365 answers were put through the real `parse` of the five wires (making), of TikTok's transfer and of TikTok's closing, and then through the tables: every code of TikTok's and Microsoft's lists and every row of Google's, 21 codes of Meta (some with a subcode), 11 statuses of LinkedIn with three texts, and 15 HTTP statuses with five bodies each. Every error with `outcome` `unknown` stayed in doubt. A transfer goes out again only after `rate`, `transient` or `billing` with `not_applied`, or when nothing was sent. The door's `not_sent` was followed to its source: a timeout, a broken connection and an answer that is too large are `lost`.

Right line: yes, for every class the wires give. Three lines are never reached with today's wires and do no harm: `transient` with `not_applied` (every wire calls it unknown), `billing` without a portfolio after a transfer or a closing, and the code `not_supported` for making an account (the wires refuse such an input while building, which gives the same line).

Held for good: no certain refusal is held as doubt for good by the tables. The two that are held although the wire is certain, `notFound` and `conflict`, are settled below. Two cases can still leave a customer waiting unseen; they come from the rules, not from this step: `Open:` 1 and 2.

notFound, making: right to keep. Q41.1223 gives it no line, and the brief says that what has no line is in doubt. Price: at least a day for each attempt, and as long as our manager cannot be read nothing is concluded; `account_unclear` then tells staff after 24 hours. It ends when the manager can be read again.

notFound, transfer: `failed` is right. All of TikTok's three codes say that the account or the object is not there, and a 404 without a readable code is `unknown` in the wire, so it stays in doubt.

conflict, transfer: always in doubt is right. TikTok's wire says `unknown` for it already; the table holds even if a wire forgets that. Price: a day in which the account gets nothing more.

billing without a portfolio: right by Q41.1241 and Q41.1244 for money in. For money back it would be wrong, and `afterTransfer` cannot tell: see `For later steps:` 1.

A closing that cannot be built: `by_hand` at once is right; ten days of trying the same input change nothing. `close_refused` (tried daily) covers all five reasons that TikTok names.

failed_how: rightly absent. The table's `failed` is always `answer`: `silence` comes only from the read-back and `staff` only from a person. The check in 4120 wants a value exactly when the state is `failed`, so the caller writes `answer`, also for a refused build. Such a row is never matched with an entry of the list, which is right, because nothing moved.

Center empty: the finding is right (area: TikTok's wire, the errors of a transfer; severity medium: no money is lost or sent twice, but advertisements stop and staff are not told). The table must not guess: `invalid` has many causes, and the table does not know the direction. Smallest right answer, in TADMS19b: `Open:` 1.

## Open

Open: 1 and 2, for the chain session.
1. **Medium, TADMS19b: a deposit in that is certainly refused tells nobody.** The spec makes it `failed` and names no task, so a lacking right of our user (`permission`), a sign-in that ended (`auth`) and a refusal for a cause we cannot name (`invalid`) repeat daily in silence until the balance is used up. Proposal for the brief of TADMS19b, which knows the direction: after a deposit **in** that ends `failed` without a task of the table, `invalid` puts `center_empty` (no tenant, params null) and makes the account due again in an hour; `permission` and `auth` put `manager_access`. All other causes of `invalid` that we know (amount, digits, smallest amount, portfolio) are tested before the call, so an empty Business Center is the likely one; the task's text should add that the cause may be another when there is money. When the live code is known, the wire gives it class `billing` and this rule is needed no more.
2. **Medium, TADMS14 with TADMS09: a mistake of ours while building ends the request.** Q41.1223 counts every build that refuses as "this platform cannot take this customer": `refused`, which also sets `barred_at`, and only the customer is told. That is right for a country, a currency or a zone. A wrong id of our own manager, or a fault in our code, would do the same to every customer, one after the other, and no staff task says so. The table follows the spec and was not changed. Proposal: `why` is kept in the request's `error`; a refusal that is not about the customer's own data becomes `waiting`, `mistake`, `our_mistake`.

For later steps:
1. TADMS19b, TADMS21: put `center_empty` only for a transfer in. It is a task without a tenant: `putAdsTask` throws when one is given. The note stands in the briefs of TADMS21 and 24, not in that of 19b, which uses the table first.
2. TADMS14: `open_by_hand` is a task without a tenant too (contract section 6, point 20), though the line stands in the table of one customer's request.
3. TADMS19b: write `failed_how` `answer` for each `failed` of the table; the check of 4120 refuses the row without it.

## Planted faults

Planted: 19 in `answers.ts`, one at a time, all caught, all taken out again (same checksum before and after).
- Making: doubt as `ready`; doubt without reading back; `notFound` as a mistake; `conflict` as `ready`; `quota` gives the place back; unsupported keeps the place.
- Transfer: doubt as `failed`; `conflict`, `auth` and a refused build sent again; a portfolio without its line; an empty Business Center as `failed`.
- Closing: doubt tried again without reading; `close_refused` by hand.
- For all three: only the word `unknown` counts as doubt; `transient` always certain; `lost` as not sent; an unforeseen reason as not sent; a named time counts for every class.

Rule 7: no file was copied, so `THIRD_PARTY.md` needs no row.

Ran: (in lane 6, all after the last change of code)
- `tadm-checks.mjs tests packages/server/test/advertising/managed/answers.test.ts`: exit 0, 67 passed
- `tadm-checks.mjs needs tadh tadt`, `apart`, `contract`, `scope TADMS14a`: exit 0 each
- `report TADMS14a 'Rule 14:' 'Provides:'`: exit 0
- `autobuild/steps/phases.sh`: typecheck, lint and check exit 0
- the 19 planted faults, and the 1,365 answers through the real wires (scripts outside the repository): exit 0 both
- not run: the full `pnpm verify` and `save`, as the contract says for a review in a lane

Read:
- the brief, the builder's report, contract sections 1 to 4, 6 (points 17, 20, 21, 29), 7 (`answers`, `deposit-amount`) and 8; SPEC Q41.1204 to Q41.1206, Q41.1210 to Q41.1212, Q41.1220, Q41.1221, Q41.1223 to Q41.1227, Q41.1240 (its end) to Q41.1244, Q41.1250 to Q41.1253, Q41.1260, Q41.1261
- `answers.ts` and its test; `request.ts` (transitions, `barred_at`), `reasons.ts`, `tasks.ts`, `look-times.ts`, the texts of the tasks; the checks of `ads_deposits` in 4120
- `errors.ts` and `manager.ts` of the five wires, TikTok's `answer.ts`, `refuse.ts`, `transactions.ts`, Google's `operation.ts`, `refuse.ts`; `transport/index.ts` and the part of `connected.ts` that says what was sent
- no code calls the three functions yet; of the steps that will: the briefs of TADMS09, 14, 19b, 21, 23a, 24
- TikTok's pages "Process a payment" (1739939095321601) and "Return codes" (1737172488964097), read on 25 December 2026: neither names a code for too little money in the Business Center
