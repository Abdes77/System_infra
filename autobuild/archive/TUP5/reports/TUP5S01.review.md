# Review of TUP5S01 · Whose rows: PersonalUser, ownRows, ownColumns and the makers

No changes needed.

Ran: `tup5-checks.mjs cases packages/db/test/personal.test.ts 'own rows=8' 'own columns=3'` (22 cases passed); `cases packages/server/test/personal/makers.test.ts 'maker=6'` (11 passed); `pnpm test packages/db/test/write-path/exports.test.ts` (8 passed); `surface` (passed); `verified TUP5S01` (the builder's full run, exit 0 in 2349 s, still holds for the unchanged tree); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (exit 0 each). The full `pnpm verify` was not run again, as no source file changed. The two texts were also prepared and executed in PostgreSQL on a temporary table with `$3` after them: the owner's row was found, a colleague's row by its id was not.

Planted: the brief's four in `packages/db/src/personal.ts`: `user_id` missing from `ownRows` (7 red, "own rows of ..." and the alias case); the owner of `personal_page_shares` set to `user_id` (3 red, "own rows of personal_page_shares", "own columns of personal_page_shares", alias); the run-time brand check removed (2 red, "own rows / own columns of a user personalUser did not make"); the alias check removed (1 red, "own rows with a bad alias"). My own: the alias left off the tenant column, then off the owner column (1 red each); `ownColumns` with a fixed `user_id` (1 red); the two parameters swapped (15 red); the user not frozen (1 red); lower case dropped (1 red); the end of the UUID pattern open (1 red); the closed map not asked (2 red); the refused id put into the message (1 red); `resetUser` giving the signed-in admin (3 red); `sharedPageOwner` with its ids swapped (2 red); the brand taken out of the type (`tsc` fails with TS2578 at two lines of `personal.type-cases.ts`). None stayed green. Both files were restored and compared byte for byte; `git diff --stat` is what it was (`autobuild/state.json` alone, the orchestrator's).

Callers: `personalUser` is called by the five makers in `packages/server/src/personal/makers.ts` and by `packages/db/test/personal.test.ts` only; `ownRows` and `ownColumns` by `packages/db/src/personal.type-cases.ts` (never run) and the two test files (the `ownRows` in `packages/db/test/platform/fx-rates.test.ts` is an unrelated local function); the five makers by `packages/server/test/personal/makers.test.ts` only. No product code calls any of them yet. `personalUser` leaves `@erp/db` by the one export line of `src/index.ts`: `testing.ts` and the other entry points of the package do not re-export it, and `makers.ts` exports only its five functions.

Read: whole: `packages/db/src/personal.ts`, `packages/db/src/personal.type-cases.ts`, `packages/server/src/personal/makers.ts`, `packages/db/test/personal.test.ts`, `packages/server/test/personal/makers.test.ts`, the brief, the builder's report and the diff. In part: `packages/db/test/write-path/exports.test.ts`, `packages/server/src/middleware/context.ts` (`TenantContext`), section 4 and rows 2, 14 and 16 of `docs/design/part-47.md`.

## Judgement on the makers

A maker checks the form of the ids, not where they came from: a caller could hand any of the five an id from a request's input. The brief intends this (they need neither switch nor settings), and the head comment says so. Until TUP5S08's check holds each maker to its one importer, only review stops a wrong caller; there is no caller today. `resetUser` is the one maker whose user id may rightly come from input; it takes the tenant from the context, and its caller must check the admin's right (TUP1).

## Deviations of the builder

Accepted: `packages/db/src/personal.type-cases.ts` (the typecheck does not read `test/`, and the planted fault shows that the file works), the exported type `OwnParams`, and the one comment line in `exports.test.ts`.

No frozen contract file and no path of the `protect` list was changed by the step or by this review. Nothing was copied from elsewhere.
