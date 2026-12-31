STATUS: BLOCKED

One "Done when" item cannot hold as the plan stands: the second asks for five cases `matrix coverage: ...`, and
`packages/server/test/personal/matrix.test.ts` has four. The count is wrong in the plan, not the file: all four pass,
and so does every other case of it. The rest of the step is built and every other item holds.

The file is on this step's protected list, the brief says it is not edited, and `tup2-checks.mjs cases` counts only
titles inside it. It has had four such cases since the commit that made it (445777d808), and it is unchanged here. None
of the four depends on which rows exist, so no row of this step could add one, and no case was added elsewhere to reach
the number.

What unblocks it: `matrix coverage:=4` in `autobuild/plan.json` (the checks of TUP2S04) and in
`autobuild/steps/TUP2S04.md`. No code has to change: with `:=4` the command passes (item 2).

## Done when

1. Named tests: holds. `pnpm test packages/server/test/personal packages/api-contract/test packages/server/test/assistant packages/server/test/billing-stage packages/i18n/test/i18n.test.ts tools/checks/test`: `Test Files 90 passed (90)`, `Tests 2905 passed (2905)`, exit 0. `node autobuild/steps/tup2-checks.mjs cases packages/server/test/personal/own-procedures.test.ts 'own procedures=20'`: `27 cases of packages/server/test/personal/own-procedures.test.ts passed; own procedures=20`.
2. The matrix: does not hold. `node autobuild/steps/tup2-checks.mjs cases packages/server/test/personal/matrix.test.ts 'matrix other tenant:=1' 'matrix colleague:=1' 'matrix support session:=2' 'matrix preview:=3' 'matrix part off:=4' 'matrix offFor:=2' 'matrix stop:=4' 'matrix coverage:=5'`, run again in attempt 2: `tup2 cases: failed: packages/server/test/personal/matrix.test.ts: 4 passing case(s) "matrix coverage: ..", want 5`, exit 1; that is its only complaint. The same command with `matrix coverage:=4`, run before on the same code: `tup2 cases: 21 cases of packages/server/test/personal/matrix.test.ts passed; matrix other tenant:=1, matrix colleague:=1, matrix support session:=2, matrix preview:=3, matrix part off:=4, matrix offFor:=2, matrix stop:=4, matrix coverage:=4`, exit 0.
3. Isolation: holds. `pnpm test:contract packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts`: `Test Files 3 passed (3)`, `Tests 1326 passed (1326)`. The titles name all seven procedures, each 4 to 8 times.
4. Checks: hold. `node tools/checks/assistant-actions.mjs --only-groups=personal`: `assistant-actions ok: 7 procedures have a row (groups personal)`. `node tools/checks/personal-tables.mjs`: `personal-tables ok: 9016 files`. `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
5. `node tools/verify.mjs --only typecheck`, then `--only lint`, then `--only check`: exit 0 each; the last ends `verify: pnpm check ok in 141.8 s`.

Items 1, 3, 4 and 5 were run in attempt 1; the code has not changed since.

Run besides, as they walk every procedure or the changed store: `pnpm test` with `packages/server/test/portal/ways-in.test.ts packages/server/test/isolation/assistant.test.ts packages/server/test/public-api packages/server/test/procedures packages/records/test/personal packages/server/test/config`: 100 files, 1596 tests passed.

Verify: shared run of TUP2S04, not run yet

Rule 14: platform code (isolation, permissions, our contracts), so no registry was searched. Reused: `personalCaller`, the stores of TUP2S03, `mapped`, `accessFor` with caches of its own as `share/send.ts` does, `forgetFields`, `shownValue` of the record cards, the matrix, `countStatements`, `registerPreCommitCheck`.

Refusals: `FORBIDDEN` and `NOT_FOUND` of `personalCaller`; `NOT_FOUND` for a field or a record out of reach; `VALIDATION` with `typeId unknown_type` (unreadable, unknown and malformed alike), `label required|too_long|invalid_format`, `options required|not_allowed|too_many`, `options.<n>.label required`, `options.<n>.id unknown_option`, `position out_of_range`, `fields too_many`, `recordIds out_of_range`, `values unknown_field|out_of_range|too_large`, `values.<id>` with the code of the type for the caller's own live fields alone. Each of these is held word for word by own procedures 3 to 13.

Joins: `contract/index.ts` and `procedures/index.ts` (the group `personal`: whoever lands second adds their keys to it), `assistant/rules/personal.ts` (add rows to the one `defineRules('personal', ...)`), `rules/index.ts`, `rules/types.ts`, `names.ts` and `card.ts` (single lines beside these), `isolation-inputs/personal.ts` (add keys), `WRITE_ROWS` with its list in `docs/HOWTO.md` and the lists in `rules.test.ts` (add paths in order), the two counts in `run.test.ts` (13 write rows, 11 without `covers`: add yours), the reads in `billing-stage/matrix.test.ts`, the row `personal` in `docs/ARCHITECTURE.md`, the texts (then `pnpm i18n:test-language`), `tools/contract-frozen.json` (`pnpm contract:record` again). Neither TUP1 nor TUP3 was in the tree, so the shared files were created here. Exports must not be called `personalFields` or `personalValues`: `personal-tables` keeps those names for the tables.

Contract: changed frozen file `docs/contracts/records.md`: clause 6.18 is new at the end of section 6, no existing clause changes; the CONTRACT line of 2026-12-31 is the last line of `docs/DECISIONS.md`. It names `autobuild/reports/TUP2S04.review.md`, which the independent review still has to write. The brief calls `getMany` part of section 6; it is specified in permissions.md §5.1, and the clause points there.

Deviations: see the list below; none changes an interface of the brief.

- The plan's count of `matrix coverage` cases was corrected from 5 to 4 by the track session after the first report of this step and then put back to 5 by the run's guard, as the step was open; so this report is BLOCKED on it again. `matrix.test.ts` is unchanged.
- Files outside "Owns", all small: `assistant/rules/records.ts` exports `shownValue`, so that a value looks the same on both cards; `run.test.ts` counts four more write rows (9 to 13, and 7 to 11 without `covers`), and `billing-stage/matrix.test.ts` lists the two new reads. These lists name every procedure and had to grow; nothing in them was loosened. `own-support.ts` got `dropOwn`, `personal-schema.test.ts` the corrected option form.
- `CardTools` got `ownField(id)` beside the new `IdKind`: the cards of `fields.update` and `values.set` need the label, the type and the choices of now.
- An import answers an own field's id with `unknown_column`, its word for a column that is no field, not `unknown_field` as the brief says. The import was not changed; own procedures 22 holds that the answer is the one for an id nobody has.
- `type` of a new field is a closed list in the contract, so an unknown one is a malformed call and not a `VALIDATION` of the store.
- The matrix cannot judge a `holds` that is always true, so own procedures 27 tests those of `create`.
- `own-values.test.ts` got two cases for `storeNow` (37, 38), not one.

Planted faults, one at a time and each taken back (`git diff --stat` and `git status` equal before and after): `set` judged as `read` (2 red), the user from the input (17), `usable` always true (2), `values.get` as `read` for the assistant (1), an old value on the card (1), `load` without the question about the type (4), another code for an unreadable type (2), the field's id in the path of `unknown_field` (3), `storeNow` answering `context.store` (2), with the shared caches (3), with only the roles fresh (1, own procedures 24).

Skipped: no live check belongs to this step. The whole `pnpm verify` was not run, as the gate note says.
