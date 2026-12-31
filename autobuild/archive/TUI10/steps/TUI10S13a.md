# TUI10S13a · Report parameters and report export

Depends on: TUI10S08, TUI10S12. Requirements: QU10.9, QU10.12, QU10.14 of `autobuild/SPEC.md`.

## Gate note

`pnpm verify` takes longer than the gate's 1,000 s here, so the gate runs `node autobuild/steps/tui10-checks.mjs verified TUI10S13a`, the report's lines, and the step's tests with typecheck, lint and check beside them (`autobuild/COORDINATION.md` section 7).
Work in this order: the step's tests, `node autobuild/steps/tui10-checks.mjs beside <its paths>`, the other checks under "Done when", the report, and last one full verify (`pg_ctlcluster 16 main start` first): `node autobuild/steps/tui10-checks.mjs start TUI10S13a verify`. Do not wait for it (chain A, 29 December 2026): write `Verify: running` into the report and end, changing nothing more. The track session waits, and only it replaces the line with `Verify: exit 0 in <n> s` as the log says; a red run goes to a new agent with the log. The log counts only for the code it ran on; after a green verify on an unchanged tree you run nothing again.
Red: repair the cause and start again. When every red file is untouched by this step and green alone (`pnpm test <file>`), write each with its error under `Finding:` and run the same verify in parts, `node autobuild/steps/tui10-checks.mjs start TUI10S13a parts` (typecheck, lint, check, then the tests in thirds, one after the other; all must exit 0; line `Verify: exit 0 in <n> s (parts)`). Three runs at most, then `STATUS: BLOCKED`.
**Reviewer:** changed nothing outside `autobuild/` and `docs/`: no verify, the builder's log holds. Changed code: start one run, without waiting for it in the same way (`Verify: running`), with the kind `review-verify` (or `review-parts` by the same rule) and its `Verify:` line in `TUI10S13a.review.md`.
A full verify, a browser run, a seed and a KPI run each run alone: they share the database, the ports and the time limits. No limit is raised for a loaded machine.

## Where this starts

The first attempt (TUI10S13) built and tested both blocks and stopped at one test: the settings form shows a union as JSON text, and the widget for it was planned for S16. That widget now belongs to this step. Its work was taken out of the tree: put it back first with `git apply --binary autobuild/failed/TUI10S13.patch` and read `autobuild/reports/TUI10S13.md`; its lines in `docs/DECISIONS.md` and its pictures count for this step. Then build the widget, run everything under "Done when" again and write a report of its own.

## Outcome

At the top of a report page people choose the period, a record, a choice, a colleague, a text or a number, and every block follows. With one press they get what they see as PDF or spreadsheet, watch until it is ready, and load it now or later from "My files".

## Read

- autobuild/SPEC.md: "Requirements" (QU10.9, QU10.12, QU10.14), "Screens at a glance", "Rules for every step"
- autobuild/SPEC.md, "Sizes, read from the mock-ups"; a board of autobuild/designs/vanyre/mockups only for a doubt
- packages/blocks/src/blocks/report.table/** and packages/blocks/src/report/**; packages/print/src/report/settings/{params,export}.ts, periods.ts
- packages/blocks/src/fields/{FieldInput,UserPicker}.tsx; packages/blocks/src/document/RecordSearch.tsx (the search for a record item); packages/blocks/src/hooks.ts `usePageScope`, `useReports`, `useOutputs`; packages/blocks/src/blocks/print.button/** (the states)
- packages/server/src/procedures/reports.ts `REPORTS_EXPORT_REFUSALS`; packages/server/src/jobs/reports-export.ts (failure codes); packages/i18n/locales/en.json `reports`

## Owns

- packages/print/src/report/periods.ts (`withInitialPeriods` alone) with packages/print/test/report/range.test.ts and packages/runtime/test/render/initial-vars.test.tsx; a line in `packages/blocks/test/page-rest.test.ts` (content), `packages/builder/test/forms/settings-form.test.tsx` and `STANDARD` with its counts in `tools/ai/test/block-catalogue.test.ts`
- packages/blocks/src/blocks/report.{params,export}/** (new), standard.ts; packages/blocks/test/report/{params,export}.test.tsx (new); e2e/fixtures/gallery/report.json; texts `reports:{params,export}.*`; the AI catalogue; docs/BLOCKS.md

- packages/builder/src/forms/{schema.ts,SettingsForm.tsx} (`widgetOf`, `operandBranches`) for the widget `union`; packages/builder/test/forms/**; texts `builder:forms.union.*`

## Do not change

What the step's `protect` list holds. Above all: the frozen contract tests, `docs/contracts`, `tools/checks`, existing browser specs, the blocks `form` and `detail` (TUI09), the shell, the navigation and the tokens (TUI01).

## Interfaces

- **Period:** a select of the seven periods, "All time" and "Own dates"; own dates show two date inputs. A start after the end, or half a date, sets nothing; the field's error says which period still applies ("Still shown: 1 to 31 December 2026"), and that is what is exported. A chosen period sets both variables in one go, so blocks ask once. The select shows the period that fits the two dates today, else "Own dates".
- Start values come from the page (S05); the bar never sets a variable by itself when it opens. "Reset" shows when something differs from them. An item whose type or field is not visible, or whose variable the page does not declare, is left out.
- **A variable the page does not declare is never set** (found in S05, read from the code): today `withInitialPeriods` puts the initial period into two names `vars` does not hold, `useReports()` sends them and `reports.export` refuses the whole export (`vars.<name>` `invalid`). It passes over a period item one of whose two names is no own member of `vars`; page, prefetch and file call the same function and give it every declared name, so all three stay equal. The case of range.test.ts that starts from `{}` pinned the old reading and changes, with a line in `docs/DECISIONS.md`. The refusal of the server stays as it is.
- A `role="search"` region "Filters"; changes are not announced twice: the blocks' own states speak.
- **Export:** feature `reports.export` (the literal in the definition). It sends every variable of the page as it is now, empty ones too, so "All time" is all time in the file (S04). While the file is made both buttons are off. Ready: one download by itself, then "Download" and the link "My files" (`/outputs`, an ordinary link). Both buttons are plain ones, no `MainAction`: the state stands beside them. What follows an `await` belongs to the person who pressed: the download goes through `useOutputs().download`, which refuses for anybody signed in after them (a case).
- A refusal by `issues` (`pageId.too_many`, `vars.invalid`, …) and a failure by code (`report_too_large`, …): `reports:error.*`; an unknown one reads as `renderer_failed`. Notices as text under the state. Without `print.templates` it works the same.
- Widget `union`: an `anyOf` or `oneOf` of objects that share one property whose schema is a `const` or an `enum` of texts in each (`report.params` has one branch for both `text` and `number`), no text twice: a select of the kinds, then the fields of the chosen one; changing the kind keeps the members both have. Anything else stays as today. `operand` stays first, and with it the source of `print.barcode`: three objects of one property each, which the form already sets.

## Done when

- the widget: each kind of `report.params` and of `print.image` set by hand, a change of kind, stored settings open unchanged, `print.barcode` as before; the assertion of `settings-form.test.tsx` (no JSON fallback) stands as it was
- `node autobuild/steps/tui10-checks.mjs beside packages/blocks/test/report packages/blocks/test/standard.test.ts packages/blocks/test/page-rest.test.ts packages/blocks/test/setting-ties.test.ts packages/builder/test/forms tools/bundle/test packages/blocks/test/use-reports.test.tsx packages/print/test/report packages/runtime/test/render packages/server/test/reports packages/server/test/ai/builder-help.test.ts tools/ai/test tools/seed/gallery.test.ts packages/i18n/test` exits 0, with the cases named here
- parameters: each kind set and cleared, each period on 1 March, 31 December and in a leap year in two zones, two bars over one variable, the wait after typing, the phone fold with its number, a wrong date, keyboard, right to left
- export: one and two formats, each state, each refusal and failure, notices, leaving the page while it runs, a second export after the first, no exports in the runtime, the builder's preview (`print_preview`)
- what is sent equals what the page shows: for a period, "All time", cleared dates, after a wrong date; on a page whose bar names one or two undeclared variables the export goes through, and page and file show the same rows
- `Seen:` says what you corrected after looking at the running app at 1440 and 390 px. The pictures `report-filters`, `report-export` stand in `autobuild/reports/TUI10-screens/`: add their entries to `shots.ts` there (the form is in the head of autobuild/steps/tui10-shoot.ts), start `pnpm dev:stack --target e2e` (first `node tools/e2e/reset.mjs`, then `--no-seed`), take them with `node autobuild/steps/tui10-checks.mjs shoot <names>`, stop the stack
- `node autobuild/steps/tui10-checks.mjs shell TUI10S13a` exits 0 and its figure stands under `Shell:` (SPEC, "Room of the first load": without the chunk groups `contracts` and `settings` this step reads about 350.1 kB; are they not in `apps/client/vite.config.ts` when you start, `STATUS: BLOCKED`)
- the report has the lines `Shell:`, `Seen:`
- last: the full verify of the gate note, its `Verify:` line in the report

## Out of scope

- parameters in the address; saving a choice for a person (part 47); the notification; scheduled exports

## Rules that hold in every step

Git only to read; never `autobuild/ab.mjs`, `playwright install` or another agent. No limit raised, no test skipped, retried or loosened; no `autobuild/UI_DEFERRED.md` row. Look for existing code and blocks first (`autobuild/RULES.md` 14 to 17). Data only through the hooks of `@erp/blocks`; no right worked out on the screen; what a person may not see is not named, not counted, not hinted at; an error's text comes from the catalog by its code, never from the server's message.
Texts in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; `start/end`; colours from tokens; controls 36 px, on the phone 44 px; sizes from the SPEC's table "Sizes, read from the mock-ups"; `import()` for heavy parts. fast-check 5: every `fc.assert` is awaited or returned. A procedure proven missing or wrong and not named here: write the proof in the report under `Defect:`, do not build around it.
Report `autobuild/reports/TUI10S13a.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each entry `Finding:`, `Defect:`, `Seen:`, `Shell:`, `Deviation:` on one line of its own, so that later steps can grep it. Every default you take: one line `- TUI10S13a: ...` in `docs/DECISIONS.md` under the last heading that starts "Final build, track TUI10" (the file is 6 MB, find it with `grep -n`). Stop every server you started.
