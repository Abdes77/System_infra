# TADKS16 review

Three problems found and mended, all under `packages/ads/test/kad1/`. No file under `packages/ads/src` and no frozen contract file was changed, by the step or by this review.

Checks: exit 0 (`pnpm test packages/ads/`: 4,070 passed; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each). No full verify, as TADK-common.md says for a review that changes files only in `packages/ads` and documents.

`tadk-checks.mjs` on the final tree: `play 45 5`: 2,000 histories, 30.2 ms each, watchdog in 2,000; `kept`, `exports all`, `run`, `mended TADKS16`, `reviewed TADKS16`: pass.

`time 24` is close to its limit. Two runs passed (medians 22.2 and 22.7 s). One right after the machine had started failed (23.4, 26.5, 27.9 s), and one while my own trial ran beside it failed (35.9 s). The files as built and as they are now, timed in turns four times each: 25.7 s and 25.6 s on average, so this review adds nothing; the machine's speed decides.

## Found and changed

1. **High (money): a limit could be passed after a lost answer, and the watchdog hid it.** `applyRow` (`state.ts`) told `itemAfter` of every attempt of one change by itself. The second then counted as a value sent again on purpose (decision 30), and far more was stored than the guard had judged with the first one in flight. A later cut passed as "not dearer" and began the month anew at Google.
   - Found with a checker of my own and the watchdog dead: 4 of 32,000 histories spent more than the account's limit, which had not been changed in the first one, the one I followed step by step (278,536 of 278,455). With the watchdog running I saw none.
   - Now all attempts of one row are one change, from the first `sentAt` to the last possible instant. The same seeds give no violation (three of the four are the same histories; for the fourth see "Trials").
   - Test: "a change sent twice after a lost answer is one change, and a cut may not start the month anew over the limit". It fails with the code as built.
   - The real server owes the same; it stands in docs/DECISIONS.md. `edits` then holds one entry for two requests of one value.
2. **Medium: the generator could not make a campaign twice.** Every create reached the platform at once, so rule 7 of Q41.129 could hardly fail. Creates now take 0 to 60 minutes like every other change, or wait too long in our own queue. With the stand-in's wait taken out, a double campaign is found within 400 histories. Test: "a create too: it is not made again while the first can still arrive".
3. **Low: a test that proved nothing.** "keeps budgets by day with itemAfter alone" only asked whether `itemAfter` keeps the rows it is given. It now compares every row, `since` and `edits` of a raise at 23:45 and a pause with amounts worked out by hand.

## For TADKS17

- **Run the checks with the watchdog dead as well** (`hasWatchdog: false`). The plan settled that it runs in every history, so I left the generator as it is, but problem 1 was seen only without it. The gates ask for the watchdog in a quarter of the histories only.
- `accountIds` and `totalMonth` of a raise are sound: nobody could count the spending of an account that joins later, and a raise that costs nothing in the older month is compared from the next month on.

## Trials

Rules 1 to 4 and 7 of Q41.129, my own checker (not kept), on the final code:

| Watchdog | Histories | Violations |
| --- | --- | --- |
| dead | 48,000 | 0 |
| running | 10,000 | 0 |

The seeds that had failed (103, 300, 302) were played again after the repair of problem 1 alone, before problem 2 was mended: 0 violations. The first find came from seed 103 with a denser look; it was played again with the checker that looks at each raise and each midnight.

The checker can see: rough forms of `no_total`, `no_funds`, `ignore_since` and `forget_in_flight` were each found within 1,500 histories. `forget_in_flight` was found only with the watchdog dead (5 of 1,500; 0 of 1,500 with it running). TADKS17 has 20,000 histories for it.

## The questions of "Fable owed"

- **Does the stand-in help the guard?** It never reads the truth (`spent` throws in the tests). It repairs nothing. It waits in one place the brief does not name: one change per campaign is under way, a pause apart. That is needed, not a favour: a cut confirmed before the start that was in flight with it would lose the old budget. The price is that two raising changes of one campaign in flight together are proven by `late.test.ts` alone and not by these histories.
- **Which dangerous story can the generator not make?** A dead watchdog (above); a late create (mended); a person who starts a campaign or raises a budget after the account was connected (Q41.128 fixes their budgets, and no guard could see it before the next reading).

## By hand from the spec, equal to the code

1. Google, 11,513 a day, end day moved, sent again with the first in flight (Q41.113, B): 2 x 11,513 + 30.4 x 11,513 = 373,022.
2. The same once confirmed (Q41.111, 5c): 23,026 + 2 x 17,270 + 27 x 11,513 = 368,417, with `previousMaxMinor` 11,513 + 11,513 / 2 = 17,270 (Q41.112).
3. Cut to 9,901 on 14 February: 13 x 23,026 + 23,026 + 15 x 9,901 = 470,879, over 400,000: `month_cap`.
4. Meta, 16,260 raised to 19,512 at 23:45: `previousMaxMinor` 16,260 + 19,512 x 1,000 / 1,750 = 27,410.
5. `largestDaily` at Meta from Tuesday 5 January, half of 1,000,000: 4 x 7.25 + 1.75 = 30.75 budgets, so 16,260.
6. The dispute, 400,000 left, 16,260 a day: to 24 January 23.5 budgets = 382,110; to the 25th 25.25 = 410,565. So the 24th.

`Mended: packages/ads/test/story-raise.ts`: read and right. Two days after the last end day a campaign can have, and after the last change arrived, the simulated platform spends nothing, so the third day gives the same amount as the 400th. I did not compare the amounts again.

## Events of 2,000 histories of seed 1, where they moved

Creates now count as changes on their way: changes 27,722 (95.9 %), of them judged in the last 150 minutes of a day 17,361 (63 % of them), of a week 2,493, of a month 2,191; 60 minutes 11,591, 59 minutes 8,462; over a midnight 6,202, a week end 900, a month end 719; too late and not sent 1,211. Everything else is within a few per cent of the builder's line, the rarest events apart (`not_lowering` 15, `for_staff` 8).

Also written: three lines in docs/DECISIONS.md (`- TADKS16 review:`) and the line in autobuild/FABLE_OWED.md.
