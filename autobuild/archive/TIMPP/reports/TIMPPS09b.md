STATUS: DONE

# TIMPPS09b: hostile input

Eight faults found in our three functions, plus one search made cheaper; all repaired in `packages/intake/src/profile.ts`, `profile-match.ts` and `profile-plan.ts`. New: `packages/intake/test/profile-edge.test.ts`, 25 titles `edge: ...`.

Verify: exit 0
Verify time: 1423 s

The verify ran from 00:42 to 01:05 UTC on 24 December, after a rebuild of `erp_test`; no code, test or document was changed after it, only this report was written. Last lines: `verify: ok in 1422.6 s`, `exit 0`; 65,960 tests passed, 48 skipped (none in our files), 1,636 test files passed.

## Done when

- **`pnpm verify` exits 0**: above.
- **`profile-edge.test.ts` with at least 12 titles**: 25 passed, in the step's check and in the full verify. **Earlier tests unchanged**: `git diff HEAD --stat -- packages/intake/test tools templates` is empty. The step's test command: `Tests 2522 passed (2522)`, `2522 tests, every label counted`, exit 0. `surface.test.ts`: 3 passed.
- **`pnpm exec tsx tools/kpi/crm-exports.ts --print --gate`**: exit 0.
- **The report's parts**: below.
- Also run: browser bundle (esbuild), M15 word check, surface check: exit 0 each. `--only typecheck`, `--only lint`, `--only check`: exit 0 each.

Figures before: READINGS {"hubspot":{"recognised":100,"wrong":0,"rows":100,"columns":100},"pipedrive":{"recognised":100,"wrong":0,"rows":100,"columns":100},"salesforce":{"recognised":100,"wrong":0,"rows":100,"columns":100},"zoho-crm":{"recognised":100,"wrong":0,"rows":100,"columns":100},"jobber":{"recognised":100,"wrong":0,"rows":100,"columns":100},"google-contacts":{"recognised":100,"wrong":0,"rows":100,"columns":100},"outlook-contacts":{"recognised":100,"wrong":0,"rows":100,"columns":100},"vcard":{"recognised":100,"wrong":0,"rows":100,"columns":100},"all":{"recognised":100,"wrong":0,"rows":100,"columns":100},"unread":[],"noProfile":[]}

Figures after: READINGS {"hubspot":{"recognised":100,"wrong":0,"rows":100,"columns":100},"pipedrive":{"recognised":100,"wrong":0,"rows":100,"columns":100},"salesforce":{"recognised":100,"wrong":0,"rows":100,"columns":100},"zoho-crm":{"recognised":100,"wrong":0,"rows":100,"columns":100},"jobber":{"recognised":100,"wrong":0,"rows":100,"columns":100},"google-contacts":{"recognised":100,"wrong":0,"rows":100,"columns":100},"outlook-contacts":{"recognised":100,"wrong":0,"rows":100,"columns":100},"vcard":{"recognised":100,"wrong":0,"rows":100,"columns":100},"all":{"recognised":100,"wrong":0,"rows":100,"columns":100},"unread":[],"noProfile":[]}

## Repaired:

Numbers 1 to 7 have a test that fails on the code as it was: I put the three old files back and ran the new test file, and 8 of the 25 tests failed (number 4 has two).

1. **A plan that cannot be applied (`duplicate_target`).** Two new keys of 40 signs, both taken in the workspace by another type, were cut to the same `..._2`. The second now gets `_3`.
2. **A plan that cannot be applied (`match_field_unknown`).** A match by a workspace field with the key `ownerId` counted as filled by the owner of the record. It is now a match by link.
3. **A lost word, unsaid.** The word `__proto__` alone, as a choice other columns decide, beside a row without a word: no value and no issue. It is now `unknown_option`.
4. **Names over 10,000 signs.** Our functions did not follow the rule of the rest of the package. An alias or header of signs that each stand for 18 letters made `safeParse` throw `Invalid string length`; a file name of 65,000 signs took 6.7 s. They are now no name, for the schema too.
5. **Long cells in an override.** 500 combinations of 100,000 such signs took 191 s. A choice whose combinations hold more text than a plan can is now left out at once, its columns open.
6. **One giant table name emptied the plan.** With a name of 600,000 signs every other object was dropped to fit the size. Such a table is now `type_unknown` and the others stay.
7. **An exception for a cell that is no text** (`trim is not a function`). It now counts as empty, as in `detectColumns`. No reader gives such a cell.
8. **Time: 50 tables of 500 columns and 1,000 rows.** 10.6 and 11.2 s in two of the measured shapes, over the 10 s of the brief. Now 4.1 to 5.7 s for the same shapes on an idle machine. Columns are looked up instead of searched, and each field is checked against only what it names.

The search for the file's own spelling of an option the workspace lacks compared every word with every cell. It now reads the column once, and at most 200 words of it. This is no proven fault: its test also passes on the old code.

## Probed:

1. **Sizes and names.** Each size of B8 at its limit is accepted and used to the last entry; each one over is refused. `__proto__`, `constructor`, `toString` as header, table, type, field, option, id and override word: right values. An own key `__proto__` at every depth of a profile: refused.
2. **Headers.** Of 498 headers that are one, the first is used and the others are open. Headers of signs alone name no group. Of two tables with one name, neither is planned and both are `type_unknown`.
3. **Senseless profiles and workspaces.** A circle is cut once and the cut link is open; all tables left out gives an empty plan; no targets, no fields, keys twice, empty keys, hints of any kind: always a valid plan. Id link to a table without an id, empty map, two words that are one: as the rules say.
4. **Overrides.** 2,000 rows over up to 490 hostile combinations against a plain reading of the rule: no row won or lost wrongly. A row without a value always has a key that means several things, and says `unknown_option`. 500 combinations up to the last bytes of a plan are kept; one combination or one sign a cell more leaves the field out, columns open.
5. **Frozen input** is enough. An answer taken apart by the caller changes neither the profile nor the next answer.
6. **Time.** Number 8 above. A harder shape (every field a choice of distinct words with missing options): 7.8 s now; not measured on the old code.
7. **Cell content.** None in `open`, in `planIssues` or in the exception found. The plan holds words by design. The `path` of a `profileSchema` error may hold a word of a map, as with `planSchema`; its comment now says so.
- **Random inputs (scratch script, not committed).** About 697,000 profiles with exports and workspaces, of which about 451,000 passed the schema and were run: no exception, invalid plan, lost table or lost column. In 142,863 of them the old and new answers were compared: they differ in 33, and the examples printed were all of repairs 1, 2 and 3.

**Kept, for the owner of rule 3 to judge:** a choice that other columns decide makes a new option of an unknown own word even when the profile's field says `other: 'empty'` or `'error'`. TIMPPS02b's rule 3 says so. All 69 choices in the shipped profiles say `new`, so nothing is affected today.

## Test findings:

None in the existing tests or fixtures. Two limits of the new tests, for the reviewer:

- The 10 s test takes the better of two runs, the first being the warm-up, and also passes on the old code: its shape is not the slowest one measured.
- `speed: 100 tables of 500 columns against 40 profiles` (TIMPPS02a, limit 2 s) failed at 2.2 to 2.6 s with an intermediate version of mine. That version was replaced; the test passes in the step's check and in the verify.

## Diff of `surface.test.ts` since the merge

Empty: `git diff 6dbd4b537 -- packages/intake/test/surface.test.ts` prints nothing. Our names have been in it since TIMPPS02b.

Deviations: none from the brief. Five lines were added to `docs/DECISIONS.md` in the section of this track. Rule 14: no search was needed, the step repairs our own code; no dependency added, nothing copied.

Skipped: none.
