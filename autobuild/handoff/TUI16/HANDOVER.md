# TUI16: hand-over (chain E, branch `claude/final-build-tui16-e`)

How far the run is: `node autobuild/ab.mjs status`. To go on: `node autobuild/ab.mjs resume` (the same session) or `takeover`
(another one; then `lean on`), and `autobuild/ORCHESTRATOR.md`. The history and the traps up to S05: `autobuild/HANDOVER.md`.

**Closed (built and reviewed):** S01a, S02, S03, S04, S05, S06, and S07 when its review commit is on the branch. Next: S08 to S16.

**This branch holds main 3dc414200.** Main has moved far since. At the next merge, between two steps:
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
an answer begins with `##`: S08 decides. `e2e/ai-chat.spec.ts` and `e2e/crm.spec.ts` passed in
S07's review; no other browser suite and no `pnpm test:a11y` has run since S03; S08 is the first.

**Open, outside this track:** the chart block on a page draws money in minor units (axis and tooltip), unlike its hidden table; the
chart in an answer was repaired in S07's review. It needs a step of its own. No chart in an answer was seen in a browser yet.
