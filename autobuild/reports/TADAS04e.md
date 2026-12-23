STATUS: DONE

TADAS04e, "[free] Place names in English": `englishPlace` with its closed table for US, CA, MX and ES.

Verify: exit 0 in 1417 s (1562 test files, 61178 tests)

## Done when

- `place-names.test.ts` covers every row of the table of the rules; all 51 states by letters, English and Spanish name; a form that stands for two names (refused); an unknown name in US, CA, MX, ES and GB; every place the cases expect (`expected.place` and the quotes that hold).
  `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/place-names.test.ts packages/server/test/advertising/planner/imports.test.ts` in the main checkout: 2 files, 81 tests passed, `tada-checks tests: ok`. Every case place gets a name, so the test's list of stated nulls is empty.
- No form twice within a kind and country, but those the test names as ambiguous (`US regions carolina`, `US regions dakota`): a test of the same file, in the same run.
- Gate commands, in the main checkout: `tada-checks.mjs free`: ok. `tada-checks.mjs scope`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`. `tada-checks.mjs report` and `verified` are run on this report, after it was written.
- `save TADAS04e`: the line above, `autobuild/reports/TADAS04e.verify.json`.

Files:

- `packages/server/src/advertising/planner/place-names.ts` (new)
- `packages/server/src/advertising/planner/words/place-names.json` (new)
- `packages/server/test/advertising/planner/place-names.test.ts` (new)
- `docs/DECISIONS.md` (two TADAS04e lines)

How the lists were checked against each other: the test holds its own table of the 51 states (letters, English, Spanish), written apart from the data file, and compares the two. It also checks that every English name and every other form of the table maps back to its English name, and that no form appears twice within a kind and country except the two ambiguous ones (so no Spanish form is another listed name's English name).

Rule 14: the brief settles it (own lists, no download, no file copied), so no search was made; `comparable` of `@erp/knowledge` is reused.

Provides: `englishPlace` and `interface Place`, in `packages/server/src/advertising/planner/place-names.ts`:

- `englishPlace(place: { country: string; region: string | null; city: string | null; postalCode: string | null }): Place | null`
- `interface Place { region: string | null; city: string | null; postalCode: string | null }`

Size: 63 lines of code and 311 of data + 193 of tests.

Deviations:

- The step was built in a second worktree; the orchestrator copied the files unchanged into the main checkout and made `save TADAS04e` there, not the builder.
- "Carolina" and "Dakota" are written under both states of their name: the real ambiguous forms that the "stands for two names" rule and its test use.
- Forms that are not certain are left out: bare "México" as a Mexican region; "San Luis", "San Pablo" and "San Agustín" in the US; "Juárez" and "Jalapa" in Mexico.
- "All regions" of Spain are the 17 autonomous communities plus Ceuta and Melilla; a province given as the region gives none.
- The lists hold 81 Mexican and 66 Spanish cities, from the builder's own knowledge. More than 60 each makes it likely that the 60 largest are covered, but they were not checked against a published ranking.
- `imports.test.ts` belongs to TADAS04a and is unchanged; the gate of this step runs it.

Skipped: none.
