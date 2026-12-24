# Review of TADKS15

One place where the platform spent less than an unclear page allows was mended. Two things were found that are not this step's to
change: they lie between the simulator and the guard and have to be decided before TADKS17.

**Meta's numbers were not re-read at the source on 23 December 2026.** Plain WebFetch of
`https://www.facebook.com/business/help/190490051321426` gave only the page's title; nothing else was tried on it. A plain web search
found only others' accounts. The table's two sentences, 7 x, 7.25 x and 175 % were compared with what TADKS02 and its
review recorded (`docs/DECISIONS.md`; `autobuild/SPEC.md`, points 23 and 24) and agree. `docs/HUMAN_TODO.md`, 41-TADK-1, asks a person
to read the page once.

## Found and changed

1. **Medium, mended.** LinkedIn with an end day moved nearer: the total was counted from the shorter schedule, so a campaign that had
   already spent more than that stopped at once. The page says nothing about a moved end day (read today), and the brief lets the
   platform spend more where a page is unclear. Now the total of the longest schedule holds until the new end day. 1,000 a day
   from 4 to 31 January, moved on the 13th to the 16th: 26,000, before 20,000. Test: `rules.test.ts`, "LinkedIn with an end day moved
   nearer: the total of the longer schedule still holds"; it fails with the old line put back.

## Found and not changed

2. **High for TADKS17: a raise that works late can cost more than the guard's worst case.** The builder named the amount; I
   compared the simulator with the real `itemAfter` and `worstCase` in a scratch script. Google and Microsoft, 1,000 raised to 2,000
   on 5 January at noon and confirmed: the platform's January is 66,000 when it works late, the worst case says 64,000. The
   difference is at most `f` x (new - old). Cause: Q41.111 5c (4c at Meta) counts `f` x the old budget for the day of the change, the
   platform `f` x the higher one before the month or week starts anew. KAD1 will report this as violations. The simulator follows its
   brief ("in force" during the effect time is the higher budget), so it stays. Against it: Google's page works out the month at the
   edit itself, which gives 64,000.
3. **Medium, in an earlier step.** `itemAfter` takes an end day set to the day it already is as a move at Google and lowers the worst
   case, though the platform starts nothing anew. Made with 1,000 on 10 January, the same end day sent on the 12th: worst case 26,000,
   the page allows 30,400. `src/item.ts` is frozen for this step. The brief of TADKS16 tells the caller not to send such a change.

Mended: packages/ads/src/simulate/spender.ts: LinkedIn with an end day moved nearer counted the total of the shorter schedule and stopped too early
Found in an earlier step: packages/ads/src/item.ts: `itemAfter` treats `set_end_day` to the present end day as a move at Google, and the worst case of the month becomes too low
Plan changes needed: before TADKS17 decide point 2: either Q41.111 4c and 5c count `f` x the higher of the old and the new budget for the day of the change (stricter; 66,000 in the example), or the brief's sentence on the effect time is narrowed and the simulator with it. A step that may change `src/item.ts` should mend point 3.
Settled details: the four lines "TADKS15 review" in docs/DECISIONS.md

Checks: exit 0

## What was checked

- **Pages, read on 23 December 2026 with plain WebFetch:** Google 10486637 and 10487143, Microsoft, TikTok (both), LinkedIn, Amazon's
  FAQ. Each quoted sentence I asked for is on its page, and no page allows more than the table. The two examples of Google with 5 days left count the day of
  the edit among them, as the simulator does. Not read: Meta (above).
- **By hand from the spec's text, equal to the code:** Google, cut to 500 on 26 September: 30,400 + 5 x 500 = 32,900. Meta, cut to 500 on a
  Wednesday: 7,000 + 4.25 x 500 = 9,125. Microsoft, raised to 2,000 on 20 January: 31,000 + 12 x 2,000 = 55,000. TikTok, raised on a Sunday:
  7 x 2,500 = 17,500. Google, end day moved on 20 January: 30,400 + 12,000 = 42,400, and with 500 from the 25th 45,900. LinkedIn, 28 days with an end
  day: 28,000, of which 14,000 in the first week.
- **Against the kernel, scratch script, not kept:** 12,000 random stories per platform (0 to 3 changes of budget or end day, three zones),
  spending of this and the next month against `worstCase`. Without raises, and with a changed end day only when it differs: 0 above.
  With raises: 720 at Google, 370 at Meta, 859 at Microsoft, 0 at the others, every one no more than the amount of point 2. In more than half of all
  stories the platform reached 99 % of the worst case, so it is not a tame opponent.
- **Planted faults, one at a time and taken out again:** the new line, Meta's 25 %, a raise on its way, LinkedIn's Monday, today among the
  days left, LinkedIn's changed budget: each made a test fail.
- Read in full: `world.ts`, `spender.ts`, `index.ts` and the tests: replay after an early look, lag of lists, late figures, second objects of one
  marker, a person's campaign, `dayRuleOnly`. No secret, no copied file, no stub; `test/imports.test.ts` unchanged; no frozen contract file touched.
- `pnpm test packages/ads/`: 29 files, 3,643 tests passed. `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each.
  `tadk-checks.mjs signatures createSimPlatform` and `exports all` pass; `time 30`: median 12.3 s. No full verify, as `TADK-common.md` says: code changed
  only in `packages/ads`. The builder's `Speed:` was not measured again.
