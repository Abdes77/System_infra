# TUI10S06d · What is left of a hidden thing: a tab's blocks, a print button, a print, a refused preview

Depends on: TUI10S06b, TUI10S06c. Requirements: QU10.2, QU10.4 of `autobuild/SPEC.md`.

## Gate note

`pnpm verify` takes longer than the gate's 1,000 s here, so the gate runs `node autobuild/steps/tui10-checks.mjs verified TUI10S06d`, the report's lines, and the step's tests with typecheck, lint and check beside them (`autobuild/COORDINATION.md` section 7).
Work in this order: the step's tests, `node autobuild/steps/tui10-checks.mjs beside <its paths>`, the other checks under "Done when", the report, and last one full verify (`pg_ctlcluster 16 main start` first): `node autobuild/steps/tui10-checks.mjs start TUI10S06d verify`, then `node autobuild/steps/tui10-checks.mjs wait TUI10S06d verify` until it prints the exit code. Put `Verify: exit 0 in <n> s` into the report. The log counts only for the code it ran on; after a green verify on an unchanged tree you run nothing again.
Red: repair the cause and start again. When every red file is untouched by this step and green alone (`pnpm test <file>`), write each with its error under `Finding:` and run the same verify in parts, `node autobuild/steps/tui10-checks.mjs start TUI10S06d parts` (typecheck, lint, check, then the tests in thirds, one after the other; all must exit 0; line `Verify: exit 0 in <n> s (parts)`). Three runs at most, then `STATUS: BLOCKED`.
**Reviewer:** changed nothing outside `autobuild/` and `docs/`: no verify, the builder's log holds. Changed code: one run with the kind `review-verify` (or `review-parts` by the same rule) and its `Verify:` line in `TUI10S06d.review.md`.
A full verify, a browser run, a seed and a KPI run each run alone: they share the database, the ports and the time limits. No limit is raised for a loaded machine.

## Outcome

When hidden fields take a tab, the blocks in its slot go with it: they are no longer sent. When they take every tab, the tabs block goes. A print button set to one template is not in the configuration of a person who does not get that template, so neither the page's id nor the button's text is there. Members, portal and preview alike.

Shown by a run on 24 December 2026 (`resolveConfig`, a clerk from whom `x_salary` is hidden, a tab labelled `Pay {= x_salary }`):
- the tab is gone from `settings.tabs`, but `slots.tab1` is still sent with its text block and its list. Nothing draws them (`tabs/Component.tsx` draws only the slot of the active tab). None names the hidden field: 5.9 had cleaned them;
- with every tab so labelled the block stays with `tabs: []` and both slots full: an empty tab bar, and the page counts as having content;
- a `print.button` whose `templatePageId` names a page of another role is sent whole, with the id and its `label`; the browser draws nothing for it.

## Read

- docs/contracts/configuration.md 5.6, 5.9, 5.13; docs/HOWTO.md "How to change a frozen contract"
- packages/config/src/resolve.ts: `trimBlocks`, `withoutTied`, `pagesFor`, `resolve`, `pagesAsStored`; page-rest.ts; setting-ties.ts
- packages/server/src/print/template.ts (`findTemplate`, `listTemplates`: they read `pagesAsStored`); packages/blocks/src/blocks/{tabs,print.button}
- packages/config/test/{resolve-emptied-pages,resolve-setting-ties}.test.ts; packages/blocks/test/{page-rest,setting-ties}.test.ts; autobuild/reports/TUI10S06b.md and its review

## Owns

- packages/config/src/{resolve,page-rest,setting-ties}.ts
- docs/contracts/configuration.md 5.6 and 5.9 (the sentences of point 4), packages/config/test/contract/resolve-cases.json (cases added), tools/contract-frozen.json by `pnpm contract:record`, two `- CONTRACT` lines in docs/DECISIONS.md
- packages/config/test/resolve-tab-slots.test.ts (new); cases added to resolve-emptied-pages.test.ts, resolve-preview.test.ts, portal-resolve.test.ts, packages/blocks/test/{page-rest,setting-ties}.test.ts, part-ts10a-pages.test.ts, config-resolved-pages.test.ts, packages/server/test/print/legal-entity.test.ts
- packages/server/test/print/hidden-value.test.ts (new); packages/server/src/print only to repair a value point 5 finds
- point 7: packages/runtime/src/data/{refusal,print}.ts, packages/runtime/test/print-refusal.test.tsx (new)
- point 6: packages/blocks/src/blocks/calendar/Component.tsx (one line), packages/blocks/test/leads.test.tsx, packages/i18n/locales/{en,ar-XB}.json, docs/BLOCKS.md

## Do not change

What the step's `protect` list holds. Above all: every existing case of resolve-cases.json, the golden file, the blocks but for point 6, and the runtime but for point 7.

## Interfaces

1. **The slot goes with its tab.** Data in setting-ties.ts, no block type named in resolve.ts: for `tabs` the needed list is `tabs`, nothing tied, and its elements name a slot by their `id`. When the rule of 5.9 takes an element, the member of `slots` of that name goes with everything under it, unless an element that stays has the same `id`. The page has then `lost` a node when that slot held one, so 5.6 decides about the page as it does today.
   - A slot no stored tab names stays as stored. A tab stored without its slot changes nothing. A block of the same kind placed elsewhere on the page is a node of its own and stays.
   - The needed list emptied by 5.9: the node goes, as for the other types. A list stored empty stays.
   - The page variable of the tabs block stays; an action `setVariable` to a tab that went does nothing in the browser, as an unknown value does today. Look whether its `value` tells anything beyond the tab's id, and say so in the report.
2. **The print button.** A table in page-rest.ts beside `ONE_WAY_BLOCKS`: `print.button` leads to the page of its setting `templatePageId`. When that names a page the person does not get, the node goes as a one-way block does: its page has lost a node, and what is under it goes. Without the setting it stays.
3. **"Does not get" is another question here than for `openPage`.** Printing reads the pages as stored (`pagesAsStored`): a template whose root or title names a hidden field is dropped from `pages`, but the person is offered it by `print.templates` and may print it. So the button goes only when the template is not among the pages the person gets by 5.4 (feature), 5.6 (roles of the page and of its root) and the audience, whatever 5.9 took. Prove both sides against `listTemplates`: for every template and role of the test, the button is there exactly when the page is one of `pagesAsStored`. Work the ids out without trimming every page twice.
4. **The contract.** 5.9, second exception: `tabs` joins the list of types with a needed list, and one sentence for the slot. 5.6, the last sentences: the node of type `print.button`, with the meaning of point 3. Each record line names its file, clause, reason and `autobuild/reports/TUI10S06d.review.md`. Cases for both are added to resolve-cases.json.
5. **What such a print holds** is shown by a run, not by reading. For a clerk from whom an amount is hidden, on a template that is dropped from `pages` and still offered, make the PDF's HTML, the file through `print.render` with the fake renderer, and the e-mail (subject, preheader, HTML, text; `print.emailPreview` too). Neither the amount nor anything worked out of it is in them. Existing cases (`build.test.ts`, `email.test.ts`, `render.test.ts`) hold `print.field`, `print.value`, `print.lines` and a `{= }` segment; read them and add the ways they lack, in the new file `packages/server/test/print/hidden-value.test.ts`:
   - a formula that does not print the amount but depends on it (`IF(amount > 100, "large", "small")`, a rounding, a comparison), a total and an aggregate over linked lines, a path through a reference to the field
   - a visible stored computed field and a visible rollup made of the hidden one (what the policy hides with it by permissions.md 3.10 is the measure; a value the record page shows the clerk too is no fault of print, so compare with `records.get` and say which it is)
   - a `visibleWhen` over the hidden field on a block of the template (is the block there or gone according to the value?), a filter and an order of `print.lines` by it
   - the title of the page, the file's name and the notices
   Choose amounts that occur nowhere else, search the whole output for each form (`1234`, `1,234`, `1.234`), and compare the clerk's output for two records that differ in the amount alone: it must be the same. The admin's prints differ. Every value absent: the tests stay and pin it. **Any value present is a must:** `Defect:` with the output, repaired in this step when the repair is in packages/server/src/print; else `STATUS: BLOCKED` with the proof.
6. **One text left over from S06c**, which could not touch the catalog: a calendar entry that can be moved but not opened tells a screen reader only "Move entry". Give it its own text `calendar.instructionsMove` (the wording: `git show e6383357c4242efd82d1eedb357c05b32e883b11 -- packages/i18n`), without a word of opening, in `en.json`, then `pnpm i18n:test-language`; the one line of `calendar/Component.tsx` that chooses it, the case of `packages/blocks/test/leads.test.tsx`, the line of docs/BLOCKS.md.
7. **A refusal stands until a read succeeds** (track TUI09 found the same in its history). `DocumentPreview` and `EmailPreview` hide what stands after `NOT_FOUND` or `FORBIDDEN`, but keep it after any other failure, and the query keeps its last answer. So by reading: shown, then refused, then a read that fails otherwise (the server is away, no network) brings the document or e-mail of a record the person may no longer see back on the screen. First show it by a test through the real provider (red), then repair it in the runtime, not in the two components: in a new file `packages/runtime/src/data/refusal.ts` a read that fails otherwise after a refusal fails with the refusal (`git show a133c65620d21b26715e23c09a792ec4c60f3210:packages/runtime/src/data/timeline.ts`, `readAfterRefusal`; same name and meaning, so that the two become one at the merge). Used by `usePreview`, `useEmailPreview`, `useTemplates` and `useOutput` of `packages/runtime/src/data/print.ts`; after a refusal `useTemplates` gives no titles and `useOutput` no file, where today both keep the last answer. Any other failure still keeps what stands, and a read that succeeds shows it again. Look at the three other places that keep an earlier answer and say in the report what each does after a refusal: `RecordSearch` (rows and names), the chosen record's name, `useNames` (main's; only report it).
8. `pagesAsStored` gives the slot and the button as stored. Nothing given is changed; an untouched page is the same object.

## Done when

- `node autobuild/steps/tui10-checks.mjs beside packages/config/test packages/blocks/test/page-rest.test.ts packages/blocks/test/setting-ties.test.ts packages/permissions/test/matrix/part-ts10a-pages.test.ts packages/server/test/isolation/config-resolved-pages.test.ts packages/server/test/permissions packages/server/test/print packages/runtime/test/device packages/runtime/test/print packages/runtime/test/print.test.tsx packages/runtime/test/print-refusal.test.tsx packages/blocks/test/document packages/blocks/test/email-document packages/blocks/test/print-button packages/blocks/test/leads.test.tsx packages/blocks/test/calendar packages/i18n/test` exits 0, with the cases named here
- tabs: one of two goes; every one goes, as the root and as a child; the slot held only layout, held nothing, held tabs of its own; an element with the same `id` stays; a slot without a tab; a slot named `constructor` or `__proto__`; a tab whose label is a plain text over a visible field (nothing changes); the page's only content was in that slot (page, menu entry and home page go); the same block elsewhere on the page stays
- print button: the page of another role, of a feature that is off, with a root of another role, with an id no page has; a template dropped by 5.9 only (the button stays and prints); without the setting; as the only content of its page; a chain with `openPage`; the button of a person who gets the template is as stored
- point 5: a line `Seen:` for each way, with what the clerk's output held
- `Hooks:` in the report: every hook you looked at for point 7, one line. The chain has main's own hooks already (records, totals, labels, people, comments, computed values, data sources, the search of the shell); change nothing there
- point 7, for each of the four hooks: shown, refused, server fault (stays hidden), success (shown again); shown, server fault (what stands is kept); a first read refused; another record's refusal changes nothing; both refusal codes
- portal, preview and "View as"; the fast-check model of resolve-emptied-pages.test.ts gains both rules, written apart from the code
- `packages/blocks/test/page-rest.test.ts`: every registered block with a setting whose `x-widget` is `page` is decided by hand, so a new one makes the test red; setting-ties.test.ts proves the lines of `tabs` against its settings
- through the API (`config.resolved`): no id, no label and no words of the slot or the button are anywhere in the member's answer; the admin's is as stored
- `pnpm kpi:k2 --gate` and `node tools/checks/frozen.mjs` exit 0; under `Seen:` what changes for each role of templates/crm and in the golden file (expected: nothing)
- **For the reviewer:** plant, one at a time, and see a test go red: the slot kept; the slot of a tab with a twin `id` taken; an orphan slot taken; `lost` not set for the slot; the tabs block kept with no tab; a list stored empty dropped; the button compared with `pages` instead of the pages of point 3; the button compared with every page of the stack; the button without the setting taken; the portal and the preview left out; `pagesAsStored` changed; a refusal forgotten at the next fault; every fault read as a refusal. Follow each changed function to all its callers. Name `docs/contracts/configuration.md` and `packages/config/test/contract/resolve-cases.json` by their full paths, and `Reviewed on: <model> at <effort>`
- **For the reviewer, too: the merge of main (a349ef219, main fccd63fb6) lies between the build and this review and is reviewed with it.** The builder's verify ran before it, so one full verify (`review-verify`) and `pnpm kpi:k2 --gate` are due even when you change nothing. `pnpm kpi:k1 --gate` on the merged code: exit 0, 0 leaks, 3835 cases. Read `git show --cc a349ef219` and, for each file joined by hand, both sides: `packages/runtime/src/data/RuntimeDataProvider.tsx` (main's side, plus this track's `building`, `outputs`, `emails`: nothing of main's lost; no answer of one user reaches the next on the same browser, print, made files and e-mail previews included), `tools/seed/index.mjs` and `e2e/README.md` (the gallery has the features of both sides), `docs/DECISIONS.md`, `docs/contracts/configuration.md` with `tools/contract-frozen.json` (the clauses of both sides stand). Plant at least two faults in the joined code
- last: the full verify of the gate note, its `Verify:` line in the report

## Out of scope

- a tab that needs a feature (track TUI09 for the detail view); how a tabs block looks; the look of the print button

## Rules that hold in every step

Git only to read; never `autobuild/ab.mjs`, `playwright install` or another agent. No limit raised, no test skipped, retried or loosened; no `autobuild/UI_DEFERRED.md` row. Look for existing code first (`autobuild/RULES.md` 14, 15). Data only through the hooks of `@erp/blocks`; no right worked out on the screen; what a person may not see is not named, not counted, not hinted at; an error's text comes from the catalog by its code, never from the server's message.
Texts in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; `start/end`; colours from tokens; controls 36 px, on the phone 44 px; sizes from the SPEC's table "Sizes, read from the mock-ups"; `import()` for heavy parts. fast-check 5: every `fc.assert` is awaited or returned. A procedure proven missing or wrong and not named here: write the proof in the report under `Defect:`, do not build around it.
Report `autobuild/reports/TUI10S06d.md`: line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each entry `Finding:`, `Defect:`, `Seen:`, `Shell:`, `Deviation:` on one line of its own, so that later steps can grep it. Every default you take: one line `- TUI10S06d: ...` in `docs/DECISIONS.md` under "Final build, track TUI10" (make the heading at the end if it is missing; the file is 3 MB, find it with `grep -n`). Stop every server you started.
