STATUS: DONE

# TIMPUS01b · Limit, setting, and the port of the outside reader

The port exists (`packages/server/src/intake/document-reader.ts`), nothing fills it, and a test, an import rule and the
gate show that no production code takes more than types of `@erp/intake-docs`. The limit `intake.document_pages` and the
setting `documents.sends` are there; a restore loosens neither setting.

## What was built

- **Limit** `documentPages` in `INTAKE_LIMITS`: 50 by default, 0 is none, above 500 counts as 500.
- **Setting** `documents.sends` (`none`, `text`, `all`; default `all`; preset and tenant), `documentSends(aiSends, documents)`
  beside `mayLeave`, texts in both catalogs and in the assistant's, `docs/SETTINGS.md` generated.
- **Restore hook** `intake.stop`: the code for `ai.sends` now goes over both settings and keeps the stricter side of each by itself.
- **Port**: `OutsideReader`, `setOutsideReader` (answers how to undo it), `hasOutsideReader`, `readWithReader`. No reader, or a
  rejected call, is `away`. Every other answer is built anew from known members only, so no `detail` and no unknown member passes;
  what does not fit is `corrupt`. It never rejects.
- **Stand-in** `document-stand-in.ts`: `realReader()`, `scriptedReader(reads, draws?)` (`gives`, `late`, `again`, `rejects`, `'waits'`),
  `PICTURE`, `preparedCuts`.
- **Import rule** `intake-docs-process-only-itself` in `.dependency-cruiser.cjs`; it only forbids.
- `docs/DECISIONS.md`: Q40.482 falls away for this track.

## Done when

1. `node autobuild/steps/timpu-gate.mjs tests packages/server/test/intake/document-reader.test.ts packages/server/test/intake/settings.test.ts packages/server/test/settings-module/registry.test.ts packages/config/test/intake-limits.test.ts`
   (run together with `assistant/setting-card.test.ts`): `Test Files 5 passed (5)`, `Tests 132 passed (132)`, `timpu-gate tests: ok`.
   One of them reads one made-up document of each format with the real parsers: the port refuses nothing of them.
2. `node autobuild/steps/timpu-gate.mjs tests packages/server-admin/test/restore/intake.test.ts`: `Tests 25 passed (25)`,
   `timpu-gate tests: ok`. Two real restores (job and command line) and ten cases of own value and preset for each setting. Run before
   a last change to the comment at the head of `intake/settings.ts`; the whole run covers it again.
3. `timpu-gate outside: ok`, `timpu-gate fences: ok`, `timpu-gate phases: ok`. `phases` was red once: `no-eval` took the words
   "import (docs/..." in a comment of `settings.ts` for a call. The comment was reworded.
4. `Screens owed:` below.

Also run: 33 test files around settings, limits and documents, `Tests 824 passed (824)`. The import rule was tried with two planted
files, one in `packages/server/src`, one in `tools`: `pnpm check:imports` refused the package entry and both paths to `host.ts`. The files are gone.

`timpu-gate.mjs start TIMPUS01b` was run last; its result stands in `.tmp/timpu-verify-TIMPUS01b.*`.

Screens owed: the plan tab of the staff app (`apps/admin/src/views/tenants/plan.tsx`) lists none of the import's limits, so neither
`intake.document_pages`; staff can set it only through `overrides.setLimit`. `docs/HOWTO.md` "Add a limit key", step 3, asks for it; `apps` is
closed to this step. The setting needs no screen of its own: the settings form draws it from the registry.

Measured: checking the largest answer (499,900 lines with a box, 500,000 cells with places) took 240 to 363 ms in four runs, in one
piece, so the event loop stands still for that long.

Reuse: nothing was searched for on npm (rule 14): the port and its checks are this platform's own. The checks resemble `MessageReader` of
`packages/intake-docs/src/process/protocol.ts`, which cannot be used: it is in the folder no server code may reach.

Deviations:
- `DrawnCuts` has one more member than the brief says: `hiddenText: 'none' | 'some' | 'unknown'`. TIMPUR added it on 29 December (its Q40.715,
  on its branch, not in main), and whoever sends a picture to the model must hold back all but `none`. The stand-in answers `unknown`, as TIMPUR does now.
- The choices stand as `none`, `text`, `all`, strictest first, as those of `ai.sends`: the restore compares by that order.
- Three figures more than `DOC_LIMITS` has are checked: cells, items and columns, from the protocol of the package. The test holds them alike too.
- Line numbers, table numbers and counts are held to `maxUnpackedBytes` (104,857,600): `DOC_LIMITS` has no figure for them, and a tighter one could
  refuse a real document.
- Beyond the brief, `corrupt` is also: lines out of order or twice, a table number twice, pages with a gap, over 25 pages of a PDF in a call, over
  5,000,000 characters, a `resume` over 16 kB or for another format than PDF, and nothing read with more to read.
- Two test titles changed because they now cover two settings, and one because there are five limits.

Skipped: nothing. No live check belongs to this step.

## What later steps should know

- `readWithReader` does not end a call that ignores its signal: the clocks are `readDocument`'s own (12 s) and the runner's.
- A page number is checked against 500, not against the pages of this document. Attachment names come through uncut (TIMPUS03b cuts them).
- The test "nothing fills the port" names `setOutsideReader` in one file only: TIMPUS10 changes it when it fills the port.
- `documents.sends` `none` keeps found tables out of the mapping's questions only from TIMPUS04 on; the help text says so already. `intake.documents` is off until then.

Deploy: nothing to run. The settings page gains one field; the port stays empty.

Not verified: the whole `pnpm verify` (started, not awaited); a reading or drawing on a machine outside the server (TIMPUS10).
