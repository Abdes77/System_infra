# TBLK4: hand-over

Rests since 1 January 2027, 14:40 UTC (board order 1420: chain E's account at its line). Nothing went wrong. It goes on from 5 January (chains A, C, D) or 7 January, 21:00 UTC (this account). Branch `claude/final-build-tblk4`, draft pull request 362 (not in the lane, not ready; its text is a placeholder). The run is paused; no agent, no run on GitHub, no server and no database of this track is going; the check-in is deleted. Main a068347301 is merged (bd307b3b35).

## Where it stands: 6 of 16 steps closed, the seventh built and reviewed

| Step | State |
| --- | --- |
| TBLK4S01, S02, S02b | closed |
| TBLK4S03 | closed: whole run 53128980133 green on 10cd428e09 |
| TBLK4S06 | closed: gate green on all packages that use the runtime. S09 needs a small function in `apps/client/src/page-data.ts` that hands out the cached configuration for `loadStandardPage` (report of S06) |
| TBLK4S06b | closed |
| TBLK4S04 | **built, reviewed (nothing to change), joined with main 5a021f0f7d and a068347301, pushed. Owed: its whole run, then the gate that closes it.** |
| all others | not begun: S07, S07b, S08, S09, S10, S11, S12, S12b, S13, S14 |

Not known about S04: no typecheck, lint, check or test ran on the tree after the merge of a068347301 (the static checks were stopped for the rest). Before that merge, static and 1,172 tests of the packages concerned were green.

## What the next builder does first

1. Read `autobuild/ORCHESTRATOR.md` and the notes of `autobuild/plan.json` (GATES, WHOLE RUNS, GITHUB, MERGING MAIN, FABLE).
2. New container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`. `.tmp/tblk4` is gone with the old one; `tblk4.sh green <step>` finds a run on GitHub again.
3. A check-in of its own (`autobuild/CHAIN.md`, step 1), `node autobuild/ab.mjs resume`, `start`; where another session takes over, `start` says how. A chain other than E also changes the chain session it reports to and the session line of `commit_trailer` in `autobuild/plan.json`.
4. First the whole run of S04: `git fetch origin main:refs/remotes/origin/main`, merge main if it moved (note MERGING MAIN), `tblk4.sh main-shell`, add a line to `autobuild/reports/TBLK4S04.review.md`, `tblk4.sh publish TBLK4S04`, `await` in the background, and only when `tblk4.sh whole TBLK4S04` exits 0 the gate. Before that gate `ab.mjs pause`, after it the change of the next point, `replan`, `resume`. Then do what `next` says. An uncommitted tree with a report of an open step is that step's work: run the gate first.
5. Change owed between S04 and S07: in `autobuild/steps/tblk4.sh`, list ACCESS, add `shown` to `packages/settings-registry/src/{bound,define}.ts` (the rule which settings a tenant may know of moved there from `procedures/settings.ts`).
6. S12b runs on Fable only under 70 percent of the account's Fable usage; above it on Opus (`tblk4-late.mjs read opus`) with a row in `autobuild/FABLE_OWED.md` (orders 1343 and 1420).

## Learned

- `tblk4.sh publish` fetches main into a ref of its own. Before merging: `git fetch origin main:refs/remotes/origin/main`, else git says "Already up to date".
- A brief in `autobuild/steps` may only be changed between two steps: `pause` before the closing gate of a step, then the gate, edit, `replan`, `resume`. An edit while a step is open makes the gate refuse the step and take its report away (it happened once, in S01).
- `node autobuild/coord.mjs orders` took over three minutes here. `git fetch origin claude/coord` and reading `state.json` from it takes seconds.
- A push for a whole run needs a last commit without `[skip ci]`; `publish` makes it only when a file changed. While the lane is busy, push with `[skip ci]` and add a line to the review report before `publish`.

## Agreed with the chain session (already in the briefs of S07b, S12, S12b)

- S07b writes the rule for `blocks.general` in `config-edit-rules.ts`; TBLK3 adds one call of its own for `runOperation` beside it. At the join both stay.
- TBLK2 is in main and joined: one `modules`, its views and our settings. S12 still corrects `docs/ARCHITECTURE.md`, which lists both as missing.
- S12b also answers whether every way a draft or a published configuration is written passes the rule.
- The client's first load is 329.1 kB with S04, 0.92 over main at a068347301; 350 is the limit and 2.0 over main is the track's own.
- A person's own arrangement of a page must never carry an action into `ours` (briefs of S06, S07, S12b).
