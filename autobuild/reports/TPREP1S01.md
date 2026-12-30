STATUS: DONE

TPREP1S01 "The document of a checklist, pure" (second issue). The code was put back with `git apply --exclude='autobuild/*' autobuild/failed/TPREP1S01.patch` and `pnpm install --offline`, then compared with the brief. No source or test file needed a repair. Added now: the `docs/DECISIONS.md` entry under "Owns" (the patch did not hold it), the test count baseline and this report. Nothing imports `@erp/preparation` yet.

Verify: exit 0 in 5540 s

Test tenants: before 13, after 13

The full verify ran in its eleven parts, run 1, all on tree `ced9d55385741812`: typecheck, lint, check and test-1 to test-8 each exit 0; "the 8 reports hold all 3323 test files, each once". This run has no `Red run:` line.

## Done when

- `pnpm test packages/preparation` passes with the listed cases. `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/preparation'` gave `exit 0 in 4 s: pnpm test packages/preparation`. The five files are also in the green full verify. The cases are in `answers.test.ts` (every kind right and wrong, limits at the edge and one above, `not_applicable` with and without a note and with `mayNotApply: false`, `photoWhen`, photo set aside, refused and still being checked, no photos possible, two answers) and `document.test.ts` (document limits).
- Property test over generated documents: `keys.test.ts` ("parse, serialise, parse gives the same, and a document keeps its own keys", "a changed kind is always found", "a reused option key is always found"); green in both runs.
- Both defaults parse and are complete in both languages: `defaults.test.ts`; green in both runs.
- The browser bundle of `src/index.ts` holds no `node:` module: `browser-bundle.test.ts` (esbuild); green in both runs.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, in the `both` run and as parts of the full verify.
- Test count: `count.mjs --compare` against the baseline exit 0 (3323 files, 145568 tests; 108 added, none lost), then `--write`. 106 of the added tests are this package's; the other two are one case of `tools/test/vitest-projects.test.ts` for the new package and one of `packages/server/test/reports/as-person.test.ts`, which this step did not touch.

## The red tests of the first issue

The first run (before this issue) had 9 red tests in 6 files and was stopped by the environment at 7,195 s. In this issue's full verify all six files passed, none was red:

- `server-admin/test/export-delete/export-delete` (1 test, 5.0 s time limit)
- `server/test/intake/sources/airtable-connector` (1 test, 5.0 s time limit)
- `server/test/intake/collect` (1 test, 5.0 s time limit)
- `server/test/share/wired` (1 test, 5.0 s time limit)
- `server-admin/test/restore/imports` (1 test, cause not confirmed)
- `server-admin/test/revenue/deletion` (4 tests, cause not confirmed)

None was red again, so no cause was looked for further.

## What is built on (the table of `TPREP1-common.md`, checked with `grep`)

The names were found. These differ from what the table suggests:

- `PageFrame` and `FormDrawer` are not in `@erp/ui`. They are client parts in `apps/client/src/views/settings/parts/`. This matters for the screen steps.
- `registerShellEntries` is in `packages/server/src/shell/registry.ts`.

The other files and names (`comments/store.ts`, `holdReadable`, `mayWrite`, `commitChange`, `claimCommand`, `completeCommand`, the files modules, `safePicture`, `buildDocument`, `renderPdf`, `defineJob`, `onEvent`, `registerRestoreReplay`, `secret-box.ts`, `registerRecordPanel`, `@dnd-kit/core` in the catalog) exist. This step uses only `zod` and the `LocalizedText` type.

## Decisions

Decision: an option key kept its meaning as the brief says; item keys are unique across the whole document, because answers name an item by its key alone.
Decision: keys of sections, items and options follow the pattern of configuration keys, `^[a-z][a-z0-9_]{0,39}$`.
Decision: labels and help follow the rule of `localizedTextSchema` (`en` present, 1 to 200 characters); the package states the rule itself so that it does not depend on `@erp/config`, and a test compares the two.
Decision: the least number of photos of an item holds when the item is required or has been begun (answered, or with a photo); a required photo item asks for at least one.
Decision: `incomplete` takes answers as `{ itemKey, state, value, note, rival? }`; `rival` gives `two_answers`.
Decision: decimals of an answer are counted without trailing zeros; at most 15 whole digits.
Decision: `templateBytes` is 200 * 1024 bytes of the canonical text in UTF-8.
Decision: `photoWhen` and `noteWhen` only on a check, `options` only on a choice, `number` and `reading` only on a number.

## Existing code used

`canonicalJson` of `@erp/workflow/canonical`, the `LocalizedText` type of `@erp/i18n/text`, `z.iso.date()` for days, `fast-check` and `esbuild` from the catalog. No registry search and no copied file.

Deviations:
- `AnswerValue` is a string for every kind, and `PhotoScan` repeats the file states of the API contract so that the package does not depend on `@erp/api-contract`.
- `.dependency-cruiser.cjs`: besides its two allowed imports, the package gets `@erp/script-sdk` from the general loop, as every folder outside the named exceptions does.
- `autobuild/state.json` shows as changed in the working tree; this step did not change it.

Skipped: no live check.
