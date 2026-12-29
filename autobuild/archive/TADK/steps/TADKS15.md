# TADKS15 · The simulated platform

## Outcome

`@erp/ads/simulate` is the opponent: six platforms that spend as much and as early as their published
rules allow, answer late or not at all, and show old figures. It is only worth something if it was
written from the vendors' rules and not from the guard's code.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 84 to 110 (the vendors' pages), 627 to 656 (Q41.126)
- docs/design/part-41.md lines 175 to 194 (the table) and 2058 to 2074 (`SimPlatform`)
- the pages named in `CAPABILITIES[...].sources` (WebFetch), at least those of Google, Meta, Microsoft
  and LinkedIn
- packages/ads/src/capabilities.ts, src/calendar.ts, src/change.ts, src/simulate/index.ts,
  test/imports.test.ts

**Do not open** `src/spend.ts`, `src/item.ts`, `src/funds.ts`, `src/guard.ts` (its types come through
`src/index.ts`), `src/watch.ts`, `src/budget.ts`, `test/reference/**`, `test/fixtures/**`, nor the
reports of TADKS09 to TADKS14 (TADKS13A, 13B and 13C among them). Say in the report that you did not (`Not opened: `). If a rule of the
platform is unclear, let the platform spend **more**.

## Owns

- packages/ads/src/simulate/**, test/simulate/**; docs/DECISIONS.md (new lines at the end)

## Do not change

- everything else in packages/ads/src and packages/ads/test, any other package or tool. A mistake in
  `calendar.ts` or `capabilities.ts` is named with `Found in an earlier step:`, not mended

## Interfaces

- `createSimPlatform(input): SimPlatform`, signature of design 14.5, the only export of `./simulate`.
- **The rules come from the pages, not from this track's code.** `world.ts` has its own table: per platform
  what a changed budget and a changed end day start anew, over what period, with how much on top, and
  Meta's week with an end day; each row with the page, the day you read it and the sentence quoted. Read
  the page first, then the spec's text; do not take a rule from the comments in `capabilities.ts`. Of
  `CAPABILITIES` use only the numbers (day factor, delays). Where page and spec differ, the higher spending
  counts: build that and write `Plan changes needed: `.
- Pages for the new starts: Google answer/10487143, Meta help/190490051321426 (WebFetch gives only its title:
  `curl` it), TikTok how-to-set-up-a-daily-budget-in-tiktok-ads-manager, Microsoft budget-bid-strategies.
- Every sentence of Q41.126: day, week, month, a changed budget, greed, effect, fate, readers. A
  platform's "in force" budget during the effect time is the higher one for its own allowance.
- `figures(at)` for a day that has not settled may be lower than the truth, never higher.
- Its own randomness from `seed`, no clock. Fast: 100 days of 4 accounts with 60 changes in a few
  milliseconds when `spent`, `figures` and `live` are asked in order of time; KAD1 runs 100,000 of them.
- `createSimPlatform` is a thin wrapper of the exact signature (no further member: the gate compares it).
  The work is in `src/simulate/world.ts`: an internal `createWorld(input, extra?)`, where `extra` may hold
  campaigns a person made (`ours: false`, fixed budgets, spending like ours) and `dayRuleOnly: true`, a
  platform that keeps its day rule and ignores week and month (Q41.123, last property). `./simulate` does
  not export it; TADKS16 and TADKS16B import it by relative path. Name both in the report: `Provides: `.

## Done when

- at least 40 cases in `test/simulate/`, one or more per sentence of Q41.126, numbers worked out by hand
  from the vendor's rule; among them Google at 2 × on a day and 30.4 × in a month, a new allowance after
  a cut, Meta's week from Sunday, LinkedIn with and without an end day, a month change in the
  account's zone, a lost create sent again making two objects, figures that arrive late
- cases in which the greedy platform spends **more** than the old rules allowed, worked out from the pages:
  Meta after a cut and after a raise on a Wednesday, a full Meta week with an end day (7.25 ×), TikTok on
  every day after a change, Google after an end day moved nearer and later with the budget unchanged, on the 1st and inside a month,
  and a budget change after it in the same month;
  and Microsoft, where a moved end day changes nothing
- a case each for a person's campaign and for `dayRuleOnly`
- same seed and same calls give the same bytes; asking twice changes nothing
- `node autobuild/steps/tadk-checks.mjs signatures createSimPlatform` and `... exports all` pass, and
  `test/imports.test.ts` passes unchanged
- the report has the lines `Plan changes needed: ` (or `none`), `Not opened: ` and `Speed: ` (milliseconds per history of the size above)
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- The server's side, crashes, payments (TADKS16).

**Fable owed**: independent review of the simulated platform against the vendors' pages: does it spend all
that each page allows, as early as it allows?
