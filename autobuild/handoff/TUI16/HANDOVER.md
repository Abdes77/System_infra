# TUI16: hand-over (chain E, branch `claude/final-build-tui16-e`)

How far the run is: `node autobuild/ab.mjs status`. To go on: `node autobuild/ab.mjs resume` (the same session) or `takeover`
(another one; then `lean on`), and `autobuild/ORCHESTRATOR.md`. The history and the traps up to S05: `autobuild/HANDOVER.md`.

**Closed (built and reviewed):** S01a, S02, S03, S04, S05, S06, S07, and S08 when its review commit is on the branch.
Next: S08a (in the plan), then S09 to S16.

**Main 1a94b9df1 is merged (1cc65d926, 25 December); the list below was written before it.** The chat's emptying for another person is
part 3 of S08a. First load after the merge: 327.6 kB of 334. Typecheck, lint, check and 4,290 tests of the changed packages passed on the
merge; the first full verify after it is S08a's.

**Before that merge the branch held main 3dc414200.** Main has moved far since. At the next merge, between two steps:
- `pnpm install --frozen-lockfile` before `pnpm check`; `git fetch --unshallow origin main` before `frozen --reviewed`; one test run
  migrates `erp_test` before `prune-test-tenants`.
- Two users of one browser (order 477, pull request 216, in main): the open conversation (`useConversation`) and the list
  (`useConversations`) live in the block's own state, so they must be emptied when another person signs in (`onOtherUser` of
  `@erp/runtime`; a block may not import the runtime), with a test. Keep the four lines of `apps/client/src/views/shell.tsx` and the
  one of `apps/client/src/api.ts`.
- Money digits come from the one table of `@erp/money` (order 477); an old cursor of a time sort is refused (order 723): the chat's list
  already starts over on `invalid_cursor` (S05's review).
- `finance.tax` stands last in the feature keys; `autobuild/tracks/part-*.json`: our side, main's priorities.

**Not this track's:** the two AI chat repairs of order 695 (chain F, on the keeper's `ai/allowance.ts`). A new error code there needs a
text in the chat. The board tool of main fails until pull request 237 is in: use a repaired copy outside the repository.

**Seen, to be said at closing:** reds outside the track, each green alone and in the next full run:
`packages/db/test/generated/apply.test.ts` (S05, cause unknown), `billing-policies.test.ts` (order 706),
`packages/server/test/scim/harden.test.ts` (S04, chain A's run), `tools/db/prune-test-tenants.test.ts` (S07's review, a timeout).
First load 332.88 kB of 334 after S07. `heading-order` (moderate) when
an answer begins with `##`: see S08's two reports. `e2e/ai-chat.spec.ts` and `e2e/a11y/ai-chat.spec.ts` pass (25.0 s of 28 in S08's review);
seven other browser specs passed in S08's build; the whole browser suite and the whole `pnpm test:a11y` have not run since S03 (S12 runs them).

**Open, outside this track:** the chart block on a page draws money in minor units (axis and tooltip), unlike its hidden table; the
chart in an answer was repaired in S07's review. It needs a step of its own. No chart in an answer was seen in a browser yet.

**Two steps to add (ruled by the chain session, 25 December), then 18 steps:**
- **S08a, money in the chart block on ordinary pages** (axis and tooltip draw minor units): only after pull request 247 (TUI06) is in main
  and main is merged here. Solve the conflict of `chart/Component.tsx` (TUI06's converted totals) against our `chart/Drawing.tsx` first.
  One shared helper with the chart of an answer (`drawnRows` in `chat/parts/chart-figures.ts`). Red first with two decimals, none (JPY),
  three (KWD), and a converted total, in axis and tooltip; the hidden table is the reference. Normal independent review.
- **S08b, closing the drawer gives the focus back**: only after TUI01 is in main and main is merged here. `drawer-focus.patch` beside this
  file is adapted to `claude/final-build-tui01-c-e` (applies cleanly there; its tests were not run on that version). Red first, normal
  independent review. If the track is ready before TUI01 lands, hand the patch to the chain session. Until then: "not met".
- **Models (orders 871, 872):** Fable for nothing but the four kinds of review of `COORDINATION.md` section 13, and not at all on this
  account before the reset (31 December 21:00 UTC). S13's review, if one of the four, runs on Opus high with a line in
  `autobuild/FABLE_OWED.md`. This replaces what S12's report says about S13's model.
- **The chain session of chain E** is `session_01LiNex3EWvEKm6pVDSwp3dq` since 25 December 11:20 UTC (board order 878); every report goes there.
- **The merge of main**: unshallow first (`git fetch --unshallow origin main`), or the merge base is wrong and dozens of false conflicts
  appear. Then 20 conflicts: 12 files this track never touched since `0116af245` (main's side whole), the rest both sides, and
  `chart/Component.tsx` (main's converted totals with our `Drawing.tsx`).
