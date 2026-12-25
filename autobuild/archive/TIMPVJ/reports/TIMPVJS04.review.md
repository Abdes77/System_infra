# TIMPVJS04 · review

Problems found, all of one kind (something in a row vanished without a notice), each seen with a throwaway test (deleted) before the fix:

1. **Medium.** An entry of a nested list that is `null` or has no id or label was skipped in silence. The made-up Jobber writes such `null` entries for objects the app may not read (`hide('User', 'nulls')`). It now counts as `list_cut` with the column, and does not count as an assigned user, so `assigned_users_unseen` is still said.
2. **Medium.** An area of which only one side is among the saved fields (`joinFields` keeps 500, so the cut can fall between length and width) lost the other side in silence. The saved side is filled and the value counts as `custom_value_unplaced`.
3. **Minor.** A custom value that is `null`, or that lacks the member of its kind (`valueText` and so on), gave an empty cell and no notice. It counts as `custom_value_not_read`. A member that is there and `null` is an empty value and is not counted.
4. **Minor.** An object without `nodes` where a list belongs, and a link or `email`/`phone` object without the member asked for, gave an empty cell. They are written as their JSON text, as the brief says of a member of another kind.

Changed code files:
- `packages/server/src/intake/sources/jobber-fields.ts`
- `packages/server/test/intake/sources/jobber-fields.test.ts` (two new tests, and new cases in three; none loosened)

Also one `- TIMPVJS04 review:` line in `docs/DECISIONS.md`.

Checked without a finding: the ten column lists, types, choices and links against the brief, "Fields built" and "Documents"; which objects ask for the sums of notes and lines; keys, labels, columns, notices and `changedAt` against what `run.ts` accepts; matching by kind and label, lookups by `Map` and own members, sums that stop at the safe limit; no custom name in a notice; imports. No frozen contract file and no path of the "not allowed" list was changed by the step.

Left as it is:
- An object of several columns (`billingAddress`, `address`, `amounts`, `discount`, `name`) that holds none of the members asked for gives empty cells and no notice. GraphQL answers every member asked for or refuses the document, so it cannot come from the documents of TIMPVJS02.
- A NUMERIC definition whose id ends in `_length` or `_width` is taken for the side of an area, as the brief's rule on `key` has it; the builder's report names it.

For TIMPVJS06: `list_cut` and `custom_value_not_read` can now also come from hidden (`null`) entries.

Commands after the changes: `node tools/db/ensure.mjs` `db ok`; `timpvj-checks tests TIMPVJS04` ok; `timpvj-checks types TIMPVJS04` ok; `pnpm test packages/server/test/intake/sources` 14 files, 862 tests passed; `node tools/verify.mjs` with `--only typecheck` and `--only lint` exit 0 and 0; `--only check` ok. No full `pnpm verify`, as the brief says.
