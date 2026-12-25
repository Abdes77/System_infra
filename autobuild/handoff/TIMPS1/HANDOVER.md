# TIMPS1 · Hand-over (25 December 2026, 08:26 UTC)

**THE WAKE RULE (chain session, 25 December 2026, 05:19 UTC), for the session that built this track, at its first wake after any stop of more than two hours, before any work:**
(1) `git fetch origin`; `node autobuild/coord.mjs board`; `node autobuild/coord.mjs orders --chain d`. (2) If another chain has claimed the track, or this branch or a copy of it (a name ending -b, -e or -f) holds commits that are not
yours: change nothing, push nothing, send the chain session two lines on what you saw and wait. (3) Only if the track is still chain D's and the branch is as you left it (the last commits: this one and "result of the whole verify"): go on below, first merging main.

Track TIMPS1, the intake core, chain D. Branch `claude/final-build-timps1`; push to no other. Rules: `autobuild/CHAIN.md` "A track session, step by step",
`autobuild/CHAIN_D.md`, differences 2 and 4 to 9 of `autobuild/CHAIN_C.md`. What to build: `autobuild/SPEC.md`, `docs/design/part-40-core.md`,
`autobuild/CORRECTIONS.md` (wins). Notes for the closing report: `CLOSING_NOTES.md` beside this file.

## Where it stands

- 21 of 22 steps built, reviewed, closed and pushed: all but **S12**. The independent review of the whole track (S11) and its own review both say approve. Last whole verify: exit 0 in 3,164 s, 97,621 tests (S11, no code changed since), K1 0 leaks in 4,006
  cases, K2 100 %. That tree holds main up to b069e2035.
- After S11 main 8bd90d915 was merged (TIMPL1, T15K, repairs 4 and 5 of the keeper). Typecheck, lint and check pass on it. **Its whole verify is green: exit 0 in 3,209 s, 113,418 tests (`VERIFY_MERGE.md`).**
- Then main 3709b473e was merged (ccb6f115d). It was red (`MERGE_226.md`); **S11b repaired it, reviewed and closed (79ad11b9d)**: the restore tests are green. Typecheck, lint, check and
  K1 (0 leaks in 4,128 cases) pass; the whole verify was not run on it.
- Then main b0f3c081f was merged. K1 before it: 0 leaks in 4,128 cases. **The whole verify on that merge started 08:27 UTC and writes its own result to `VERIFY_MERGE.md` (it must name this merge's commit; else it did not finish).** The run is paused (`ab.mjs resume`). The account may be cut off from 09:00 UTC on 25 December.
- **Chain F takes this track over on a copy (board 826).** Nothing is half built: the head holds everything. The builder of this branch starts nothing more once the claim stands.
- `node autobuild/ab.mjs status` tells the open step; a check that this file is old: `git log -3 --oneline`.

## What comes next, in this order

1. If `VERIFY_MERGE.md` does not name the last merge: one whole `pnpm verify`. Merge main if it has moved.
2. S12 (Opus or Sonnet, brief `autobuild/steps/TIMPS1S12.md`: documents, KPIs, three small tests), its review.
3. Closing: `ab.mjs finish`; `git mv` only this track's run files to `autobuild/archive/TIMPS1/` (CORRECTIONS.md too, reports under `reports/`; leave other tracks' files); merge main;
   whole `pnpm verify`, `pnpm test:e2e`; deleted-files reading empty; the "ready" message with `Deploy:` and the screens owed.

## Rulings of the chain session not yet built (all are in the briefs)

- "the numbers live in one named place", "can be lowered by configuration without a code change", "a test at each of the two limits" (1,500,000 cells, 250,000 rows): S10c. "docs/ARCHITECTURE.md section 6k is corrected by you
  at your closing ... change that sentence only"; the Deploy line says "the import job's process needs about 1 GB of memory free": S12.
- A plan with a foreign `fixed` currency "must be SHOWN, never silently converted"; an unmatched money column stays a question: tests in S08a.
- Every review runs the step's tests, tries to break them, follows each procedure to all callers and lists what it ran. S11 makes up the trials that earlier reviews did not name.
- No rows in `autobuild/UI_DEFERRED.md`; the closing report lists the screens owed. No screen is built.
- Every `fc.assert` is awaited or returned.

## Not mine, never touched

- `packages/intake`, `packages/intake-files`, `packages/server/src/intake/ai-map*.ts`, `packages/server/src/intake/sources/`. **Q40.101 is half done**: the types copied in `packages/intake-files/src/table.ts` stay;
  the chain session gives that half to another repair ("keep it so"). Report it as half done if main does not hold it.
- After "ready": no merge and no push until the chain session writes "at the head, merge main". No pull request, no merge into main, no deployment.

## Not verified

- See `VERIFY_MERGE.md`: S11b and the merges of main 3709b473e and b0f3c081f under a whole verify.
- `pnpm test:e2e` was not run on this branch. A worker with one core was not measured. No step was tried on a hosted system.

## Traps

- New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. A verify takes about 2,700 to 3,000 s; run nothing beside it.
- Merge main only between two steps (`ab.mjs pause`, then `gate`, merge, `validate`, push, `resume`), never rebase:
  `git -c merge.renames=false -c merge.directoryRenames=false merge --no-commit origin/main`. Keep OURS for plan.json, state.json, SPEC.md, PLAN_REVIEW.md, CORRECTIONS.md and steps/ (also when git merged them without a conflict:
  `git checkout HEAD -- <them>`), main's for `autobuild/archive` and kpi.json, both sides for DECISIONS, FINDINGS, KPI_LOG, `tools/contract-frozen.json`.
  Then for every conflicted file explain each line gone from main's side; `fingerprint` and `whole.ts` in `packages/server/test/isolation` are main's; run the whole verify, not a selection (a selection missed two reds).
- Red by chance or known on main, not ours when they are the only red (run the file alone, note it): inbox/send/window KINB5, ads-wire-tiktok, runtime feed "poller: timing", permissions matrix/scopes, csv-reporting,
  client page-data-settings, e2e builder-many-roles; `report.mjs` on `kpi:k1:selftest`. `sql-isolation.test.ts` over 5 s: never touch, tell the chain session.

## To go on

`node autobuild/ab.mjs takeover`, `node autobuild/ab.mjs next`, start the agent it prints, then `node autobuild/ab.mjs gate --wait 540`. Report to the chain session only.
