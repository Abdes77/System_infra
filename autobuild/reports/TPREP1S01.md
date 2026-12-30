STATUS: BLOCKED

TPREP1S01 "The document of a checklist, pure". The code of the step is built. No full `pnpm verify` at exit 0 exists, so the proof the brief and `TPREP1-common.md` ask for is missing.

Why blocked: one unbroken `pnpm verify` needs about two hours on this machine, and the environment ends every process tree after 7,200 s. The run was stopped by the environment at 7,195 s. According to the orchestrator, the step will be corrected and issued again with a verify that runs in parts, and the code put back from the patch.

## What is built

- New package `packages/preparation`: `package.json`, `tsconfig.json`, `src/checklist.ts`, `src/defaults.ts`, `src/index.ts`.
  - The types of design 4.1, `checklistDocSchema`, `parseChecklistDoc` (throws `ChecklistDocError` with issues of path and code), `checklistSha256Input`, `CHECKLIST_LIMITS`.
  - `checkAnswer`, `incomplete`, `sameKeys`.
  - `NEUTRAL_CHECKLISTS` (`neutral.arrival`, `neutral.before_handover`), English and Swedish.
- Tests in `packages/preparation/test/`: `document.test.ts`, `answers.test.ts`, `keys.test.ts` (with the property tests), `defaults.test.ts`, `browser-bundle.test.ts`, helper `docs.ts`.
- Wiring: one line in `tools/checks/layout.mjs`, the entries in `.dependency-cruiser.cjs`, a new importer block in `pnpm-lock.yaml` (no package from outside that was not already in the workspace).

## Done when

| Item | State |
| --- | --- |
| `pnpm test packages/preparation` passes, with the listed cases | green: 5 files, 106 tests |
| property test over generated documents | in `keys.test.ts`, green within the 106 |
| both defaults parse and are complete in both languages | `defaults.test.ts`, green within the 106 |
| browser bundle of `src/index.ts` holds no `node:` module | `browser-bundle.test.ts`, green within the 106 |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0 | green |
| the report has `Verify: exit 0` | not met |

The last run of `node autobuild/steps/tprep1-checks.mjs both 'pnpm test packages/preparation'`:

```
exit 0 in 4 s: pnpm test packages/preparation
exit 0 in 1 s: node tools/verify.mjs --only typecheck
exit 0 in 20 s: node tools/verify.mjs --only lint
exit 0 in 112 s: node tools/verify.mjs --only check
```

Test tenants: before 0, after 0

## The full verify

Stopped by the environment. The last line of `.tmp/TPREP1S01-verify.log` is `verify: pnpm test stopped after 7195.4 s (another phase failed)`. The log holds 9 red tests in 6 files. The run ended before it printed their error messages.

The 6 files run again alone, in one `pnpm test <6 files>`: exit 0, 6 files, 222 of 222 tests (`.tmp/tprep1-red.log`).

| Red test | Alone | Cause as far as the log shows |
| --- | --- | --- |
| `packages/server-admin/test/export-delete/export-delete.test.ts`: "refuses to export or delete a tenant another region serves..." | passes | 5004 ms: the 5 s test timeout; that load caused it is an inference, not confirmed |
| `packages/server/test/intake/sources/airtable-connector.test.ts`: "airtable_signin: none in an output, a detail..." | passes | 5007 ms: the same, not confirmed |
| `packages/server/test/intake/collect.test.ts`: "are at most 100, and say how many more there were" | passes | 5027 ms: the same, not confirmed |
| `packages/server/test/share/wired.test.ts`: "is kept nowhere: no file, no row and no event holds the PDF" | passes | 5008 ms: the same, not confirmed |
| `packages/server-admin/test/restore/imports.test.ts`: "with no hook registered but `intake.stop`..." | passes | fails after 4 ms; a restore hook left registered by another file in the same worker is an inference, not confirmed |
| `packages/server-admin/test/revenue/deletion.test.ts`: "... after staff deleted all ten" | passes | fails after 12 to 17 ms (all four); rows of other files in the platform database, or the clock, is an inference, not confirmed |
| the same file: "... after the automatic deletion deleted all ten" | passes | as above, not confirmed |
| the same file: "a deletion that is stopped before its end and done again keeps the time once" | passes | as above, not confirmed |
| the same file: "two companies of one person of the last 180 days, deleted one after the other" | passes | as above, not confirmed |

No package imports `@erp/preparation`, and it registers nothing. That the 5 new test files can change which files share a worker, and in what order, cannot be ruled out as a trigger.

No full verify at exit 0 exists yet. The test count baseline (`tools/test/count-baseline.json`) is not written, since it is written from a green full run.

## Decisions

Decision: an option key kept its meaning as the brief says; item keys are unique across the whole document, because answers name an item by its key alone.
Decision: keys of sections, items and options follow the pattern of configuration keys, `^[a-z][a-z0-9_]{0,39}$`.
Decision: labels and help follow the rule of `localizedTextSchema` (`en` present, 1 to 200 characters); the package states the rule itself so that it does not depend on `@erp/config`, and a test compares the two.
Decision: the least number of photos of an item holds when the item is required or has been begun (answered, or with a photo); a required photo item asks for at least one.
Decision: `incomplete` takes answers as `{ itemKey, state, value, note, rival? }`; `rival` gives `two_answers`.
Decision: decimals of an answer are counted without trailing zeros; at most 15 whole digits.
Decision: `templateBytes` is 200 * 1024 bytes of the canonical text in UTF-8.
Decision: `photoWhen` and `noteWhen` only on a check, `options` only on a choice, `number` and `reading` only on a number.

## Reuse

`canonicalJson` of `@erp/workflow/canonical`, the `LocalizedText` type of `@erp/i18n/text`, `z.iso.date()` for days, `fast-check` and `esbuild` from the catalog. No registry search and no copied file.

Deviations:
- `AnswerValue` is a string for every kind, and `PhotoScan` repeats the file states of the API contract so that the package does not depend on `@erp/api-contract`.
- The names in the table "What is built on" of `TPREP1-common.md` were not checked with `grep`, as the brief asks; this step uses none of them beyond `zod` and `LocalizedText`.
- `autobuild/steps/tprep1-checks.mjs` and `autobuild/state.json` show as changed in the working tree; this step did not change them.

Skipped: no live check.
