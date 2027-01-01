# TIMPSS11 · The whole path, with undo

> **For TIMPS2's closing** (chain session of chain E, 1 January 2027): TIMPS lands without this step, because TIMPS2 is not in `main` this week. It runs once both are there. The names `TIMPSS…`, `timps-gate.mjs` and the reports are in `autobuild/archive/TIMPS/` after TIMPS has landed.
>
> **THE CONDITION.** Undo stays off for everybody until this step has run, green and reviewed, with both tracks in `main`. Today (d209f03bab) undo has no key of its own: `intake.undo.start` and `intake.undo.kept` name `intake.core`, and with it undo would open wherever imports are on. So TIMPS2 gives them a feature key of their own before it lands (proposal: `intake.undo`, off; the description of `intake.core` in `packages/config/src/features.ts` loses the word "undo"). The test "undo has a key of its own" of TIMPS is red otherwise. The key goes on only after this step.

## Outcome

The import of S10b is undone and the workspace is as before it, nothing in it noticed, and what load and undo do to each other was attacked.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.143, KIMP6, KIMP17; the design C19, 5.6, 6 cases 12 and 18, 9; reports/TIMPSS10b.md, TIMPSS12a.md; TIMPS2's section in docs/ARCHITECTURE.md and its archived reports
- packages/server/test/intake/load-path.test.ts, path-support.ts, loaded-run.ts; packages/server/src/intake/undo.ts, settle.ts, store.ts, mark.ts

## Owns

- packages/server/test/intake/load-undo-path.test.ts (new)
- Repairs at the seam in this track's files, and for a fault in TIMPS2's files the smallest repair with its test: each on a line `Outside Owns:`, first ask `… owner <file>`

## Do not change

- TIMPS2's tests; load-path.test.ts and path-support.ts.

## Interfaces

- The path of S10b, then undo through the API and the real jobs. The fingerprint of the workspace's records equals the one before the import; links and ledger say `undone`; the run's view says by which run. A new import after it creates the records anew, once.
- Then with things in the way: one imported record edited by hand, one that a record outside the run points at, one update of a record that was there before. Kept with their reasons, or restored.
- The real ledger of a load, not TIMPS2's made-up one: compare `loaded-run.ts` with a real run, column by column, and report the differences.
- **Load and undo at once**: an undo while an older run of the project is not settled; a load after an undo that was cut off; a restore inside an undo, then a preview; two people.
- **A load by a role that may create but not read**, then undo: which records stay, with which reason, and nothing without one. A row refused as `id_taken` has no link: undo never touches the record that has the id.
- **An old preview and an undo** (owed by both tracks; skip it only if TIMPS2's tests in the tree have it with the real `load.start`): `intake.load.start` with the preview from before the undo is refused while the undo runs (`run_active`) and after it stopped half-way (`preview_outdated`); TIMPS2 clears `preview_run_id` when an undo starts.
- **The mark**: with undo's ids in the tree, can a person's own change become quiet? **The notices**: one a run, whichever kind.
- **A preview after an undo**: an undone row is new again, never `unchanged`; the `rows_gone` rule still holds with a run of kind `undo` between.
- Join by hand what git joined by itself: `RUN_JOBS`, `intake/jobs.ts`, the notice kinds (once each), the isolation lists.

## Done when

- The gate's `undo` and `owns TIMPSS11` pass; `cases` with all eleven pairs of S12a passes
- `pnpm test packages/server/test/intake packages/server/test/isolation/intake.test.ts` passes on the merged tree: KIMP6 (as before), KIMP17 (0 runs, 0 deliveries), KIMP7 (at most 3)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass on the merged tree, after the prune; typecheck, lint and check pass
- The report has `Ledger compared:`, `KIMP6:`, `Attacks:` (each point above, what was tried), `K1:`, `K2:`, `Tenants:`
- Report first, then `node autobuild/archive/TIMPS/steps/timps-gate.mjs run TIMPSS11 KIMP4 --detach`, and end: once more exactly once, with undo in the tree. The gate then asks `… measured TIMPSS11 KIMP4`
- The reviewer did not see S12a or this step: it tries the attack points anew before it reads the report; if it changed the load, it starts the KIMP4 run again, detached, as its last act. It never runs the full verify

## Out of scope

- The undo screen; new rules for undo; KIMP5 again. The full verify: S13's run covers this step.
