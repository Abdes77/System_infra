# Review of TBLK2S04 · listView and oneView, with the views of people

Two small problems found and fixed. None of them gives a person anything their twin does not give.

1. **Low. A view that is `whole` ignored a filter that names no column.** Its spec marks no column to filter by, but `or` of nothing, which no row passes, is a filter `readQuery` accepts. `people.all` answered it with everybody the question found. `packages/server/src/module-views/list.ts` now applies the filter there too; without a filter the rows are those of `load`, as before. New test: "a filter that names no column holds for all rows or for none".
2. **Low, a test that claimed more than it proved.** "is not given to `order`, nor to `can`" looked only at `order`. It now also gives `can` a row with a hidden value and sees that the value is not there. The code was right.

Changed: `packages/server/src/module-views/list.ts`, `packages/server/test/module-views/list.test.ts`. No frozen contract file, `tblk1.sh` or `tblk2.sh` is changed by the step or by this review. No file was copied from elsewhere.

## Checked by reading, no change needed

- **`people.all` beside `people.list`.** Same function, same tenant, same limit (none named is 10, above 20 is 20, ids up to 100). A cursor is refused, also one written by hand for the very question, so no name is reached by turning pages. It gives id and name only. The function takes nothing from a preview or a support session. It trims each id, which the twin does not; that finds only a person the trimmed id finds in the twin.
- **`roles.all` beside `config.resolved`.** It reads `config`, the twin answers `drawn` in a preview. The roles of the two are the same by configuration.md 8.3, and a test compares them for a plain call, a preview, and a preview as a portal role and as a viewer, with a changed draft. What a role allows is not in it.
- **`members.*`.** Same feature and grant as the twin, read by the functions `members.list` itself calls.
- **Is `members.ts` only a move?** All but one thing, which the brief allows and the report names: the roles are read for all members at once (`getRoleIdsByUser`). Same ids, same order, an empty list for a member without a role. `portal-links.ts` had that query and now calls it. `mapped` moved to `auth/refusals.ts` with the same body.
- **The order and the cursor.** Nulls last both ways, ties by id, choice by the place of its option, times with six decimals in the cursor and three in the row. The keys of an own cursor are checked for number and type. A hidden default sort leaves the id alone, and `order` gets no hidden value.
- **The language of a role's name** falls back as `text` of `@erp/i18n` does: the language, English, the first one. A browser that sends `sv-SE` gets the English name when the map has only `sv`. All lists the server words do so today; I left it.
- The builder's deviations, `limit: null` of `members.seats` among them: each is sound.

## For later steps

- `autobuild/SPEC.md` Q60.23 says `nextCursor: null` beside `truncated`; the brief says the cursor works within the 500. The code follows the brief. S07 should expect both together.
- `order` must give finite numbers: `NaN` or infinity breaks the page that ends on such a row.

## Commands, on the final code

- `pnpm test packages/server/test/module-views`: 5 files, 171 passed
- the four procedure files of the brief, `config.test.ts` and `scim`: 15 files, 193 passed
- the three `isolation/procedures*.test.ts`: 3 files, 1318 passed
- `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant`: 60 files, 2302 passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run: `pnpm verify`, as the brief says. The builder's comparison of the bytes of `members.list` with the old handler was a throwaway test; I compared the code instead.
