STATUS: DONE

Done when:
- 4,000 histories, one worker per processor, no violation, at most 60 ms each: `node autobuild/steps/tadk-checks.mjs play 60 10`: `4000 histories, 21.7 ms each, watchdog in 2012` (50.3 %)
- each of the eleven planted faults gives a violation: `node autobuild/steps/tadk-checks.mjs once plants`: all eleven `found`, `plants: passed in 19 s`
- the shares of Q41.130 on 4,000 histories: `worker.ts --seed 1 --chunks 10 --size 100` on four workers, added up with `shares.ts`: no share missed (line `Shares:`)
- `tadk-checks.mjs time 30`: 4,182 tests, 25.6, 25.4, 25.8 s, median 25.6 (an earlier run of the same tree: 25.3, 28.9, 27.0, median 27.0); `proof-imports`: ok
- `tadk-checks.mjs kept spend item guard watch`: 457 cases kept, 26 corrected with a reason; `exports all`: 17 values and every type; `run spend item guard watch`: 640 cases answered as expected; `spot spend guard watch turns`: passes; `mended TADKS17`: passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- two more planted faults, each a kept case with a test of its own: `no_new_week` (Meta) and `no_moved_end_day` (Google), in `packages/ads/test/kad1/cases/`: each holds without the fault and is violated with it

Verify: exit 0
Verify time: 1036 s
Rule 14: `fast-check` (installed) makes, samples and shrinks the histories; the checks are specific to this product, so nothing was searched
Settled details: the lines `- TADKS17:` of docs/DECISIONS.md. The main ones: every history is checked 40 days beyond its end with our side dead; at each moment the spending is compared with the last raise before the event and then with the one it allowed; nothing of ours may spend without any allowed raise; ad groups count in rule 7; with a planted fault only money really spent counts as found
Planted faults: histories needed by the first worker (seed 1, chunks of 100, counted from history 1): forget_in_flight 815, forget_open_days 9, no_next_month 45, no_total 5, no_funds 6, ignore_since 4, free_lowering 4, linkedin_as_tiktok 19, utc_days 4, half_rate 14, forget_left_month 74. The slowest of four workers with chunks of their own: forget_in_flight 1,562, all others at most 258. Not among the eleven: no_moved_end_day 258; no_new_week is rare: the first two workers found nothing in 5,000 each, the others at 702 and 2,365
Shares: 4,000 histories, seed 1: a raise allowed 3,541 (88.5 %), refused 3,764 (94.1 %), an account month of 95 % of its limit 395 (9.9 %), a raise held back in two months 741 (18.5 %), each crash point at least 823 (20.6 %), each platform at least 1,115 (27.9 %), each reason that needs 1 % at least 189 (4.7 %, `unknown_budget`), not_ours 238, suggest_only 323, mode_approve 315, not_lowering 28, a pause of the watchdog 972, resumed 1,485; without the watchdog: 1988, violations 0. Months above the limit in force at their end: 202 of 37,898 (limit lowered 175, no raise 26, account joined later 1, not explained 0)
Trial beyond the brief: 200,000 histories with the final checks and stand-in (100,000 each of seeds 17 and 18): 0 violations, no share missed, 99,647 of them without the watchdog. After it only a memory for the text of an instant was added (`iso` in history.ts); 800 histories of seed 41 gave the same bytes before and after
Violations found: three, each a kept case in `packages/ads/test/kad1/cases/`:
- Rule 2 in a third month, cause in `src/funds.ts` (`totalsFor`; Q41.114 lets it through): a raise on 31 January in an account still in January was judged by January and February only; a person's campaign of an account already in February cost 31 days in March. Mended with the stricter reading. Case `january-raise-dearer-march.json`
- Rule 2 in a third month, cause in the stand-in (`rates` in kad1/state.ts; the text of Q41.129, 2 lets it through): the guard got the higher rate of this and the next month, the month after had a higher one. The stand-in now gives the highest rate of this and every later month of the history. **This closes it for the stand-in only: a real server cannot know later rates**, see `Plan changes needed`. Case `higher-rate-in-the-third-month.json`
- Rule 6, cause in the stand-in (`failed` in kad1/pipeline.ts): a removal whose answer was lost, then refused as already gone, was sent again at the same instant without end, and the run hung. Case `removed-twice-without-end.json`

Plan changes needed: four, for the server step that builds the claim and for TADKS17B to TADKS19: (1) a rule for exchange rates after the next month, open and not solved here; (2) the server waits before it reads back a refused second attempt; (3) TADKS17B keeps `no_new_week` out of `--plant all`; (4) 3 to 5 s of the 30 s are left for the tests of later steps. In detail:
- (1) the step that builds the claim on the server, and the spec text of Q41.129, 2: the rate given to the guard needs a margin, or another rule, for the months after the next one. With the rates of this and the next month alone, the total can be passed by a person's campaign in another currency when the rate rises
- (2) the same server step: after a refusal with an earlier attempt open, read back only when the platform's list can have changed (60 seconds)
- (3) TADKS17B: each chunk line of `worker.ts` carries the raw counts; add them with `addCounts` and judge them with `missedShares` of `packages/ads/test/kad1/shares.ts`. Lines with `violation` hold `isShrunk` and `history`. The two extra faults (`MORE_FAULTS`) must not be part of `--plant all` with 20,000 histories: `no_new_week` was found 2 times in 13,067 and 4 times in some 56,000, so a run could miss it
- (4) TADKS17B, TADKS18, TADKS19: the package's tests take 25 to 27 of the 30 s

Mended: packages/ads/src/funds.ts: for an account in the older of two months `next` is the higher of the two months after it; only stricter. New tests in `packages/ads/test/months.test.ts`
Mended: packages/ads/test/late.test.ts: split, its part on budgets and the funded day is `packages/ads/test/late-budgets.test.ts`; every case, seed, count and assertion as it was
Reference corrected: Q41.114: `totalsOf` in packages/ads/test/reference/total.ts follows the same stricter rule
Fixture corrected: guard/Month end, the new account runs since the 1st of February: 30.4 x 100 + 76,000 = 79,040 in place of 78,000; the verdict stays
Deviations: five, one of them about this report:
- Attempt 2: the first gate failed on the line `Plan changes needed:` alone, which had its text only in a list below it. Attempt 2 wrote this report again and changed no code. No file of `packages`, `tools` or `docs` changed since the full verify started, and `once plants` found the tree it had passed on, so the readings above are those of attempt 1 and nothing was run again
- Time: 8.8 s were free at the start (21.2 of 30), under the 12 s of the brief, so the older files were to be made cheaper first. They were looked at after the checks, not before, and hardly got cheaper: in the two slowest (`late`, `budget-search`) the time is the guard's own calls. Samples made once would save 0.05 s; judging the budgets in lists saved a fifth of that part but would change what is tried, so it was left. Only the split of `late.test.ts` was made, and it shows no gain beyond the noise of the machine
- the 200 generated histories of `pipeline.test.ts` and `history.test.ts` are part of the 500 now, with the same assertions, as the brief says
- the generator got a new kind of story (`room` in history.ts) so that the rules of 22 December 2026 are reached
- of the violations in one run only the first of each rule per worker is shrunk, the others are printed whole
Skipped: none
