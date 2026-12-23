# TADF2S19 · [after TADR] Review 2: money

Brief to be corrected from TADF2S05. A review: it reads and reports, it changes no code. It runs on Fable at high effort; while the account's weekly Fable usage is 70 % or more, on Opus at high effort, with one line in `autobuild/FABLE_OWED.md`, and is repeated on
Fable after the reset.

## Outcome

A written answer to one question: can a request that raises spending leave outside a judged change, not as its last step, or with a limit, a budget or an end day read wrongly? Each finding has numbers.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1502 Q41.1508 Q41.1546 Q41.1548 Q41.1549 Q41.1553`
- `packages/server/src/advertising/platforms/meta/{raising,steps,end-days,cap,cap-steps,before-start,bids,errors,person}.ts`, `live.json`
- `packages/server/src/advertising/{plans/launch,plans/end-days,changes/order,changes/claim}.ts`, and where the guard's end day comes from (`limits/guard-input.ts`, Q41.1546, 3)
- `packages/ads-wire-meta/src/{change,money,accounts}.ts`
- **Not** the reports of the builders

## Owns

- `autobuild/FABLE_OWED.md`

## Done when

- the report has `Reviewed on:`, `Read:` (file and commit), `Findings:` (each: how much could be spent, file and line, the order of events, the test that would show it; or "none"), `Looked at and found sound:` (at least eight)
- the questions are answered one by one: the first cap with our own figures that are too low or too high; a count that starts anew after `applied`; currencies with other digits; a cap in doubt and a newer one; a start in the 15 minutes; an ad set without an end; a money point that turns
  `differs` in an account that runs
- `node autobuild/steps/tadf2-checks.mjs scope TADF2S19`, `untouched` and `T` pass

## Out of scope

- Repairs (S20). Isolation (S18).
