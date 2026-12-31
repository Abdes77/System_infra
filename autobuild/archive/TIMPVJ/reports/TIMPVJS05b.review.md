# TIMPVJS05b · review

## Problems found and repaired

1. **Medium.** Of two areas of one name, the second cut between its sides at 500 fields, the width went into the first area's column, though the length was already known to be ambiguous. It was counted (`custom_value_unplaced`), but it was a guess between two saved fields. Now neither side is placed; the count is the same. Test: `two definitions places neither side when the second of two areas was cut between its sides`.
2. **Minor.** An area whose `valueArea` is no object (`7`) stands in both the length and the width column, as an existing test wants, and gave no notice. It now counts one `custom_value_not_read`. Test: `wrong shapes counts an area that is no object, whose value stands in both columns`.
3. **Minor, tests.** Some one-line changes of the module left all tests green. Added tests or cases for:
   - rule 5 with a wider pattern (`length`, `a_length_b`, `a_WIDTH` keep their field)
   - one of two definitions listed again behind the other (`a b b a`)
   - a custom field whose id is that of a standard column: its typed name must not reach a notice, nor the standard value its cell
   - a unit on a kind other than NUMERIC
   - a list without entries that says it goes on; `hasNextPage` `null` and `false`
   - a value without its member in the kind that was cut (both notices)
4. **Minor, comment.** The comment on rule 5 did not say that the values of such a number go the way of those without an id.

No existing test was changed or loosened. One `- TIMPVJS05b review:` line in `docs/DECISIONS.md` covers 1 and 2.

## Changed code files

- `packages/server/src/intake/sources/jobber-fields.ts`
- `packages/server/test/intake/sources/jobber-fields.test.ts`

## How it was tried

- About 145 one-line changes of the module, each alone and outside the working tree: types, links and flags of the shapes, some paths, `two`, the guard on an empty id, rules 1 to 6. On the repaired module five stayed green:
  - two make no difference in what the module gives (`null` parent, a missing `valueArea`)
  - one tells apart only a list of more than 500 fields, which `joinFields` never gives
  - one drops the condition that a status column is among the saved fields; the standard ones always are
  - one read `valueArea` for the other kinds too; that line was then written more simply and tests the kind itself. The simpler line was run with the whole tests, not with the changes again
- A throwaway test (deleted) put the made-up Jobber's answers to the connector's own documents through the module as it was before my repairs, for all ten objects: columns, 202 written-out cells and all notices of `fakes/jobber.ts` agree. Not covered there: `row_repeated` (the source's) and lines and notes behind a first page.
- Read against the brief: rules 1 to 7, the ten rows typed by hand, types and options, the lines changed in the fake.

## Left as it is, for TIMPVJS06 and TIMPVJS08

- A NUMERIC definition whose id ends in `_length` or `_width` makes no field (rule 5). If another NUMERIC definition has its name and unit, a lone value of the first falls into the other's column without a notice. The module cannot say it, since the dropped definition is not in the saved list. TIMPVJS06 refuses a page with a definition without an id for the same reason; it could refuse this one too, or TIMPVJS08 name it under `Known limits:`. Jobber's ids are thought to be base64, which has no `_` (not confirmed).
- A text in the place of an address or a name stands in each of its columns without a notice, as rule 1 and an existing test want.

## Commands after the last change

- `node tools/db/ensure.mjs`: `db ok` (run before the last edit, a type in the new test)
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS05b`: ok; `types TIMPVJS05b`: ok
- `pnpm test packages/server/test/intake/sources`: 15 files, 1103 tests passed
- `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0 and 0; `--only check`: ok
- No full `pnpm verify`, as the brief says.

No frozen contract file was changed, nothing was copied from elsewhere, and no path of the "not allowed" list was changed by me. `autobuild/state.json` was already changed when I began; not touched.
