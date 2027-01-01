Verify: GitHub

Second review of TUI02S13d, after bundle 23 (main a41261b5da), at 23cb785ca1; documents, records and one check of the plan.
**The documents are true on that main after the corrections below. The step is not proven yet:** the gate has not run, no
run of GitHub on this final state was seen, and the local check is red for a reason of this worktree (below).

## Read this time

- `git show 23cb785ca1`, and this track's own sections of ARCHITECTURE, BUILD_REPORT, HOWTO, THREAT_MODEL, RUNBOOK,
  HUMAN_TODO and KPI_LOG as they stand in the joined tree.
- What the bundle changed under those sentences: `refusals.ts`, `store.ts`, the condition editor, `OpenPageProvider.tsx`, the
  list, `signin.ts`, `/settings/sign-in`, the sign-in page's refusals, the window for `SIGNIN_REQUIRED`, `views.audit`,
  `e2e/access-closed.spec.ts` and `e2e/access-rules.spec.ts`. The new rules on publishing a changed role make more refusals;
  they are still said at the role or in the line beside it, so the sentences of this track hold.
- `main` against the branch: no file outside `docs/` and `autobuild/` differs.

## Found and changed

1. **Low, step report, pictures.** They are newer than it said: TUI02S13c's last gate took them again on the code of
   c4d9233538 (23 of 36 files changed). One text shown there has one more sentence since bundle 23. Said now.
2. **Low, step report, requests to other tracks.** TUI01 part B answered two of the three it called open (the sign-in page
   names the network; `/settings/sign-in` links to `/settings/network`) and the general half of the third.
3. **Low, step report.** "`test:e2e` has no local pass" stood against the whole run told further down; it is "no local pass
   within its 2,400 s". The helper `can-open-builder.ts` was told as present. The notes on `state.json` and on
   `left-for-S16.md` were out of date: both are in the branch now.
4. **Low, `docs/DECISIONS.md`.** An earlier line says the entry of `test:e2e` in `suites.json` stays `fail`; with the bundle it
   is main's pass of 290 tests on other code. A new last line says so, and that the miss stays.
5. **Low, `docs/BUILD_REPORT.md`.** The review of the join with bundle 23 was not named.

ARCHITECTURE, HOWTO, THREAT_MODEL, RUNBOOK, HUMAN_TODO and KPI_LOG needed no change. Nothing says that a customer can open
"Check access" or "Who can see this?". No text calls the whole local run of 310 tests a met target; KU2d is "target missed".

## The checks of the plan against board order 1186

- `--floor`: read, and its shell part tried on four made-up outputs. Only `test:e2e` named: passes. Another suite beside it, a
  suite whose name only begins so, or a crash of the tool: red. It lets `test:e2e` through for any reason, a failed test
  too, so the proof on GitHub carries that part alone. No limit or minimum count changed.
- A green run on GitHub is still asked: `report TUI02S13d` in the review's gate goes to `onGithub`, since both reports say
  `Verify: GitHub`. It wants a whole green run for a pull request of the track's branch on a commit that is the same outside
  `autobuild/`, and nothing uncommitted. So these edits and the gate's own readings have to be committed and pushed first.
  What the review's gate writes after that check into `docs/KPI_LOG.md` and `docs/acceptance/suites.json` is not in that run.

## Left open

- `node tools/verify.mjs --only check`, run here after the edits of the documents: **exit 1**. Red: markers, feature-keys,
  quota-sites, contract, public-api, deploy-build, assistant-actions, module-catalogue. The cause in the log is
  `Cannot find package '@erp/module-registry'`: the `node_modules` of this worktree are older than the joined lockfile.
  Nothing was installed. The checks of documents in it are green (`frozen ok: 54`, `findings ok`, `blocks-first ok`).
  It has to be run again after `pnpm install`. On this main the check also tries to build the apps.
- Not checked here: GitHub's run 53103477868 (not asked), the three builds of 327.82 kB and the 323.93 kB (no log found).
- Seen in a log: 310 passed in 37.9 minutes, in the gate of TUI02S13c, whose limit in the plan is 3,600 s.

## From the first review (818ed3f5c1, before bundle 23)

Corrected then: which code the review on Fable read; two commands that ran before the merge of a2562ec47d; which lines of
"What people get" have a feature key; "computes a right" and the rule for a PDF in ARCHITECTURE; the use and the prop
`noReachAll` of the condition editor in HOWTO; what `access.viewers` and the audit log page ask in THREAT_MODEL. Checked then:
GitHub's run 53086794187 with its logs (85, 128, 97, 12 and 61 passed; 195.1 s for the eight spec files), the logs of K1, K2,
K6, KU2g, `test:pwa` and `test:a11y`, and the counts of KU2a and KU2b, all of c4d9233538. Not proven by a log: the K6 reading
of 180.4 ms, and run 53075833910, which a later line of `docs/DECISIONS.md` replaces.

No behaviour changed in either review, so no test was added. No frozen contract file was changed.
