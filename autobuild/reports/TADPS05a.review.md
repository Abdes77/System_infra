# Review of TADPS05a

One defect that let a start pass the pace unjudged is fixed. Three behaviours had no test; the tests are added. Two points need a decision in TADPS05b and TADPS05c (section "For later steps").

Reviewed on: Fable

Changed after the full run: `packages/server/src/advertising/policies/pace-state.ts`, `packages/server/test/advertising/policies/pace-state.test.ts`, `packages/server/test/advertising/policies/pace-verdict.test.ts`

`docs/DECISIONS.md` has two new lines. No frozen contract file changed. No case and no helper of the cases changed. `pace.ts`, `pace-sums.ts` and `pace-verdict.ts` are unchanged. The first report of this review is `autobuild/reports/TADPS05a.fable.md`.

## Found and fixed

1. **Serious, fixed: a pause sent for a paused campaign let its start pass unjudged.** `paceState` counted a campaign as running whenever any change of its status was in flight, so also a paused campaign with a pause in flight. `mayRun` lets a campaign that "already counts as running" run again with its budget (Q41.1303 line 4), so `judgePace` answered `go_on` for its start without looking at the account's sum. Tried: 1,000 runs, the account may reach 1,200, a paused campaign of 5,000 with a pause in flight: its start went on. A launch counted the 5,000 as running already too.
   - Fix in `packages/server/src/advertising/policies/pace-state.ts`, one line: a pause in flight keeps a campaign in the pace only when it runs by the mirror or has a start in flight.
   - This differs from the words of Q41.1306 and of section 2 of `TADP-types.md` ("has a start or a pause in flight"). The mirror holds what is confirmed (PS-05), so a campaign that runs with a pause in flight is active there anyway. Line in `docs/DECISIONS.md`.
   - Tests: "does not count a paused campaign as running because a pause of it is in flight" (`pace-state.test.ts`) and "a pause of a paused campaign does not let its start pass as running already" (`pace-verdict.test.ts`: the start, the launch, and that the return of a campaign that runs is still no start). Both fail without the fix.
2. **Minor, tests added: three planted faults passed every test.** Of 35 faults planted one at a time in the three files, 31 were found. Added:
   - "the step of a raise is measured from the mirror, not from a raise whose end is unknown": 1,000 in the mirror, 1,200 in flight for 50 hours, 1,440 asked: refused with largest budget 1,200.
   - "a launch names the end of the gap of a raise as the instant at which more passes": PL-13 did not show it, because the gap and the last sum end at the same instant there.
   - "ends the gap of a raise exactly 48 hours after it was sent" (`lastRaiseAt`).
   - Left: `ran > 0` in `oneLess` only matters for a stored list that begins with 0, which `withSum` never writes.

## For later steps

- **TADPS05c, must be decided there: `judgePace` does not see `known`.** While a running campaign of ours has no known budget, it counts as 0 in `pace`. A start of 1,200 beside it passes where 1,000 ran; attack A-9 says "the 0 opens no room", and the test of A-9 here proves only the state. The types say only that the guard refuses every raise then. The claim must let no start, no raise and no end day that lets a campaign run again go on while `known` is false, unless TADS's guard already refuses all three. Not added to `judgePace`: whether to wait or refuse, and what happens when a budget stays unknown for long, is a choice about the claim, and the cases have no member for it. Line in `docs/DECISIONS.md`; the brief of TADPS05c does not mention `known`.
- **TADPS05c:** a raise of a campaign that is not ours is not among the items and throws `pace: wrong id`. The claim must not ask for it.
- **TADPS05b: the instant of a noted sum.** The builder's rule (a confirmed start, raise or end day is noted at the latest `sent_at` of all applied changes of that campaign) is right, and the pure functions cannot enforce it. The brief of TADPS05b does not list that `docs/DECISIONS.md` line under "Read". The same holds when the mirror took a budget or end day of a paused campaign from somebody else's change after our start was sent: the sum is noted no earlier than that.

## Checked, no change needed

- **Q41.1304.** 1,970,193 questions over generated accounts: up to 4 campaigns, up to 3 changes in flight of any kind, safety holds, end days past, today and ahead, in the slow start and after it. Each `go_on` was compared with my own count of everything that could run. Before the fix 10,627 starts and as many end days were above the sum, all of the kind in point 1; after it none. No raise above the step, inside the gap or above the sum.
- **Waiting and refusing.** 150,000 more accounts. Every `until` is ahead. A waiting start with nothing in flight goes on when asked again at `until`, never later than 9 days. The largest budget of a refused start passes and one unit more does not. The largest budget of a refused raise passes. A launch that passes holds no raise above its step and no sum above `mostAccount`; the largest budgets of a refused launch pass together.
- **Q41.1306.** 400 generated lists of sums against a list that is never shortened, 222 of them at the limit of 200: the shortened list never gives more room, at 9 instants up to 100 hours ahead.
- **`pace.ts` of TADPS04a.** Written a second time from Q41.1303 and compared over 200,000 accounts and 200,000 splits: no difference.
- **The property test** is honest: each planted fault is found by the promise it names, and the counts prove that the bounds were pressed. The looser check after a gap (the builder's point 2) is acceptable: there the account may reach what a gap without the small start allows too, at most 1.2 times the old level and never above the half.
- **A start refused where a wait would do** (the builder's point 3): the safe side, and as section 2 of the types says.
- **Interfaces:** the exports match section 2 of `TADP-types.md`; `PaceState`, `GAP_MS`, `instant` and `iso` are additions the report names. `PaceAnswer` has no member that allows.
- **Rule 7:** no copied file, no new dependency, nothing for `THIRD_PARTY.md`.

## Checks after the changes

- `node autobuild/steps/tadp-checks.mjs tests` on the four files of the brief: 367 passed, `tadp-checks tests: ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`, `frozen`, `attacks --step TADPS05a`: `ok` each.
- The full `pnpm verify` was not run (contract section 1: a reviewer does not). The builder's record says exit 0 in 1531 s; it was made before these changes.
