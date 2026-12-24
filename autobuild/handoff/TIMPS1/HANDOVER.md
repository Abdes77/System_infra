# TIMPS1 · Hand-over (24 December 2026, 12:20 UTC)

Track TIMPS1, the intake core, chain D. Branch `claude/final-build-timps1`; push to no other. Rules: `autobuild/CHAIN.md` "A track session, step by step",
`autobuild/CHAIN_D.md`, differences 2 and 4 to 9 of `autobuild/CHAIN_C.md`. What to build: `autobuild/SPEC.md`, `docs/design/part-40-core.md`,
`autobuild/CORRECTIONS.md` (wins). Notes for the closing report: `CLOSING_NOTES.md` beside this file.

## Where it stands

- 15 of 20 steps built, reviewed, closed and pushed: S01 to S05, S06a to S06e, S07, S09a, S09b, S10a, S10b.
- **S08a** (rules propose a plan, in a job) is built, passed its gate and is pushed (ae85f17d8); its review runs since 12:20 UTC. Unreviewed until `autobuild/reports/TIMPS1S08a.review.md` is in git.
- Merged: main cc4631227 (holds TIMPK and TIMPR) and TIMPA's head cd799445b. **So this branch goes into main after TIMPA.**
- `node autobuild/ab.mjs status` tells the open step; a check that this file is old: `git log -3 --oneline`.

## What comes next, in this order

1. S08a: review, gate. Main (42dad6d6b or later) is merged at that pause. Then send the chain session the exact form of `plan.propose`'s answer (for TIMPA and TIMPCW).
2. S08 (the model settles what is open; TIMPA's `proposeWithModel` is in the tree). Then send the form of `checks` and `checked`.
3. S10c (whole path, no leaked value, the two limits of a file as variables), S11 (independent review by an agent that saw nothing), S12 (acceptance, documents).
4. Closing: `ab.mjs finish`; `git mv` only this track's run files to `autobuild/archive/TIMPS1/` (CORRECTIONS.md too, reports under `reports/`; leave other tracks' files); merge main;
   whole `pnpm verify`, `pnpm test:e2e`; deleted-files reading empty; the "ready" message with `Deploy:` and the screens owed.

## Rulings of the chain session not yet built (all are in the briefs)

- "the numbers live in one named place", "can be lowered by configuration without a code change", "a test at each of the two limits" (1,500,000 cells, 250,000 rows): S10c. "docs/ARCHITECTURE.md section 6k is corrected by you
  at your closing ... change that sentence only"; the Deploy line says "the import job's process needs about 1 GB of memory free": S12.
- A plan with a foreign `fixed` currency "must be SHOWN, never silently converted"; an unmatched money column stays a question: tests in S08a.
- Every review runs the step's tests, tries to break them, follows each procedure to all callers and lists what it ran. S11 makes up the trials that earlier reviews did not name.
- S08, from TIMPA: an empty `stillToAsk` that comes with `dropped` of code `not_asked` means nobody could be asked: keep the stored list, never store it as done. (Goes into S08's brief at the pause after S08a's review.)
- No rows in `autobuild/UI_DEFERRED.md`; the closing report lists the screens owed. No screen is built.
- Every `fc.assert` is awaited or returned.

## Not mine, never touched

- `packages/intake`, `packages/intake-files`, `packages/server/src/intake/ai-map*.ts`, `packages/server/src/intake/sources/`. **Q40.101 is half done**: the types copied in `packages/intake-files/src/table.ts` stay;
  the chain session gives that half to another repair ("keep it so"). Report it as half done if main does not hold it.
- After "ready": no merge and no push until the chain session writes "at the head, merge main". No pull request, no merge into main, no deployment.

## Not verified

- The whole `pnpm verify` passed on S08a (2,949 s), so also on the merges of 24 December.
- `pnpm test:e2e` was not run on this branch. A worker with one core was not measured. No step was tried on a hosted system.

## Traps

- New container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. A verify takes about 2,100 to 2,600 s; run nothing beside it.
- Merge main only between two steps (`ab.mjs pause`, then `gate`, merge, `validate`, push, `resume`), never rebase:
  `git -c merge.renames=false -c merge.directoryRenames=false merge --no-commit origin/main`. Keep OURS for plan.json, state.json, SPEC.md, PLAN_REVIEW.md, CORRECTIONS.md and steps/ (also when git merged them without a conflict:
  `git checkout HEAD -- <them>`), main's for `autobuild/archive` and kpi.json, both sides for DECISIONS, FINDINGS, KPI_LOG, `tools/contract-frozen.json`.
  Then for every conflicted file explain each line gone from main's side; `fingerprint` and `whole.ts` in `packages/server/test/isolation` are main's; run the whole verify, not a selection (a selection missed two reds).
- Red by chance or known on main, not ours when they are the only red (run the file alone, note it): inbox/send/window KINB5, ads-wire-tiktok, runtime feed "poller: timing", permissions matrix/scopes, csv-reporting,
  client page-data-settings, e2e builder-many-roles; `report.mjs` on `kpi:k1:selftest`. `sql-isolation.test.ts` over 5 s: never touch, tell the chain session.

## To go on

`node autobuild/ab.mjs takeover`, `node autobuild/ab.mjs next`, start the agent it prints, then `node autobuild/ab.mjs gate --wait 540`. Report to the chain session only.
