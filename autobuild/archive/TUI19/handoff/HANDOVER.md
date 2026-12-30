# TUI19 (part 59, looking after customers as staff): hand-over

**Chain A builds this track since 29 December 2026, 12:15 UTC (board 995, 996), on the copy `claude/final-build-tui19-e-a`: the only branch pushed to.** The branches of chains D and E stay as they are. The rules for this start: `autobuild/handoff/START_29DEC.md` on `claude/final-build`. The pull request goes into the lane with `--chain a`.

Main 5067f0a71 is merged (29 December): conflicts in login.tsx, DECISIONS, e2e/db.ts and the two locales, both sides kept; typecheck, lint, check and the component tests of admin, client, i18n and blocks-staff pass on it.

Written at 25 December 2026, 15:05 UTC, renewed at every closed step. Read this, then `autobuild/SPEC.md`, `autobuild/plan.json`, `autobuild/ORCHESTRATOR.md`.

## Where it stands

- **30 December 2026, 15:30 UTC: the run is closed and archived here.** 24 of 25 steps done and reviewed; S15b is blocked by `test:pwa` alone (main's, the keeper's). The track waits for the chain's next bundle, which has the whole run on GitHub.

- `node autobuild/ab.mjs status` and `autobuild/state.json` are the truth. Done, reviewed and pushed: S01 to S10c, S14b and S11 (16 of 22). Nothing is half done: S12 was issued but no agent was started and no attempt is spent. Main 9d38f8b31 is merged (before S14b; conflicts only in FINDINGS, DECISIONS and kpi.json; typecheck, lint, check and four full verifies exit 0 on it). K1 `--gate` was last run on main 8bd90d915 (0 leaks); on 9d38f8b31 it is owed at S15.
- Steps run one after the other in the order of `plan.json`; the review of each is by an agent that did not see the work.

- **30 December, 13:20 UTC.** Main 2f26226093 (bundle 15 with TUP5) is merged; TUP5's entry stands in `views/care/nav.ts`. S15b measured everything on main c504fa1d67 (report): all holds but `test:pwa` (60 s limit, 82.9 s; main's, on the keeper's list) and one view with an import of the staff API. S15c repairs the view and two menu tests; then S16; then S15b is closed as far as it can be (`block` with its reason if `test:pwa` is still red); archive; pull request without a run of our own: the track joins the chain's bundle 16, which has the whole run (chain session, 12:34 UTC). Whole `test:e2e`: 264 passed, 2,334.5 of 2,400 s, on 47fd2d1354.
- A merge of main now can take `autobuild/plan.json`, `SPEC.md`, `PLAN_REVIEW.md`, `state.json` away or write them into another track's archive (another track's closing, git's rename detection): after each merge compare these four and `autobuild/archive/` with `git diff --no-renames`, put ours back, main's archives back, then `takeover`.
- Near their limits: `test:a11y` (566 s), `test:e2e` (2,400 s), `test:pwa` (60 s): on the keeper's list. The client's first load is 340.56 of 350 kB.
- 30 December, 01:45 UTC: main 18e051dd6 merged; whole `test:e2e` green (237) on the merge before it; the first full verify of S15 red in one case that is main's (TUI19-15-1). S15 runs its other checks first, then the coordinator runs the second full verify and adds the line. A green GitHub run on our own draft pull request may take its place (order 1031) when no pull request of the lane waits for a machine.
- S14 closed (20 of 22). Main ddccbcf63 is merged (29 December, 23:10 UTC): typecheck, lint, check, the component tests of admin, workspace, client, i18n, blocks-staff and our two browser files pass on it. Next: the whole `test:e2e` tried once under its limit, then one full verify started after midnight UTC as S15's (`tui19-checks.mjs start TUI19S15`), then the builder of S15, then S16. S15's verify is meant to be the closing one too: after it only documents change.
- S13b closed on 29 December 2026, 22:05 UTC. The coordinator waits for full verifies, never an agent (START_29DEC.md, last section); a full verify takes about 100 minutes here. For the pull request: no check refuses code written into `apps/workspace/src/main.tsx` itself or a second script in its `index.html`.
- S13a closed on 29 December 2026; its sign-in review ran on Fable at high (account at 6 %), so NO row in `FABLE_OWED.md` is owed for it; what stands elsewhere here about an owed row is past.  their briefs were corrected for main 5067f0a71. S15's floor check (`run.mjs --floor`) is red on main's own `test:e2e` entry (a run stopped at 2,400 s): never narrowed, see its brief.
- The base commit the script notes for a step lies before a merge made between two steps: give the reviewer the commit right before the step.
- From S11 for later steps: the start of the client app is in `apps/client/src/app.tsx` (`mountClientApp`), `main.tsx` only calls it. The step that builds the staff workspace app (S13a, S14) reads its sign-in page in a real browser, desktop and phone, English and `ar-XB`: the new sign-in sentence is proven in component tests only. S16 corrects the boot order of `device.ts` in `docs/ARCHITECTURE.md` (`startDevice` is awaited in `app.tsx`). The e2e command of S11 took 15 of its 20 minutes.
- Waits for TUI08 (not in main): "Close with a note" (`alerts.resolve`), `resolvable`, `closedBy` (shapes: `alerts-resolve-contract.md` here; finding TUI19-10b-1). Add it as the last step before "ready" if TUI08 is in main by then; else say in the report that it is missing. Compare the words per reason on `/alerts` with TUI08's runbook at that merge.
- No Fable agent while the account's Fable usage is over 70 percent (board 871, 872): a review of isolation, sign-in, permissions or money (S13a) runs on Opus at high by an agent that did not see the work, with its line in `autobuild/FABLE_OWED.md`.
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
- Browser time: 74 s for the track (orders 132, 139): staff journey limit 52 (35 to 38 measured after S14b), workspace about 22. Next saving, not taken: axe opens an empty page per reading, about 7 s in all, in the shared `e2e/a11y/scan.ts`. No spec file needs rows of another. The whole `test:e2e` is not run locally: the proof is our own specs plus GitHub's `e2e`; the row says "not run whole locally", never "met".
- Two tests red by chance, `packages/db/test/isolation-probe.test.ts` and `packages/server/test/isolation/definer-temp-types.test.ts` (`feed.expire`, 55P03): the chain session allows three passes alone in place of a second full verify. The checks script refuses that form and was NOT changed: run the verify again.
- Every action after which a page shows success has a test with the real client and `fetch` faked (order 160). Every promise of a test is awaited (118, 143).

## Closing

- `TUI08`'s `page-parts.tsx` is final at e04546adf. At the merge keep both sides: theirs, and our props `children`, `confirmDisabled`, `destructive`, the maximum height of the dialog, `views/touch.ts`. Drop our own guards only where theirs cover them, with our tests green.
- After a merge of main, before any run: for each file that was in conflict read `git diff origin/main HEAD -- <file>` for lines removed from main's side; `packages/server/test/isolation/world.ts` with `whole.ts` is main's, only our fixtures added; floating promises are repaired, never silenced; `pnpm kpi:k1` only with `--gate`; known red of main: the line `kpi:k1:selftest` of `tools/checks/report.mjs` (order 207), if it is still there.
- S11 moved `apps/client/src/main.tsx` into `app.tsx`; TUI01 was told; whoever merges second carries the other's change over.
- Then steps 6 a to g of `autobuild/CHAIN.md`; pictures of every screen go with the report.

## Owed to others, told to the chain session

- TUI08: double send, lost focus, silent failed refresh in `page-parts.tsx` (repaired there since). TUI01: header controls of the console under 44 px on phones. FABLE_OWED: the row of S13a.
- The staff API drops an unknown member of a change set's operation without a word (the contract strips it before `createChangeSet` compares); our page refuses it itself.
- Nobody yet: while `tenant_restore` is off, no procedure tells how far an open restore is, why it failed or its undo point.

## Not verified, traps

- All browser seconds after S02b are estimates; two scan readings cost 2.1 to 2.7 s, not 1.7. A real restore does not run in the browser (no restore source there).
- `erp_test` grows: drop it, `pnpm db:setup`, `pnpm db:migrate` before each full verify; nothing runs beside a verify (36 to 48 minutes since main 4b92b1610). A verify across midnight UTC can be red in `sealed-path.test.ts`.
- One more test red by its milliseconds alone: `packages/intake/test/plan-size.test.ts` ("50 tables of 500 columns"); repair on `claude/chain-d-repairs-2`.
