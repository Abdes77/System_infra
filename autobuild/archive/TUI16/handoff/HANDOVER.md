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

## Parked on 25 December 2026, 16:00 UTC (weekly limit; the chain session wakes the track after 31 December 21:10 UTC)

**State:** 8 of 17 steps closed (S01a, S02 to S08). S08a is built and NOT closed: its work is `TUI16S08a.patch` beside this file (applies to
the parking commit, checked), with its report inside (`autobuild/reports/TUI16S08a.md`, `STATUS: BLOCKED`). The tree holds nothing of it.

**What S08a's agent reports:** the shared `drawnRows`, red first; its tests, those of `blocks/chat`, `figures` and `money`, and the test "nothing of
the chat is left for the next person" (`packages/runtime/test/data/chat-owner.test.tsx`) pass; first load 327.69 kB. It also repaired
`AnswerParts.tsx`: main's guard `tools/bundle/test/blocks-side-effects.test.ts` refused S07's `lazy` at import, so this branch without the
patch is red there.
**Owed for S08a:** a green full `pnpm verify`, the gate, the independent review. Two full runs (3,868 s and 3,922 s) ended red, both on the same two
tests outside this track, in `packages/server/test/procedures/builder-portal-roles.test.ts` ("TUI02-F1"): the first runs over 5 s under load (5,219 and 5,146 ms),
the second then gets a 409, most likely as a result. Alone all 13 pass. Do not change that test or a limit here: main's repair is
needed (order 936: fewer test workers are being tried for exactly such cases of 4 to 5 s), or a run on a quieter machine.

**To go on:**
1. `node autobuild/ab.mjs resume` (this session) or `takeover`; turn the check-in on again: `trig_0157sAhsAnf1Rk7GPwy6fvmJ` (disabled at parking).
2. `pg_ctlcluster 16 main start`; ask the chain session whether the test above is repaired in main; if so, merge main (between two steps).
3. `git apply autobuild/handoff/TUI16/TUI16S08a.patch`; when `ab.mjs next` prints S08a's agent, give it the state above, so that it does not build again: it runs
   the checks and one full verify (about 65 minutes now: give the command 7,200,000 ms), and brings the report up to date. Then gate and review.
   Delete the patch when S08a is closed.
4. S09 to S16 in the plan's order; S08b when TUI01 is in main.

**Order 935 (owner, 25 December): blocks first, for every screen step not built yet (S09 to S11 and what repairs add).** Before a screen or a part of one is
coded: (a) an existing block with its settings on a configured page; (b) else one more setting on the existing block; (c) else a new GENERAL
block, named for what it does, with settings for what differs, offered in the builder; (d) a hand-coded page only for what cannot be a block
today, with one line in the step's report: `NOT FROM BLOCKS: the screen: the reason`. A module's settings are declared in
`@erp/settings-registry` (`docs/HOWTO.md`). Nothing already built is built again. The briefs of S09 to S11 were written before this order: they
extend the existing chat block, and each builder and reviewer must be told points (a) to (d); add them to the briefs before S09 starts.

## Continued by chain A, 29 December 2026 (branch `claude/final-build-tui16-e-a`)

This part wins over the older ones. The pause is over (board order 995). Main 5067f0a71 is merged (b7cdf0287, 4d39b01d1). S08b is in the plan (18 steps), the blocks-first rule is in the briefs of S09 to S14,
the first-load target is 346 kB. The entry of the chat is a shell entry of `packages/server/src/procedures/ai.ts`. S08a: its brief says how its patch is applied. Reports go to the chain session of chain A (`@parent`).
Later the same day: S08a and S08b are closed; main 261b64f3a (with TVSP2) is merged; first load 345.72 kB of 346.
