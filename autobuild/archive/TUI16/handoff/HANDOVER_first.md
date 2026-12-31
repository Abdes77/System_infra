# TUI16: hand-over at the pause of 24 December 2026, 08:25 UTC

Chain A pauses until Tuesday 29 December 16:00 UTC (board order 257). The board says who holds the track. To go on:
read `autobuild/CHAIN.md` ("A track session, step by step"), then `node autobuild/ab.mjs resume` (the same session) or
`takeover` (another one), and follow `autobuild/ORCHESTRATOR.md`.

**Done and reviewed:** TUI16S01a, S02, S03 (3 of 16). The plan is reviewed (`autobuild/PLAN_REVIEW.md`).

**In progress: TUI16S04, attempt 1, build phase. NOT finished, NOT reviewed, no report, no gate.** The builder was stopped
in its second full verify, only because of the pause. All its work is `autobuild/wip/TUI16S04.patch`, taken from the tree
at its stop; it applies on this commit. Before the builder of S04 is started, `git apply autobuild/wip/TUI16S04.patch`, and
it finds the work in the tree; without the patch it builds the step anew. Delete `autobuild/wip/` when S04 has passed.

- Its first full verify: 2 failed, 83,904 passed, 2,394 s. (1) `packages/blocks/test/standard.test.ts`, chat, "reaches data
  only through the hooks": the chat now imports `@erp/db/id` for `newId`. The builder then added that module to the
  test's list of allowed imports. The brief does not name that file: the reviewer must judge whether this widens a check
  or follows the import rules of the repository. (2) `packages/server/test/scim/harden.test.ts`, "T12E harden 10", 401 in
  place of 429: not touched by the step; the builder said both pass alone, which nobody else has checked.
- The second full verify was stopped after 919 s. There is no green verify of this step.

**Traps**

- S04's brief (line 79) puts `role="log"` on the list of messages. On the `<ol>` itself axe reports `listitem` (serious);
  it belongs on an element around the list. A brief cannot be changed while its step is open (`replan` refuses, and
  `autobuild/steps` is protected), so S04's reviewer or S08, which runs the accessibility suite, has to look at it.
- S02's and S03's reviews changed nothing; S03's took two minutes. Board order 231 asks for more of a review that ran
  little. S13 is the independent review of the whole.
- The first load was 332.28 kB of the track's 334 after S03. Main has new chunk groups since (order 260: about 311 kB):
  measure again after the merge.
- After S12's gate the review model of S13 is chosen as S12's report says (Fable only under 65 % of the week's usage).
- A full `pnpm verify` takes 40 to 44 minutes here. `pnpm kpi:k1` without `--gate` exits 0 when it is red: read its last line.

**Main:** this branch holds main 3dc414200. Main was cc4631227 at the pause: merge it between two steps, never inside one.
When T13B (pull request 185) is in main, take main's version of the files both changed, and look at `fingerprint` in
`packages/server/test/isolation/world.ts`: git joins two versions into one that does not wait (commit 4dc8235d3).

**Check-in:** scheduled task trig_01DZNHwFvDJNYBeUj8bKxkwm of the first session, switched off at the pause.

## Continued by chain E, 24 December 2026 (branch `claude/final-build-tui16-e`)

Board order 440 gives the track to chain E. Two points decided for the review of TUI16S04 (rule: never weaken a check):

1. `@erp/db/id` in the allowed imports of `packages/blocks/test/standard.test.ts`. Default: the list is not widened, unless the
   repository's import rules already allow a block that import elsewhere; the review names the file. To check: the entry of
   `packages/blocks` in `.dependency-cruiser.cjs` (`T('db', { subs: idOnly })`), whether it was there before this step, and that
   `@erp/db` itself stays refused. If it does not hold, the chat gets its id through what `@erp/blocks` already offers, or the
   step says what is missing and stops.
2. `role="log"` stands on an element around the list, not on the `<ol>` (axe: `listitem`, serious). The review of S04, or S08, sets
   it right; an accessibility finding is repaired, never silenced.

`packages/server/test/scim/harden.test.ts` ("T12E harden 10", 401 in place of 429) is not the step's: run once more, report, not changed.

**To settle at the merge of `main` that holds pull request 216 (board order 477):** two users of one browser. The chat keeps the open
conversation in the block's own state (`useConversation`), outside the query clients. Check that it is emptied when `me` names
another person (`onOtherUser` of `@erp/runtime`; a block may not import the runtime, so through the runner or the shell's own part), with
a test. In S05's step: the list of conversations, the same question.

**For the review of TUI16S05 (board order 644):** a list that pages must start over from its first page when the server refuses its cursor
(`invalid_cursor`; for the chat's list `packages/server/src/procedures/ai.ts`, `listConversations`), never show an error for it. "Load
more" of `useConversations.ts` is judged on this, with a test; every other failed "Load more" keeps what is shown, as the brief says.
