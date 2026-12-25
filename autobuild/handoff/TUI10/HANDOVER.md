# TUI10: hand-over, renewed after each piece (the account may stop at any time)

**The wake rule (chain D, 25 December 2026). For chain D's own track session, at its first wake after a stop of more than two
hours, before any work:** (1) `git fetch origin`, `node autobuild/coord.mjs board`, `node autobuild/coord.mjs orders --chain d`.
(2) The track is claimed by another chain, or this branch or a copy of it (a name ending -b, -e or -f) holds commits that are not
yours: change nothing, push nothing, send the chain session two lines (what you saw) and wait. (3) Only when the track is still
chain D's and the branch is as you left it: go on from here, first merging main between two steps.

Branch `claude/final-build-tui10-d` (chain D's copy; chain A's branch is not touched). All work pushed.

## Where it stands (25 December 2026, 06:10 UTC)

- Closed and reviewed: S01 to S08, S06a, S06b, S06c, S06d: **12 of 24**. Nothing is half done; the loop is paused.
- S08 (My files, `/outputs`) reviewed: `be1b2a2d7`, full verify exit 0 in 2875 s, 111,383 passed, 63 skipped. Its review's new
  texts and "Try again" button have not been seen in a browser.
- **Main 8bd90d915 is merged** (`c4da0cdb7`; only docs/DECISIONS.md joined by hand; order 705 looked at in the diff of main's
  files only). On it: typecheck, lint, check exit 0; K1 `--gate` alone exit 0 in 291 s, 0 leaks, 3939 cases, 133 of 133 tables,
  315 of 315 procedures, 69 of 69 jobs. **Its full verify: exit 0 in 3120 s**, 113,461 passed, 63 skipped
  (`merge-verify.txt` in this folder; run on `8e2130ce0`, only files of this folder changed since). Main has moved on to 3709b473e
  (pull request 226, board orders 797 to 800: read them at the next merge).
- The merge before it, fccd63fb6 (`a349ef219`), was reviewed with S06d (`0069897a6`); K2 `--gate` there 100 % (23,988).
- The branch carries no commit of another unmerged track.

## Next three

1. Merge main again (between two steps). `packages/server/src/print/outputs.ts` line 377 makes its own
   microsecond time text for the list of made files: compare it with main's (order 705: import `utcText` from
   packages/records/src/store/get.ts and `afterSql` from store/cursor.ts). S09's review reads the merge `c4da0cdb7` too.
2. `node autobuild/ab.mjs resume`, `next`: S09 (builder menu "New page").
3. S10 (document preview of the draft); then S11 to S20 as in `plan.json`.

## Owed

- The browser suites (not run since the merge of main); one review on the stronger model for the files of a
  `Rights changed:` line in S17 or S18, with S06d's files.
- Into S18's brief, two low findings of S08's review: the two minutes of re-reading also run while the tab is hidden, so a file
  can keep "Being made"; a file that expires while the page is open still shows "Ready".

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
