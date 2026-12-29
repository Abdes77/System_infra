# Review of TADKS07A

## Found and changed

1. **Medium (money runs on unsaid, only with a wrong row in the list): an active object of ours that was neither paused nor named.**
   `src/diff.ts`, `leftOver`. The plan's own campaign `c1` is left alone (`changed_in_place` or `gone_at_platform`), and a further copy of `c1`
   stands at a platform that is none of the six. The copy is only named (`still_runs`), so what runs under it at a known platform has to be
   paused by itself (Q41.108: nothing is only named that could be paused; the step's own line in docs/DECISIONS.md says the same). It was not:
   `isUnderClosedPath` took it for a part of the campaign that is left alone, because both have the path `c1/...`.
   Repair: the path decides only for an object whose parent is not in the list; otherwise the parent says where the object is.
   Tests: a new part of the fixed case "pauses what can be paused under a campaign that can only be named" (`test/diff-change.test.ts`), and
2. **Low (test): the property could not see it.** `expectNothingElseRuns` in `test/pairs.ts` passes over everything whose path is under a path
   that is left alone, copies too. It now also asks that nothing at a known platform runs under an object that is named by its id.
   Without the repair 5 tests fail (seeds 2, 3, 6 and 9, and the fixed case); with it all pass.

docs/DECISIONS.md has one new line, "TADKS07A (review)". No frozen contract file was changed by the step or by this review.

## Checked

- A temporary, stricter property that tells objects apart by id and parent instead of by path: 19 of 60 seeds failed before the repair.
  Four of them still failed after it, through a mistake in that property itself (a part without a path under a loose ad group that is left alone).
  With that corrected, 400 seeds of 200 pairs (80,000) pass. The file is removed again.
- Seven results worked out from the text of Q41.108 and compared with the code; all agree:
  1. active campaign at TikTok in an account the plan does not name: one `plan_pause` with that account and `tiktok`, no problem
  2. the same, not ours: nothing
  3. the same at platform `x`: `account_unknown`, `still_runs`, no change
  4. the same at platform `constructor` (a name every object has): as 3
  5. all of `c1` at `microsoft` in the same account, with another budget: only `changed_in_place`, `reason: 'platform'`; no budget change
  6. a single ad in a dropped account whose parent is not in the list: one `plan_pause` for the ad
  7. live budget 2,500, plan 2,000: `set_budget` on the campaign's id, `plan_budget` with version, 2,500 and 2,000
- The two members against design 14.5 and section 11 points 21 and 22: right, `platform` stands after `accountId`.
- `Mended: diff.ts` (`plan_replaced` names the object's own account): right by Q41.108, "carries the object's own platform".
- `Mended: change.test.ts, diff-create.test.ts, landing.test.ts`: right; no `fc.assert` or `fc.check` in the package stands without `await` or
  `return`, and no case count or assertion became smaller.
- The changed fixed case for an object without a path (`planKey: null`): it asks for more than before (the pause, and all else unchanged). Right:
  the object is ours, of this plan, runs, and is not in the plan.
- The deviation about the pair that needs two calls (LinkedIn; the campaign has no path and its ad group names no parent): confirmed from the
  code as the behaviour of TADKS06 for a loose ad group. The old campaign is paused. Left as it is; the generator leaves out only this
  combination of two edits, both new in this step.
- Nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/ads/`: 1363 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- `tadk-checks.mjs`: `types`, `signatures planChanges`, `exports TADKS07A`, `time 9` (6.4 s of 9), `mended TADKS07A`: pass
- The full verify was not run: TADK-common.md asks for the package's tests and the three phases when only `packages/ads` and documents changed.

Checks: exit 0
