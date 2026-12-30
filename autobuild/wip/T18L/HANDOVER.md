# Track T18L: hand-over note (30 December 2026, 18:00 UTC)

RESTS from the end of the shared run that started at 19:10 UTC until Tuesday 5 January 2027, 21:00 UTC (the week's limit; the
chain session calls). No new builder, reviewer or step before that. Only that run may end and the gates that need nothing else
may close; which did is in `autobuild/state.json` and the git log ("T18LS..." commits), which win over this note.

## Where it stands

19 of 26 steps closed, T18LS08b the last (774d3b8101). From 21:00 UTC on `helpers/chain.sh` closes T18LS14, T18LS15, T18LS18 and T18LS20
with the proof of the shared run, and pauses the build before the last gate; the git log says how far it came (then point 4 below is next).
The proof lies only in this container (`.tmp/`): in a new one the steps still open need a new shared run.
Finished, reviewed, not on the branch as steps: those not closed yet, T18LS21, T18LS26.
Not begun: T18LS25 (the acceptance).

- `stack-on-343629aef6.patch.gz`: nine commits on 343629aef6: main's repair of two tests, T18LS08b, S14, S15, S18, S20, S21, "S21 links", S26.
- `for-the-pause.patch`: two reviewed commits: the check `personal-tables` counts the ledger; `t18l-checks.mjs beside` runs its
  static checks one after another; `kept-kinds.test.ts` at the turn of a year. Protected inside a step: put them in at a pause.
- `helpers/`: scripts of this session and the text on top of each build report. Their folders (/home/user/pg2, wt-verify,
  wt-int) exist only in the container they were made in; `in.sh` needs a copy of the data folder of PostgreSQL in `pg2/data`.
- Reviews: `autobuild/reports/T18L{stack,order,pause}.review.md`, `T18LmergeMain4.review.md`, `T18LmergeMain5.review.md`.

## What runs have proved (30 December)

- K1 alone on the machine: 0 leaks of 4,928 cases without T18LS14 (316 s) and of 4,953 with it (291 s).
- Shared whole run, green at the fifth start; it proves T18LS08b, T18LS14, T18LS15, T18LS18, T18LS20:
  1. 166,879 passed, 2 red: a test that pins the text of `role-access.ts` (corrected in T18LS08b), and test databases that still
     listed the removed migration 1806 (make erp_test, erp_moved_* and erp_multi_* anew before a run).
  2. stopped: PostgreSQL had no connection left for a minute (100), three tests of main timed out.
  3. 166,880 passed, 1 red: undefined order of two equal balances in `isolation/part-18.test.ts` (corrected in T18LS15).
  4. stopped at 50 minutes, 1 red so far: `packages/market/test/hostile.test.ts` (main's, a limit of 5 ms under load; alone 148 of 148).
     Main had repaired it (58afd2692b); that commit is taken over unchanged (aaa472063c) and lies under the stack.
  5. GREEN: exit 0 in 5,289 s, run db11ab2a, 166,881 passed, 0 failed, on the stack's commit of T18LS20 (dd8890146e).
- `beside` of T18LS21: see the last line of this note.

## Next, in this order

1. `git fetch origin main`, read the board. Do not merge main into the open step.
2. A clean worktree at 343629aef6; `gunzip -c autobuild/wip/T18L/stack-on-343629aef6.patch.gz | git am --3way`; `git checkout --detach` the
   commit "stack: T18LS20"; `pnpm install --offline --frozen-lockfile`; test databases new; nothing else heavy on the machine; then
   `node autobuild/steps/t18l-checks.mjs verify T18LS08b=<c> T18LS14=<c> T18LS15=<c> T18LS18=<c> T18LS20=<c>` and
   `node autobuild/steps/t18l-checks.mjs wait T18LS20 review for=14400` (about 95 minutes).
3. Green: `helpers/review-gate.sh T18LS08b`, then for S14, S15, S18, S20 each `helpers/gate.sh <step>` and `helpers/review-gate.sh <step>`
   (the review report of the step's commit, unchanged, plus the line `Verify: exit 0 in <n> s, run <id>`).
4. BEFORE the review gate of T18LS20: `node autobuild/ab.mjs pause "main and repairs join"`. In the pause: `git am` of `for-the-pause.patch`,
   main merged (independent review; the repaired `ab.mjs` is in main from 9a262aa7a4), `commit_trailer` of the plan set to the running session, `replan`, commit, `resume`, `next`. No `takeover`.
5. T18LS21 (order 1214 lets steps of one track that change the same files share one whole run, on the last commit); T18LS25; T18LS26 (fill `TO FILL (T18LS25)`); close.

Before landing: `platform/4174_retained_kinds.sql` holds main's list of that moment plus `ledgeraccounts` (T15I adds `payments`, T16C
`stockledger`), under a number above the highest in main and above T15I's 4175, which runs after 4174 and writes a list without
`ledgeraccounts` (order 1205): renumber at the pause, main's six kinds plus `payments` plus `ledgeraccounts`. This folder goes away at the close.

## For the closing report

What TUI15 has to build and the texts it needs (report of T18LS20); the case `apps/admin/test/upgrade-choices.test.ts` handed on; the
points for T18A; K6: main's shell is 348 kB against 320 at our start, so `k6 compare` needs its ceiling line with the reason;
`e2e/README.md` lacks finance@acme.test; the connections of point 2 above; `advertising.test.ts` line 261 (main's) can go red at
the turn of a year; rows of `tools/checks/report.mjs` red from main; a leftover local database `erp_s15_scratch`.

`beside` of T18LS21 with its links tests, on this stack and with the script of `for-the-pause.patch` (17:59 UTC): exit 0 in 290 s, typecheck, lint,
`pnpm check` and 3,142 tests passed. With the old script, all four at once, three cases of one second each had met their limit of 5 s.
