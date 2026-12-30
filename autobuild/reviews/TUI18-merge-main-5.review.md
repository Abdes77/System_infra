# TUI18: independent review of the fifth merge of main (80497f2123, main e7da8fba1, first parent edf0541dc) and a777f81740

Verdict: ACCEPTED. No MUST, one SHOULD. By an agent that did not see the work; read-only on the repository. Reviewed the same way: the three small merges 8acb07e38 (main 13d894911), 35bbf8a7a (main 18e051dd6), 4cf792d42 (main 79c123d8e).

## Findings

**SHOULD 1. The inbox pages name the wrong reason when a trial has ended.** `packages/i18n/locales/en.json` line 7749 (`channels.readOnly`), line 7761 (`channels.errors.TENANT_READ_ONLY`), the same keys in `ar-XB.json`, and the comment in line 1 of `apps/client/src/views/settings/inbox-setup/parts/read-only.tsx`.
- Reason: both texts say "read-only until the payment is made". TUI08 now tells the two causes of the stage `restricted` apart (`apps/client/src/views/billing/read-only-reason.ts`): after an ended trial its banner and its toast say "The trial has ended". Our note under the off buttons, and the words of a refused save, stand on the same screen and speak of a payment. No conflict and no test shows it.
- Repair: words without a cause, as main's `shell.moduleSettings.readOnly` has them ("This workspace is read-only, so nothing can be changed here."), in both catalogs and the comment. The banner above gives the cause.
- Main has the same old words in `records.chat.error.readOnly` and `builder.assist.error.readOnly`: main's own, not this track's.

## Open before joining main (named by the author, confirmed here; no fault of the merge)

- K6: 350.60 kB by the author's reading, the limit is 350. Neither merge nor track changed the limit. The relief the record calls "TUI08's pull request" is not #232, which this merge already holds, but a second one that is still to come (board, order 1068). The merged `autobuild/kpi.json` is main's file (348.26 kB, pass), so it does not show the miss.
- The diagnosis edf0541dc has to come out (lint). `docs/acceptance/suites.json` is main's by `docs/HOWTO.md` ("After merging main", step 2); that step also asks for the track's own suites again. The full `pnpm verify`, `test:e2e`, `test:a11y` and K1 have no run on this merge.

## Compared

- **Every path against both parents and the base.** Merge 5: 21,410 the same on both sides, 1,150 main only, 289 track only, 25 both; 0 exceptions in the first three. 8acb07e38: 21,562 / 7 / 312 / 3; 35bbf8a7a: 21,547 / 158 / 303 / 11; 4cf792d42: 21,694 / 9 / 313 / 1. The one exception in all four: `autobuild/handoff/TUI18/HANDOVER.md`, deleted in 8acb07e38 as its own title and step 3 say.
- **Files both changed, line by line.** Missing or back only: the page list in the comment of `router.tsx` (joined into one line), the rows of `entries.test.ts` (joined), the floors (raised), `docs/acceptance/suites.json` and `autobuild/kpi.json` (main's file, byte for byte; in 8acb07e38 `kpi.json` is the track's newer reading and main's row stands in `KPI_LOG.md`), and the head and totals of the count baseline.
- **Catalogs by value.** `en` and `ar-XB`: 6,889 keys each after merge 5 (base 4,757, track 5,671, main 5,975), 0 exceptions; the three small merges 0 too.
- **`tools/test/count-baseline.json` file by file.** 3,384 files, 148,570 tests, 86 skipped; the sums fit; 0 exceptions in four merges; no file below either side; every file named exists.
- **By hand.** `router.tsx`: main's code whole, and our three pages in the comment. `fields/index.ts`: all exports of both sides. `entries.test.ts`: every row agrees with the 24 registered shell entries and the sort (order, then key: `channels` before `imports` at 92; `usage` 25, `modules` 55); no key or address twice.
- **Floors.** `playwright --list` on copies outside the repository: merge 260 and 61, main 254 and 60, track 241 and 47. Both floors are above either side; no time limit changed.
- **Checks.** `.dependency-cruiser.cjs` holds main's `blocks-formula-server` and our rules for the chat; `.github`, `vitest.config.ts`, `tools/contract-frozen.json` and `THIRD_PARTY.md` are main's. On a copy outside the repository exit 0: layout, design-colors, literal-text, imports, logical-css, no-crm-code, markers, licences, e2e-gate, frozen, and the security line of `BUILD_REPORT.md`.
- **Silent conflicts.** Read with the track's code: main's changes to `api.ts`, `host.ts`, `outgoing.ts`, `root.tsx`, the hooks and `format.ts` of blocks, i18n, `allowance.ts`, the shell, `settings.module.list`, the assistant's rules and screens, the seed (acme keeps our two keys, `nordic` is new). Only SHOULD 1 came out. TIMPVG touches none of the track's code.
- **Isolation, sign-in, permissions, money.** Against main the merge differs in `packages/server/src`, the contract, `packages/db`, `permissions`, `config`, `runtime` and `server-admin` only in four files of the track (`procedures/inbox.ts`, `procedures/knowledge.ts`, `assistant/rules/inbox.ts`, contract `inbox.ts`), each the track's own version. Main's migrations, `signup-code.ts`, `allowance.ts` and isolation tests are main's byte for byte.
- **a777f81740.** True: `ai.sends` is `tenantEditable` in the module `knowledge`, which `/settings/modules/knowledge` shows.

## Not checked

No test, build, typecheck, database or KPI run: the 350.60 kB and the green runs are the author's word. Main's own new code only where it meets the track. The lines both sides added to the large documents were compared by script, not read for sense.
