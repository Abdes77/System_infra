STATUS: DONE

The numbers of `CAPABILITIES` are those of the table. But Meta and TikTok publish that a budget change during a week starts the rest of that week anew. That is more than the week rule of Q41.111 (7 × the highest budget) allows, and the type has no member for it. The week rule must change before TADKS09 writes its cases (see `Plan changes needed:`).

Done when:
- capability table: `node autobuild/steps/tadk-checks.mjs capabilities`: "six platforms as the tables"
- exports: `node autobuild/steps/tadk-checks.mjs exports TADKS02`: "1 values and every type"
- the test (deep-frozen; a sourced spending rule per platform; texts, media and smallest budget per kind): `pnpm test packages/ads/`: 3 files, 60 tests passed (`tadk-checks.mjs time 30`: 0.2 s)
- the lines `Plan changes needed:` and `Pages read:`: below
- typecheck, lint, check: `node tools/verify.mjs --only typecheck|lint|check`: each "ok"

Verify: exit 0
Verify time: 1437 s
Rule 14: nothing generic is implemented, so no package was searched for; the data come from the design and the vendors' pages. No file was copied. The freeze is a 6-line helper.

Higher than the table: meta: after a budget change during a week, the rest of the week may cost the new budget × (days left + 0.25), on top of what was spent before the change; https://www.facebook.com/business/help/190490051321426, read 22 December 2026: "Meta takes the new daily budget, multiplies it by the days left in the week, then adds up to 25% of the daily budget for flexibility", "Your spending for that entire week won't exceed $212.50 plus whatever was already spent Sunday through Tuesday", "Meta treats them independently"
Higher than the table: tiktok: after a budget change during a week, no weekly limit is published for the rest of it, only 125 % a day; https://ads.tiktok.com/help/article/how-to-set-up-a-daily-budget-in-tiktok-ads-manager, read 22 December 2026: "Spending from Sunday to Tuesday doesn't affect spending from Wednesday to Sunday because the budget changed, making them independent of each other", "We can guarantee we won't spend more than 125% of your highest daily budget for that day"

Plan changes needed: Q41.115, column Meta, first number (this month): E4 37,963 -> 39,600; E5 34,900 -> 37,100; E7 23,750 -> 26,500. The second numbers (next month) and E1, E2, E3, E6 stay. Q41.123: none (its cases are Google, and `couldCome` uses the day rule only). Q41.124: none for Meta 1,804 / 2,016 and TikTok 1,889 / 2,051 (a new item has no budget change). TikTok has no column in Q41.115. The arithmetic and the texts that hang on it follow.

Arithmetic, with the week rule proposed here. For a budget change on day `c` of a week, `p` the budget before it and `b` the new one: open days before `c` count `f × ΣB`; days from `c` on count, at Meta, `min(f × ΣB, f × p + (days left, c included) × b + 0.25 × b − settled from c on)`, and at TikTok `f × ΣB`. With `p` 0 or equal to `b`, 7 days stand in place of the days left, as Q41.111 5d does for a month. A small script gave the old three numbers with the old rule and the new three with this one.
- E4: 16,000 settled + 0 (9 January) + (1,750 + 7 × 950 + 237.5 = 8,637.5) + 6,650 + 6,650 + 1,662.5 = 39,600
- E5: 18,000 settled + 1,750 (19 January) + (1,750 + 4 × 1,200 + 300 = 6,850) + 8,400 + 2,100 = 37,100
- E7: 9,000 settled + 1,750 (19 January) + 7,000 (the day rule, under 7,250) + 7,000 + 1,750 = 26,500

What hangs on it, for the track session:
- Q41.111 step 4 and the constant "starts anew at a budget change", today only Google and Microsoft: Meta and TikTok join. The test must be "`since.day` lies in this week", also when the week began in the month before.
- Q41.113, state B: "week: the rule with `b*`" is too low at both for the week of today.
- Q41.120 (text of E4), decision 1 and Q41.126 (*Week*: "at most 7 × the highest budget of that week"): the same. The simulated platform must start anew too, else KAD1 cannot find the mistake.
- `tadk-checks.mjs` `spot spend`: the Meta numbers of E4, E5 and E7. Briefs TADKS09, TADKS10 and TADKS15; design 4.2.
- LinkedIn without an end day publishes nothing about a change during a week. Only the day rule is certain there, as Q41.111 5e decides for Amazon.
- Meta gives a week with an end date "days × budget + up to 25 %". For an end day on a Saturday that is 7.25 × the budget, while the same page says never over 7 ×. The stricter reading is 7.25.

Pages read: google: support.google.com/google-ads/answer/10486637, 10487143, 2544985, 6385083 and the developers blog of February 2026 (demand_gen 5 dollars); unconfirmed: 1 dollar for search and performance_max, settleHours. meta: business/help/190490051321426 and 203183363050448, the developer pages "Limits and Best Practices" (insights) and "Rate Limiting"; unconfirmed: 5 dollars (the page gives no amount), effectMinutes, the 30 seconds between edits. microsoft: budget-bid-strategies, reports, currencies; unconfirmed: 1 dollar (the page says 0.05, the table stays); the day factor is only "usually". tiktok: about-dynamic-daily-budget, how-to-set-up-a-daily-budget-in-tiktok-ads-manager, budget, introducing-net-cost-delayed-metric; unconfirmed: figureDelayMinutes, settleHours, effectMinutes. linkedin: help/lms/answer/a422101, maximize-your-budget (10 dollars), ads-reporting; unconfirmed: figureDelayMinutes ("near real-time"), settleHours, effectMinutes. amazon: the announcement of the daily budgeting policy, the FAQ (1 dollar; 3,100 in a month of 31 days at 100 a day), the budget guide (25 % on a day, lower, not used); unconfirmed: figureDelayMinutes, settleHours, effectMinutes.

Not checked on vendors' pages: goals, kinds, bids, facets, texts, media, lead forms, results and `resultMaxAgeDays`. They are the design's tables; the comment on `CAPABILITIES` says so for most of them.

Settled details: `confirmed` belongs to a page, so a platform lists several, and `false` marks the page where a value was looked for and not found. `ratios` of `search` is empty, because the spec gives none. Meta's `settleHours` stays 48, and **the reviewer should decide it**: one page says figures "may continue to update for a couple of days after an ad has completed" and also "do not change after 28 days of being reported". I read the second as results counted later, not spending; the reading with the higher worst case would be 672 hours and would change most Meta numbers. All are in docs/DECISIONS.md.
Deviations: TikTok's and Amazon's pages could be read directly, so they are not taken from search extracts. The two "Higher than the table" findings change no value in the file, because the frozen type cannot hold them; comments beside the two rules say so.
Skipped: none
