# TBLK4: hand-over

Parked on 1 January 2027, 02:52 UTC, by the chain session (board order 1343). Nothing went wrong. Branch `claude/final-build-tblk4`, draft pull request 362 (not in the lane, not ready; its text is a placeholder). The run is paused (`ab.mjs pause`); no agent, no whole run and no server of this track is going; the check-in is switched off.

## Where it stands: 3 of 16 steps closed

| Step | State |
| --- | --- |
| TBLK4S01 | closed: reviewed; whole run 53048832329 green on 50d587ba4a (its failed job ran a second time after midnight because of order 1297, see the review report) |
| TBLK4S02 | closed: reviewed (two faults repaired), its gate green on all packages that use it |
| TBLK4S02b | closed: reviewed (no fault, two tests added), its gate green |
| TBLK4S03 | **built and pushed as 42fb2afe42, not reviewed, not closed.** Due: the review (opus, high), then its whole run, then the closing gate |
| all others | not begun |

Nothing is half written: the tree of 42fb2afe42 holds all of S03. TUI08's page still stands beside the block; S09 takes it away.

## S03: what is not known

- All tests of `apps/client` with `apps/workspace`, and of `packages/runtime` with `packages/config`, gave no result: the builder stopped both on time. They are neither green nor red. What did pass is in `autobuild/reports/TBLK4S03.md`.
- Nobody has seen the block in a browser; phone width and touch height rest on class names.
- Adding, renaming and removing a row of `params` in the builder has no test.
- For the reviewer: changes outside the brief's "Owns", among them the optional member `useAddressOpener` of the block runtime, filled in `AppRuntime.tsx`. `RuntimeDataProvider.tsx` is one of the places Fable reads in S12b.

## What the next builder does first

1. Read `autobuild/ORCHESTRATOR.md` and the notes of `autobuild/plan.json` (GATES, WHOLE RUNS, GITHUB, MERGING MAIN, FABLE).
2. New container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`. `.tmp/tblk4` is gone with the old one; `tblk4.sh green TBLK4S01` finds its run on GitHub again.
3. A check-in of its own (`autobuild/CHAIN.md`, step 1), `node autobuild/ab.mjs resume`, `start`; where another session takes over, `start` says how. A chain other than E also changes the chain session it reports to and the session line of `commit_trailer` in `autobuild/plan.json`.
4. `next` gives the review of S03. After it `bash autobuild/steps/tblk4.sh publish TBLK4S03`. It will answer 6, because main has moved by then: merge main as the note MERGING MAIN says, `tblk4.sh main-shell`, publish again, `await` in the background, and only when `tblk4.sh whole TBLK4S03` exits 0 the gate.
5. Then S06, S06b, S04, S07, S07b, S08, S09, S10, S11, S12, S12b (Fable), S13, S14.

## Learned

- `tblk4.sh publish` fetches main into a ref of its own. Before merging: `git fetch origin main:refs/remotes/origin/main`, else git says "Already up to date".
- A brief in `autobuild/steps` may only be changed between two steps: `pause` before the closing gate of a step, then the gate, edit, `replan`, `resume`. An edit while a step is open makes the gate refuse the step and take its report away (it happened once, in S01).
- `node autobuild/coord.mjs orders` took over three minutes here. `git fetch origin claude/coord` and reading `state.json` from it takes seconds.

## Agreed with the chain session (already in the briefs of S07b, S12, S12b)

- S07b writes the rule for `blocks.general` in `config-edit-rules.ts`; TBLK3 adds one call of its own for `runOperation` beside it. At the join both stay.
- TBLK2 (pull request 347) fills `modules` in the runtime: join it once it is in main, never from its branch.
- S12b also answers whether every way a draft or a published configuration is written passes the rule.
- The client's first load was 343.5 kB with S03, 1.24 over main at 76bcacd23a; 350 is the limit and 2.0 over main is the track's own.
