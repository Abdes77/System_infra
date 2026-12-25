# TUI19 (part 59, looking after customers as staff): hand-over

**The wake rule (chain D, 25 December, 05:19 UTC), for the session that built this track.** At the first wake after a stop of more than two hours, before any work: (1) `git fetch origin`, `node autobuild/coord.mjs board`, `node autobuild/coord.mjs orders --chain d`. (2) If another chain has claimed the track, or this branch or a copy of it (name ending -b, -e or -f) holds commits that are not ours: change nothing, push nothing, send the chain session two lines and wait. (3) Only if the track is still chain D's and the branch is as it was left: go on from here, first merging main (8bd90d915 or later) between two steps.

Written at 25 December 2026, 05:18 UTC, renewed at every closed step. Branch `claude/final-build-tui19`, started from main 84d043c3. Read this, then `autobuild/SPEC.md`, `autobuild/plan.json`, `autobuild/ORCHESTRATOR.md`.

## Where it stands

- `node autobuild/ab.mjs status` and `autobuild/state.json` are the truth. Done, reviewed and pushed: S01, S02a, S02b, S03, S04, S05a, S05b, S06, S07, S10a, S08, S09, S10b. Main 3ba862cac is merged (d9a6fbba0, after S10b; K1 `--gate` exit 0 after it). S10c is built and through its first gate (4e65a3d54; verify exit 0, 97,523 passed); its review is complete (exit 0, 97,523 passed; report saved as `S10c.review.md.txt` here; repairs in the patch), but the gate was red on browser seconds alone (60 of 52 s after a restart of the machine): a second review shortens the blind 500 ms waits before each scan in `e2e/care-pages.ts`. `unfinished.patch.gz`, when it is in this folder, is what the agent at work has not committed: `gunzip -c … | git apply` on the commit that brought it.
- Steps run one after the other in the order of `plan.json`; the review of each is by an agent that did not see the work.

- The next three things: (1) S10c: opus review (it also reads the merge d9a6fbba0 and takes the restore pictures again), gate. (2) S14b moved right after S10c by `python3 autobuild/handoff/TUI19/s14b-move.py` (plan and brief), then `validate`, commit, `replan`; add to its brief that the staff journey has to stay under its seconds (milestone M4, depends on S10c only; order of chain D, 25 December: nobody sees billing alerts until it is in main); its shapes: `alerts-resolve-contract.md` in this folder (copy of TUI08's 9c53156a4). (3) S11.
- `Deploy:` none so far: no migration, no variable, no server code changed against main. HUMAN_TODO: nothing from this track so far.

- Foreign commits carried: five files of PR 168's head feb2ee83 (autobuild kit), TUI08's 442d25f13 (`page-parts.tsx`), TUI01's 65177944; at the merge main's own versions win, our additions to `page-parts.tsx` stay.
- Owed: the review of whatever is built and has no `.review.md` in `autobuild/reports/`; K1 `--gate`, K2, K6 at S15; the FABLE_OWED row of S13a. Main is at f4948a84c or later: merge it between two steps (order 705: time-sorted cursors; this track has no copies of `utcText`/`afterSql`).
- S14b does not touch `apps/admin/src/routes/plans/page.tsx` and `routes/credits/month.tsx` (TUI08 repaired both).

## How to go on

1. `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs start`; follow `autobuild/ORCHESTRATOR.md`. Start the agents with the type and model printed (general-purpose: the lean types of an old session may carry the old rule 16).
3. A plan or brief is changed only between two steps: edit, `validate`, commit, `takeover`, `watchdog <your check-in id>`, `next` (`replan` refuses once a step is issued; right after a closed milestone nothing is issued and `replan` works). A sonnet step that failed its first gate: set it to opus/high in `plan.json`, then the same.
4. Main is merged again at closing, or between two steps when a step needs it: always with a real merge commit, then `erp_test` new, typecheck, lint, check and the tests of `apps/admin`.

## Rulings not yet built

- S10a: three billing alert kinds, S10b: "Close with a note" (`alerts.resolve`): full text in the two briefs. `alerts.resolve` comes with TUI08 (claude/final-build-tui08). Not in main at S10b: leave the button out, say so in the report and in `FINDINGS.md`, and add it as the LAST step before "ready". Never build against a copy of the contract. Beside the note stands a hint: no name, e-mail address or card number (it cannot be erased). An alert about a second subscription that staff cancelled by hand at Stripe can only be marked as seen: no button that promises more.
- Page of the catalogue of businesses (part 39): TLFC is in main since 24 December, 20:16 UTC. It is step S10c (brief `autobuild/steps/TUI19S10c.md`, QU19.21), after S10b. Its reviewer also reads the merge of main d9a6fbba0.
- S14b (QU19.22): the four payment alerts of TUI08, closing with a note, the closed ones, the count in the menu. `alerts.resolve` only when it is in the tree's contract.
- TUP5's switch page has its own route folder; whoever lands second moves its entry to `views/care/nav.ts`, after "Alerts".
- Browser time: 74 s for the track (orders 132, 139): staff journey about 52, workspace about 22. No spec file needs rows of another. The whole `test:e2e` is not run locally: the proof is our own specs plus GitHub's `e2e`; the row says "not run whole locally", never "met".
- Two tests red by chance, `packages/db/test/isolation-probe.test.ts` and `packages/server/test/isolation/definer-temp-types.test.ts` (`feed.expire`, 55P03): the chain session allows three passes alone in place of a second full verify. The checks script refuses that form and was NOT changed: run the verify again.
- Every action after which a page shows success has a test with the real client and `fetch` faked (order 160). Every promise of a test is awaited (118, 143).

## Closing

- `TUI08`'s `page-parts.tsx` is final at e04546adf. At the merge keep both sides: theirs, and our props `children`, `confirmDisabled`, `destructive`, the maximum height of the dialog, `views/touch.ts`. Drop our own guards only where theirs cover them, with our tests green.
- After a merge of main, before any run: for each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side; `packages/server/test/isolation/world.ts` with `whole.ts` is main's, only our fixtures added; floating promises are repaired, never silenced; `pnpm kpi:k1` only with `--gate`; known red of main: the line `kpi:k1:selftest` of `tools/checks/report.mjs` (order 207), if it is still there.
- S11 moves `apps/client/src/main.tsx` into `app.tsx`; TUI01 was told; whoever merges second carries the other's change over.
- Then steps 6 a to g of `autobuild/CHAIN.md`; pictures of every screen go with the report.

## Owed to others, told to the chain session

- TUI08: double send, lost focus, silent failed refresh in `page-parts.tsx` (repaired there since). TUI01: header controls of the console under 44 px on phones. FABLE_OWED: the row of S13a.
- The staff API drops an unknown member of a change set's operation without a word (the contract strips it before `createChangeSet` compares); our page refuses it itself.
- Nobody yet: while `tenant_restore` is off, no procedure tells how far an open restore is, why it failed or its undo point.

## Not verified, traps

- All browser seconds after S02b are estimates; two scan readings cost 2.1 to 2.7 s, not 1.7. A real restore does not run in the browser (no restore source there).
- `erp_test` grows: drop it, `pnpm db:setup`, `pnpm db:migrate` before each full verify; nothing runs beside a verify (36 to 48 minutes since main 4b92b1610). A verify across midnight UTC can be red in `sealed-path.test.ts`.
- One more test red by its milliseconds alone: `packages/intake/test/plan-size.test.ts` ("50 tables of 500 columns"); repair on `claude/chain-d-repairs-2`.
