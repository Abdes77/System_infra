STATUS: DONE

TAS5S17r "Documents and the live checks". Documents only; no code changed.

## Done when

Each check of TAS5S17r in `autobuild/plan.json` was run from the plan file; all exit 0.

- **Headings, words and the three items.** `## Sharing a screen (track TAS5)` in `docs/ARCHITECTURE.md` (last section) and `docs/THREAT_MODEL.md`
  (21 rows, the columns of T14E's table), `## Add another way to share` in `docs/HOWTO.md` after "Add a schedule" (before "How to add a definer
  function"), `TAS5-1` to `TAS5-3` with "Confirm:" in a new last section of `docs/HUMAN_TODO.md`: the two grep checks, the word check and the
  item loop exit 0 with no output.
- **No "screen missing" row; the four screen files are there and named:** exit 0.
- **A `- TAS5S17r: ` line in `docs/DECISIONS.md`:** exit 0 (six lines).
- **Every file, function and command named exists:** each backticked name of the three new sections was looked for as a path, then with `git grep`.
  Only `/shared/<uuid>` (a pattern) and `<ShareScreen screen={screen} />` (JSX) are not found literally; `sharedNext` and `ShareScreen` are there.
- **`pnpm exec vitest run packages/api-contract/test/contract.test.ts`:** `Test Files 1 passed (1)`, `Tests 19 passed (19)`.
- **`node tools/verify.mjs --only check`:** `verify: pnpm check ok in 86.9 s`, `verify: ok`.

A full `pnpm verify` was not run: the brief says it is not needed. PostgreSQL was already running and is left so.
`autobuild/state.json` shows as modified; this step did not touch it.

Deviations:

- The documents add two facts the brief does not list, so that no sentence claims more than the code does: the job runner skips a closed account,
  so the daily job does not empty its addresses (TAS5-merge3-L1); and a first share can be made only through `screens.share`, because no screen of
  the app begins one until TAS7 puts the form beside the assistant's screens (also said at the head of the `HUMAN_TODO` section).
- "`missing`" is written as the code has it: it does not count records left out for the right to export, nor rows past the 1,000 of a list.
- `TAS5-1` asks for a workspace whose mail to outsiders is not held, else the mail to the outside address would not go out.

Skipped: none in this step. The three live checks of the track are `TAS5-1` to `TAS5-3` in `docs/HUMAN_TODO.md`.
