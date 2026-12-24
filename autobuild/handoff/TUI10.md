# TUI10: hand-over, renewed after each step (the account may stop at any time)

Branch `claude/final-build-tui10-d`, all work pushed.

## Where it stands

- **Taken over by chain D on 24 December 2026** on the copy `claude/final-build-tui10-d`; chain A's branch is not touched.
- Closed and reviewed: TUI10S01 to S07 and S06a, 8 of 23. **Next: TUI10S06b, then S06c** (added on 24 December for the two
  leftovers of S06a: a page left empty goes, a control that leads nowhere is not drawn), then S08.
- S07's reviewed code: full verify exit 0 in 2820 s, 90,894 passed. K1 `--gate` on S06a's reviewed code with S07's build: 0 leaks, 3616 cases.
- Main 615c860cc is merged (`140dbc181`, repair `2aab6dc90`). K1 `--gate` on it: 0 leaks of 3615 cases. Full verify on S06a's
  reviewed code: exit 0 in 2682 s, 90,864 tests passed; K2 100 %.
- Merge main again before S16 (the formula editor, `@erp/ui/formula-editor`, pull request 206); at that merge the priority of
  the part file by board order 372, and K1 may ask for new entries (pull request 184).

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
