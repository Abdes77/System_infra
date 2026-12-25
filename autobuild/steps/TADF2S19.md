# TADF2S19 · [after TADR] Review 2: money

Brief to be corrected from TADF2S05a. A review: it reads and reports, it changes no code. It runs on Fable at high effort; while the account's weekly Fable usage is 70 % or more, on Opus at high effort, with one line in `autobuild/FABLE_OWED.md`, and is repeated on
Fable after the reset.

## Outcome

A written answer to one question: can a request that raises spending leave outside a judged change, not as its last step, or with a limit, a budget or an end day read wrongly? Each finding has numbers.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1502 Q41.1508.2 Q41.1508.4 Q41.1546 Q41.1548 Q41.1549`
- `packages/server/src/advertising/platforms/meta/{raising,steps,end-days,cap,cap-steps,before-start,bids,errors,person,countries}.ts`, `live.json`; `packages/server/src/advertising/platforms/managed-places.ts`, its wrapper and our entry in `platforms/index.ts` (TADR's; read as merged)
- `packages/server/src/advertising/{plans/launch,plans/end-days,changes/order,changes/claim,watch/resume,limits/cap,limits/protection,core/apply}.ts`, and where the guard's end day comes from (`limits/guard-input.ts`, Q41.1546, 3)
- `packages/ads-wire-meta/src/{change,money,tables,accounts,figures,by-country,results}.ts` and `vendor/currencies.json`; the list of refusals in `tools/ads/live-meta.mjs` and `tools/ads/live/run.mjs`: what could the tool spend
- `autobuild/PLAN_NOTES.md`, "Departs from the spec"
- **Not** the reports of the builders

## Owns

- `autobuild/FABLE_OWED.md`

## Done when

- **Paper, asked for by the gate word for word.** Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S19 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Reviewed on:`, `Read:` (file and commit), `Findings:` (each: how much could be spent, file and line, the order of events, the test that would show it; or "none"), `Looked at and found sound:` (at least eight)
- the questions are answered one by one: the first limit; what is let out when Meta's count is ahead of our figures (1,000.00 against 950.00) or behind them; a count that starts anew after `applied`; currencies with other digits; a cap in doubt and a newer one; a start in the 15 minutes; an ad set without an end; a money point that turns
  `differs` in an account that runs; money spent between the reading and the limit (950.00, 200.00 more, 150.00 since: 1,150.00); a count that starts anew between two looks: how much can leave until the core's next reading; the second limit of one change (always lower than the first?), and a new reading while a limit is in doubt; an account whose count and figures did not begin on the same day; **the location fee** (5 % in Austria, 3 % in France, Italy and Spain, 5 % and from 2027 2.5 % in Türkiye, 2 % in the United Kingdom, outside budget and limit: do `shareLeft` and the funds hold back the **dearest** rate, also for a plan in the United States: 100.00 left, a limit of 95.23 more, billed at most 99.99; what is billed when only the plan's countries count; is the fee our cost and not in the customer's `bookSpend`; does any row say `known` while `country_served` is open); **the hidden rest in PKR** (10,040 hundredths spent, 20 rupees left: can more than 20.00 be spent after `done`; a start under a share below 20 rupees, where the 5 % do not cover the rest); **the United States only**
  (each way to a managed campaign, ad set or start that skips the shared rule, `isUsPlace` for an id of another country, the strip of the boxes, a circle above 80 km, a place found elsewhere, a higher budget or a later end day of a campaign that runs abroad; and the other way: a pause or a cut that is held up); **a second limit or start on one day** (is it written, and how many can there be); **the currency rule** (an unknown currency or a wrong pair: is any amount sent or read, in the wire or in the binding); **less than one whole unit left: no request sets a limit, the campaigns of the account are paused by the core at once, no start gets through, and the pause ends only when the limits fit the money again** (an old limit of 500.00 stands there all the while: what if the pause fails, or a
  person starts the campaign?)
- `node autobuild/steps/tadf2-checks.mjs scope TADF2S19`, `untouched` and `T` pass

## Out of scope

- Repairs (S20). Isolation (S18).
