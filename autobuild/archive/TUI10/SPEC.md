# TUI10: documents and reports

Part 59, priority 1, chain D (taken over from chain A on 24 December 2026), branch `claude/final-build-tui10-d`. Owner's words above this file: `docs/REQUIREMENTS.md` sections 4.1, 21, 23.
Design: `docs/design/part-10.md` 4.2 and 4.3 (screens), 2.13 to 2.27 (rules). Look: `autobuild/designs/vanyre/BRIEF.md` and its mock-ups 26
`BlockOverview` (figures, charts), 13 `ShellDesktop` (lists), 19 `NavBottomMobile` (lists on the phone), 28 `DesignClient` (settings). The preview of a document
and the tables of a report have no mock-up: they are built from the same cards, tables and tokens. Rows 70 to 76 and 199 of `autobuild/UI_DEFERRED.md` are this track; the row of TS9C (`TotalsNote`) is not.

## What people get

A person opens a document of a record, sees it as it will be printed, and downloads the PDF. Every file they asked for stands seven days in "My files", from
where they download it or attach it to a record. On a report page they choose the period, the customer or the colleague at the top and see tables, cross tables, charts, comparisons and lists,
and export the page as PDF or spreadsheet. Whoever builds the app starts a print template, an e-mail template or a report page from a menu and sees a draft document with a real record before it is published.

## What stands in main and is extended, never built twice

| Part | Where |
| --- | --- |
| Procedures `print.templates/preview/render/emailPreview/outputGet/outputList/outputDownload/outputAttach`, `reports.export` | `packages/api-contract/src/contract/{print,reports}.ts`, `packages/server/src/procedures/{print,reports}.ts` |
| Copy rule of a file (owner, permissions version, record read again, 60 second link; its hole is DU10.7) | `packages/server/src/print/outputs.ts` (`copyAllowed`), permissions.md section 5.2 |
| Definitions (settings, needs, print, sheet) of 14 `print.*` types, `email.document` and 7 `report.*` types | `packages/print/src/{blocks,report}/`, settings alone at `@erp/print/blocks/settings`, `@erp/print/report/settings` |
| HTML of a document with its own content policy; `chartSvg`; formats | `packages/print/src/{html,svg}/`, `format.ts` |
| Hooks `usePrint` (`useTemplates`, `usePreview`, `render`, `useOutput`, `download`, `useEmailPreview`), `useReports().exportPage` | `packages/blocks/src/hooks.ts`, `packages/runtime/src/data/{print,reports}.ts` |
| `useTotals` with `thenBy`, `useRecords`, `useLabels`, `usePeople`, `usePeopleNames`, `usePageScope().setVariable` | the same |
| Texts `print:state/error/notice.*`, `print:attachNotice`, `print:myFiles`, `reports:error/export/notice.*`, labels `records:print.*`, `records:report.*` | `packages/i18n/locales/en.json` |
| Notification `report.ready`, link `/outputs` | `packages/server/src/notifications/kinds.ts` |
| Feature keys `print.templates`, `print.emails`, `reports.pages`, `reports.export` (all off unless granted) | `packages/config/src/features.ts` |

No screen of any of it existed at the start. No migration, no online step, no new feature key, no new procedure. If one turns out to be needed, it takes a number of the block 59NN.

## Changed against the starting spec

1. **Block folders.** The design's folders `blocks/print/` and `blocks/report/` break `packages/blocks/test/standard.test.ts` (one folder per type, named as the type). So `blocks/print.button/`, `blocks/print.document/`, `blocks/email.document/`, `blocks/report.table/` and so on; what they share stands in `packages/blocks/src/{document,report}/`.
2. **The 13 inner print blocks** (`print.text` to `print.pageNumber`) are registered for the builder and the AI catalogue only (`packages/blocks/src/template-parts/`, entry `@erp/blocks/template-parts`), so that 13 settings schemas stay out of the first load.
3. **Repairs found** (see "Defects"): what files and answers say about hidden fields; files and e-mail previews without `print.templates`; language of the e-mail preview; settings that keep words about a field the configuration took out; a file that outlives a change of unit or group.
4. **Initial period.** The runtime sets it when the page opens, not the parameter bar after its first draw: else every block of the page first asks for all years.
5. **"New page" menu.** The page editor has no way to add a page today. The three starters come as one menu; an empty page is not offered (told to the chain session).
6. **A page opens only when it is linked** (`render/reach.ts`). So a draft template is seen in the builder's panel "Document preview", and the starter of a report page can put it in the menu.
7. **`report.params` items** and the source of `print.image` are unions, which the settings form shows as JSON text. The form gains a widget for a union with one naming member. (The source of `print.barcode` has the operand editor already.)
8. The browser tests of rows 73 and 76 (five files) are one file under `e2e/a11y/`, which `test:e2e` and `test:a11y` both run, and two small ones under `e2e/print/`, for the wall of the frame and for the margins of header and footer (S18). What of the rows they do not walk stands in "Rows 73 and 76".

## Defects found in existing code, repaired by cause

| Id | Defect | Step |
| --- | --- | --- |
| DU10.1 | `print.preview` answers `strictProblems`, the ids of the fields hidden from the caller, to everyone who may print a `legal` template. Now only to a holder of `config.edit.pages` | S02 |
| DU10.2 | `print.outputGet` and `outputList` answer `reports:notice.hidden` with the number of hidden fields: a member learns that there is something, and how much | S02 |
| DU10.3 | A report file is built from the page as stored (`pagesAsStored`), not from the page the person sees. It writes the builder's heading of a hidden measure or calculated column, title and empty headings of a block that groups, limits, filters or measures by a hidden field, and shows no rows where the page only drops a hidden sort | S04 |
| DU10.4 | `usePrint()` is null without `print.templates`: a company with only `reports.export` gets no state and no download of its export, one with only `print.emails` no preview | S05 |
| DU10.5 | `useEmailPreview` hides its error, never asks for a template without a record type, and `print.emailPreview` takes the browser's language and UTC instead of the page's language and zone | S05 |
| DU10.6 | The configuration takes a hidden measure out of a report table but leaves what is made of it: the calculated column with its heading and formula (formulas name measures there, not fields), the sort by it, the total of a taken print column. `config.resolved` and the copy on the device carry these words, and a list that lost its last entry no longer fits the block, so the member reads "cannot be shown" | S03 |
| DU10.7 | The copy rule compares the permissions version without the person's units, groups and colleagues (`attributesHash`), at all five places of the print path; permissions.md 7.5 counts them. Someone moved out of a unit can load the old unit's report for up to seven days | S02 |
| DU10.8 | "All time" on the page is this month in the file: `buildReport` puts the initial period into variables that were sent as empty | S04 |
| DU10.9 | A report file writes the raw id of a referenced record or person whose name the person may not read | S04 |
| DU10.10 | A calendar, list, detail or form whose every source, column or section names a hidden field stays in the configuration with an empty list its settings refuse, so the member reads "cannot be shown" (found by TUI09, board order 306). Beside it, from the review of S03: a tied setting of the wrong shape keeps the key of a hidden measure, and a path through references is cut at a hidden step | S06a |
| DU10.12 | A page of which hidden fields or roles left only layout stays with its menu entry; a button, a row or a card to a page the person does not get is drawn and says "not found" or nothing (review of S06a; design part 19, 2.31, and configuration.md 5.7) | S06b, S06c |
| DU10.14 | The blocks of a tab that hidden fields took are still sent; a print button is sent with the id of a template the person does not get (review of S06b); a document or e-mail hidden by a refusal comes back when a later read fails otherwise (question of the chain, by reading) | S06d |
| DU10.13 | A company with `print.emails` alone gets an e-mail with an empty body and no inner block in the builder, because they all carry `print.templates` (review of S07; design part 10, section 7) | S09 |
| DU10.11 | The PDF prints header and footer without the side margins; the preview shows them inside (found in S06) | S18 |

Sound as they are: who may read a preview (the page of the caller's configuration, the record through their store), `needExport`, the export built as the person, `records.totals` with a hidden field (`unknown_field`).
Kept: in a print template a hidden field prints blank (design 2.15); its own name is never printed, the template's words are.
The look and code of the blocks `form` and `detail` stay TUI09's: S06a changes the configuration only, and TUI09 tests the calendar on it.

## Requirements

- **QU10.1 Print button.** Block `print.button`, feature `print.templates`, version 1, settings `{ typeId, recordId: operand, templatePageId?, label? }`. No template the person has: nothing shows, nor while templates load. One, or `templatePageId`: a button, text `label` or "Download PDF". Several: a menu of their titles. A press asks for the file; a dialog (`role="status"`) says waiting, being made, ready; ready downloads once and offers "Download again"; notices as text; an error shows `print:error.<code>` with "Try again". Closing leaves the file in the making and stops asking. One file at a time; focus returns to the button. **Names agreed with TUI09 (its QU09.12, step TUI09S12):** folder `packages/blocks/src/blocks/print.button/{settings.ts,definition.ts,Component.tsx,ProgressDialog.tsx}`, tests `packages/blocks/test/print-button/{component.test.tsx,helpers.tsx}`, texts `records:printButton.*`, name `builder.pages.block.print.button`.
- **QU10.2 Nothing said about hidden fields, no file under old rights.** DU10.1, 2, 3, 6, 7, 8, 9, 10, 12. The configuration the browser gets holds no word about a hidden field (configuration.md 5.9, extended). A report file is built from exactly that page, so page and file leave out the same columns, sorts, parameters and blocks; no notice, error or answer counts them. A file is given only while roles, configuration, units, groups and colleagues are those it was made under.
- **QU10.3 Hooks.** `useOutputs()` (`useOutput`, `download`), there with `print.templates` or `reports.export`; `useEmailTemplates()` (`useEmailPreview({ pageId, recordId, withoutRecord? })` with `error`), there with `print.emails`; `print.emailPreview` takes `lang?` and `timeZone?` as `print.preview`; the variables of a page start with the initial periods of its `report.params`, in the person's zone, in the page and in its prefetch, which also gets the record types and the zone a report's range needs; `BlockRuntime.building`, true only in the builder's preview as oneself.
- **QU10.4 Document block.** `print.document` on screen: the document of the record `page.id`, or of one chosen in a search field when the page has none; header, body and footer on a sheet of the paper's size, "Fit" and "100 %". The frame cannot be measured, so a longer document scrolls in the body's own named region between header and footer, and one line says that the PDF divides it into pages; notices; "Download PDF" with the dialog of QU10.1. In the builder's canvas (no print runtime) its slots, so the structure shows. **Safe frame** (`packages/blocks/src/document/DocumentFrame.tsx`, the only place that draws made HTML): `<iframe sandbox="" referrerpolicy="no-referrer" srcdoc>` with a content policy of its own put first in the document (`default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'`), and drawn only when that final text, policy and filled page numbers included, read without running it, holds nothing but the element and attribute names our HTML builders write: no `script`, `a`, `form`, `iframe`, `link`, `meta refresh`, handler; images only `data:` of the four picture types of `build.ts`; `<style>` and `style` without `url(` and `@import`. The text that was checked is the text that is drawn. Otherwise the error text. (Measured on 23 December 2026: with `sandbox=""` a script and a refresh do nothing, but an image without a policy and a pressed link do ask a foreign address.)
- **QU10.5 E-mail block and the inner blocks.** `email.document`: record search when it has a record type, subject, HTML in the safe frame, plain text in `<pre>`; two tabs "HTML" and "Text". The 13 inner blocks draw one labelled line ("Field: Amount") in the builder's canvas; a field the person cannot see shows only the block's name.
- **QU10.6 My files**, `/outputs`, `apps/client/src/screens/outputs.tsx`: the person's own files, newest first, 20 at a time with "Load more": title, kind, state, asked, kept until, size; "Download"; "Attach to record" for a ready, not yet attached print file, with the feature `files.attachments`, when some record type the person may update has an attachment field they may write: type, record, field, the notice `print:attachNotice`, then `print.outputAttach` with the record's version. While a file is waiting or being made the list is asked again every 2 s, at most two minutes.
- **QU10.7 Builder: starters and preview.** Menu "New page" in the page list: "Print template", "E-mail template" (each asks the record type; e-mail may have none), "Report page" (QU10.13), each only with its feature. Panel "Document preview" beside the editor when the open page's root is `print.document` or `email.document`: record search, the draft after its edits are saved, through the preview client; for `print.document` marked legal the names or the number of fields hidden from the builder; no download (a kept file comes only from what is published).
- **QU10.8 Report frame and table.** Every report block draws the same models that write the PDF and the spreadsheet (`@erp/print/report/screen`, without the formula parser), over the answers of the block hooks: heading, "As of" when the totals carry `computedAt`, loading, empty, error, not available. `report.table`: `<table>` with caption, `th scope`, total row, calculated columns; the parser is loaded only when the block has one. A calculated column with a problem is left out for a user; while building its heading stands with the problem under it.
- **QU10.9 Parameter bar.** `report.params`: period (choice of the seven periods, "All time", or two dates), record (search), choice, person, text, number; sets the page's variables at once (text and number 400 ms after typing); "Reset" puts the start values back; on the phone the fields stand under each other behind "Filters" with the number set.
- **QU10.10 Comparison and cross table.** `report.compare`: value 30 px, earlier value, change and per cent with the words "Up", "Down", "No change" and a sign, never by colour alone. `report.pivot`: headings of rows and columns, totals, "Other"; the first column stays in view when the table is scrolled.
- **QU10.11 Chart and list.** `report.chart`: `chartSvg` as React elements with the tokens' colours for text and lines too; each series has besides its colour a letter in the legend and on its bars, slices or line and its own dash; the figures as a table for screen readers and, by the button "Show figures", for everyone. `report.list`: rows by `useRecords`, values by `FieldValue`, "Load more".
- **QU10.12 Export.** `report.export`: "Export PDF", "Export spreadsheet"; the state stands beside the buttons (`role="status"`); ready offers "Download" and "My files"; errors by `reports:error.*`. A date that does not fit sets nothing; the field's error says which period still applies, on the page and in the file.
- **QU10.13 Builder: report page.** Starter "Report page": variables `from`, `to`, a `report.params` with this month, a `report.table` counting the chosen type by a groupable field, a `report.export` when that feature is on; a tick "Add to the menu" (on). The union widget (change 7). Problems of a calculated column stand under the column in the preview (QU10.8).
- **QU10.14 States, phone, keyboard, reader, language.** Table below. At 390 px no sideways scroll of the page: wide tables scroll inside a region that is in the tab order, named by its caption, with visible focus. Controls 36 px. Texts from the catalog, the test language made again, `start/end`, tokens.
- **QU10.15 Browser journeys.** `e2e/a11y/documents-reports.spec.ts`, three tests that walk several pages and scan each surface as they pass, and `e2e/print/{document-frame,margins}.spec.ts`, 60 s or less together; the table "Seconds".
- **QU10.16 Hardening** and the independent review of the preview and the downloads by an agent that did not see the work.
- **QU10.17 Acceptance** with pictures of each screen at 1440 and 390 px. **QU10.18 Documents.**

## Screens at a glance

| Screen | Reads and writes | Loading | Empty | Error | No permission |
| --- | --- | --- | --- | --- | --- |
| Print button | `print.templates`, `render`, `outputGet`, `outputDownload` | absent | no template: absent | in the dialog, "Try again" | not in the caller's templates: absent; may read but not export (`FORBIDDEN`): "You may not export this record.", without "Try again" |
| Document, e-mail | `records.list`, `print.preview`, `print.emailPreview` | skeleton of a sheet, `role="status"` | "Choose a record" | `role="alert"`, "Try again" | template or record not theirs (`NOT_FOUND`): "This document is not available.", the same for both |
| My files | `print.outputList`, `outputDownload`, `outputAttach` | rows of skeletons | "You have no files yet." | text and "Try again"; the loaded rows stay | another's file does not exist; a file made under other rights: "This file no longer fits what you may see. Make it again." |
| Parameter bar | `records.list`, `records.labels`, `people.list` | fields off | no item left: absent | text at the field | a hidden field's item is not in the configuration: absent |
| Table, cross table, chart, comparison | `records.totals`, `records.labels`, `people.list` | skeleton | "Nothing to show for this choice." | `VALIDATION`, `QUERY_LIMIT` (index missing, being prepared, too slow) and others by catalog text, "Try again" | the block is not in the configuration: absent; a type or field not visible: absent, no text |
| List | `records.list` | skeleton | the same | the same | the same |
| Export | `reports.export`, `outputGet`, `outputDownload` | state text | hint "nothing to export" is not given | `reports:error.*` | no feature: absent |
| Builder menu, preview panel | `builder.draftApply`, `print.preview`, `print.emailPreview` with the preview header | text | "Choose a record" | the text of the refusal | sections need `config.edit.pages` as today |

An error text comes from the catalog by code. The server's own message, a field's id or name out of an error and a count never show. `QUERY_LIMIT` carries a field id: only while building is the field named.

## Rules for every step

- The screen computes no right. Blocks reach data only through the hooks. What a member may not see is not named, not counted, not hinted at.
- Kept as they are: the look of the blocks `form` and `detail` (TUI09), the shell, navigation, Today page and tokens (TUI01). Existing browser tests stay unchanged and green.
- **Blocks first** (order 935; `docs/REQUIREMENTS.md` 4.2, rule 17 of `autobuild/RULES.md`): the blocks `report.*` stay as planned (`docs/design/part-60.md`, section 11); a hand-coded page or part gets its report line `NOT FROM BLOCKS: <screen>: <reason>`.
- **A new block** needs a line in `packages/blocks/test/page-rest.test.ts`, `packages/builder/test/forms/settings-form.test.tsx` and the list of `tools/ai/test/block-catalogue.test.ts`, then `pnpm ai:catalogue`. The fixtures for the assistant (`docs/HOWTO.md`, "Let a block be used in a screen") are due only for a block of `SCREEN_BLOCKS`; ours are not among them.
- First load: definitions only (settings schemas); components, the SVG, the report models, their needs and the parser are loaded when a page draws them ("Room of the first load"). `tui10-checks.mjs shell` proves it in the gates of S06, S07, S09, S12 to S15 and S19.
- **State on the client** (board order 387): what a screen keeps beyond the runtime's cache (a map of a module, a store, `sessionStorage`, `localStorage`, a draft kept between visits) is keyed by the user id of `me.get`, or dropped when that id changes; record values never go to `localStorage`. The reviewer of such a step asks and runs: signed in as B in the same browser, is anything of A's shown or sent? The cache of `packages/runtime` is emptied when the user changes; what a screen does after an `await` goes through `ownCache`, `askFor` or `askedThrough` of `@erp/runtime`, so that nothing is asked or kept in the next person's name.
- **Every form and switch**, asked AND run by the reviewer: what does it send when a person opens it and saves without touching anything, and is that what the server would do by itself? Does an untouched save of an edit change nothing? Does the procedure behind it read a missing member as "none", "off" or "unlimited"?
- The reviewer runs the step's tests, plants faults and sees a test go red for each, follows each changed function to all its callers, and lists what was run and read. A setting added to a block the assistant may put on a screen needs its entry in `packages/server/src/assistant/screen-refs.ts`, reviewed as a question of permissions.
- **Before every full verify and every K1 or K2 gate run** (the chain's rule of 24 December 2026): `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze` on the local databases, and the number of tenants before and after beside the result in the report. A red that is taken for chance counts as "green alone" only on a pruned database.
- fast-check 5: every `fc.assert` is awaited or returned. Builder rules 14 to 16 of `autobuild/RULES.md`.

## The shell: one place each

TUI01's part A is in main since 5067f0a71 and merged here (9b112884d4).

| What | The one place | State |
| --- | --- | --- |
| Entry "My files" in the user menu | `registerShellEntries({ key: 'print.outputs', ... })` in `packages/server/src/procedures/print.ts`, with `print.templates` or `reports.export` | done with the merge; nothing is left for the closing |
| Page `/outputs` | `apps/client/src/screens/outputs.tsx`, found by its file name; it exports `default`, `Pending`, `loadData` and `access = 'member'`; its parts stand in `apps/client/src/outputs/` | done with the merge |
| Main button of the document page | `packages/blocks/src/document/DocumentActions.tsx` | still a `Button`: S17 makes it `MainAction` of `@erp/ui`, on a page of its own, never in a drawer |

## KPIs

| Id | What | Target | Measured by |
| --- | --- | --- | --- |
| K1, K2 | Isolation; permission matrix | 0 leaks; 100 % | `kpi:k1` (a time over 240 s alone is reported, not a stop), `kpi:k2`; K2 also in the gates of S03, S04, S06a, S06b and S06d |
| K6 | First load, navigation | shell at most 350 kB and at most 5 kB over the first load of the main the branch holds (ruling of 25 December 2026, `docs/DECISIONS.md`); p95 at most 150 ms | `tui10-checks.mjs shell` builds and compares with `MAIN` in it, measured on that main alone at every merge of main (321.27 kB at the start, 323.38 at 9d38f8b310, 344.25 at 5067f0a710: so 349.25 now) |
| KU10a | Browser time of the track | at most 60 s of wall time, one worker, all new browser tests together | `tui10-checks.mjs journeys` in S17, S18; the figure in each report |
| KU10b | A hostile document in the preview | 0 requests to another address, 0 scripts run | the corpus through `allow.ts` in Chromium itself (`e2e/print/document-frame.spec.ts`, S06, S18: the test DOM parses some of it differently) and one hostile answer in a journey (S17) |
| KU10c | Waiting | preview within 2,000 ms of choosing the record; PDF ready within 5,000 ms of the press; every block of the gallery's report page within 2,000 ms of opening | written by the journeys (S17), row in `docs/KPI_LOG.md` |
| KU10d | Traces of a hidden field (name, id, own heading, value, count) in answers, files, screens | 0 | tests of S02 to S04, S06a, S06b, S06d, S12 to S15, S18 |

**Room.** Limits in `tools/accept/suites.json`: `test:e2e` 2,400 s, at least 217 passed; `test:a11y` 566 s, at least 34. Readings of 25 December 2026 on tracks that closed: `test:e2e` 2,109 to 2,137 s with 209 to 217 tests, `test:a11y` 342 to 457 s with 32 to 37; other readings of that day took `test:e2e` up to 2,354 s, and main's two newest (16:42 and 20:20) were cut off at 2,400 s. Main 5067f0a710 now has 234 and 45 tests. This track adds at most 60 s to each and no suite entry; no limit is raised. When one run of `test:e2e` does not fit, the two halves of the suite (`--shard=1/2`, `2/2`) on the same code must both exit 0 with their totals, and S19 says plainly that the suite in one run does not fit: that point stays open here. Main splits the suite on GitHub only (`tools/e2e/shard.mjs`, three parts); at the closing GitHub's `e2e` on the head of the pull request is the proof of the whole. `test:a11y` has no such rule: over its limit it stops the step.

**Room of the first load.** After the merge 346.87 kB of 349.25, so 2.38 kB for S12 to S15. Measured on 29 December 2026 on a copy with stand-ins for the seven report blocks (their real settings; components that draw with `@erp/print/report/screen`):

| What | kB |
| --- | --- |
| `report.table` alone, its needs loaded by `import()` | 348.61 |
| `report.table` alone, its needs imported by the definition | 366.58 |
| table, params and export, needs by `import()` | 350.11 |
| all seven, needs by `import()` | 352.58 |
| all seven, and one chunk group for the settings files | 348.37 |
| the review's own, smaller stand-ins for all seven: no group, one group, two groups | 351.57, 348.19, 348.65 |

The bundler cuts the settings files, which the start and the lazy components share, into a dozen small files that compress badly. The group `settings` is one entry of `SHELL` in `apps/client/vite.config.ts` before `runtime`: `{ name: 'settings', tags: ['$initial' as const], test: /[\\/]packages[\\/](?:print|blocks)[\\/]src[\\/].*settings.*\.ts$/ }` (with it alone this branch, without the stand-ins, reads 345.63). The review put the contracts that the settings files import into a second group, `contracts`: with one group a change of any settings file replaced 582 kB of the client in every browser (65 of the first load), with two 249 (24), without any 21 to 208 (order 185). It costs 0.4 to 0.5 kB; this branch now reads 346.02, and about 0.4 kB is left after all seven blocks.

## Seconds (KU10a)

One reading (`scanState` of `e2e/journey.ts`) takes 0.7 to 1.05 s (TUI09 and TUI19 measured axe alone; 0.9 here), opening a page 1.5 s, a sign-in 0.5 s.

| Walk | Work | Readings | Together |
| --- | --- | --- | --- |
| 1 Documents | sign-in 0.5; page with the print button, press, PDF, text read back 4.5; document page, search a record, one hostile answer 4.0; e-mail page 1.5; My files, download, attach 4.5 | document page 4, My files 4, print dialog 1, attach dialog 1, e-mail page 1: 9.9 | 24.9 |
| 2 Builder, draft only, thrown away at the end | sign-in 0.5; builder 2.0; new print template 2.5; document preview 2.0; new report page 2.5; discard 0.5 | menu with its dialog 1, preview panel 1: 1.8 | 11.8 |
| 3 Reports | sign-in 0.5; page of seven blocks 2.0; another period 1.5; cross table by keyboard 0.5; "Show figures" 0.3; spreadsheet to ready 3.0 | report page 4, phone with open filters 1, export ready 1: 5.4 | 13.2 |
| Frame | the corpus in one page, one call | none | 2.0 |
| Margins (S18) | two PDFs made and read back | none | 2.0 |
| | | | **53.9 of 60** |

"4" is 1440 and 390 px, each in English and `ar-XB`. "1" takes turns: a dialog at 390 px in `ar-XB`, the next at 1440 px in English. The states not scanned in the browser are proven in component tests with roles, names, focus order and `dir="rtl"`.

## Rows 73 and 76 of `autobuild/UI_DEFERRED.md`

| What the row asks | Where it is proven |
| --- | --- |
| Starter, preview, download, text of the PDF, outputs; report page with parameter bar, calculated column, pivot, chart, compare, list; export to a spreadsheet; accessibility | the journeys |
| The starter's template is published and printed | `packages/server/test/print/starters.test.ts` (S17): the starters' operations through draft, publish and `print.render`. Not in the browser: a publish on the gallery changes the permissions version other specs share |
| Hidden field blank for a second person | `packages/permissions/test/matrix/part-10a.test.ts` (HTML and PDF text) and the document block's test: rights need no browser |
| Export of a report as PDF | `packages/server/test/reports/{export,files}.test.ts`; the path of a PDF through the renderer to the download is walked in journey 1 |
| Notification, the report's file in My files | `packages/server/test/reports/notify.test.ts`, `packages/server/test/procedures/reports.test.ts` (S04 adds the list), `apps/client/test/outputs` |
| Hidden measure on the page and in the file | S03 (configuration), S04 (matrix of part 10B, stricter), S12. The row says "refused on screen and empty in the file"; both are now absent, see "Decisions" |

## Sizes, read from the mock-ups

So that nobody reads the boards again (26 `BlockOverview`, 13 `ShellDesktop`, 19 `NavBottomMobile`); the file only for a doubt.

| Part | Size | Token |
| --- | --- | --- |
| Card | radius 12 px, border 1 px, padding 18 px, gap 14 px inside, 16 px between cards | `card`, `border` |
| Heading of a card; line under it | 15 px bold; 12 px | `foreground`; `muted-foreground` |
| Page title | 26 px bold, line 32 px (the shell's) | `foreground` |
| Figure: label, value, line | 13 px; 30 px bold, tabular; 12 px; card padding 16 by 18 px | `muted-foreground`, `foreground` |
| Button | 36 px, padding 14 px, radius 8 px, 14 px semibold; second button white with a border | `primary`; `card`, `border` |
| Toolbar | wraps, 12 px between groups, 8 px within; search field 36 px, up to 380 px at the end | `card`, `border` |
| Table: frame, head, cell | radius 12 px, scrolls inside; head 40 px, 12 px bold, letters 0.06 em apart, padding 12 px; cell padding 8 by 12 px, 14 px, line under it; first cell bold with 13 px under it | `card`, `background` (head), `muted-foreground`, `border` |
| Badge | 12 px semibold, padding 2 by 8 px, round | `secondary` |
| Bar chart | bars 16 px, end corners 4 px, label 13 px, figure 13 px semibold | `chart-1` on |
| Legend | square 10 px, radius 3 px, 13 px, figure semibold at the end | `chart-1` to `chart-5` |
| Phone | side padding 16 px, controls 44 px, input text 16 px, rows as cards 12 px apart | as above |

## Out of scope

Dark pictures; an editor of its own for templates (the page editor is it); sending an e-mail template; scheduled reports; `viewId` on report blocks; `TotalsNote` (TS9C); columns for converted money; an empty page or any other page from the menu; attaching a report file (the server refuses it); the record a file is about in "My files" (the answer does not carry it); printing screen blocks on a report page; quote and invoice pages (TUI09, TUI12).

## Decisions taken by default

- "All time" stands beside the seven periods, because `none` is one of them in the design.
- Choosing a record in the document block does not change the address; a link to one record is the page with `id`.
- "My files" opens for every member and shows only their own files; its entry shows with `print.templates` or `reports.export`.
- What is hidden is left out of a report file, column or whole block, instead of left empty with a notice (design part 10 section 5 and row 76 say empty): the page leaves it out too, and an empty column with a heading says what is hidden. S04 writes it into the design (section 11), the oracle's head and `docs/DECISIONS.md`.
- An export in which nothing is left is a file with one empty sheet or page of the page's title.
- Series letters in charts and "Show figures" are ours: mock-up 26 shows one series only.
- Gallery gets the four features and `files.attachments` by override: `GALLERY_FEATURES` in `tools/seed/gallery.mjs`, their one place; no plan gets a key.

## For the track session only

- **Models.** Fable runs at most six agents here: the reviews of S02, S03, S04, S06a (done) and S06b (they decide who sees what: `autobuild/COORDINATION.md` section 13, item 1), and one more over the files named by a `Rights changed:` line of S17 or S18 that is not "none"; that one reads the files of S06d too, whose own review runs on `opus` at `high`. The ceiling is that section's: a Fable review is started only while the account's **Fable** usage of the week is under 70 % (its own figure, not that of all models; read it before each as `autobuild/COORDINATOR_RUNBOOK.md`, "Reading the usage", says). Above that, or when it cannot be read, start the same prompt on `opus` at `high`, so that the build does not wait, and add a line to `autobuild/FABLE_OWED.md`: track, step, what Fable was to do, the commits; it is done again on Fable after the reset.
- `ab.mjs` prints `fable` for other agents too (attempt 3 of an Opus step, attempt 4 of any, a rescue's retry, the third review try), because `plan.models` must hold it for the reviews of steps. **Any agent printed on `fable` that is not one of the six above is started on `opus` at `high`, and so is the second attempt of a Sonnet step.** This goes before `autobuild/ORCHESTRATOR.md`, "do not change the model".
- That last Fable review also reads the merge 9b112884d4 for its files that touch isolation or permissions (`RuntimeDataProvider.tsx` and `OpenPageProvider.tsx` of `packages/runtime/src`, the shell entry in `packages/server/src/procedures/print.ts`, `packages/blocks/src/document/allow.ts`, `docs/contracts/configuration.md`), so it is held also when both lines say "none".
- **Before S13** the track session adds the chunk groups of "Room of the first load" to `apps/client/vite.config.ts` (the steps' `protect` holds `apps`) and has them reviewed (`autobuild/reports/TUI10settings.review.md`).
- The review of a `Rights changed:` line writes `autobuild/reports/TUI10rights.review.md`. The gate of S19 (`rights`) is red without the reviews or their owed lines.
- After S01 is committed and pushed, send its report's line `Hand over:` to the chain session for TUI09 (chain D). After S06a, the same to TUI09 as the answer to board order 306: its calendar test waits for these rows. After S12, the same for `ReportFrame` (TS9C, TUI15).
- The plan check warns that the last step is not of kind `accept`: `autobuild/CHAIN.md` puts the documents last.
