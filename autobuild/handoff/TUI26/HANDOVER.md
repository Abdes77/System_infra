# TUI26: hand-over

Track session session_01Mqro98wq4veWER5seYkyRG, chain session D session_01Mqro99bdfY6PbkSeyZdbo5. Branch `claude/final-build-tui26`,
started from d1fd20dfe (head of TUI08, pull request 232, which lands first). Check-in: trig_01TfPSPxBm5wshDPuT3y1XLq (made by the chain session).

- The run files of TUI08 (`autobuild/plan.json`, `state.json`, `steps/`, `SPEC.md`, `PLAN_REVIEW.md`) were taken off THIS branch only;
  they stay on `claude/final-build-tui08`, which archives them itself. Its reports, specs and hand-over are untouched here.
- **After every merge of main** look whether git took away OUR `autobuild/plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` (it did at 5656e4d24a, because another track archived files of the same names): `git checkout <commit before the merge> -- <the four>`.
- **D13 and D14 of the spec** (30 December): the website column, and TADY's two places after TADY is in main; merge main again right after TADY (pull request 314), before S04b. For the money review of the track: `packages/server/src/advertising/funds/job.ts` and `closing.ts` belong to its reading.
- **At a merge of main** git may take TUI08's archived run for a rename of ours and mix this track's text into it. After the merge:
  `git checkout origin/main -- autobuild/archive/TUI08`, and `git diff --stat origin/main -- autobuild/archive/TUI08` must print nothing.
- Migrations 5990 to 5999. `billing/events.ts` and 5980 to 5989 only where the spec needs it, each change named in the step's report.
- The chain session accepted the plan and the defaults (30 December, 02:15 UTC). Tell it when S04b is closed: its money and access review then reads S01 to S04b.
- PR 292 is in main; TUI08 merges it and lands next. A whole run before S07 that is red only through tests 292 repaired: main or TUI08's head may be merged earlier, once.
