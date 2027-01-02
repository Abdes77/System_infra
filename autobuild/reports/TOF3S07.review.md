# TOF3S07 · independent review

The reviewer did not see the work. Read: the brief, Q42.304, KOF6 and "Taken where the design says nothing", `docs/design/part-42.md` 3.2, 4245, 4246, 6190 and 4247, `billing/{price-grant,advance-job,ask-end,change,events,stripe,prices,store}.ts`, the job and the mail, the staff side (`tenant-price.ts`, the alerts), the tests, answer 8 of `TOF3S06.review.md`, the documents, last the report. Judged on the joined head (S09, TOF1's second half, `main`).

## Verdict

**Accepted with the repairs below, made in place. One must-finding, so a second look at it is needed.** Nobody was found to be billed a higher price before the mail, sooner than the day in it, or by another price than it said, in any order of events that was tried. The must is about what Stripe does with a price of 0, which the stand-in does not show.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | must | A subscription can have a price of 0. Stripe's documents say of a change from such a price to one that is not 0 that it makes an invoice and begins a new period on that day, whatever `proration_behavior` is. The sweep would have charged such a company at once, in a period that had begun and up to two days before the day in the mail. | Never told and never changed: alert `billing_price_refused` with the code `free_now`, which says what to do. Test red before. |
| 2 | should | A company is told of a lower price "from your next bill". When the server or Stripe is away until that bill, or Stripe says no until then, the bill comes at the price of before: more than the mail said. The price was put on afterwards and nobody heard of it. | The same alert, code `billed_before`, which only a person closes: the difference is given back at Stripe. None when the amount is the same or the price is a higher one. Three tests, one red before, two that hold the limits. |
| 3 | should | Stripe keeps an answer 500 for its idempotency key and gives it again for a day (its documents). The state was not written after one, so every try of that day had the same key and the same answer: a higher price could miss its 48 hours, by the year a whole year. Each such try also ended the run. | After an answer of 500 or more the subscription is read and saved, as after a key that is taken; the next try has another key, a change that was made all the same counts, and the run goes on. Two tests, red before. |
| 4 | should | Staff can put a company on another plan and give it a price of that plan for the subscription it has. When Stripe refused that change, the save after it wrote the plan of the old price back, and with the plan the price given was over: the promise was lost. | What is saved after a change that was not made writes no plan while the price on the subscription is the one that was read. Test red before. |
| 5 | should | A lower price taken back in the second in which it is put on stays, rightly. The company then got the mail "That price does not come. Your price is ..." with that very price in it. | It is told nothing: what it was told holds. One expectation of a test is another one (no second mail). |
| 6 | should | The two alerts were on the page alone, which staff look at every working day. A price was promised to a company then, and its next bill can come over a weekend. | Mailed once each to `ALERT_EMAILS`, as `billing_price_differs`. Two tests, red without it. |
| 7 | small | The sweep does not begin with "from your next bill" in the last two hours of a period, but a job that waited in the queue sent it in the last minutes. | Not sent in the last hour; the next sweep tells it of the next period. Test red before. |
| 8 | small | An alert about a price that was replaced before its last mail went out stayed open for ever, also when the company was told of the newer price and paid it. | A newer price that is told ends "not told" of the ones before it, one that is applied ends "refused" of them. Three tests, two red before. |
| 9 | small (tests) | Not held by a test: that a row which never succeeds holds up no other; a change of users before the price, whose credit waits for the next bill; a company on an offer after its plan. | A case for each. The code was right. |
| 10 | small | With 5,000 companies that were told and wait for their period, one call of `tenant_prices_due` takes 0.2 s, and a run makes up to 20. | Left: 4 seconds every 10 minutes, after everything else of the sweep. |
| 11 | small | The company's log says `told` with the day of the first try. When the mail went out days later, the day in the mail and the one in the row `changed` are right, the one in that first row is too early. | Left: the log says each step once by design. |
| 12 | small | Without a person responsible for payment every administrator is written to, and all of them or none count as told. While the mail to one fails for longer than the mail service keeps a key (a day), the others get the mail again, with a later day. | Left: nothing is charged by it, staff have the alert, and an address that took a sign-in code does not fail for days. |
| 13 | should (test) | `plan-prices-migrate.slow.test.ts` was red on the joined head, and no usual run shows it, since slow tests stay out of them. It leaves out 4220 and what stands on it, and kept 6190, which stands on the table of 4245: an order no database can have. | 6190 is in the test's list of files that come after. What it compares is as it was. No migration is wrong. |

## Answers

1. **Told, 14 days, the period, the amount.** Read line by line and tried: 13 and 15 days, month and year, trials with a card, overdue, a mail that failed for days (the days count from the one that went out), a second try after midnight in UTC (the day only moves later), something cheaper or dearer put on by hand after the mail, an amount that cannot be said exactly, tax on top or in the price, another currency or interval. `not_before` is a midnight in UTC, never before 14 days after the mail, and it is compared with the end of the period as Stripe says it at that moment, so "the first period that begins on or after <day>" is what is charged, or one period later. A company whose address changed between two tries: who has the first mail is not written to again, and counts as told. Findings 1, 2 and 7.
2. **Stopped, doubled, late.** The places of `price-grant.test.ts`, two sweeps with the same row, a lost answer, and the same answer again hold: the key of a mail and the key of a change are fixed by the state. A claim that runs out while the first run still works leads to the same two keys. A key used for a change of the company that was refused: what Stripe has is read and saved, the next run goes on. Findings 3 and 4.
3. **What others did in the same second.** A cancellation is not touched: the change names the price and the users alone. The number of users is that of the state whose token is in the key, so of two changes Stripe makes one. Putting back: only a price that is not higher than the one it replaces, by amount, tax, currency and interval; at most two tries in a run, each with a key of its own, and none once the company was told what holds. So never a higher price without notice, and no loop.
4. **`none`.** A user taken away before: the credit stays as it was and is on the next bill beside the new price (new case). No line, bill or credit of its own. The day of billing stays, as the interval is the same; from a price of 0 it does not (finding 1). The rest is under `Not verified`.
5. **`tenant_price_note`.** Each of the seven expectations asks for at least as much: the subscription the row is for, that it is not applied, and no end, where "applied" stood alone before; that it is then applied has cases of its own, also through the bill. Between a purchase at the price given and the next sweep staff see it as `open` with the subscription it is for, and as the price held. Another price given in that time replaces it and is told as such. The price held given in that time ends the open row and changes nothing: the company was told only that it counts from the day it buys, which is so.
6. **The join with S09.** New cases with the old subscription `canceled` and `unpaid`: the price of the offer is shown; the price told for the old subscription is neither told again nor put on, and Stripe is not asked; a price given now is shown before that of the offer, told once as "from the day you buy", paid by the next purchase and applied after it. `paused` by the function: as `unpaid`. An offer of another plan ends the row (S06's trigger); the old row ends when its subscription is over or another one runs. Nothing to say about the files of S09.
7. **Functions.** All eight by name for `erp_client` and `erp_admin`, the company named beside the row in each but the one that hands out, which takes the region; nobody else; no reason, name or address in an answer; the helpers are for nobody. Locks: 30 s with 14 connections on three companies, 11,594 transactions of giving, handing out, telling, noting, saving, changing the plan, closing, opening and closing alerts by hand: no deadlock, never two open rows. Deletion, restore and the standby treat the table as a whole, so the three columns are in them.
8. **The budget.** The prices come last, with 20 questions of their own and 13 s that must be left, so TUI26's part is done by then. A silent Stripe costs one question. Rows that were never handed out come first, then the longest waiting (case new, finding 9).
9. **The mail.** Amounts by the currency, plural forms, both directions, no reason and no secret. The body of every mail has now the language and the direction its frame had already; the tests of all mails pass.
10. **The alerts.** Once for a row and kind, in plain words, closed when over. Findings 2, 6 and 8.
11. **Mutations.** 23 of 23 red, each alone, in a copy of the tree: 10 in 4246 (the midnight, the day compared with the end of the period, "was told", the order of handing out, both halves of the trigger of the alerts and its company, what is told taken back with a purchase, a day of a later period, a day never brought forward) and 13 in `price-grant.ts`, the job and the list of mailed alerts (the repairs, the token, the number of users, "now", the key of a mail). Two passed at first, the order of handing out and the company in the trigger this review wrote; each has a case now.
12. **The staff matrix.** Stricter: for a procedure in the list both permissions are needed for "not refused", and a role that has only one must get a refusal and no row in the log. For every other procedure it is what it was. A path in the list that does not exist, or needs no second permission, turns the tests of the gate red (`TOF3S06.review.md`, second look).

Documents: true after the changes below. No CRM word in the code. The line in `docs/DECISIONS.md` has points 12 to 16 and another point 7.

## Files changed by the review

- `packages/db/migrations/platform/4246_price_for_one_sweep.sql` (in place: no shared database has it): `tenant_prices_settled` and two comments. `packages/db/src/contract.ts`: a comment
- `packages/server/src/billing/price-grant.ts`, `packages/server/src/jobs/billing-price-notice.ts`
- `packages/server-admin/src/fleet/{alerts.ts,locales/en.json}`
- Tests: `packages/db/test/platform/{price-for-one-sweep.test.ts,plan-prices-migrate.slow.test.ts}`, `packages/server/test/billing/price-grant.test.ts`, `packages/server-admin/test/fleet/{alerts-resolve,text}.test.ts`
- `docs/{ARCHITECTURE,RUNBOOK,DECISIONS}.md`, `docs/KPI_LOG.md` (the reading of KOF6), `autobuild/reports/TOF3S07.md`

## What was run

On the final tree, after the test databases were made anew from the changed migration.

- `packages/db/test/platform`: 49 files, 1,005 tests.
- `packages/server/test/` `billing`, `offers` and `email`: 87 files, 1,780. `isolation`: 96 files, 5,881.
- `packages/server-admin/test/` `fleet`, `tenants`, `plans`, `staff-roles` and `gate`: 46 files, 1,301.
- `tools/stripe-mock`: 230.
- `tools/kpi`: 2,042 passed, 18 skipped, 5 failed, all by a time limit on a loaded machine, in two files this step does not touch: `ads-funds.test.ts` (4, and its hook) and `industry-packs.test.ts` (1). Alone both pass, 95 of 95.
- KOF6: 200 of 200 told once and billed the right amount twice; 0 charges, credits or prorations in between; the sweep stopped at 15 places.
- Typecheck, lint, `pnpm check` and `frozen.mjs`: exit 0. The first run of lint was ended by the machine for lack of memory.
- Once, and not kept: the run with 14 connections (answer 7), 5,000 companies that wait (finding 10), the mutations.
- `plan-prices-migrate.slow.test.ts` (a new database, and one that has 59xx already, end alike) and `advance-notices.slow.test.ts`: 4. The first was red before finding 13 was mended.

## Not verified

Stripe itself, the stand-in only. By its documents, read on 2 January 2027: the change from a price of 0, an answer 500 that is kept for its key. Only its test mode shows what the report names, and also: that a change with `none` in the last hours of a period does not touch an invoice that is being made; what Stripe answers for a subscription with a schedule or with a discount, of which the mail says nothing. Two servers on two machines, the mail in a mail program, a real restore and a standby (read), the whole `pnpm verify`.

**A second look is needed,** because of finding 1: at `costsNothing` and its place in `look`, and beside it at `failedThere`, `saveAfter` and `billedBefore` in `price-grant.ts` and at the trigger function `tenant_prices_settled` of 4246.
