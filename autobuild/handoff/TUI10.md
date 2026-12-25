# TUI10: hand-over, renewed after each piece (the account may stop at any time)

Branch `claude/final-build-tui10-d` (chain D's copy; chain A's branch is not touched). All work pushed.

## Where it stands (25 December 2026, 03:10 UTC)

- Closed and reviewed: S01 to S07, S06a, S06b, S06c, S06d: **11 of 24**. Half done: nothing, unless `autobuild/state.json` shows S08 issued.
- **Main fccd63fb6 is merged** (`a349ef219`), reviewed with S06d. S06d reviewed: `0069897a6`.
- On S06d's reviewed code with that merge: full verify exit 0 in 2575 s, 111,334 passed, 63 skipped; K2 `--gate` 100 % (23,988).
- K1 `--gate` ran on the merge `a349ef219`, before the review's change of the browser's data layer: exit 0 in 248 s, 0 leaks,
  3835 cases, 130 of 130 tables, 306 of 306 procedures, 69 of 69 jobs. The browser suites have not run since the merge.
- Next three: S08 (My files), S09 (builder menu "New page"), S10 (document preview of the draft). Then S11 to S20 as in `plan.json`.

## To go on

1. A new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. Same session: `node autobuild/ab.mjs start`. Another session: `node autobuild/ab.mjs takeover --lean`, then `start`.
3. Read `autobuild/SPEC.md`, "For the track session only": which agents may run on Fable (one is left, for S17 or S18), and what to do instead.
4. A step issued with changes not committed: the patch, if there is one, is `autobuild/handoff/TUI10-<step>.patch`.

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
- The formula editor (`@erp/ui/formula-editor`, `LazyFormulaEditor`, `useFormulaTools`) is in the tree now, for S16.

## Deploy line and owner's work

- Deploy: nothing yet; S20 writes the line. Closed steps brought no migration of this track. New features stay off until switched on.
- HUMAN_TODO: nothing yet.

## Other tracks

- TUI01 answered the wish of order 134 in order 151: the shell's entry for My files is registered at the closing merge, not in S08.
- Told to the chain: the blocks `list` and `form` show "cannot be shown" when every column is hidden; main's record hooks give
  their last answer beside a refusal; CSV export and page PDF are still saved when another user signed in meanwhile (by reading).
