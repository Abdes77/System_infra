# TBLK4S06b · review

Five gaps found in the rules and corrected. None lets a wrong page out today, because no page ships yet. No frozen contract file changed, by the step or by this review.

Changed: apps/client/test/fixtures/pages/faults.ts, apps/client/test/pages.test.ts (3 cases new, 2 extended, none weakened), one line in docs/DECISIONS.md.

## Found and corrected

1. **A text too long in another language passed** (medium). `StandardPage` checks the page again with the text of the language on screen, and a text over 200 characters, or an empty one, is refused there: the page would open in English and not in that language. Only English was looked at. Five texts of en.json with 199 or 200 characters are already 201 or 202 in ar-XB.json. Now every language of the catalog is checked.
2. **Settings of an older version were not checked after they were brought up to date** (medium). `migrateNode` of `@erp/blocks` checks them after `migrate`; the rule stopped at `migrate`, so a page could pass and its block be refused on screen. The sentence for settings that cannot be read now also names the version to write.
3. **The action after an operation was not looked at** (medium for TBLK7 and later). `runOperation` (design 4.4, TBLK3) has a `then` that opens a drawer or dialog. An unknown id there was called an id of a tenant, and `openPage` passed: a page of TBLK7 would have needed a change of this test. `then` is now held to the same rules as the action itself.
4. **Parameters a drawer does not declare** (low; the fault the list forgot). An action could hand a drawer `modul` where it declares `module`. The page's own variables were held to this rule, the parameters of an action were not.
5. **A wrong `children` or `slots` was reported at the page, not at its block** (low). Both together, or one that is no list, now name the block.

## Checked, no change

- **Wrong pages of my own, put in apps/client/src/pages with lines in index.ts and removed again:** no JSON, a line in index.ts without a file, an id used twice, ids missing in ids.json, a `list` without what it needs, a text with `{{…}}`. Each gave its sentence, and the missing file and the broken JSON did not stop the run.
- **Wrong changes of the made-up page:** bad page key, tree too deep, no `v`, no `settings`, a plain text for a label, no `root`, a bad variable type. Each was found.
- **Against main:** read through `mainVersionOf` at the merge base; `.github/workflows/ci.yml` fetches the whole history where it checks out with `fetch-depth: 0`, so the comparison has what it needs there. The cases for one more id on main and for main that cannot be read are real and use that function.
- **Views and operations:** the members looked at cover `list`, `summary`, `figure`, `chart`, `lines`, `form` and `runOperation` as design 4.4 and 4.8 describe them.

## Left as it is

- Two pages of one file may have the same `key`: the page format allows it and the brief does not name it. S08 copies a page with its drawers into a company's draft and gives them keys there.
- A block id exchanged for a new one is not found (the builder's report says so); the old id stays in the list.
- A `settings` block of a module that needs a parameter and gets none is not reported; no module in the catalogue has one yet.

## Commands

- `pnpm test apps/client/test/pages.test.ts`: 1 file, 27 passed.
- `bash autobuild/steps/tblk4.sh static`: `typecheck, lint and check: green`.
- `pnpm verify` was not run: the brief leaves it to the gate.
