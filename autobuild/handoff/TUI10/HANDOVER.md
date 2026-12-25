# TUI10: hand-over, renewed after each piece (the account may stop at any time)

Branch `claude/final-build-tui10-d` (chain D's copy; chain A's branch is not touched). All work pushed.

## Where it stands (25 December 2026, 04:45 UTC)

- Closed and reviewed: S01 to S07, S06a, S06b, S06c, S06d: **11 of 24**.
- **Under way: S08 (My files, `/outputs`).** Built, gated and pushed (`38067436c`): full verify exit 0 in 2478 s; a real
  download and attach worked in the running app. Its independent review (Opus) runs since 04:05 UTC and has repaired the
  page; its changes, **unfinished, not gated**, are `TUI10S08.patch` beside this file (`git apply` on this branch). Its full verify
  began at about 04:40; the result, when it came in time, is `TUI10S08.verify.txt` here. If the log
  `Test Files`/`exit 0` is not there, run it again. The review report is `autobuild/reports/TUI10S08.review.md`, if it was written.
- **Main fccd63fb6 is merged** (`a349ef219`), reviewed with S06d (`0069897a6`): full verify exit 0 in 2575 s, 111,334
  passed, 63 skipped; K2 `--gate` 100 % (23,988).
- K1 `--gate` ran on the merge `a349ef219`, before S06d's review and S08 (both the browser's side only): exit 0 in 248 s, 0
  leaks, 3835 cases, 130 of 130 tables, 306 of 306 procedures, 69 of 69 jobs.
- The branch carries no commit of another unmerged track.

## Next three

1. Finish S08's review: apply the patch if the tree is new, `review-verify`, the report, `ab.mjs gate`.
2. Between two steps: merge main (`f4948a84c` or later, pull request 225). Order 705: the cursor of a time sort carries
   microseconds and an old one is refused with `invalid_cursor`; import `utcText` (packages/records/src/store/get.ts) and
   `afterSql` (store/cursor.ts), drop own copies. Then typecheck, lint, check, K1 `--gate`, a full verify.
3. S09 (builder menu "New page"), then S10 (document preview of the draft); S11 to S20 as in `plan.json`.

## Owed

- S08's review; K1 after the next merge; the browser suites (not run since the merge of main); one review on the stronger
  model for the files of a `Rights changed:` line in S17 or S18, with S06d's files.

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
