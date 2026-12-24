# Review of TADKS13

`src/watch.ts` does what Q41.123 says; no fault was found in it and it is not changed. One missing case was added. One serious fault of an earlier step was found and is not mended, because the input lacks what is needed.

## Needs a decision of the track session

1. **Serious (money), earlier step, not mended.** Found in an earlier step: packages/ads/src/funds.ts: `monthTotal` adds what each account costs in its own present month. Between the first and the last midnight of the tenant's accounts at a month end these are two different months, though design 4.1 says that the total for "2027-01" is the sum of every account's own January. Guard and watchdog both use this sum.
   Run with `guardChanges`: total 100,000; in January Amsterdam spent 93,000 and New York 5,000 (100 a day each); a raise in New York to 2,500 a day. At 22:30 UTC on 31 January: refused, `total_cap`, 100,700. At 23:30 UTC, when it is February in Amsterdam: allowed, 9,700. January can so end over the total.
   `GuardInput` does not say what Amsterdam spent in January once it is February there (most of it is in `spentBeforeMinor`), and its shape is fixed.
   Plan changes needed: give the guard each account's spending of the month before (or hold back raises while the accounts are in two months), and settle it before TADKS16 to TADKS18, whose histories have two zones and a total for each month.

   Without any raise the watchdog misses a total for the same reason only when two accounts are about 25 hours apart: 35 of 13,962 histories with Kiritimati and Pago Pago among the zones. TADKS16B must know this when it picks its zones.

2. **Small, left as the spec writes it.** With `figuresReadAt` null only the days from `now` less the delay on can still come (Q41.123 and a fixed case of TADKS09B). What ran on the first day is then counted nowhere until `blind` holds, at most 24 hours after that day. Google, 1,000 a day since yesterday, never read, limit 3,500: `near`, though 4,000 can be spent. It needs a limit under the worst case, for example one lowered after the start.

Both are in docs/DECISIONS.md as `- TADKS13 (review):`, under a new heading at the end of the file, because other tracks' lines now follow the old one.

## Changed

- Missing case, `packages/ads/test/fixtures/watch/money.json`: "A daily budget and more left of a lifetime one" (1,100 can come, not the 3,000 left). A fault put into that rule was seen by no test before; now it is.
- The line for this review in autobuild/FABLE_OWED.md.

Checks: exit 0
(`pnpm test packages/ads/`: 3,241 tests; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. No full verify: only a fixture of `packages/ads` changed, documents apart, see TADK-common.md. `run spend item guard watch`: 491 cases, `kept`: 457 kept, 0 corrected; `spot watch`, `signatures watchSpend`, `exports TADKS13`, `mended TADKS13`, `hardlimit` and `time 17`: 14.8 s pass too.)

## Worked out by hand from the spec, then compared (all equal)

Budget 1,000 and zone UTC unless said otherwise.

- Microsoft, 28 February 22:30, 4,000 and today 500 known: until 23:45 today only, 1,500; 6,000 over 5,999: `pause`, `limit`.
- The same at 22:50 for the funds: until 00:05, so 1 March too: 4,500 + 1,500 + 2,000 = 8,000: `pause` at 7,999, `near` at 8,000; the answer names 1,500.
- Meta, 1 February 00:40, 700 read for 31 January: funds 700 + 1,050 + 1,750 = 3,500: `pause` at 3,499, `near` at 3,500; known of the month 0.
- TikTok, 333 a day, 10 February 00:30, 400 read for the 9th: 16.25 + 416.25 = 432.5, up 433.
- LinkedIn in Los Angeles on 14 March, a day of 23 hours, 300 read: at 05:44 UTC 1,700, at 05:45 UTC the 15th is touched: 3,700.
- Amazon, read 10:00, now 12:00: 2,000 - 1,200 and 2,000 - 300 = 2,500.

## Between two looks (the "Fable owed" question)

- A throwaway simulation, not kept: a platform with the day rule only that spends early, late, at random, or right after a look and right before a pause works; all six platforms, one to three accounts, midnights, three month ends, figures as late as `figureDelayMinutes`, looks when `nextCheckMinutes` says. 19,914 histories in four runs (three with seven zones, one in UTC with euros at a rate): no limit, total or funds passed. Control: looking a quarter as often passes a limit in about 630 of 2,204.
- The builder's open question, the first day of the next month: right as reasoned. An active item can cost no more tomorrow than what is known and can come today, because `B` of today is never below `B` of tomorrow. The simulation agrees.
- 40 faults put into `watch.ts` one at a time: 31 were caught, one more by the new case. Of the other eight, five change no answer, two need a figure dated in a month to come, and one removes a second look for unsafe sums for which I found no input.

## Checked

- Deviations of the report: the changes outside "Owns" are tests only. `near` at 180 minutes: right (3,649 + 3,750 = 7,399 over 7,300) and stricter. The one-unit rounding (50,711 and 50,710): right, and it follows from the brief.
- The three `Mended:` lines, by reading: `broken` finds the same places in the same order; in `guard-limits.test.ts` nothing is in flight, so an account's cost hangs only on its own changes; `pairs.ts` keeps answers per plan object. No case, seed, count or assertion is lost.
- An account without a rate that has and can cost nothing counts 0: as TADKS11 has it for the worst case.
- `hard-limit.test.ts` really replaces the module: its control sees changed answers.
- No stub, secret, copied file or new dependency; no frozen contract file changed.
