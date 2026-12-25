# TIMPS1 · Hand-over (25 December 2026, 03:16 UTC)

Track TIMPS1, the intake core, chain D. Branch `claude/final-build-timps1`; push to no other. Rules: `autobuild/CHAIN.md` "A track session, step by step",
`autobuild/CHAIN_D.md`, differences 2 and 4 to 9 of `autobuild/CHAIN_C.md`. What to build: `autobuild/SPEC.md`, `docs/design/part-40-core.md`,
`autobuild/CORRECTIONS.md` (wins). Notes for the closing report: `CLOSING_NOTES.md` beside this file.

## Where it stands

- 19 of 21 steps built, reviewed, closed and pushed: S01 to S05, S06a to S06e, S07, S08a, S08, S08b, S09a, S09b, S10a, S10b, S10c.
- Merged on 24 December: main up to b069e2035 (PR 184, 197, 210, 213 in it). Typecheck, lint, check and 4,234 tests of the intake, the contract and the config pass.
- Whole verify exit 0 in 3,480 s (97,577 tests) on S10c, which covers that merge. **S11 is issued** (an agent that saw nothing builds it; attack trials, FABLE_OWED rows, K1, K2). The run is not paused.
- S11's work under way, UNFINISHED AND NOT REVIEWED, is in `wip.patch` beside this file (`git apply` it in a new container; `ab.mjs next` then gives the step again).
- The account is cut off about 05:45 UTC on 25 December until 29 December 21:00 UTC. Main is f4948a84c or later: merge it at the closing (a list by a time pages with microseconds now).
- `node autobuild/ab.mjs status` tells the open step; a check that this file is old: `git log -3 --oneline`.

## What comes next, in this order

1. S11 (independent review by an agent that saw nothing), S12 (acceptance, documents).
2. Closing: `ab.mjs finish`; `git mv` only this track's run files to `autobuild/archive/TIMPS1/` (CORRECTIONS.md too, reports under `reports/`; leave other tracks' files); merge main;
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

- The last whole `pnpm verify` that passed is that of S08b's review (3,043 s, 95,219 tests), before the merge of b069e2035.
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
