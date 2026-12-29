# TADKS16B review

The proof is sound: no limit passed by the real watchdog in any story, and the stories see a watchdog that is too slow. Two gaps in what the kept tests could see and one small fault of the story teller were mended, all in `packages/ads/test/kad1/watchdog.ts` and `watchdog-4.test.ts`. No file under `packages/ads/src` and no frozen contract file was changed, by the step or by this review.

Checks: exit 0 (`pnpm test packages/ads/`: 38 files, 4,130 tests passed; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each). No full verify, as TADK-common.md says for a review that changes only `packages/ads` and documents; the builder's full run was not repeated.

`tadk-checks.mjs` on the final tree: `run spend item guard watch` 640 cases; `kept spend item guard watch` 457 kept, 26 corrected earlier; `mended TADKS16B` 0; `exports all`: pass; `time 27`: 21.4, 22.7, 21.3 s, median 21.4.

## Found and changed

1. **Medium: the 2,000 stories cannot see an `ok` that comes too easily.** Q41.123 gives `near` with 15 minutes also when what could come in the longer interval is over a limit. With that clause taken out of a copy of `watch.ts`, 0 of the 2,000 stories passed a limit (5 of 25,000 stretched ones did). The builder named this as a weak spot; no test of the step covered it.
   - Now a story worked out by hand at Google, Meta, Microsoft, TikTok and Amazon: one campaign has spent all that its platform allows for the period, a second one of today is in no figure yet. Known is under 50 % and the worst case fits, so that clause alone keeps the next look at 15 minutes. The real watchdog holds; one that answers `ok` with 180 there passes the limit.
   - Not at LinkedIn: with an end day its worst case is that of the day rule, so such a story asks for 15 minutes anyway.
2. **Medium: a figure delay taken as 0 was seen by 4 of 2,000 stories, and no kept test planted it.** Now it is planted (`noDelay`) at TikTok and Amazon, whose figures are a day late, with a campaign that began at 22:30 the day before: the real watchdog holds, the faulty one passes the limit. With delays of 3 hours or less I found no story of this kind that the fault breaks (Google tried by hand).
3. **Low: a paused account was asked about once more** after its last pause had arrived. With shared clocks that could bring the next look at the others forward, which only helps the watchdog, and it counted `ok` answers of accounts in which nothing ran. Now it is no longer asked. The pauses of the 2,000 stories are the same.

Two lines `- TADKS16B review:` in docs/DECISIONS.md, one line in autobuild/FABLE_OWED.md.

Watched: 2,000 stories, 53,082 looks, 0 limits passed; 2,305 pauses in 42.4 % of the stories (in 25.1 % one later than the first look), 1,541 of them after 60 minutes on the way; with a pause for the total 24.6 %, limit 9.8 %, funds 9.2 %; with Google 29.1 %, Meta 26.9 %, Microsoft 29.4 %, TikTok 29.4 %, LinkedIn 30.3 %, Amazon 28.1 %; Kiritimati with Pago Pago at a month end, total near 17.6 %; Amsterdam with New York likewise 18.8 %; `ok` with 180 minutes 41.0 %, with 60 15.0 %, `near` 65.7 %; greed `max` 66.3 %. Before change 3 I got the builder's figures exactly; only the looks and the shares of `ok` and `near` differ now.

## The question of the brief

**Can the stories reach the worst moment between two looks at every platform?** With looks 15 minutes apart, yes, at all six: by hand in `worstMoment`, and in the generated stories the planted faults pass an account limit at each platform. After an `ok` of 60 or 180 minutes hardly ever by chance; hence change 1.

**Does the test see a watchdog that is too slow?** Yes. Stories of the 2,000 that pass a limit, each fault planted in a copy of `watch.ts` (not kept):

| Fault | Stories |
| --- | --- |
| 0 for the 60 minutes on the way | 325 |
| 0 for `effectMinutes` | 296 |
| 30 minutes on the way in place of 60 | 279 |
| the interval itself not counted | 249 |
| `near` with 60 minutes in place of 15 | 221 |
| funds without the days of the next month | 101 |
| 5 minutes too few in all | 71 |
| figure delay 0 | 4 |
| `ok` by the share and the worst case alone | 0 |

The real watchdog: 0 violations in 30,000 more stories of another seed, and 0 in 125,000 stretched ones (campaigns up to 33 days old, first look up to 50 hours before the midnight, more limits near); 75,000 of these with the story teller as built, 50,000 after change 3.

## Worked out by hand

1. Google, `worstMoment`: first look 22:10, a pause of the next look counts to 22:10 + 15 + 60 + 30 = 23:55, so nothing yet. At 22:25 it is 00:10: 2,000 + 2,000 = 4,000 over 3,999, pause; it arrives at 23:25 and works at 23:55. As the code.
2. The same looking half as often: next look 22:40, the pause works at 00:10, 4,000 of 3,999. As the test expects.
3. Google, campaign at its most: 17 x 2,000 + 100,000 + 2,000 = 136,000; known 34,000 is 25 % of 135,999; the month of 30.4 budgets is used up, so the worst case is 134,000 and fits. As the code.
4. Meta, the same: 4 x 1,750 + 87,500 + 1,750 = 96,250. As the code.
5. TikTok, began at 22:30: the first day is in the figures from 22:30 of the next day; without the delay the pause is decided at 22:40 and works at 00:40, 3,750 of 3,749. As the code.
6. Conversion: 1 JPY (no minor digits) at 0.0067 is 0.67 cent = 6,700 ten thousandths; 1 US cent at 0.9259 is 9,259. As `RATES`.

## Looked at and left

- The least limit of a story (what can be spent until a pause of the first look works, at greed `max`) hides nothing a watchdog could prevent: later looks are judged against limits that are really near, as the planted faults show.
- Asking the simulator for later spending before a change is made is safe: `spender.ts` plays its list again from the beginning.
- `dayRuleOnly` in all stories in place of half is stricter. No `Mended:`, `Fixture corrected:` or `Reference corrected:` line in this step. Nothing was copied from elsewhere.
- Still not in these stories, as the brief asks: figures read some hours before the look.
