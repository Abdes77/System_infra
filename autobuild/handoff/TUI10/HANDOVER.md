# TUI10: hand-over, renewed after each piece (the account may stop at any time)

**Chain E builds this track since 25 December 2026** (board orders 808 and 817), on the copy `claude/final-build-tui10-d-e`,
started from chain D's `3a8f66d3aa`. Chain D's branch `claude/final-build-tui10-d` is not touched; its session does nothing at
its wake. Who continues after chain E: check the claim on the board, copy the branch, change `branch` in `plan.json`, then
`node autobuild/ab.mjs takeover --lean`.

## Where it stands (25 December 2026, 06:55 UTC)

- Closed and reviewed: S01 to S08, S06a to S06d: **12 of 24**.
- **Main 9d38f8b310 is merged** (`b10d0b3e7`): typecheck, lint, check, `frozen --reviewed`, `e2e-gate --reviewed` exit 0; the
  542 tests around the 16 conflicts pass; K1 `--gate` alone: 0 leaks, 3957 cases, 133 of 133 tables, 316 of 316 procedures,
  69 of 69 jobs. No full verify of the merge by itself: the one of S09 runs on it.
- Order 705 is done (`utcText` is exported by `@erp/records`, `listOutputs` uses it). K7-F5 was already repaired here
  (`packages/runtime/src/data/print.ts`, `stillMine` before the call and before the link is opened).
- S08's two low findings stand in S18's brief; S09's reviewer reads both merges of main.

## S09, half done (09:25 UTC)

Built, not reviewed. `TUI10S09.patch` here is the whole work (code, tests, report, pictures) on the commit before this one.
The full verify was green (3382 s) with `TUI10S09-pdf-later.patch` on top; the gate took that part out again, because the step
may not change `packages/runtime`. Open is only the `shell` check, limit 326.27 kB. Measured with `pnpm bundle:report`: main
9d38f8b310 alone 323.38; this branch with S09 328.42; with the second patch 327.02 (3.64 over main). The limit is the 321.27 of the
track's start plus 5; main has grown by 2.11 since. The chain session was asked how to go on; no limit was changed.

## Next

`node autobuild/ab.mjs start`, then the loop of `autobuild/ORCHESTRATOR.md`: S09, S10, S11 and so on as in `plan.json`.

## Owed

- The browser suites (not run since the merge of main); one review on the stronger model for the files of a
  `Rights changed:` line in S17 or S18, with S06d's files.
- The clone must not be shallow (`git fetch --unshallow`), or `frozen --reviewed` is red.

## To go on

1. A new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. Same session: `node autobuild/ab.mjs start`. Another session: `node autobuild/ab.mjs takeover --lean`, then `start`.
3. Read `autobuild/SPEC.md`, "For the track session only": which agents may run on Fable (one is left, for S17 or S18), and what to do instead.
4. A step issued with changes not committed: the patch, if there is one, is `<step>.patch` in this folder.

## Traps

- **Never edit `autobuild/SPEC.md`, `plan.json` or a brief while a step is issued.** The gate restores the file and counts a
  failed attempt. A passing gate issues the next step at once. To change the plan: `pause` before the review gate, gate, edit, `replan`, `resume`.
- Full verify takes 32 to 43 minutes; nothing runs beside it. Reds so far were in files the steps do not touch, and green alone:
  `db/test/registry/sealed-path.test.ts` (run crossed midnight UTC), `tools/db/prune-test-tenants.test.ts`,
  `db/test/migrate/invalid-index.test.ts`, `api-contract-admin/test/contract.test.ts` (time limits).
- Before a full verify or K1: one small test run (it applies new migrations to the test databases), then
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` and `vacuum analyze` (local databases only).
- `RuntimeDataProvider.tsx` is chain C's: at a merge main's side stands whole and only our `building`, `outputs` (with
  `mine: cache.mine`) and `emails` are added. Client state is keyed by user or dropped (order 387).
- TUI09 changes the blocks list and detail (`30724ad68`, `27d2a5050`, `b24745b06`): whoever lands second passes `canEdit` and
  `leads` on to `Actions`, joins `readAfterRefusal` of its timeline.ts with our `data/refusal.ts`, and runs both tracks' tests.
- **The first load has 0.37 kB of room left** (325.9 of 326.27 kB after S08): any later step with the `shell` gate can fail on it; take room
  from this track's own part, never raise the limit.
- A step's report needs its marked lines (`Seen:` and so on) at column one, or the gate refuses it and removes the report.
- Known chance red: `packages/intake/test/plan-size.test.ts` "50 tables of 500 columns", when red by its milliseconds alone.
- The formula editor (`@erp/ui/formula-editor`, `LazyFormulaEditor`, `useFormulaTools`) is in the tree now, for S16.

## Deploy line and owner's work

- Deploy: nothing yet; S20 writes the line. Closed steps brought no migration of this track. New features stay off until switched on.
- HUMAN_TODO: nothing yet.

## Other tracks

- TUI01 answered the wish of order 134 in order 151: the shell's entry for My files is registered at the closing merge, not in S08.
- Told to the chain: the blocks `list` and `form` show "cannot be shown" when every column is hidden; main's record hooks give
  their last answer beside a refusal; CSV export and page PDF are still saved when another user signed in meanwhile (by reading).
