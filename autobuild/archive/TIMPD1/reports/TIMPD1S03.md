STATUS: DONE

# TIMPD1S03 · Fields

Added `packages/server/src/intake/decide/fields.ts` and `packages/server/test/intake/decide/{fields.test,history}.ts`; two `- TIMPD1S03:` lines in `docs/DECISIONS.md`.

Second attempt: the gate refused the first only because `autobuild/steps/TIMPD1S05.md` had changed, an edit of the orchestrator that is undone. Code, tests and the full verify are those of attempt 1; the plan's other checks were run again and exit 0.

KIMP51: 10,000 histories (seed 51), losses 0, unexplained 0, takes 19,878, asks 13,945, takes by a decision 1,221, refilled 1,923 (a person emptied the field, its base is not known, and the source filled it again: line 8, the one exemption), 0.78 s.

Verify: exit 0
Verify time: 1635 s, 1407 files passed (26 skipped), 51140 tests passed (46 skipped); second run. No test of this track is skipped.

Red in a full run: run 1, `packages/server/test/isolation/oauth.test.ts`, "TOAU attack 10: connections.oauth.refresh of A changes nothing of B or C and sends none of their tokens" (`what of B changed: expected [ 'tenant.file_objects', …(2) ] to deeply equal []`), passes alone (22 of 22), and passed in run 2. Its cause was not looked for. Nothing outside the track's tests imports `fields.ts`.

## Done when

- `pnpm test packages/server/test/intake/decide/fields.test.ts`: "Test Files 1 passed (1), Tests 185 passed (185)".
- The plan's count per title, without a database: exit 0, "400 tests passed without a database", none skipped.
- The `KIMP51:` line is above. Seeds 1 to 8 with 20,000 histories each, measured once outside the test suite: losses 0, unexplained 0 in all.
- The plan's type check of the test folder: exit 0. The plan's checks for the ground of the track, the unchanged S01/S01b files and the unchanged S02 files: exit 0. `autobuild/state.json` was already modified when the step began.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each in attempt 1; in attempt 2 the gate's `pnpm typecheck`, `pnpm lint` and `pnpm check` (the same phases): exit 0 each.
- Full verify: `.tmp/timpd1/verify-TIMPD1S03.json` and `.exit` (0) are there and newer than every file of the track. The first, red run is kept as `.tmp/timpd1/run1-S03.*`.

## Notes

- Speed of `decideRecord` alone, 100,000 rows with 5 fields, the two sides different in a third of the rows: 983 to 1,263 ms (4 readings). S04 has 2 s for this and `matchRows` together (S02 read 114 to 421 ms for that).
- The six wrong rules are each caught over 2,000 histories. As the plan never says a `wins` in this model, "line 6 takes when nothing is said" and "whatever would ask takes" change the same fields there.
- `playHistories` returns more than the brief lists: the logs `firstLoss`, `firstUnexplained`, `firstGroundless`, and the counts `groundless`, `askedAfterLostBase`, `refilledAfterHere`. It has one more option, `nobodyHere`.
- Own test beside the suite: 21 odd values against each other with 23 bases, all frozen: nothing throws or is changed, and `same` holds exactly when the two hashes are equal.

For TIMPD and the chain session, two consequences of the table as written; the code follows the table:

- A person empties a field, is asked, decides `here`, and the base is lost before the next run: line 8 fills the field again, because it does not look at `wins`. This is 27 of the 1,923 refilled. C6 calls a take after `here` a loss and also exempts line 8; the exemption was applied and these are counted apart. A decision should be applied before a link can lose its bases, or line 8 should keep on `here`.
- A field nobody touched can ask after its base was lost: line 9 keeps the value here and moves the base, so the next change there counts as changed on both sides. Nothing is lost; a person is asked once.

Reuse (rule 14): `sameValue`, `canonicalJson`, `node:crypto`, `isDeepStrictEqual` of `node:util`, and the seeded generator of the fixtures. The rest is specific to this product; no search was made.

Deviations: the brief says that where nobody touches a field here, no field asks but after a required field was read empty. That does not hold once a base is lost (second point above), and C6 has bases lost in its histories. The test keeps the lost bases and allows that one more reason; every other ask counts as `groundless`, and that is 0, there and in the 10,000 histories. In 5,000 such histories 811 fields asked, 467 of them only after a lost base.

Skipped: none.
