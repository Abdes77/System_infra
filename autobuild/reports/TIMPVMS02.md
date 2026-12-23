STATUS: DONE

# TIMPVMS02 · The made-up Outlook contacts

Files: `packages/server/test/intake/sources/fakes/microsoft.ts` (the fake: `microsoftFake`, `microsoftWorld(options?)`, ids, column lists, expected cells typed by hand) and `packages/server/test/intake/sources/microsoft-fake.test.ts`. Nothing was checked against Microsoft; the kit's cases were not run (out of scope).

## Done when

- **Each rule under "Answers", each folder and person, the groups, `change`, both `expire...`, each member of `microsoftWorld`, the three `edit`s, `asked`:** `pnpm exec vitest run packages/server/test/intake/sources/microsoft-fake.test.ts` (after `pg_ctlcluster 16 main start` and `node tools/db/ensure.mjs`): `Test Files 1 passed (1)`, `Tests 36 passed (36)`, none skipped or todo.
- **First page repeated to 3,100 rows under 4,194,304 bytes:** the test "keeps a first page repeated to 3,100 rows under 4 MiB" passes; the average of the first 100 rows is checked to be at most 1,200 bytes.
- **Every column of both objects written in at least one row, cells typed by hand:** the test "writes every column of both objects in some row, and every row the fake has" passes.
- **Describes `answers`, `folders`, `people`, `groups`, `world`, `edit`, `asked`:** all seven are in the test file.
- **Type check of the test file:** `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS02.json` (the gate's line): no output, exit 0.
- **Three phases:** `node tools/verify.mjs --only typecheck` and `--only lint` (run at once): both exit 0; `node tools/verify.mjs --only check`: exit 0, `verify: ok in 86.7 s`.
- No full `pnpm verify` (the gate note leaves it to TIMPVMS03).

## Notes for later steps

- The expected rows name every one of the 425 people by id and time; the hand-made 20 have every column, the others only `folder`. The exported ids (`HAND_IDS`, `DEFAULT_ID(n)`, `KUNDER_PERSON_ID(n)` and so on, `NEW_IDS`, `CHANGE_DELETED`, `GROUP_IDS`, the folder ids) are for the tests of TIMPVMS05 and TIMPVMS06.
- `PEOPLE_SELECT_SENT` in the fake is the `$select` of TIMPVMS03 typed by hand; the fake refuses any other value.
- In the default folder the hand-made people 1 to 18 are at positions 102 to 119 of its list.

Deviations:

- `addFolders(n, under?, { chain: true })`: the brief says "also one below the other" without a form.
- A delta round fixes its ids at the first page; a person who left the folder before their page is left out and comes as `@removed` in the next round (docs/DECISIONS.md).
- `removeFolder` also removes the folders below it and the people in all of them; `noToken` answers every first request of the folder with 204, not only the first one made (docs/DECISIONS.md).
- A method other than GET is answered 405; the brief names no status.
- `inputs` also holds `current_user`, which is in the table of TIMPVMS03.

Skipped:

- none.

Existing code (rule 14): nothing searched; a fake of one platform's answers for our own kit is platform-specific test code. It follows the form of `fakes/sample.ts` and `fakes/pipedrive.ts`.
