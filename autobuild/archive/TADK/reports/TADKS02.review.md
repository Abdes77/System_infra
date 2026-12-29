# Review of TADKS02 · Capability data

The numbers in `CAPABILITIES` are right and stay. The review found one spending rule the step had missed: at Google a changed end day starts the month's allowance anew. The month rule of the spec must take it in before TADKS09 writes its cases, because the runner moves end days as a routine.

Checks: exit 0

(`pnpm test packages/ads/`: 3 files, 60 tests passed. `node tools/verify.mjs --only typecheck`, `lint` and `check`: each exit 0. `tadk-checks.mjs capabilities`, `exports TADKS02`, `time 30` and `mended TADKS02`: pass. No full verify, as TADK-common.md says.)

## Problems found

1. **High: Google's end day was missed.** The step lists Google's page 10487143 as read, but not its note on end dates. Q41.110 and Q41.112 move `since` for a budget change only, so the worst case after a moved end day is too low. I added comments beside the rule and the source, and a line in docs/DECISIONS.md. The frozen type has no member for it, so no value changed and there is no new test.
2. **Medium: Meta's full week with an end date.** The step mentions 7.25 × only as a remark, with no numbers. TADK-common.md asks for the reading with the higher worst case, so it is now a finding, with its arithmetic below.
3. **Low: Meta's 30 seconds between edits** are unconfirmed. The step's report said so, the file did not. The comment now does.
4. **Decided, as the step asked: Meta's `settleHours` stays 48.** "A couple of days" speaks of figures after delivery has ended. "28 days" is the last day any figure may change, results included, and no page I read says that spending grows that long. The condition is that the last 28 days of figures are read again each time. This is in docs/DECISIONS.md and in the file.

Higher than the table: google: a changed end day starts the month's allowance anew (spent so far + budget × calendar days left), also with an unchanged budget; https://support.google.com/google-ads/answer/10487143, read 22 December 2026: "Even if you don't deliberately change the average daily budget in your campaign, changing your campaign end date is considered a budget change (for computing the maximum amount you'll pay within a calendar month)"
Higher than the table: meta: a full week of an item with an end day may cost 7.25 × the budget, not 7 ×; https://www.facebook.com/business/help/190490051321426, read 22 December 2026: "taking your daily budget, multiplying it by the days your ad set will run that week, and adding up to 25% of the daily budget for flexibility" (elsewhere the same page says 7 ×)
Higher than the table: meta: after a budget change during a week, the new budget × (days left + 0.25) on top of what was spent before; same page, read again: the step's finding is confirmed
Higher than the table: tiktok: after a budget change during a week, only the day rule is certain; https://ads.tiktok.com/help/article/how-to-set-up-a-daily-budget-in-tiktok-ads-manager, read again: the step's finding is confirmed

Plan changes needed: Q41.110, Q41.111 5, Q41.112, Q41.113, Q41.120 and Q41.126 for Google's end day; Q41.111 4, Q41.115 (Meta: E4, E5, E7) and Q41.124 (Meta: 1,804 -> 1,751; 2,016 -> 1,951) for Meta. Q41.123: none, `couldCome` uses the day rule only. Details follow.

### Google: a changed end day

- **`itemAfter` (Q41.112, and `since` in Q41.110):** `set_end_day` at Google must move `since`, as a budget change does.
- **Month rule (Q41.111 5):** such a change has `p` equal to `b`, so 5d would count a full month on top of what was spent. That is safe but far too high. The page's rule is 5c with `p = b`. `since` cannot say which of the two it is, so the track session must choose: accept 5d, or add a mark.
- **Guard (Q41.120):** an end day moved *nearer* also starts anew, so at Google it must be judged by rule 6, like the cut of E4. Today only a later end day counts as raising.
- **In flight (Q41.113) and simulator (Q41.126):** both must start anew at an end-day change, else KAD1 cannot find the mistake.
- **Runner (design 4.5):** each move starts the allowance again. Moving the end day daily lets Google approach 2 × the budget every day, so it should be moved as rarely as possible there.
- **Microsoft is not affected.** Its page says the month is worked out again "only if you update the campaign's budget". Meta's page says an end-date change does not change how it spends. The LinkedIn and TikTok pages I read say nothing about it.
- **The cases of Q41.115 stay,** because none of them moves an end day. New cases to add (`b` 1,000, range `this`, by 5c):
  - E2 with the end day moved on 13 January: 11,000 settled + 2,000 (the 12th) + min(38,000; 2,000 + 19 × 1,000) = **34,000**, where the present rule gives 30,400.
  - E3 with the end day moved on 10 January: 16,000 + 2,000 (the 9th) + min(44,000; 2,000 + 22 × 1,000) = **42,000**, where the present rule gives 30,400.

### Meta: Q41.115 and Q41.124

Q41.115 does not say whether Meta's items have an end day, so both readings are given. The two numbers are `this` and `next`.

| Case | In the spec | New start, no end day | New start, with an end day (7.25) |
| --- | --- | --- | --- |
| E1 | 17,500; 29,750 | the same | 18,000; 30,750 |
| E2 | 31,750; 29,750 | the same | 32,500; 30,750 |
| E3 | 38,750; 29,750 | the same | 39,500; 30,750 |
| E4 | 37,963; 28,263 | 39,600; 28,263 | 40,075; 29,213 |
| E5 | 34,900; 35,700 | 37,100; 35,700 | 37,400; 36,900 |
| E6 | 21,500; 0 | not worked out again | not worked out again |
| E7 | 23,750; 29,750 | 26,500; 29,750 | 26,750; 30,750 |

Q41.124 speaks of a new item *with* an end day, so 7.25 applies there:
- From 1 January: 3.5 + 4 × 7.25 + 1.75 = 34.25 days, and 60,000 / 34.25 = 1,751.
- From 28 January, February decides: 4 × 7.25 + 1.75 = 30.75 days, and 60,000 / 30.75 = 1,951.

## Worked out by hand

The step's numbers were worked out again from the spec's text; a small script of mine gave the same.
- Meta E4: 16,000 + 0 + (1,750 + 6,650 + 237.5) + 6,650 + 6,650 + 1,662.5 = 39,600. Agrees.
- Meta E5: 18,000 + 1,750 + (1,750 + 4,800 + 300) + 8,400 + 2,100 = 37,100. Agrees.
- Meta E7: 9,000 + 1,750 + 7,000 + 7,000 + 1,750 = 26,500. Agrees.
- TikTok, Q41.124: 2.5 + 28 + 1.25 = 31.75 days, 1,889; February 28 + 1.25 = 29.25 days, 2,051. Both stay.
- LinkedIn, Q41.124: 2 × 31 = 62 days, 967; 2 × 28 = 56 days, 1,071. Both stay.

## Pages opened again (22 December 2026)

| Platform | Day factor | Period | New start | Smallest budget |
| --- | --- | --- | --- | --- |
| Google | 2 ×, confirmed | month 30.4 ×, confirmed | budget **and end day** | demand_gen 5 dollars, confirmed; 1 dollar for the others not checked again |
| Meta | 175 %, confirmed | Sunday to Saturday 7 ×; 7.25 × with an end date | budget | varies, the page gives no amount |
| Microsoft | "usually" under 100 % over | days of the month, confirmed | budget only | the page says 0.05 dollars; the table's 1 dollar stays |
| LinkedIn | up to 100 % over, confirmed | Monday to Sunday 7 ×; with an end date only the total | nothing published | 10 dollars, confirmed |
| TikTok | 125 %, confirmed | Sunday to Saturday 7 ×, confirmed | budget | "must exceed" 50 dollars on the campaign, so exactly 5,000 cents may be refused (not a spending risk) |
| Amazon | up to 100 % over, confirmed | calendar month, 3,100 for 31 days at 100, confirmed | nothing published | 1 dollar, confirmed |

WebFetch returned only the title of Meta's page, so I read its text from the page itself with `curl`.

Also checked: the table of design 14.4, the lengths of 14.7 and the additions of Q41.103 against the code; the deep freeze and its test; the export; the five decision lines of the step. There are no `Mended:`, `Fixture corrected:` or `Reference corrected:` lines. No file was copied, no secret is in the change, and no frozen contract file was touched.

Changed by this review: `packages/ads/src/capabilities.ts` (comments only), `docs/DECISIONS.md` (three lines), `autobuild/FABLE_OWED.md` (one line).
