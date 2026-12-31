# Review of TIMPVMS04

Try 2. Try 1 was refused because the orchestrator edited briefs and the plan while the gate guarded them, not because of the step or the review.

## Found and changed

1. **Low: a damaged cursor was read as good.** `readPlace` and `readGroupPlace` took the position `p: 0` with a `last` (`{"v":1,"s":"top","p":0,"last":"a",...}` gave a place).
   A number always stands with the id before it, and at 0 there is none. The source asks one row early, so it would have asked for `skip` -1 instead of saying `cursor_expired` without a request.
   `POSITION` in `packages/server/src/intake/sources/microsoft-contacts-parts.ts` now starts at 1. Three rows were added to the tables of damaged forms: 0 for the place, 0 for the group place, and 1,000,001 for the place (that one was refused before too).
   Made on try 1; on try 2 `git diff` shows it still there, and no code was changed.

No frozen contract file changed. No file was copied from elsewhere.

Also in the working tree and not from this review: two lines marked `TIMPVM (orchestrator...)` in docs/DECISIONS.md, and autobuild/state.json. Both were left as they are.

## For TIMPVMS05 and TIMPVMS06

No change was made for these two.

- The builder's report says that a read of changes starts with "the mark's `home`, `me`, `token`". The brief of TIMPVMS06 says otherwise: the mark is read from `q.since` on every page and never copied into the cursor.
  So start with `token: null` and an empty `folders`. A copied old token would let `markOf` take the default folder for read when it was not.
- `queue` passes over what is no id without a word. TIMPVMS06 wants `bad_answer` for such an id, so the source has to check the ids before it calls `queue`; otherwise a removed person is lost silently.

## Checked (on try 1; the code is the same)

- The code against every row of the brief's column tables, the birthday rules, the walk, cursor, mark and the limits; the id and token patterns against `connectors/types/microsoft.ts` (the same); `PEOPLE_MEMBERS` against `PEOPLE_SELECT` (equal, run once).
- The walk with a throwaway script, not kept, run before the fix: 20,000 random trees of up to 9 folders, `home` known and unknown, listed and not, whole reads and reads of changes, the place written and read again at each step.
  It always ended, no folder was asked twice in one stage, and every folder was read whenever `home` was known or the top list had a folder.
- The extra member `w` is needed for what the brief asks, and is bounded. `markOf` as a value and the other deviations are sound and recorded in docs/DECISIONS.md.
- The tests assert written-out values; none is skipped or mocked. No name, address or folder name can get into a place or a mark but as something that has the form of an id.

## Run on try 2, with the fix in place

- `pg_ctlcluster 16 main start` and `node tools/db/ensure.mjs`: `db ok`
- `pnpm exec vitest run packages/server/test/intake/sources/microsoft-contacts-parts.test.ts`: exit 0, 69 passed
- `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS04.json`: exit 0
- `node tools/verify.mjs --only typecheck` and `--only lint`, side by side: exit 0 (typecheck in 0.5 s, so from the cache; lint in 5.5 s)
- `node tools/verify.mjs --only check`: exit 0, `pnpm check ok in 101.0 s`
- No full `pnpm verify`, as the step's gate note says; the run at the end of TIMPVMS06 covers it.
