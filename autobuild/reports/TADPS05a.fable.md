Reviewed on: Fable

# Fable review of TADPS05a (and of `pace.ts` of TADPS04a)

One defect that let a start pass the pace unjudged is fixed. Three behaviours had no test; the tests are added. `pace.ts`, `pace-sums.ts` and `pace-verdict.ts` are unchanged. Two points are left for TADPS05b and TADPS05c, below.

## Found and changed

1. **Serious, fixed: a pause sent for a paused campaign let its start pass unjudged.** `paceState` counted a campaign as running whenever any change of its status was in flight, so also a paused campaign with a pause in flight. `mayRun` lets a campaign that "already counts as running" run again with its budget (Q41.1303 line 4), so `judgePace` answered `go_on` for its start without looking at the account's sum. Tried: 1,000 runs, the account may reach 1,200, a paused campaign of 5,000 with a pause in flight: its start went on. A launch counted the 5,000 as running already too.
   - Fix, `packages/server/src/advertising/policies/pace-state.ts`: a pause in flight keeps a campaign in the pace only when it runs by the mirror or has a start in flight. One line.
   - This differs from the words of Q41.1306 and of section 2 of `TADP-types.md` ("has a start or a pause in flight"). The mirror holds what is confirmed (PS-05), so a campaign that runs with a pause in flight is active there anyway; no case changed. One line in `docs/DECISIONS.md`.
   - Tests: one in `pace-state.test.ts`, one in `pace-verdict.test.ts` (the start, the launch, and that the return of a campaign that runs is still no start). Both fail without the fix.
2. **Minor, tests added: three planted faults passed every test.** I planted 35 faults, one at a time; 31 were found. Added tests for three of the others:
   - the step of a raise measured from a raise whose end is unknown instead of from the mirror (1,000 in the mirror, 1,200 in flight for 50 hours, 1,440 asked: refused, largest 1,200);
   - a launch that leaves out the end of a raise's gap from `until` (PL-13 did not show it: the gap and the last sum end at the same instant there);
   - the gap of a raise counted one millisecond too long in `lastRaiseAt`.
   The fourth (`ran > 0` in `oneLess`) needs a stored list that begins with 0, which `withSum` never writes: left.

## For later steps

- **TADPS05c, must be decided there: `judgePace` does not see `known`.** While a running campaign of ours has no known budget, it counts as 0 in `pace`. A start of 1,200 beside it passes where 1,000 ran; attack A-9 says "the 0 opens no room". The types say only that the guard refuses every raise then. The claim must let no start, no raise and no end day that lets a campaign run again go on while `known` is false, unless TADS's guard already refuses all three. I did not add this to `judgePace`: the answer (wait or refuse, and for how long when a budget stays unknown) is a choice about the claim, and the cases have no member for it. Line in `docs/DECISIONS.md`.
- **TADPS05c:** a raise of a campaign that is not ours is not among the items and throws `pace: wrong id`. The claim must not ask for it.
- **TADPS05b: the instant of a noted sum** (the builder's point 1) is right and matters: the pure functions cannot enforce it. The brief of TADPS05b does not list `docs/DECISIONS.md` lines of TADPS05a under "Read". The same holds when the mirror took a budget or end day of a paused campaign from somebody else's change after our start was sent: the sum is noted no earlier than that.

## Checked, no change

- **Q41.1304 as a pure function.** 1,970,193 questions over generated accounts (up to 4 campaigns, up to 3 changes in flight of any kind, safety holds, end days past, today and ahead, slow start and after). For each `go_on` I compared with a count of my own of everything that could run. Before the fix: 10,627 starts and as many end days above the sum, all of the kind in point 1. After it: none. No raise above the step, in the gap or above the sum.
- **Waiting and refusing.** 150,000 more accounts: every `until` is ahead; a waiting start with nothing in flight goes on when asked again at `until`, never later than 9 days; the largest budget of a refused start passes and one unit more does not; the largest budget of a refused raise passes. A launch that passes holds no raise above its step and no sum above `mostAccount`; the largest budgets of a refused launch pass together.
- **Q41.1306, the list of sums.** 400 generated lists against a list that is never shortened, 222 of them at the limit of 200: the shortened list never gives more room, at 9 instants up to 100 hours ahead. The last entry is always the sum offered.
- **`pace.ts`.** Written a second time from Q41.1303 and compared over 200,000 accounts and 200,000 splits: no difference; a split is `null` exactly when locked amounts and floors pass the total, and the order of accounts changes nothing.
- **The property test.** The four planted faults are found by the promise each names. The looser check after a gap (the builder's point 2) is acceptable: in that case the account may reach what a gap without the small start allows too, at most 1.2 times the old level and never above the half, so the small start opens nothing.
- **A start that is refused where a wait would do** (the builder's point 3) is the safe side and follows section 2 of the types.
- No copied file, no new dependency, nothing for `THIRD_PARTY.md`. No frozen file and no case changed.
