# TPREP1S01 review: the document of a checklist, pure

One problem found and repaired. Nothing else needed a change.

## Found and repaired

1. **Low to medium: an issue could carry text a person typed.** `parseChecklistDoc` promises "issues with path and code, never a message with a value", and the comment on `Issue` says it may go into a log. When a member of a language map was not a string, zod's path went on into the map, so the member's name, which is free input, stood in the path: `{ label: { en: 'a', 'Secret Person': 5 } }` gave `sections.0.items.0.label.Secret Person`. The same held for `help`, `number.measure` and the labels of options and sections. The builder's test did not see it, because its wrong label had a string as value.
   - Changed: `packages/preparation/src/checklist.ts`, new `placeOf`: a path ends at the language map (`label`, `help`, `measure`), where the other label issues already stood.
   - Test: `packages/preparation/test/document.test.ts`, "names the language map, never a member of it, when a text is no text". It fails without the repair and passes with it.

## Commands

- Before my change, `node autobuild/steps/tprep1-checks.mjs report TPREP1S01` exited 0: the builder's full verify is real and was of this code.
- After it, `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/preparation'`: tests, typecheck, lint and check each exit 0. `pnpm test packages/preparation`: 5 files, 107 tests passed.
- After it, `tprep1-checks.mjs report TPREP1S01` exited 1, "the code is not the one the full verify saw". That is because of my repair; the script accepts a reviewer's repair once this file exists. I did not run the whole verify again (`TPREP1-common.md`, "For the reviewer"). No other package imports `@erp/preparation`.
- `tools/test/count-baseline.json` is not written again: it comes from a full run only, so it does not know my one new test.

## Checked, no change

- The types against design 4.1, and the limits against section 12 and Q50.105.
- `checkAnswer`, `incomplete` and `sameKeys` against the brief, Q50.101, Q50.105 and Q50.123: numbers without floating point, `not_applicable`, photos set aside, refused or still being checked, no photos possible, two answers, option keys that come back.
- Both default checklists, the property tests, the browser bundle test, the lines in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`, the lockfile (no new package from outside), the entry in `docs/DECISIONS.md`.
- No copied file, no secret, no stub. No frozen contract file and no path under "Do not change" was changed, by the step or by me.

## For later steps

- S05 (saving): `checkAnswer` lets the character U+0000 through in a text and a note (tried for a text, read for the note). PostgreSQL stores it neither in `text` nor in `jsonb`, so the save must refuse or remove it before it writes. The brief of this step does not ask for it, so I left it.
