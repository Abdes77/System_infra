# TUI10: hand-over, renewed after each step (the account may stop at any time)

Branch `claude/final-build-tui10-d`, all work pushed.

## Where it stands

- **Taken over by chain D on 24 December 2026** on the copy `claude/final-build-tui10-d`; chain A's branch is not touched.
- Closed and reviewed: TUI10S01 to TUI10S06, 6 of 21. **Next: TUI10S06a** (board order 306), whose first half is `6efd06208`;
  its brief has a section added at the take-over (three files of expectations, what the review covers of the merge).
- Main 615c860cc is merged (`140dbc181`, repair `2aab6dc90`). Verified on `2aab6dc90` with S06a's code set aside in the tree:
  K1 `--gate` exit 0, 0 leaks of 3615 cases, 350 s; typecheck, lint, check green; full verify exit 1: 90,726 passed, 1 red,
  `packages/server/test/procedures/audit-export-limits.test.ts` (main's; a race: the export reads its later page before the
  test's `hold` has the slot; its unfinished `hold` is also the one unhandled error). Alone 3 of 3 green.
- With S06a's code in, packages/config is red until S06a is finished (45 tests of three files; reason in the brief).

## To go on

1. A new container: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`.
2. Same session: `node autobuild/ab.mjs start`. Another session: `node autobuild/ab.mjs takeover --lean`, then `start`.
3. Read `autobuild/SPEC.md`, "For the track session only": which agents may run on Fable, and what to do instead.

## Traps

- **Never edit `autobuild/SPEC.md`, `plan.json` or a brief while a step is issued.** The gate restores the file and counts a
  failed attempt (it cost S03 one). A passing gate issues the next step at once. To change the plan: `pause` before the review gate, gate, edit, `replan`, `resume`.
- Full verify takes 32 to 38 minutes here. Reds so far were all in files the steps do not touch, and green alone and in the
  next full run: `db/test/registry/sealed-path.test.ts` (run crossed midnight UTC), `tools/db/prune-test-tenants.test.ts`,
  `db/test/migrate/invalid-index.test.ts`, `api-contract-admin/test/contract.test.ts` (time limits). If the prune test is slow:
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (local databases only).
- `pnpm test:e2e` is near its 2,400 s limit; the full run closes only with chain A's split of the suite in main.

## Open notes

The notes of the reviews of S02 to S06 are in the briefs of S06a, S07, S08, S10 to S15 and S18 since 24 December.

## Other tracks

- TUI09 (chain D) was told of `print.button` in order 175. S06 has since moved its press logic to a shared `usePrintJob`.
- TUI01 answered the wish of order 134 in order 151; read it before S08 (My files).
- For the chain session, outside this track: the blocks `list` and `form` show "cannot be shown" when every column is hidden.
