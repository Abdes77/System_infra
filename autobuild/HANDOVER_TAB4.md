# Hand-over of track TAB4

**Paused on 1 January 2027 by order 1343** (the usage that is left goes to going live). It goes on from Tuesday 5 January (chains A, C, D) or Thursday 7 January 13:00 UTC (chain F). Nothing is wrong with the work.

Procedure: autobuild/steps/TAB4-session.md, above all **list 12 (steps built ahead)**, list 5 (the required review), list 10 (closing). Where the run is: this page first, because state.json knows nothing of steps built ahead.

Session: session_016RdqYhZxuwMNnxJXuVqv7h (chain F), branch claude/final-build-tab4-f. Its check-in is deleted. Another chain goes on with a copy of the branch: its name into `branch` of plan.json, then `node autobuild/ab.mjs takeover`.

## State

| Step | State | Commit |
| --- | --- | --- |
| 14 steps to TAB4S03d | closed by `ab.mjs` | before the merge |
| Merge of TAB3 (3a8c164740, holds main 2efc83bb8f) | done, read independently: approved (autobuild/reports/TAB4-merge-TAB3.review.md) | ace4942e0c, ae4cfa7d59 |
| TAB4M3 | built ahead, reviewed, whole verify exit 0 in 4,958 s, 178,188 tests | cc8b2a6986, 72fd818916, bcf1c8d70f |
| TAB4S04a | built ahead, reviewed (approved), every command of its gate green but `needs`: 53,520 tests of the packages in nine parts (autobuild/reports/TAB4S04a.md) | c1bfbe6e97 |
| TAB4S05e | **written, nothing of it was run.** Not on the branch: see below | based on bcf1c8d70f |
| S04b, S05c, S07b, S07c, S08a, S08b, S09a, S09b | not begun; the briefs are corrected against TAB3's code | |

`ab.mjs status` says 14 of 25 done and paused, with nothing issued. That is right: M3 and S04a are built ahead. What keeps them open is one command of their gates, `tab4-checks.mjs needs TAB2 TAB3`: TAB3's run is archived, so the check answers only when TAB3 is in `main`. It is not changed (order 1197, and the chain session's answer of 31 December).

## Next, in this order

1. New machine: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, then the same with `--target test` and `--target split`.
2. Is TAB3 in `main` (bundle 23)? Then merge `main` once (list 3; the counts anew), have that merge read, run TAB4M3's gate on the merged tree, and close M3 and S04a through `ab.mjs` in their order. Is it not: build ahead as list 12 says.
3. Into TAB4S04b, from the review of S04a: **one missing case** in packages/server-admin/test/experiments/propose/settle.test.ts, "the start is first, the decline comes while it holds the locks" (autobuild/reports/TAB4S04a.review.md says how).
4. TAB4S05e, phase 2: nothing of it is proven. It has to be done **before TAB4S07b**, whose required review reads it. It may go before S04b: it needs nothing of it.
5. TAB4S04b, S05c (whole verify), S07b (required review, list 5), S07c (whole verify), S08a, S08b, S09a (whole verify), S09b, closing.

## TAB4S05e

Everything of it (patch, documents, notes, what phase 2 has to do) is in autobuild/wip/TAB4S05e.tgz.enc, encrypted because the repository is public. **The key and the command are with chain F's session** (session_016RdqYhGuzd8qWTWriut11c), which has the two private points too. It applies to bcf1c8d70f with `git apply`. When the step is built, the file goes away.

## Decided here

- Gates by order 1263 (plan.json, `notes.gates_1263`): whole verify at M3, S05c, S07c, S09a; the other building and test steps run the tests of the packages they touch and of those that use them, in parts.
- The AI rests 30 days on a subject also when staff took a winner back (brief of S04b; its builder writes the line in docs/DECISIONS.md).
- For S04b: `platformApiIn` refuses an eighth function, `handoff_staff_allowed`, beside the seven with a time limit: the type of `Reader.platform` leaves it out too.

## Traps

- Numbers taken: migrations 4330 to 4333 (free: 4334 to 4339). Counts by hand after the merge of TAB3: alert rules 26 (fleet) and 37 (lifecycle); tables a restore keeps 83, and 78 without the feed and the payments; tenant tables of tests 6; staff procedures of tests 23.
- Only one agent runs tests at a time: all checkouts share the test databases. A second builder in a worktree of its own may write meanwhile. What a worktree holds is lost with the machine: commit it.
- While a whole verify runs, no file outside autobuild/ and docs/ changes.
- `pnpm test:e2e` has not been run on this branch; the closing does it. `pnpm test:a11y` no longer fits its time in `main` (order 1258), which TAB4S07c meets.
- There is no pull request yet: no step is closed on a tree that GitHub could land, and the branch never lands before TAB3.
