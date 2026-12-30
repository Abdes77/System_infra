# TUI05: The builder and calculated values: formulas, rules, saved views and AI help while building

Track TUI05, part 59, for whoever sets up the app. Branch `claude/final-build-tui05`, started from main `507155d4f`. The logic of all of it is
in main (T07D, T09B, T13E); this track builds the screens. Sources: `docs/REQUIREMENTS.md` 4.1 and 23, `docs/design/part-59-screens-first-cut.md`
("TUI05", thirteen steps), `docs/design/part-07.md`, `part-09.md`, `part-13.md`, rows 43 to 47, 61 to 63 and 102 of `autobuild/UI_DEFERRED.md`,
the mock-ups in `autobuild/designs/vanyre/`. This file wins over all of them and over every archived brief. Line numbers are those of main
`84d043c3` for `packages/builder` and of `12dfa8c67` elsewhere; when a line has moved, search the name.

**How to read it.** Sections 1 to 7 hold for everybody. Parts A (formulas), B (views) and C (AI help) hold the detail: X1 what stands, X2
requirements, X3 screens with their texts, X4 shared parts, X5 tests, X6 contracts and versions, X7 decisions, missing, out of scope, risks. A
step reads what its brief names. "S07" means plan step `TUI05S07`. The ids are those of the first plan, so the reviews stay readable: **the order is that of section 5 and of `autobuild/plan.json`, not that of the numbers**. Paths are from the repository root; `B/` = `packages/blocks/src/`, `E/` =
`packages/builder/src/`, `R/` = `packages/runtime/src/`.

Contents: 1 Rules · 2 Settled between the parts · 3 Boundaries with TUI09, TUI02 and TUI06 · 4 KPIs · 5 Steps and what can be built side by side · 6 The shell ·
7 Out of scope · Part A · Part B · Part C

## 1. Rules of the track

- Extend what stands, build nothing twice. No new server code: no procedure is missing (A7, B7, C7). A step that proves one missing writes
  `STATUS: BLOCKED` with file and line.
- No change to the shared shell, the navigation or the design tokens (TUI01). No restyling of the blocks `form` and `detail` (TUI09, section 3).
- Rule 16 as it stands in `autobuild/RULES.md` holds: every step builds its screens, with all states, phone width, keyboard, screen reader, catalog texts and browser tests. No new row in `autobuild/UI_DEFERRED.md`.
- A formula, a filter and a condition are data, never run as code. The screen works out no right: the server's answer decides.
- Blocks get data only through the hooks of `@erp/blocks`. Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`.
- Editors load their code only when they are opened (K6, KU5c).
- Every text comes from the catalogs. `en.json` and `ar-XB.json` are the only two today; the keys of this file stand in
  `autobuild/steps/tui05-keys.json`: the 30 of the formula editor (`tui05-keys-s01.json`) are added by S01, the other 275 by S01b. A later step that needs one more key adds it to `en.json` and runs `pnpm i18n:test-language`; `ar-XB.json` is
  never edited by hand. When main has brought another locale file by then, the same keys go there too.
- Logical directions (`ms-`, `me-`, `ps-`, `pe-`, `text-start`, `start`, `end`), colours from tokens only. Amber (`signal`) is for AI only.
- Every screen has its loading, empty, error and no-permission state, works at phone width (390 x 844), by keyboard and with a screen reader.
- No feature key, plan, grant, frozen contract, migration or `MIN_CLIENT_BUILD` changes in code. The three features stay off and in no plan.

## 2. Settled between the parts

1. **Conditions.** The condition editor exists once, in `E/condition/`, built by TUI02 (section 3). The formula tab of a block's condition (S10) is a small wrapper of our own around `ExprEditor`; the view editor uses `ConditionEditor` and has no formula tab.
2. **`lookupsOf`** has one signature for both needs: `lookupsOf(objects, options?: { modes?: ReadonlyMap<string, 'save'|'read'|'job'>; features?:
   readonly string[] }): FormLookups`. `modes` fills `PickerField.mode` (S10), `features` holding `views.core` fills `views` (S15), `indexed` is always filled (S15). Each editor passes the staff note of item 15 itself.
3. **Calculated fields in a view.** Sort, grouping and measures of the view editor use the pickers with `queryable`; the filter never offers a `read`
   field (as everywhere); columns may be any field, a list shows `read` columns through `useRowComputed`. S12 and S12b keep the `modes` arguments of S07.
4. **A view the list would draw only in part.** The list block leaves out a stored sort on a field it knows as `read` (A3.2). The preview must not hide
   that (QU05.62): when the preview's own query is refused, the reason stands in place of the list, no rows.
5. **`previewApi` in the builder's context** is added by S22, with the type of B4; S22b, S24 and S18 use it. TUI06 hands the same preview client on: whoever lands second uses the member that is there.
6. **`Builder.tsx`** is touched by S06 (provider line), S15 (`viewsNote`), S22 (button, drawer, features of the
   fallback source, `previewApi`), S22b (the proposal in the main area), S24 (what follows an apply) and S16 (`Suspense`, wrapping section bar), in that order, never two at once. Since main `84d043c3` it holds `newBlockType` and `setNewBlockType` beside `pageId` and hands both on in the provider value; they stay as they are.
7. **Lazy formula editor.** `@erp/ui/formula-editor` is a subpath with a named export; the builder reaches it only through `E/formulas/LazyFormulaEditor.tsx` (S06), which
   loads it with `lazy(() => import(...))`. So no byte of it loads before a formula section, a rule form or a formula tab is opened.
8. **Phone size** is 390 x 844 in every test and picture (two parts said 390 x 800).
9. **Features in the browser suites.** Overrides set by a test take up to 30 s to be seen, and `withPlan` waits twice; five files doing so would cost more than the
   60 s there are (section 4). So the seed of the test and development workspaces gives globex all three: `views.core`, `records.formulas` and `ai.builder`, as it gives it `builder.theme` today (S01). **acme gets none of them**: there every "without the
   feature" is seen, for all three. No plan gets them. The new specs use neither `setFeatureOverride` nor `withPlan`. (`withPlan` sets a workspace's overrides aside while it runs, so the seed does not disturb the tests that use it.)
10. **Builder classes in the stylesheet.** Measured on `12dfa8c67`: 20 classes the builder uses are not in the client's stylesheet and 18 not in the admin's (`md:grid-cols-[14rem_1fr]`, `ps-5`,
    `w-48`, `min-h-20` and others), because `apps/client/tailwind.ts` and `apps/admin/tailwind.ts` do not scan `packages/builder/src`. Scanning it adds 0.17 kB gzip (client) and 0.14 kB (admin). S01 adds the
    folder to both lists. That is build configuration of the two apps: no token, no shell file. So a builder screen may use any Tailwind class.
11. **Commands**: `pnpm test <files>` for unit tests, `pnpm test:e2e <specs>` for browser tests (the accessibility specs too). `pnpm verify` runs in full once per step
    outside the gate (`autobuild/CHAIN_C.md`, difference 8), and in the acceptance step and at closing. The builder starts it with `node autobuild/steps/tui05-checks.mjs verify <step>`, which writes down the content of every changed
    file at the start, so that the gate sees whether anything changed afterwards. A run that is red only on the tests listed in that script ("known reds") counts when each of their files passes alone; the script decides, never the builder.
12. **Rows of `autobuild/UI_DEFERRED.md`** are marked built in their place, not taken out: other plans name them by line number.
13. **Documents** are written in one step near the end (S29, before the acceptance S28, whose full run then covers them), not by seven steps; the exceptions are the lines a check asks for (the import table in `docs/ARCHITECTURE.md` section 2, S03).
14. **The namespace `views`** also has to stand in `NAMESPACES` of `packages/i18n/src/init.ts` and in the list of `packages/i18n/test/i18n.test.ts`; no part had said so (S01b; S01's texts are in `formula`, which is registered already).
15. **Staff and the function "Saved views".** The template editor of the staff app has every feature on, a customer may not. `BuilderProps.viewsNote?: string` (S15) goes into the builder's context and into `FormLookups.viewsNote`; the Views tab (S16)
    and `ViewPicker` (S15) draw it as one muted line, `data-slot="views-note"`. Only the staff app's template editor passes it (S26, text `admin:templatesPage.viewsNote`), so the builder names nothing of the staff app.
16. **Form and detail come last.** TUI09 goes first in `B/blocks/form/Component.tsx` and `B/blocks/detail/Component.tsx` (ruling of the chain session). S05 and S07 build every hook, part and unit test without touching the two files. S30 puts in the calling lines and the formula default as the last source of TUI09's `form/copy.ts`, after main
    or a branch with TUI09's form and detail was merged at a commit the chain session names; S31 proves them in the browser. Everything else, AI help included, is built before.

## 3. Boundaries with TUI09, TUI02 and TUI06

### Boundary with TUI09

Track TUI09 (branch `claude/final-build-tui09`, its steps S01, S07, S08) changes the **look** of `form` and `detail` (mock-ups 25 and 24) at the same time and adds `copyFrom` to the form,
`showDelete` to the detail and `feature` to a tab. TUI05 adds **behaviour** only. **TUI09 goes first** in the two components. Our behaviour stands in own files: `B/blocks/form/formula.ts`, `B/blocks/form/live.tsx`,
`B/fields/ComputedValue.tsx`, `B/fields/computed.ts`; they are built and tested early (S03, S05, S07) with a small form and a small detail that live in the tests. Until S30 no step of this track changes a file under `B/blocks/form/` or `B/blocks/detail/` except the two new ones. We change no class name, no
wrapper and no order of elements in the two blocks, and never touch `form/{settings,model,definition}.ts`, `detail/{settings,definition}.ts`, `detail/DeleteDialog.tsx`, `tabs/**`, `test/form/{definition.test.ts,component.test.tsx}`. In `form/copy.ts` S30 adds one source, nothing else.

**S30, the late step.** The chain session names a commit that holds TUI09's form and detail; the orchestrator merges it into this branch before S30 is issued (a commit after TUI09's fourth step; its S03 brings `copyFrom`). S30 then adds only calling lines, and one source in `copy.ts`:

| File | Our lines | Where they go |
| --- | --- | --- |
| `B/blocks/form/Component.tsx` | one hook call `useFormLogic`; `logic.valueFor`; `logic.sections`; `<FormMessages>` where `form-error` stands; `<LiveField>` around `<FieldInput>` and `<FieldMessages>` after it; in `save`: `logic.check()`, `logic.valuesToCreate()`, `logic.refused(err)`; `logic.reset()` where the draft is dropped | in TUI09's new field row; the starting values as below |
| `B/blocks/form/copy.ts` | the formula default as the last source of the one pure function that joins the starting values | in that function |
| `B/blocks/detail/Component.tsx` | one call of `useRowComputed` for `[row.id]`; `<ComputedValue>` in place of `<FieldValue>` inside the `<dd>`; `<ComputedNotes>` after the sections | in TUI09's cards |

**Starting value of a field in a new record**, first that applies (ruling of the chain session): what the person **typed**, then the value **copied** by `copyFrom`, then the block's own **`defaults`** ("Starting values"), then the **formula default**. TUI09 builds the first three (its QU09.9 and the brief of its S03) in **one
pure function in `form/copy.ts`**, made so that this track adds its source in one place. S30 does that: the function gets the formula default as its last, optional source (without it, it answers as before), and `live.tsx` calls it wherever it needs a starting value; the small function that S05 put into `live.tsx` for the time before goes.
Nothing else joins starting values. A field the person **cleared** counts as typed and gets no default. S30 tests the order in `test/form/copy.test.tsx` (new cases, TUI09's stay word for word) and on the real block.

| Other file | Our lines | Their lines | Must meet in one place? |
| --- | --- | --- | --- |
| `B/hooks.ts` | `issues[].ruleId`, `createRecord(…: ValuesPatch)`, `TotalsState.refetch?` | `useRecordHistory` and its member of `BlockRuntime` | No, other places of the file |
| `R/data/RuntimeDataProvider.tsx` | create, totals, `settle` | the history member | No, other places |
| `B/index.ts`, `tools/seed/index.mjs`, `e2e/README.md`, `docs/BLOCKS.md`, `docs/DECISIONS.md`, `en.json` | added lines, own blocks | added lines | No: keep both sides |
| `ar-XB.json`, `block-catalogue.json` | generated | generated | No: run `pnpm i18n:test-language` and `pnpm ai:catalogue` again |
| `tools/accept/suites.json` (`minPassed`), `docs/acceptance/suites.json`, `autobuild/kpi.json` | readings | readings | No: the larger floor, main's readings, then measure again |

Block versions: neither track raises `form` or `detail` (both stay at 1; TUI09's settings are additive). TUI05 raises `list`, `board`, `chart`, `figure` from 1 to 2; TUI09 raises none of these.

### Boundary with TUI02

**The condition editor exists once** (board order 119). TUI02 builds `ConditionEditor`, `ConditionLines` and `ConditionWords` in `E/condition/` (its steps S02a, S02b, S03), exported as `@erp/builder/condition` and `@erp/builder/condition/words`. The binding interface is `autobuild/steps/TUI02-CONDITION.md` of its branch; it comes in with the merge. This track builds none, copies none, and changes no file of that folder.

**Who uses what**

| Where | Editor | What an unfinished line does |
| --- | --- | --- |
| Filter of a view (S13, S16) | `ConditionEditor`, through our `ViewFilter` | `incomplete`: nothing of the filter is stored, the last complete one stays, Save is off. A view decides what many pages show, so it is **never stored partly**. `empty` means: no filter |
| Filter of a block, in the settings form (S10) | `ExprEditor`, inside our `ExprWithFormula` | left out, as today: `ExprEditor` does that itself. The block then shows more, to a person who may read those records anyway |
| Conditions of roles | TUI02's own work on the role editor | theirs |
| Rules of a record type (S09), "show when", defaults and calculated values of a field (S08), the formula tab (S10) | `FormulaEditor`: these are formula texts, not conditions of lines | a formula that is unchecked or refused is not saved (QU05.27) |
| The reader's own filter above a list | the list block's editor, as it stands | as today |

**`ExprEditor.tsx`** is written anew by TUI02's S03: it draws its lines with `ConditionLines`; props, texts and tests stay. Our change there (S10) is **one additive prop**, `omit?: ReadonlySet<string>`: ids of fields that are not offered. It is one filter over `type.fields`, at the one place where the component starts from them, and touches nothing below it. When the two meet in the merge, TUI02's file is taken, and
the prop and that one filter are put where its version starts from `type.fields`; `test/forms/queryable-pickers.test.tsx` is red when it was lost. The tabs "Rules" and "Formula" are in a file of our own, so `ExprEditor.tsx`, `expr-rules.ts` and `test/forms/expr-editor.test.tsx` need nothing else. `RolesEditor.tsx` is not touched before the merge.

**When.** S13 is the first step that needs TUI02's commit, S16, S17, S18, S19 and S26 stand on it. They come last of all building steps. The chain session names a commit after TUI02's S03, the orchestrator merges it before S13 is issued. S30 and S31 wait for TUI09's commit in the same way and stand before them; the two groups do not need each other, so if TUI02's commit is there first, the orchestrator may change their places in `plan.json`.

**`e2e/org-units.spec.ts` and `e2e/a11y/org-units.spec.ts` are TUI02's** (chain session, 23 December 2026): its S01 moves them to its workspace `nordic`. No step of this track changes them.

**What the interface lacks for us** (compared on 23 December 2026 with everything S13, S16 and S17 need). None of it stops a step; TUI02 is asked for it through the chain session:

| # | Lacks | Until then |
| --- | --- | --- |
| L1 | `ConditionEditorProps.textView?: boolean` (default off): from the lines a button "Edit as text", from the text "Show as lines" (disabled while `toLines` gives `null`). Today the text view is reached only from the kept view | QU05.60 holds for filters the lines cannot show |
| L2 | `toLines` and `fromLines`: a variable of kind `value` also on the right of `contains` and `startsWith` ("name contains the page's search word"), and it should be said that `ne` takes one whose `mayBeEmpty` is false. The interface names only `eq`, `lt`, `lte`, `gt`, `gte` | such a filter is kept, shown in words, editable as text |
| L3 | A pure `conditionFieldsOf(type, t, lang): ConditionField[]` (own and system fields of a draft's record type, with labels, options and target). Each caller would write it again | S13 writes it for views, in its own file |

Everything else is there: system fields as `ConditionField`, `in` with several values, own variables with `fits`, `check`, `errors`, `readOnly`, words for what the lines cannot show, 390 px and keyboard.

### Boundary with TUI06

Track TUI06 (chain C, about money; branch `claude/final-build-tui06`, its SPEC read at `97c397975`, no plan yet) makes small additions in files this track changes too. It adds the optional setting `convertMoney` to `figure`, `chart`, `board` and `list` (its QU06.7: off when absent, **no** version raised), and the section
`dataSources` to `E/sections.ts` (its QU06.12: feature `datasources.core`, grant `config.edit.workflows`). It also adds one branch in `B/fields/FieldInput.tsx` and in the money branch of `B/fields/FieldValue.tsx`, a prop of `FieldValue` that `list` and `board` set, one widget and one lookup in `E/forms/{schema.ts,SettingsForm.tsx,context.tsx}`,
`connections` in `BuilderApi` (`E/source.ts`), and the preview client in `E/{Builder,context}.tsx`. So here:

- **No restructuring** of these files beyond what a step needs: no file split, no renamed export, no moved function, no reordered setting. New settings are added at the end of the object, new sections as one line.
- **One function per block formats a total.** Every total or sum shown passes through it and through nothing else, so that TUI06's line fits in one place:

| Block | Function | Today (`12dfa8c67`) | Kept by |
| --- | --- | --- | --- |
| `list` | `show(value)` in the totals row | is one function (`list/Component.tsx` 302) | S07, S12 |
| `board` | `formatSum(money, lang)` in `board/model.ts` | inline in `ColumnSum` (was `WithSums`; `board/Component.tsx` 102): S07b takes this one expression out, nothing else | S07b, S12b |
| `chart` | `fmt(series, n)` | is one function (`chart/Component.tsx` 65) | S12b |
| `figure` | `figureText(totals, settings, lang)` in `figure/Component.tsx` | inline, lines 29 to 43: S12b takes this one piece out, nothing else | S12b |

- "Being calculated", marks and refusals are drawn beside the function, never inside it.
- `ComputedValue` hands every prop it does not know on to `FieldValue`, so TUI06's prop of `FieldValue` has one place in the list and the board. Our prop of `FieldInput` is `describedBy`, added at the end.
- The widget `view` (S15) and TUI06's widget are one line each in `widgetOf` and `WidgetKind`; `formulas` (S06) and `connections` are two names in the same `Partial<Pick<…>>` of `BuilderApi`: keep both.
- `convertMoney` is a setting of the block, not of the view: `…WithView` (S12) passes it through untouched, and the settings form (S15) never says "Comes from the view" for it. The view's preview (`ViewTotals`, S18) formats through one function of its own.
- Section order: `views` stands after `data`; `dataSources` is a line of its own beside it.
- Versions: S12 raises the list and S12b the other three from 1 to 2. `convertMoney` raises none.
- Generated files (`ar-XB.json`, `block-catalogue.json`) are generated again; in `en.json`, `docs/BLOCKS.md` and `docs/DECISIONS.md` both sides stay. Whoever lands second merges the other.

## 4. KPIs

| Id | What | Target | Baseline | How measured |
| --- | --- | --- | --- | --- |
| K6 | First load and navigation | navigation p95 at most 150 ms, shell at most 350 kB gzip (`pnpm kpi:k6 --gate`); and at most 30 ms and 4 kB over the baseline | main `507155d4f`: 69.5 ms, 321.27 kB | `K6_STEP=<step> pnpm kpi:k6 --gate`, then `node autobuild/steps/tui05-checks.mjs shell`: S11, S19, S27, S28, closing; `pnpm bundle:report` in S05, S06, S08, S12, S16, S18, S22, S22b, S23, S24 |
| KU5a | Browser time this track adds to `pnpm test:e2e` | at most 60 s, one worker (what S00 saves is everybody's and is not counted); the whole suite, run locally in one piece, inside its 2,400 s, or its row says "not run whole locally" (below) | 190 passed, 0 failed; 2,256 s (13.9 + 23.7 minutes, two halves, 23 December 2026) and 2,103.1 s (one run, the day before) | the lines `Browser time:` of S11, S19, S25, S26, S31, added up by `tui05-checks.mjs budget`; S28 |
| KU5e | Browser time taken out of the suite by S00, no test dropped or loosened | at least 81 s: the 260 s of the first plan less the 179 s (60 + 59 + 60) of the three tests of `org-units` and `a11y/org-units`, which TUI02 took over | 0 | the times per spec file before and after, on the same machine; `tui05-checks.mjs won 81`: S00 |
| KU5b | `pnpm test:a11y` | at most 580 s of its 600 s, a limit that is never raised; the four journeys of this track (60 s) are part of it | 371.5 s, 29 tests | S28 |
| KU5c | Editors load only when opened | 0 requests for the code of the formula editor, the view editor, the drawer and the proposal view before each is opened | none exist yet | tests in `e2e/a11y/formulas.spec.ts`, `e2e/a11y/views.spec.ts`, `e2e/a11y/ai-builder.spec.ts` that watch the requests |
| KU5d | What the form shows is what the store saves | 0 differences on 20 generated rows, dependent fields and defaults included | not shown today | `packages/blocks/test/form-formula.test.tsx`: S03; on the real form `form-block-formula.test.tsx`: S30 |
| K1, K2 | Isolation, permission matrix | 0 leaks, 100 % | 0; 100 % | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`: S28 (K2 because `resolveProposed` stands beside the resolver) |

**Room for the browser tests.** `pnpm test:e2e` runs every spec, the accessibility ones too, with one worker (`builder-many-roles`, the longest builder spec, takes 41.7 s alone) and a limit of 2,400 s that is never raised. On main's code it takes 2,103 to 2,256 s, so 144 to 297 s are free, and TUI09 has
claimed at most 150 s of them. Room is made first: S00 is the first step of the plan, stands on its own and may go to main as a pull request of its own, so nothing else of this track is mixed into it.

*Cause* (read in the code and in the comments of `e2e/plan.ts`; S00 measures it first). The server keeps a workspace's plan and features for 30 s (`RUNTIME_TTL_MS`). A test that moves a workspace to another plan (`withPlan`) waits for that twice, there and back. Most of the tests that took 50 to 60 s on 23 December make
such a change and little else; their neighbours in the same files take 2 to 10 s. The cache is right for the product and stays; server code is not touched.

*Cure (S00).* A fourth seeded workspace `basic` with a plan of its own (`core`, `builder`, `org.units`; not public, so sign-up does not offer it). Three tests that move globex to exactly such a plan use it instead: `extras/csv` ("a workspace without the
feature", 60 s), `extras/pdf` (55 s), `extras/puck` (51 s). `navigation` (60 s) and `design-pickers` (37 s), which switched an override on and off, run in the gallery, where the seed switches the two features on. Together 263 s, expected about 50 s afterwards. Every assertion and every way through the app stays, those inside `withPlan` (the exact list of features) too.
The three tests of `org-units` and `a11y/org-units` (60, 59 and 60 s) were part of this step and are TUI02's now; so the least that must be won went from 260 s to 260 - 179 = 81 s.

*What the new specs may take*: **60 s for the whole track** (board order 112; 100 s in the second plan, 170 in the first). What S00 saves does not make that more. Nobody of this track splits or groups spec files into projects or shards, and nobody changes `ci.yml`.

*On GitHub* the same suite runs on three machines, each with a fresh database (board order 139, chain A's work in main); a new spec file is given to one of them by itself. So **a spec file stands alone**: it never needs a row, a page, a published version or a workspace that another spec file made, nor the order of the files. What the seed gives is fine; everything else the file makes itself. The tests inside one file may build on each other (`describe` in serial mode): S31 goes on in the file of S11 for that reason.

*The whole suite locally* keeps its 2,400 s. When it is not run whole here, or not in that time, the row of `test:e2e` says **"not run whole locally"**, never "met" (orders 132 and 139); the proof is then GitHub's `e2e` on the head of the pull request together with this track's own specs run locally. A red test is never "not run whole". S28 and the closing do so.

*What things cost* (runs of 23 December): a sign-in by the code 1 to 2.8 s in the page, 0.2 s through the API (`apiSignIn`, its cookie in the context); one builder screen with sign-in, two loads and two scans 4.2 to 4.9 s; one scan 1 to 1.5 s, of which 0.5 s is a fixed wait in `scan.ts`; a publish with its page load 1 to 2 s. So:

- **One journey per area**, in one spec file: `describe` in serial mode, one page, **one sign-in**, one publish. It walks through several pages and **scans as it goes**. The four files that scan stand under `e2e/a11y/`, so `pnpm test:a11y` and `pnpm test:e2e` both run them, once each, and no second way through the screens is needed.
- Blocks are looked at together: the test's own page holds the list, the board, the chart and the figure.
- Records, blocks and what is not the point of the test come through the API, never by clicks.
- **No fixed wait.** `scanState(page, label)` in the new helper `e2e/a11y/state.ts` (S11) waits until no finite animation runs (`document.getAnimations()`), then calls `findings` of `scan.ts`: the same rules on the whole page. `scan.ts` is not changed.
- A wait of the product is walked over with Playwright's `page.clock` (the five seconds of "being calculated"); the server's answers stay real.
- "Without the feature" is looked at once on acme for all three functions: S11 opens the builder there, S19 and S25 add one expectation each.

| Step | File | What its journey proves, `[scan]` marks a state scanned on every run | Seconds |
| --- | --- | --- | --- |
| S11 | `e2e/a11y/formulas.spec.ts` | the formula editor's code is not asked for before; a computed field built with the editor `[field form: suggestions open and an error in "show when"]`; `[rules editor]`; `[condition with its formula tab]`; publish; the page with list and board `[list and board with marks]`; "being calculated", then sorted without a reload; acme | 19 |
| S19 | `e2e/a11y/views.spec.ts` | the tab's code; "Open deals" built and seen in the preview, a column moved by keys `[full view with grouping, measures and preview]`; publish; the rows and numbers of list, board, chart and figure equal the API's; `viewer@globex.test` without the field `[page with a view that is not available]` | 15 |
| S25 | `e2e/a11y/ai-builder.spec.ts` | the code of drawer and proposal; one unscripted question `[drawer with the refusal]`; proposal `[proposal with problems and its page]`; Discard; a change by another session, Apply is refused; Apply | 10 |
| S26 | `e2e/a11y/template-assist.spec.ts` | `[Views tab with its note]`, a new view; `[proposal]`; Apply, the draft holds the page, versions unchanged | 8 |
| S31 | `e2e/a11y/formulas.spec.ts` | on the page and type of S11: default, live value, show when, `[form with a rule message]`, correct, save, number, `[record page]` | 8 |
| Sum | | 11 states, 22 scans: about 25 s; the flows about 35 s | 60 |

*The two suites.* `test:a11y` took 371.5 s of 600 s; this track adds 60 s: 432 s. With all of TUI09 (at most 100 s) and TUI02 (about 5 s more than it takes out) it is about 537 s, with 85 s for this track 562 s: it fits, with little left. `minPassed` is 190 (`test:e2e`) and 29 (`test:a11y`); our six tests or more count in both, and S28 raises the floors with `--floor --raise`. No check lists spec files by name: `tools/checks/e2e-gate.mjs` reads the whole folder `e2e/`, and `playwright.config.ts` leaves out only `pwa` and `perf`.

**How a screen is scanned.** Every `[scan]` state twice: in English at 1280 wide and in `ar-XB` at 390 x 844; at both, `document.documentElement` has `scrollWidth <= clientWidth`. (`e2e/a11y/role-apps.spec.ts` uses 1600 x 1000; do not copy that.) `scanState` changes language and size on the open state and changes them back; where that closes the state (suggestions), it is opened again.

**What a component test proves instead** (jsdom, no server, no layout), each in the step that builds the part, with its controls found by `getByRole` and their names; in S08, S09, S13, S16, S17, S22, S22b and S24 in `ar-XB` too:

| State | Test | Step |
| --- | --- | --- |
| Suggestions, keys, error tied to the text | `packages/ui/test/formula-editor/formula-editor.test.tsx`; S06 scans the editor once in a real browser (below) | S04, S06 |
| Field form: closed, each section, the dialog "store the result" and its focus | `schema-editor/formula-section.test.tsx` | S08 |
| Rules editor empty, full, removing; the line "being calculated" | `schema-editor/rules-editor.test.tsx`, `field-status.test.tsx` | S09 |
| Marks and "being calculated" in list, board, chart and figure | `computed-display.test.tsx`, `computed-board.test.tsx`, `figures/groups.test.tsx` | S07, S07b, S12b |
| Views tab empty, new view, a column moved by keys, focus after create and remove | `views-editor/editor.test.tsx` | S16 |
| The filter: lines, unfinished, kept, as text with an error | `views-editor/view-filter.test.tsx` | S13 |
| "This view is not available to you" in each block | `view/list.test.tsx`, `view/blocks.test.tsx` | S12, S12b |
| Drawer empty, waiting, each refusal text (AI off, daily limit), the way by keyboard | `assist/panel.test.tsx` | S22 |
| Proposal by keyboard; Apply blocked by wrong settings; "changed after this proposal"; ticks | `assist/proposal.test.tsx`, `assist/apply.test.tsx` | S22b, S24 |
| Staff: a second change in between | `apps/admin/test/template-source.test.ts` (`isCurrent`) with `apply.test.tsx`; support without the editor: `e2e/admin/templates.spec.ts` as it stands | S26, S24 |

No component test runs axe: `axe-core` is installed only inside `@axe-core/playwright`, no package of ours names it, and jsdom has neither colours nor layout, so its contrast and overlap rules would say nothing. No package is added.

**The formula editor before it has a page.** S01, S04 and S06 go to main in a pull request of their own, before any screen shows the editor. In that cut its accessibility is proven twice, and neither is browser time of the suite: names, roles, ARIA and keys by S04's component tests on every run; and once by S06 in a real browser, on a temporary page that is deleted (all rules of axe, both sizes, both languages; line `Scanned once:`). No spec for it is added to the suite, because a page only for tests
would have to stay in the app. From S11 on the journey scans the editor on its real screen on every run, as its first state, inside S11's 19 s.

**Scanned once.** The temporary picture spec of S11, S19, S25, S26 and S31 (deleted afterwards, not counted) also runs `scanState` on **every** state it takes a picture of, and on those without a picture: the dialog "store the result", the new-view form, the staff's drawer; the field form, the full view and the proposal in all four combinations. The line
`Scanned once: <n> states, 0 findings` stands in the report, with the names under it. So each state was scanned on the real page when it was built; only the 11 above are scanned again on every run.

**If the room becomes 85 s** (asked of the chain session): only `BUDGET` in `tui05-checks.mjs` changes; each step's share grows with it (`share <step>` prints it), and KU5a here and in `plan.json` names the new figure. The states that are then scanned on every run too, the first ones first, about 2.2 s each:

| | State | Step |
| --- | --- | --- |
| 1 | the empty drawer | S25 |
| 2 | the view's filter as text with an error | S19 |
| 3 | the staff's drawer | S26 |
| 4 | the new-view form | S19 |
| 5 | the dialog "store the result" | S11 |
| 6 | the form with a field that appeared and a default | S31 |
| 7 | the empty Views tab | S19 |
| 8 | the list while a field is being calculated | S11 |
| 9 to 11 | the field form (S11), the proposal (S25) and the full view (S19) in the two other combinations of size and language | S11, S25, S19 |

Still only once then: the blocked and the stale proposal and the line "being calculated" at a field. A step whose brief is being built takes its lines of this table in this order as far as its share reaches; a step already committed leaves its lines to S27, which may lengthen the journey files with what is left of the room.

So the whole suite is expected at 2,256 - 81 + 60 = 2,235 s at most with this track alone (about 2,105 s when S00 wins what it is expected to), and at most about 2,378 s when all of TUI09 (100) and TUI02 (about 43 more than it takes out) are in it too: inside the limit of 2,400 s, with little left. The slower of the two readings is the base here; the other one is 153 s less. A step that goes over its number looks for the cause first (a wait for a refetch, a second sign-in, a page loaded twice, data made by clicks instead of the API) and shortens its own tests. `Browser time: <n> s` is what the step added: the seconds Playwright prints for its tests plus what `beforeAll` and `afterAll` take, the smallest of three runs in a row on a machine
with nothing else running. What a step leaves unused, the later ones may use; the sum never passes 60. If a step still does not fit, it is `STATUS: BLOCKED` with the seconds of each part; no scan and no expectation is dropped to fit. No wait for a thirty-second refetch, no override and no plan set by a test. The sum of all suite limits is 16,195 of 16,200 s: this track adds **no suite entry**; `minPassed` goes up only by `node tools/accept/run.mjs --floor --raise` in S28.

## 5. Steps and what can be built side by side

In this order. "∥": may be built beside the step under it.

| Step | What | First cut |
| --- | --- | --- |
| S00 | Room in the browser suite (nothing of this track in it) | (ground) |
| S01 | Texts of the formula editor, stylesheet, the three functions on in globex | (ground), early pull request |
| S04 | Formula editor | 3, early pull request |
| S06 | Formula tools and modes | 4, early pull request |
| S01b | All other texts, namespace `views` | (ground) |
| S03 | Formulas in the form: evaluation, data hooks, import rule | 1 |
| S23 ∥ | `resolveProposed` (early: it carries the rights) | 12 |
| S05 | Parts of the form: live values, messages (without `Component.tsx`) | 1 |
| S07 | `computed.ts` and the list | 2 |
| S08 ∥ | Field form | 4 |
| S07b | Board | 2 |
| S09 ∥ | Rules, status | 5 |
| S10 | Formula tab of a block's condition, pickers | 5 |
| S11 | Suites of formulas in builder, list and board; K6 | 6 |
| S12 | A view in the list, prefetch, version 2 | 7 |
| S12b ∥ | A view in board, chart and figure | 7 |
| S14 | Stored versions (`raiseNode`) | 7 |
| S15 | View picker | 7 |
| S20 ∥ | Draft store: ask, apply once | 11 |
| S21 | Logic of a proposal | 11 |
| S22 | Button and drawer | 11 |
| S22b | Proposal view | 11 |
| S24 | Proposed page, apply | 12 |
| S25 | Suites of the AI help | 12 |
| S30 | **After the merge of TUI09's form and detail**: the calling lines | 1, 2 |
| S31 | Form and detail in the browser | 6 |
| S13 | **After the merge of TUI02's condition editor**: the view's filter on it | 8 |
| S16 | Views tab | 8 |
| S17 | Grouping, measures, roles | 9 |
| S18 | Preview of a view | 9 |
| S19 | Suites of views; K6 | 10 |
| S26 | Staff templates | 13 |
| S27 | Harden | (end) |
| S29 | Documents | (end) |
| S28 | Acceptance | (end) |

**Two early pull requests.** S00 alone; then S01, S04 and S06 together (board order 131: TUI04 waits for the formula editor). That second cut is whole in itself: the editor, its lazy form for the builder, the names and the checks behind it, its own texts and tests. No screen shows it yet, nobody sees a change, and nothing in it waits for a later step. S01b starts what comes after.

**Pairs.** The two steps of a pair have no dependency on each other and share no file apart from the catalogs, `block-catalogue.json` and `docs/DECISIONS.md`.

| Pair | Files of the first | Files of the second |
| --- | --- | --- |
| S23 and S05 | `packages/config/src` | `B/blocks/form/live.tsx`, `B/fields` |
| S08 and S07b | `E/schema-editor` | `B/blocks/board` |
| S09 and S10 | `E/schema-editor`, `E/formulas/useFormulaStatus.ts` | `E/forms`, `E/page-editor`, `E/puck` |
| S12b and S14 | `B/blocks/{board,chart,figure}` | `E/page-editor`, `E/puck` |
| S20 and S21 | `E/store.ts`, `E/source.ts`, `E/index.tsx` | `E/assist/*.ts` |

S03 and S04 were built ahead side by side while S00 ran, S01 before them; their briefs still name each other, and each is brought in when it is issued. S04 and S06 build on each other and S07 no longer follows S06, so these steps have no partner now. S23 depends on nothing and may be built ahead at any time.

**How a pair is built** (for the orchestrator). `ab.mjs` knows one current step and commits the whole tree, and ports, database names and the reset of the browser database are fixed for the machine. So:

1. `ab.mjs` issues the first step F; it is built in the main checkout as always. Meanwhile the second step P is built ahead in a git worktree of the commit F started from (`git worktree add --detach <folder>`, then `pnpm install --offline --frozen-lockfile` there). Its builder gets the same brief and commits nothing.
2. In the worktree every command that starts PostgreSQL, a server, a browser or `pnpm verify` runs through `bash autobuild/steps/tui05-iso.sh <name> <command…>`: own network, own processes, own PostgreSQL cluster, and a copy-on-write view of that worktree. **What such a run writes is thrown away**, except `.tmp`, which stays in `${TMPDIR:-/tmp}/tui05-iso-<name>/dottmp`. So files
   that a command generates (`pnpm i18n:test-language`, `pnpm ai:catalogue`) are generated without the tool; they need no database. The tool starts its own cluster: **never `pg_ctlcluster` inside it**, it would reach for the data folder of the machine's cluster.
3. P is not brought in while F is open. When F is committed and `ab.mjs next` issues P, the orchestrator brings in from the worktree: the patch (`git add -N . && git diff --binary HEAD`, applied with `git apply --3way`), `autobuild/reports/<P>.md`, and from `dottmp` the three files `<P>-verify.log`, `<P>-tree.json`, `<P>-vitest.json` into `.tmp/`. In `docs/DECISIONS.md` and `en.json`
   both sides stay; `ar-XB.json` and `block-catalogue.json` are generated again.
4. The gate then runs as for any step, on the joined tree. The script `verified` compares contents, not times: a file of P that had to change while joining (for example `en.json`) makes the log stale, and the full verify runs once more on the joined tree. If P was built on something F's review changed, its builder is asked to look at it again before the gate.
5. **One full verify for several steps** (board order 159). Steps built ahead that change no file in common may share one run: each is first reviewed by an agent that did not see the work (its narrow tests, typecheck, lint and `pnpm check` green), then all stand as commits of their own in one worktree, and `verify <step>=<commit> <step>=<commit>` runs there and writes the proof of each. The gate's `verified` is the same as ever: a file of a step that differs from what the run read makes its proof stale. The orchestrator tells the builder and the reviewer of such a step to leave the full verify out. When `ab.mjs` issues the review, the same reviewer compares the committed step with what it read and then writes `<step>.review.md`.
6. The worktree is removed after the commit of P. A partner that is not ready when it is issued is simply built on in the main checkout.

At most two heavy commands at once on this machine (4 CPUs): full verify, browser run, KPI run; beside a full verify nothing heavy runs, it takes both places (board order 159). `node autobuild/steps/tui05-checks.mjs heavy <command…>` waits for one of two machine-wide places; `heavy --alone` for both (every KPI run, and the measured runs of S00, S11, S19, S25, S26, S31). `verify <step>` takes both places by itself.

**The full verify and known reds.** `verified <step>` (every gate) accepts a run with exit 0, or one with exit 1 when all of this holds: only the phase `pnpm test` failed; the run has at least 60,000 tests and no unhandled error; every failed test is on the list in the script, by file **and** title; none of them is in a package whose product code this step changed (tests and the generated catalogue do not count); a red of the scope matrix or of the plain SQL says itself that a time limit was reached; and each of these files, run alone by the
script, exits 0. In S03, S06, S12, S12b, S23, S24, S27 and S28 the scope matrix and the isolation of the plain SQL are never excused. In both cases the content of each changed file under `packages/`, `apps/`, `tools/` and `e2e/` must be what it was when the run started. **Reviewer:** changed no code: run only the step's commands; changed product code: run `verify <step>` once more, which
replaces the log. In S12, S18, S20, S23, S24 and S27 the reviewer always runs it.

**Who owns each risk**: stored block versions S14 (and `raiseNode` before an apply S24); checking every proposed block's settings and what a proposal uncovers S21, used by S22b and S24; the import rule for `@erp/records/formula` S03; the stylesheet S01; the time limit of the browser suite S00 (and TUI02 for `org-units`); the condition lines at 390 px TUI02's S03, seen again in S11 and S19; the first load S06,
S08, S12, S23 and S24 by `bundle:report`, S11, S19, S27 and S28 by K6; the order of the list and board changes S07 and S07b before S12 and S12b; the meeting with TUI09 S30, with TUI02 S13.

## 6. The shell (TUI01)

Nothing is needed from it. Planned interface (chain session, 23 December 2026, board order 97; TUI01 part A is building it, names may still move): `registerShellEntries({ key, place, labelKey, opens, feature, right, order,
icon })` in the module's own file under `packages/server/src/procedures/`; a page with its own address is one file in `apps/client/src/screens/`; `MainAction` of `@erp/ui` is a page's main button; `number` a count at a menu
item, `soldApart` a lock. **Until it lands**: build on today's shell, keep each menu entry and each main button in ONE place so that the change is one line, never touch `shell.tsx`. This track adds no menu entry: the builder is
there already; "Views" is a tab inside it, one line in `E/sections.ts`; "Describe it" is one button in `E/Builder.tsx`. Should the shell track take over the builder's section bar, it keeps `nav[aria-label="Sections"]`, which
the browser suites use, and lets it wrap at 390 px.

## 7. Out of scope

- Formulas: the PDF of a detail page shows a `read` field empty (`B/blocks/detail/definition.ts` uses the stored row); calendar, chart and figure do not show `read` values (their pickers no longer offer them; a stored field that is still being calculated is said, S12b); workflow
  formulas (TUI04); an editor for `unique`, `onDelete` and `prefix`/`digits`; formula controls for staff (A7, Missing 1).
- Views: `viewId` on calendar, detail, reports and print blocks; charts of two groupings or several measures; views a reader saves for themselves; page parameters, current user and `in` in the filters of blocks and roles (the prop
  exists, no caller sets it); duplicating a view; keeping unsaved edits between tabs.
- AI help: the staff editor of one customer's configuration (no procedure; the button does not show there); proposing roles; editing a proposal line by line or applying a part of it; keeping proposals; the workflow editor (TUI04: a
  proposed workflow is listed by name only); the chat (TUI16).
- Any change of look of `form` and `detail`; anything of the shell; any server code; any plan or price.

# Part A: Formulas and rules (S03 to S11, S30, S31; QU05.1 to QU05.39)

Rows 43 to 47 of `autobuild/UI_DEFERRED.md`. Sources: `docs/design/part-07.md` 2.20 to 2.28, 4.8;
`docs/FORMULAS.md`; `autobuild/archive/T07D/SPEC.md` Q7.68 to Q7.73.
All procedures needed by the workspace's screens exist. The logic is in main; only screens and four
small client-side gaps (A7, "Missing") are built here.

Words used: **mode** of a computed field is `save` (stored at save, own fields only), `read` (never
stored; for sort, filter, group and total the field does not exist: `unknown_field`) or `job` (stored
by a job). The mode is **derived**, it is not in the field's body.

## A1. What stands

| Thing | Where | Gives | Missing |
| --- | --- | --- | --- |
| Plans hook | `B/hooks.ts` 137 (`TypePlans`), 749 (`useFormulaPlans(typeId)`) | `{computed: Record<fieldId,{plan,mode}>, defaults, showWhen, rules: {id, plan\|null, fieldId?, message}[]}` or `null` | `null` means "none" and "still loading"; no dependency order (derive it from `plan.deps`) |
| Computed values hook | `B/hooks.ts` 150, 161, 757 (`useComputed(typeId, ids)`) | `{values: {[recordId]: {[fieldId]: {value, partial, stale?, error?}}}, loading, error}`: `read` fields, and `job` fields that are not ready | no block calls it; a new id set starts empty |
| Their runtime | `R/data/formulas.ts` 47 to 105; keys `R/data/keys.ts` 95 to 101 | plans once per `configVersion`; computed in chunks of 200, again every 5 s while `stale`, else at `POLL_MS` | a write made in this browser does not re-read them: `settle` (`R/data/RuntimeDataProvider.tsx` 649) touches `typeKey` only |
| Refusal of a save | `R/data/errors.ts` `issuesOf`; `B/hooks.ts` 34 | `issues?: {path, code}[]` | **drops `ruleId`**, though the store sends it (`packages/records/src/store/computed.ts` `checkRules`) and the contract carries it (`packages/api-contract/src/schemas/config.ts` 354) |
| Create | `B/hooks.ts` 172, `R/data/RuntimeDataProvider.tsx` 189, 747 | `createRecord(typeId, values: Values)` | cannot send `null`; the API takes it (`contract/records.ts` 84: `valuesPatchSchema`), and the store fills a default only when the key is **absent** (`applyDefaults`, `store/computed.ts` 396) |
| Form block | `B/blocks/form/Component.tsx` (`valueFor` 126, save 179, error 217, `FieldInput` 242), `model.ts` | draft, page "Starting values", required check, conflict | everything of row 43 |
| List block | `B/blocks/list/Component.tsx` (`cellValue` 59, `sort` 100, `filterFields` 160, `ListStatus` 256, `TotalsRow` 286), `query.ts` | table, sort, filter, totals | row 44 |
| Board block | `B/blocks/board/Component.tsx` (`ColumnSum`, `CardBody`), `model.ts` (`sumField`) | columns, cards, sums | row 44 |
| Detail block | `B/blocks/detail/Component.tsx` 81 | read-only record | row 44 |
| Field display | `B/fields/FieldValue.tsx`; `FieldInput` draws `FieldValue` for `field.readonly` | one value; "—" when empty | marks (partial, stale, error) |
| Evaluation in the browser | `@erp/formula/eval` `evaluatePlan(plan, ctx)`; `@erp/records/formula` `rowContext(type,row,base)`, `fromFValue(field,v)`, `currencyDigits` | the server's own functions, no parser | `.dependency-cruiser.cjs` 123: `packages/blocks` may import `@erp/records` only at `/expr` and `/model` |
| Check | `formulas.check` (`packages/api-contract/src/contract/formulas.ts`, handler `packages/server/src/procedures/formulas.ts` 152) | checks against the caller's **draft**; exactly one issue, UTF-16 offsets, `to` exclusive | names options by **id only**: `planFormula` gets no `optionLabels` (164), nor does publish. `status = "Open"` is `unknown_option` when the id is `open` |
| Function list, status, retry | `formulas.functions`, `formulas.status`, `formulas.retry` (same files) | see section A3 | not in `BuilderApi` (`E/source.ts`) |
| Field form | `E/schema-editor/FieldForm.tsx`, `model.ts` (`FieldDraft`, `fieldBody` keeps unknown members, `updateFieldOps`) | label, key, type, options, target, required | row 46 |
| Record type editor | `E/schema-editor/SchemaEditor.tsx` | types, field table, inline forms | rules, status line |
| Condition editor | `E/forms/ExprEditor.tsx`, used by `forms/SettingsForm.tsx` 297 and `roles-editor/RolesEditor.tsx` 494 | rules or JSON | Formula tab; written anew by TUI02 (section 3) |
| Pickers | `E/forms/pickers.tsx` `FieldPicker`; `E/page-editor/lookups.ts` `lookupsOf(objects)` | fields by type | do not know a field's mode |
| Modes of a draft | `packages/records/src/formula/plans.ts` `plansOf(schema)`; browser-safe, already reached from `@erp/records/model` by `schemaIssues` and `effectivePolicy` | exact modes, cached | no browser-safe export: `@erp/records/formula/server` also loads `@erp/db` |
| Combobox pattern | `E/forms/RolePicker.tsx`, `B/fields/UserPicker.tsx` | focus stays in the box, arrows move, Enter takes, Escape closes | for an `<input>`, not a text area |
| Texts | `packages/i18n/locales/en.json` `formula.issue.*` (15), `formula.error.*` (8), `formula.fn.<NAME>` (60) | issue, value error and function help | screens' own texts (section A3) |

Facts a builder must not guess:

- The server evaluates with `timeZone: 'UTC'`, `today` = UTC day, `userId` = the actor. The browser uses
  the same, never the local zone.
- A default is evaluated on the **sent** values only: never on another default nor on a computed value.
- `showWhen` is never read by the store. A required field without a value is refused on create even when
  the form hides it.
- A rule holds only when its value is exactly `true`; empty counts as failed.
- Before S01 the Tailwind build of both apps does not scan `packages/builder` (`apps/client/tailwind.ts` 18); from S01 on it
  does, and any class may be used there (section 2, item 10).

## A2. Requirements

Form block (S03 the evaluation, S05 the parts, S30 the block itself, S31 in the browser)

- **QU05.1** A `save` field in a form shows, read-only, the value its plan gives, in dependency order, after every edit, in create and in edit mode, equal to what the store
  then saves; a new record counts every default, shown or not. Over a value only the store can know (a number, the creator's unit) it says "Calculated after saving". It is never part of `createRecord` or `updateRecord`.
- **QU05.2** An evaluation error of a `save` field shows the empty value with the error mark and the text
  `formula:error.<code>`. `currency_mix` (found in the browser, or refused by the server at the field's
  path) shows its text at the field and blocks Save.
- **QU05.3** A `read` or `job` field in a form shows, in edit mode, the saved record's value
  (`useComputed`, else the stored one) and never a live one; in create mode "Calculated after saving".
- **QU05.4** A field whose `showWhen` plan is not `true` is not drawn; its value stays in the form, is
  kept in the record, and an edit made before it was hidden is still sent. When it shows again the value
  is there.
- **QU05.5** A required field without a value is drawn whatever its `showWhen` says, so a save can always
  be completed.
- **QU05.6** On Save every rule the browser can check is checked; a failed one shows its message at
  `fieldId`, or at the top when it has none or the field is not drawn, and nothing is sent. A rule that only fails because of a value the store still fills in never stops a save. After the
  first attempt messages follow the edits.
- **QU05.7** After a server refusal with `rule_failed` or `rule_error` the form shows the message of the
  rule named by `ruleId`, placed as in QU05.6; a rule the plans answer does not hold gives the general
  text. The input is kept.
- **QU05.8** A new record's form shows formula defaults. Order: what the person typed, the copied value (`copyFrom`), the block's "Starting
  values", the formula default. An unedited default follows its inputs. Clearing it stays cleared: the
  save sends `null` for it.
- **QU05.9** A form whose type has no plans behaves as before and loads no evaluation code.

List (S07), board (S07b), detail (S30)

- **QU05.10** List, detail and board show a `read` field and a `job` field that is not ready from
  `useComputed` for the rows shown, and every other field from the row.
- **QU05.11** A `partial` value carries a mark, and the block explains it once in words. So for `stale`.
  An `error` shows the error mark. Marks have a text for screen readers.
- **QU05.12** `records.computed` is asked only when a shown field has mode `read` or `job`. Values already
  shown stay while "Load more" reads more, and are read again after a record write in this browser.
- **QU05.13** A read refused with `field_not_ready` shows "being calculated" (not an error), is asked
  again every 5 seconds, and shows the rows without a reload once ready. When the person chose the sort
  or filter, a button takes it away.
- **QU05.14** A `read` field, and a computed field whose mode is not known, has no sort button, is not
  offered in the filter, has no total and no board sum; a stored sort on a known `read` field is left out.
- **QU05.15** A total or board sum on a field that is not ready says "being calculated" and follows by
  itself.

Formula editor (S04)

- **QU05.16** While a name is typed, a list offers the fields, relations and functions that match it by
  name or label, at most 8 drawn at a time; accepting one replaces the word at the cursor.
- **QU05.17** After `relation.` it offers the related type's fields, to a depth of two relations; inside a
  text literal compared with a choice field it offers that field's options and inserts the **id**.
- **QU05.18** With the cursor inside a call it shows the function's signature, the current parameter
  marked, and its help text.
- **QU05.19** 300 ms after the last edit it calls `check` once; an answer for an older text is dropped;
  an empty text is not checked.
- **QU05.20** The first error shows its text, line and character and the marked piece; a button puts the
  cursor on it. A correct formula shows its result type.
- **QU05.21** It works by keyboard alone, is a labelled text area with `aria-invalid` and described by its
  error, and is announced politely; in right-to-left the formula text stays left-to-right.
- **QU05.22** It lives outside the builder and staff code, imports no parser and no server client, and no
  byte of it is in the client's first load.

Field form (S06, S08)

- **QU05.23** With `records.formulas` on, the field form offers the sections Computed value (types text,
  number, money, yes/no, date, date and time), Default value, Show when and Number pattern (type text),
  closed unless set, each saved into the field's body.
- **QU05.24** A computed field cannot be required, unique, numbered or have a default: these controls are
  disabled with a reason, and their members leave the body on save.
- **QU05.25** "Store the result" is offered when the formula's mode is `read` or `job`. Turning it on asks
  for confirmation; a formula that cannot be stored says why and is not saved.
- **QU05.26** A number pattern is checked while typing by `parsePattern`, shows an example number, and
  offers the date field and the per-field counter.
- **QU05.27** A form with an unchecked or refused formula cannot be saved.
- **QU05.28** Without the feature, without the right `config.edit.data` or without the formulas API (staff), no formula control is shown anywhere, the
  members of an existing field are sent back unchanged, and a computed field says that it is calculated.
- **QU05.29** A reference field can be marked "Index this field", which stored calculations over other
  records need (`needs_index`).

Rules, status, conditions (S09, S10)

- **QU05.30** The rules of a record type can be added, changed and removed (at most 50), each with a
  checked formula, a message per language and an optional field.
- **QU05.31** A stored computed field shows "Being calculated: 1,200 of 3,000", or that it failed with a
  Retry button; the line follows every 5 seconds while something is filling and stops then.
- **QU05.32** A condition of a block (settings form) can be written as a formula in a second tab; only the version 1 condition is kept. A correct formula that is no condition says so and changes nothing. Who may not change data (`config.edit.data`) has no such tab. Role conditions are TUI02's and get none.
- **QU05.33** Pickers for sort, group, measure, sum, board column and calendar dates, and the condition
  editor, do not offer `read` fields. A value already set stays visible.
- **QU05.34** A formula problem of the draft (`invalid_formula`, `formula_type`, `formula_cycle`,
  `too_many_formulas`, `needs_index`, `invalid_setting`) is shown in words at its field or record type.

Suites (S11; form and detail S31)

- **QU05.35** In the browser: a computed field built in the builder shows in the list (S11), live in the form and on the record page (S31).
- **QU05.36** In the browser: a rule message, a default, a show-when field and a number pattern work.
- **QU05.37** 3,000 records are recalculated after a formula changed, and every one has the right value: proven by a server test. In the browser: a list sorted by a field that is being calculated says so and shows the rows, sorted, without a reload once it is ready.
- **QU05.38** Form, detail, list and board with marks, formula editor, field form, rules editor and condition tab have no serious or critical accessibility finding, in English at 1280 px and in the right-to-left test language at 390 px, and do not scroll sideways. Scanned on every run of `pnpm test:e2e` and `pnpm test:a11y`: the field form with suggestions open and an error, the rules editor, a condition with its formula tab, list and board with marks, the form with a rule message, the record page. Scanned once, with their pictures: the dialog "store the result", the states "being calculated", the field form in the two other combinations of size and language. Names, roles and keys of every state: component tests.
- **QU05.39** K6 holds as section 4 says: its gate, and at most 4 kB and 30 ms over the baseline.

## A3. Screens

Common to all: tokens and parts of `@erp/ui` only; mock-ups `BlockForm`, `BlockBoard`, `BlockDetail`,
`Components` in `autobuild/designs/vanyre/mockups/` (for `form` and `detail` TUI09 draws the look: section 3). Controls are 36 px high, label 14 px/600 over the
control, gap 6 px, error text 13 px in the destructive token under the control. Amber (`signal`) is for AI
only: never for "being calculated" or "partial". The keys listed below are in the catalogs since S01b, those of namespace `formula` since S01.

### A3.1 Form block (S03 the pure file, S05 the parts, S30 the calling lines)

Place: every page with a form block, page or drawer (mock-up `BlockForm`). Seen by everyone who sees the
form; nothing is gated on `records.formulas` (plans are feature `core`).

New `B/blocks/form/formula.ts` (S03), pure, no React; it is loaded by `import('./formula.ts')` in
`live.tsx` only when `useFormulaPlans(type.id)` is not null (QU05.9):

```ts
export interface FormBase { now: Date; userId: string | null }
export interface LiveValue { value: StoredValue | null; error?: FormulaErrorCode }
/** A new record as the store will build it, as far as the browser can know it. */
export interface CreateRow {
  /** `sent` plus every default of the plans, shown or not, locked or not, evaluated on `sent`. */
  row: RecordRow;
  /** Fields empty in `row` that the store may still fill, or that nobody can fill on this form. */
  open: ReadonlySet<string>;
}
export function createRow(plans: TypePlans, type: ResolvedRecordType, sent: ValuesPatch, drawn: ReadonlySet<string>, base: FormBase): CreateRow;
/** `save` fields in dependency order (from `plan.deps`), each on `row` with those before it. A field that depends on one in `open`, directly or through others, is left out. */
export function liveValues(plans: TypePlans, type: ResolvedRecordType, row: RecordRow, base: FormBase, open?: ReadonlySet<string>): Record<string, LiveValue>;
/** Ids of the fields whose condition is not true; a plan error hides nothing. */
export function hiddenFields(plans: TypePlans, type: ResolvedRecordType, row: RecordRow, base: FormBase): ReadonlySet<string>;
/** Rules the browser can decide; `undecided` ids are left to the server. */
export function ruleIssues(plans: TypePlans, type: ResolvedRecordType, row: RecordRow, base: FormBase, open?: ReadonlySet<string>): { failed: { id: string; code: 'rule_failed' | 'rule_error' }[]; undecided: string[] };
/** What the form shows and sends: defaults on `sent` (values without null), for writable fields that are not computed or numbered. */
export function defaultsFor(plans: TypePlans, type: ResolvedRecordType, sent: Values, base: FormBase): Values;
```

- Every evaluation: `evaluatePlan(plan, rowContext(type, row, {now, today: now.toISOString().slice(0,10),
  timeZone: 'UTC', userId, currencyDigits, deadlineMs: FORMULA_LIMITS.deadlineBrowserMs}))`, then
  `fromFValue(field, value)`; inside `try`, a throw counts as an error result.
- **Create.** The store first fills every default whose field has no sent value, a locked field too (`packages/records/src/store/write.ts` 256 to 266); then the creator's unit and the numbers; only then it computes and checks rules. `createRow` does the first part: `id: ''`, owner and creators = `scope.user.id`,
  `version: 1`, `values` = `sent` without `null`, plus each default of `plans.defaults` whose field `sent` does not name (a `null` in `sent` was cleared by the person and gets no default), all evaluated on `sent`. What it cannot know is `open`: fields empty in `row` that have `autoNumber`, have `orgUnitDefault`, are locked for this person, or are not drawn.
- **Edit.** `row` = `base` with the draft laid over it; `open` is not given.
- In create mode a rule that does **not** hold and depends on a field in `open`, directly or through computed fields, goes to `undecided`: the server decides. A rule that holds is as usual. So a rule `quantity > 0` with the default 1 on a field that is not on the form never stops a save.
- A rule is decided in the browser only when `plan !== null`, `plan.needs.length === 0`, `!plan.cross`, and
  no id in `plan.deps` is a computed field whose mode is not `save`. The same test for `showWhen`: with
  such a dependency the entry of `useComputed` is used in edit mode; without one the field is drawn.
- `sent` for `defaultsFor`: the starting values joined without the formula default, without `null`.
- **One place joins starting values.** In S05 a small unexported function of `live.tsx` (typed, copied, `defaults`, formula default), used by `valueFor`, `sent` and `valuesToCreate`; S30 replaces it by the function of TUI09's `copy.ts`, which gets the formula default as its last source (section 3).

New `B/blocks/form/live.tsx` (S05) holds the whole behaviour, so that `Component.tsx` changes only in the few lines of S30, inside TUI09's new look (section 3). S05 proves it with a small form of its own in the test file, which calls exactly these parts in the order of section 3:

```ts
export interface FormLogicInput {
  type: ResolvedRecordType; sections: readonly SectionView[]; editing: boolean; submitted: boolean;
  draft: Readonly<Record<string, StoredValue | null>>;
  /** What the page gives a new record. S05: the block's "Starting values". From S30 on `copied` (TUI09's `copyFrom`) stands beside `defaults`, as the function in `copy.ts` takes them. */
  starting: { defaults: Values; copied?: Values };
  /** The record the edits stand on; null when creating. */
  base: RecordRow | null;
}
export interface FormLogic {
  /** The plans exist and their code is still loading: the form body is not drawn. */
  loading: boolean;
  /** The sections without hidden fields; a section left empty is not in it. */
  sections: readonly SectionView[];
  /** New record: typed, copied, `defaults`, formula default. Existing one: draft, `base`. */
  valueFor(field: string): StoredValue | null | undefined;
  /** For `createRecord`: `createValues`, plus `null` for a cleared field that has a formula default; formula defaults only of fields a section shows. */
  valuesToCreate(): ValuesPatch;
  /** Checks the rules the browser can decide; false: messages show, focus moved, nothing may be sent. */
  check(): boolean;
  /** Takes a refusal of the server (`rule_failed`, `rule_error`, `currency_mix`); true when it was one of these. */
  refused(error: Partial<BlockDataError>): boolean;
  /** Forget refusals: after a save, a cancel, a reload. */
  reset(): void;
}
export function useFormLogic(input: FormLogicInput): FormLogic;
/** The computed value in place of the control, or the control given as `children` with its `describedBy`. */
export function LiveField(props: { logic: FormLogic; field: WidgetField; id: string; children(describedBy?: string): ReactNode }): ReactNode;
export function FieldMessages(props: { logic: FormLogic; field: string }): ReactNode;
export function FormMessages(props: { logic: FormLogic }): ReactNode;
```

From S30 on `Component.tsx` calls the hook once after its state, uses `logic.valueFor` in place of its own (also in `missingRequired`, so that a formula default counts as a value), maps
over `logic.sections`, draws `<FormMessages>` where `form-error` stands, `<LiveField>` around `<FieldInput>` and `<FieldMessages>` after it, calls `logic.check()` in
`save` before anything is sent, sends `logic.valuesToCreate()`, and asks `logic.refused(err)` before its general message. A computed field's value never enters the draft. `model.ts` is not changed. A defaulted field that no section shows is not sent, the store fills it; its value still counts for live values and rules (`createRow`).

States: loading: while the plans exist and the chunk loads, the form body is not drawn and
`records:form.loading` shows. Chunk failure: the form works without live values; the server decides.
Empty: `records:field.empty`. Error: messages as in QU05.2, .6, .7; focus goes to the first field with a
message, else to the summary at the top. No permission: as today (`form.notAllowed`, read-only fields).

Markup: a computed field is `<ComputedValue>` (section A4) in the existing `data-field` wrapper with
`data-computed`; rule message `<span role="alert" data-slot="field-rule">`; top messages `<ul role="alert"
data-slot="form-rules">`. The field's control gets `aria-describedby` with the ids of its messages (new
optional prop `describedBy?: string` of `FieldInput`, passed to the control). Live values are not a live
region. When fields appear or disappear one polite `role="status"` (screen-reader only) names them.
390 px: one column, as today. Keyboard: a field hides only when another one is edited, so focus is never
lost. Right-to-left: logical classes only; numbers and money keep `format.ts`.

Keys, namespace `records`:

| Key | English |
| --- | --- |
| `form.fieldsShown` | Shown: {{names}} |
| `form.fieldsHidden` | Hidden: {{names}} |
| `form.ruleFailed` | A rule of this record type does not hold, so the record was not saved. |
| `form.ruleError` | This rule could not be checked, so the record was not saved: {{message}} |
| `computed.afterSave` | Calculated after saving |
| `computed.error` | This value could not be calculated. |

### A3.2 List (S07), board (S07b), detail (S30)

Place: every page with these blocks; mock-ups `BlockForm` (its list), `BlockDetail`, `BlockBoard`.

New `B/fields/computed.ts`:

```ts
export type ComputedModes = Readonly<Record<string, 'save' | 'read' | 'job'>>;
export function modesOf(plans: TypePlans | null): ComputedModes;
/** False for a computed field of mode `read`, or of a mode not known yet. */
export function queryable(field: { id: string; computed?: unknown }, modes: ComputedModes): boolean;
/** Entries of the rows; asks nothing when no id of `fieldIds` has mode read or job. */
export function useRowComputed(typeId: string, rowIds: readonly string[], fieldIds: readonly string[], plans: TypePlans | null): { entry(rowId: string, fieldId: string): ComputedEntry | undefined; loading: boolean };
```

`useRowComputed` calls `useComputed(typeId, needed ? rowIds : [])` and keeps the last entry of each row in a
ref written in an effect, reset when the type changes (QU05.12). The value shown is
`entry ? entry.value : row.values[id]`; for a `read` field without an entry while loading, "…" with the
screen-reader text `list.loading`.

- `list/query.ts`: `filterableFields(type, modes?)`, `isSortable(field, modes?)`, `measureOf(column, field?,
  modes?)`, `totalsQuery(typeId, filter, columns, modes?)`: without `modes` as today. `knownSort(type, sort,
  modes?)` leaves out only fields **known** as `read`: the runtime's prefetch (`R/nav/prefetch.ts` 57)
  calls it without modes and must keep warming the same query.
- `ListStatus`: when `error.issues` has code `field_not_ready`, `<p role="status" data-slot="list-filling">`
  with `computed.filling`, an effect calling `records.refetch()` every 5,000 ms while mounted and still
  refused, and, if the person set the sort or a filter, a button `computed.withoutSort` or
  `computed.withoutFilter`. It is a helper component of its own, `<Filling>` in `B/fields/ComputedValue.tsx` (`{ onRetry(): void; short?: boolean; children? }`, the timer inside); `BoardStatus` (S07b), chart and figure (S12b) use the same.
- `TotalsRow` and `ColumnSum`: status `error` with that code shows `computed.fillingShort` and calls the new
  optional `TotalsState.refetch?.()` every 5,000 ms.
- `board/model.ts` `sumField(type, settings, modes?)`: undefined for a field not queryable. `totalsOf`
  passes it on. `CardBody`: "empty" is judged on the shown value; title and fields use `<ComputedValue>`.
- `detail/Component.tsx` (S30): one call of `useRowComputed` with ids `[row.id]`, `<ComputedValue>` in place of `<FieldValue>`, `<ComputedNotes>` after the sections; no other line (section 3). The PDF half (`definition.ts` `print`) is not
  changed.
- `<ComputedNotes>` (`B/fields/ComputedValue.tsx`), below the block, once, when a shown entry has it: `<p data-slot="computed-notes">` with `computed.partial`
  and/or `computed.stale`, 13 px muted.

States: loading and empty as today; error of `useComputed`: value "—" with the error mark, the rows stay.
No permission: a hidden computed field is not in the resolved type at all. 390 px: the notes wrap; the
table scrolls as today. Keyboard: no new stop except the buttons. Right-to-left: the mark follows the value
with `ms-1`.

Keys, namespace `records`: `computed.partial` "* Based only on the records you may see."; `computed.partialMark`
"Based only on the records you may see"; `computed.stale` "… Being calculated again; the last value is
shown."; `computed.staleMark` "Being calculated again"; `computed.filling` "This field is being calculated.
The records appear here as soon as it is ready."; `computed.fillingShort` "Being calculated";
`computed.withoutSort` "Show without sorting"; `computed.withoutFilter` "Show without the filter".

### A3.3 Formula editor (S04)

Place: field form, rules editor, condition editor; later workflow steps (TUI04). No mock-up: text area,
list and error as `Components` draws Textarea, Dropdown menu and an invalid input. Package and props in
section A4. Parts from top to bottom: label, hint, text area (`dir="ltr"`, `text-start`, `font-mono`,
`spellCheck={false}`, `autoCapitalize="off"`, `autoCorrect="off"`, `maxLength` 4,000), list, signature
line, state line.

`suggest.ts` (pure): `wordAt(text, caret) → {from, to, word, path: string[], literal: boolean}`;
`callAt(text, caret) → {name, index} | null` (skips text literals; counts commas at the call's own depth);
`choiceAt(text, literalFrom)` → the dotted name before `=`, `<>`, or of the first argument of `IN`/`SWITCH`;
`suggestionsAt(text, caret, names, functions, lang)`. A function is inserted as `NAME(` with the cursor
after the bracket; a relation as `name.` and the list opens again; an option as its id between quotes.
Order: names starting with the word, then functions starting with it, then other matches of name or label.

Keyboard: typing a letter, `.` or `"` opens the list; Ctrl+Space opens it anywhere. While open: up, down,
Page Up, Page Down move; Enter or Tab accept; Escape closes and is stopped there (a drawer must not close).
While closed Enter makes a new line and Tab leaves. An input-method composition is never interrupted.

Screen reader: the text area keeps its own role. It gets `aria-autocomplete="list"`,
`aria-haspopup="listbox"`, `aria-controls`, `aria-activedescendant`; **not** `role="combobox"` nor
`aria-expanded` (not allowed on a text area: axe reports it as critical). A polite status says how many
suggestions there are. The state line is `aria-live="polite"` and is in `aria-describedby`.

States: empty text: hint only. Checking: "Checking…" after 300 ms. Correct: "Correct. Result: Number".
Wrong: `formula:issue.<code>` with `name` = the issue's `name`, else the covered text without its quotes;
then `editor.place`, a `<code>` with the covered piece in `<mark>`, and the button `editor.goTo`
(`setSelectionRange(from, to)`, focus). An unknown code: `formula:editor.otherIssue`. `check` rejected:
`editor.checkFailed` with Retry; the caller treats it as not checked. Function list missing: names only.
No permission: the caller does not draw it. 390 px: full width; the list is as wide as the text area and
at most 240 px high; accepting by touch keeps the focus in the text area.

Keys, namespace `formula` (`packages/formula/test/messages.test.ts` allows more keys):

| Key | English |
| --- | --- |
| `issue.invalid_setting` | This formula cannot be used with these settings. |
| `editor.hint` | Type a field or a function. Press Ctrl+Space for suggestions. |
| `editor.suggestions` | Suggestions |
| `editor.count_one` / `editor.count_other` | {{count}} suggestion / {{count}} suggestions |
| `editor.kind.field` / `.system` / `.relation` / `.reverse` / `.variable` / `.function` / `.option` | Field / System field / Related record / Related records / Variable / Function / Option |
| `editor.checking` | Checking… |
| `editor.correct` | Correct. Result: {{type}} |
| `editor.place` | Line {{line}}, character {{column}} |
| `editor.goTo` | Go to the error |
| `editor.checkFailed` | The formula could not be checked. |
| `editor.retry` | Check again |
| `editor.otherIssue` | The formula is not accepted here. |
| `editor.type.text` / `.number` / `.money` / `.boolean` / `.date` / `.dateTime` / `.duration` / `.user` / `.record` / `.choice` / `.list` | Text / Number / Money / Yes or no / Date / Date and time / Duration / User / Record / Option / List |

### A3.4 Field form (S06 tools, S08 the form)

Place: builder, tab Data, "Add a field" and "Change" (`E/schema-editor/FieldForm.tsx`). Seen by a holder
of `config.edit.data` with the feature `builder`; formula parts also need `useFormulaTools()` (below). No
mock-up: the look of the present form, sections as `Collapsible`.

New `E/formulas/tools.tsx`, provided by `Builder.tsx` around its children:

```ts
export interface FormulaTools {
  check(input: FormulaCheckInput): Promise<FormulaCheckOutput>;   // api.formulas.check
  functions: readonly FormulaFunction[];                          // api.formulas.functions(), once, when first used
  status(typeId: string): Promise<FieldStatus[]>;                 // api.formulas.status
  retry(fieldId: string): Promise<void>;                          // api.formulas.retry
}
/** null without the feature `records.formulas`, without `api.formulas` (staff), without the grant `config.edit.data` in
 *  `store.state.grants` (the server refuses `formulas.check` without it), or outside Builder. */
export function useFormulaTools(): FormulaTools | null;
```

`BuilderApi` (`E/source.ts`) becomes `… & Partial<Pick<TenantApi, 'members' | 'aiBuilder' | 'formulas'>>`.
`apps/client/src/views/builder.tsx` already passes the whole `api`; no app file changes.

Procedures (exact): `formulas.check` in `{typeId, formula, purpose: 'computed'|'default'|'showWhen'|'rule',
fieldType?, stored?}`, out `{ok, resultType?, mode?, issues: {code, from, to, name?}[], expr?}`;
`formulas.functions` out `{functions: {name, params: string[], returns, volatile}[]}`. A page edit still
waiting is no matter: `check` reads the draft's types, and those are saved at once by `applyOps`.

`E/formulas/names.ts` `formulaNames(types: TypeView[], typeId, {cross: boolean, lang}): FormulaName[]`
gives the names of `packages/records/src/formula/env.ts`: field keys (without `attachment`), the six system
names, relations through `reference` fields, and with `cross` the reverse names (type key for one
reference, `<type>_by_<field>` for several; a field or system name wins). `cross` is true for `computed`
and `rule`.

New `E/schema-editor/FormulaSection.tsx` draws the four sections; `FieldForm.tsx` gains `typeId: string`
and one line each. `FieldDraft` (`model.ts`) gains `computed?`, `defaultValue?`, `showWhen?`, `autoNumber?`,
`indexed?` in the shapes of `FieldBody` (`packages/config/src/contract.ts` 88 to 150); `draftOf` reads them,
`fieldBody` writes them:

- `computed` set: delete `required`, `unique`, `autoNumber`, `defaultValue`; delete `indexed` when the last
  mode is `read`.
- `autoNumber.pattern` set: delete `prefix` and `digits`. A field with only `prefix`/`digits` and no
  pattern keeps them.
- A section switched off deletes its member. A member the draft does not know is kept, as today.

Sections: **Computed value** (switch "Calculate this field"; editor, purpose `computed`, `fieldType` = the
type; below it the mode in words; "Store the result" when mode is `read` or `job`). Turning the switch on
opens a `Dialog`; confirmed, `stored: true` is checked again; answer `invalid_setting` shows
`storedRefused`. **Default value** (types of `DEFAULT_TYPES`, handler line 60; purpose `default`,
`fieldType`; for a choice field the text of an option id). **Show when** (purpose `showWhen`; with
`required` on, the hint `requiredShown`). **Number pattern** (type text; `Input`, `parsePattern` and
`formatPattern(p, today, 1)` for the example; both from the export of S06; date fields and choice or
reference fields of the type in two selects; `dateFieldId` only when the pattern has a date part).

Save is disabled while an editor in use has no `ok` answer for its present text. The form stays inline; for
width the edit form moves out of the last cell into its own row `<tr data-slot="field-edit-row"><td
colSpan={4}>`. 390 px: the table scrolls inside `overflow-x-auto`, the form takes the row's visible width
(`min-w-0 max-w-[calc(100vw-2rem)]`) and is not cut off.

States: loading: the function list may come later, the editor works without. Error: as A3.3. Feature off:
`computedReadOnly` with the formula in `<code>`, required disabled, nothing else. No permission: the tab is
not shown (`E/sections.ts`).

Keys, namespace `builder`, under `data.formula`:

| Key | English |
| --- | --- |
| `computed.title` / `computed.on` / `computed.label` | Computed value / Calculate this field / Formula |
| `computed.excludes` | A calculated field cannot be required, unique, numbered or have a default. These settings are removed when you save. |
| `computed.readOnly` | This field is calculated: {{formula}} |
| `mode.save` | Calculated when a record is saved. |
| `mode.read` | Calculated each time it is shown. Lists cannot sort, filter or total by it. |
| `mode.job` | Stored and calculated again when the related records change. |
| `stored.label` | Store the result |
| `stored.hint` | Needed to sort, filter and total by this field. |
| `stored.confirmTitle` | Store the result of this formula? |
| `stored.confirm` | The result is calculated from all records. Everyone who can see this field sees the result, even when some of those records are hidden from them. |
| `stored.accept` / `stored.cancel` | Store the result / Cancel |
| `stored.refused` | This formula cannot be stored: it uses the current time or user, or a field that is only calculated when shown. |
| `default.title` / `default.on` / `default.label` | Default value / Fill in new records / Formula |
| `default.optionHint` | Give the id of an option in quotes. |
| `showWhen.title` / `showWhen.on` / `showWhen.label` | Show when / Show this field only when a formula is true / Formula |
| `showWhen.requiredShown` | A required field stays visible until it has a value. |
| `pattern.title` / `pattern.on` / `pattern.label` | Number pattern / Number new records / Pattern |
| `pattern.hint` | Use {YYYY}, {YY}, {MM} and one {seq} or {seq:5}. Example: INV-{YYYY}-{seq:5} |
| `pattern.invalid` | Use letters, digits, spaces and / _ . -, and exactly one {seq}. At most 60 characters. |
| `pattern.example` | Example: {{number}} |
| `pattern.dateField` / `pattern.created` | Date used / The day the record is created |
| `pattern.perField` / `pattern.oneCounter` | Count separately for each / One counter for all |
| `indexed` | Index this field (needed by stored calculations over it) |

(`{YYYY}` has single braces: i18next replaces only double ones.)

### A3.5 Rules, status line (S09), Formula tab, pickers (S10)

**Rules editor**: new `E/schema-editor/RulesEditor.tsx`, in `type-work` under the field table;
`<section data-slot="rules-editor" aria-labelledby>`. Shown with `useFormulaTools()`; without it, existing
rules are listed read-only. A list: message, formula in `<code>`, field, Change, Remove. The form:
`FormulaEditor` (purpose `rule`), `LocalizedTextEditor` for the message (`textValid`), a native select of the
type's fields with "The whole record". Ops: `{op: 'update', id: type.id, body: {...type.body, rules}}`
through `store.applyOps`; a new id is `newId()`; no rule left deletes `rules`; Add is disabled at 50.
Empty: `rules.none`. Remove asks with a `Dialog`.

**Status line**: new `E/formulas/useFormulaStatus.ts`: `status(typeId)` when the type opens, after each change
of `store.state.baseVersion`, and every 5,000 ms while a field is `filling`; stops on unmount and on an
error. In the field's row under its name, `<p role="status" data-slot="field-status" data-state>`:
`filling` (`total` null: without counts), `failed` with the code and Retry, `ready` nothing. `retry`
refused with `not_failed` only reads the status again.

**Formula tab**: new `E/forms/ExprWithFormula.tsx`, used by the settings form in place of `ExprEditor` with the same props: `Tabs` "Rules" (the `ExprEditor`) and "Formula" when `useFormulaTools()` is there and a type is known, otherwise the `ExprEditor` alone. Both panels stay mounted (`forceMount`), so that half-written lines survive a look at the other tab. The Formula tab is a `FormulaEditor` with purpose
`showWhen` (names without `cross`). Answer `ok` with `expr`: `onChange(expr)`; the lines follow, because the value comes from outside. `ok` without `expr`:
`expr.notCondition`, no change. An emptied text changes nothing. The text is kept while the editor is
mounted, never saved; on opening, the tab starts empty with `expr.replaces` when a condition is set.

**Pickers**: `PickerField` (`E/forms/context.tsx`) gains `mode?: 'save'|'read'|'job'`; `lookupsOf(objects,
{ modes })` (section 2, item 2) fills it from `computedModes(toSchemaView(effectiveConfig({layers, doc})))` (section A4), computed
in `E/page-editor/PageEditor.tsx` 62 and `E/puck/PuckEditor.tsx` 56 (the role editor: S13, after the merge). `FieldPicker` and `FieldListPicker` gain
`queryable?: boolean`; `SettingsForm.tsx` sets it for a path that starts with `sort`, and for the label
tails `columnFieldId`, `sumFieldId`, `measureField`, `groupField`, `startFieldId`, `endFieldId`. `ExprEditor` gets the ids of the `read` fields as `omit` (section 3) and never
offers them; an existing rule on one falls to JSON, as an unknown field does.

**Draft issues**: at the field row and in the rules editor the codes of `store.state.issues` with path
`objects.<fieldId>` or `objects.<typeId>` in words. The raw list of `Builder.tsx` stays.

390 px: rules as stacked cards. Keyboard: after Save or Remove the focus goes to the Add button. Keys,
namespace `builder`:

| Key | English |
| --- | --- |
| `data.rules.title` / `.hint` | Rules / A record can only be saved when every rule is true. |
| `data.rules.none` / `.add` / `.full` | No rules yet. / Add a rule / A record type has at most 50 rules. |
| `data.rules.formula` / `.message` / `.field` / `.wholeRecord` | Formula that must be true / Message when it is not / Show the message at / The whole record |
| `data.rules.save` / `.edit` / `.remove` / `.confirmRemove` | Save rule / Change rule {{n}} / Remove rule {{n}} / Remove this rule? Records are then saved without this check. |
| `data.status.filling` / `.fillingOpen` | Being calculated: {{done}} of {{total}} / Being calculated |
| `data.status.failed` / `.retry` | The calculation failed ({{code}}). / Calculate {{name}} again |
| `data.formulaIssue.invalid_formula` | A formula of this item is not correct. |
| `data.formulaIssue.formula_type` | A formula gives another type than it must. |
| `data.formulaIssue.formula_cycle` | This field is calculated from itself, directly or through other fields. |
| `data.formulaIssue.too_many_formulas` | There are too many formulas: at most 100 in a record type and 1,000 in all. |
| `data.formulaIssue.needs_index` | A reference field this stored calculation follows must be indexed. Change that field and turn on "Index this field". |
| `data.formulaIssue.invalid_setting` | Two settings of this item do not go together. |
| `forms.expr.tabs` / `.rules` / `.formula` | Way to write the condition / Rules / Formula |
| `forms.expr.formulaLabel` | Condition as a formula |
| `forms.expr.replaces` | A correct formula replaces the condition that is set now. |
| `forms.expr.notCondition` | This formula is correct but cannot be used as a condition. Compare fields with fixed values only. |

## A4. Shared parts others will use

**`@erp/ui/formula-editor`** (S04; new folder `packages/ui/src/formula-editor/`, new line in `exports` of
`packages/ui/package.json`, not re-exported by `src/index.ts`): component `FormulaEditor`.

```ts
export interface FormulaIssueView { code: string; from?: number; to?: number; name?: string }
export interface FormulaCheckResult {
  ok: boolean; issues: readonly FormulaIssueView[];
  resultType?: unknown; mode?: 'save' | 'read' | 'job'; expr?: unknown;
}
export interface FormulaFunction { name: string; params: readonly string[]; returns: string; volatile: boolean }
export interface FormulaName {
  name: string; label: string;
  kind: 'field' | 'system' | 'relation' | 'reverse' | 'variable';
  options?: readonly { id: string; label: string }[];
  children?: () => readonly FormulaName[];
}
export interface FormulaEditorProps {
  id?: string; label: string; hint?: string;
  value: string; onChange(value: string): void;
  names: readonly FormulaName[]; functions: readonly FormulaFunction[];
  /** Either the editor checks, or the caller hands the issues it has (`issues`). */
  check?(formula: string): Promise<FormulaCheckResult>;
  /** Another value checks the same text again (field type, stored). */
  checkKey?: string;
  issues?: readonly FormulaIssueView[];
  /** null while the text is empty, unchecked or being checked. */
  onResult?(result: FormulaCheckResult | null): void;
  debounceMs?: number; // 300
  maxLength?: number;  // 4000
  disabled?: boolean;
}
```

TUI04 (UI_DEFERRED row 51, `FormulaInput`): `workflows.check({id, body})` answers `{issues: {path, code,
from?, to?, message?}[], features}` for the whole body; it passes the issues of its path as `issues` and
debounces its own call by 400 ms. No second editor is written.

**`computedModes(schema: SchemaView): ReadonlyMap<string, 'save'|'read'|'job'>`**, new
`packages/records/src/formula/modes.ts` over `plansOf`, exported from `@erp/records/model` with
`parsePattern`, `formatPattern`. For the pickers here and for the view editor's filter, sort,
grouping and measures (S16, S17).

**`@erp/blocks`**: `ComputedValue` (S05), `ComputedNotes`, `Filling`, `modesOf`, `queryable`, `useRowComputed` (S07; the preview of S18
draws lists through the blocks and needs nothing more).

```ts
export interface ComputedValueProps { field: WidgetField; value: StoredValue | null | undefined;
  entry?: ComputedEntry | undefined; loading?: boolean; error?: string | undefined }
```

It draws `FieldValue`, handing on every other prop it was given, then `<span data-slot="computed-mark" data-kind="partial|stale|error">` with an
`aria-hidden` sign (`*`, `…`, `!`) and a screen-reader text; for `error` also `title`.

**`E/formulas/LazyFormulaEditor.tsx`** (S06): `LazyFormulaEditor(props: FormulaEditorProps)`, the editor behind `lazy` and `Suspense` (fallback `common:loading`); the only import of `@erp/ui/formula-editor` in the builder.

**`E/formulas/tools.tsx`** `useFormulaTools`, **`E/formulas/names.ts`** `formulaNames`: inside the builder,
also for TUI04's workflow editor.

## A5. Tests

| File | Proves |
| --- | --- |
| new `packages/blocks/test/form-formula.test.tsx` | QU05.1 to .9 on the small form of the test (S30 runs the same cases on the block): order of dependent fields; equality with the store's functions on 20 generated rows, the store's side fed with what the form **sends**, never with the same row (`applyDefaults`, `computeStored`; tests may import `@erp/records`); a default on a field not on the form and on a locked one, under a rule and under a `save` field; a rule and a `save` field over a numbered field and over one with `orgUnitDefault`; hide, keep, send; required shown; rule at field, at top, undecided, `rule_error`, by `ruleId`; default order, cleared default sends `null`; no import of `formula.ts` without plans |
| new `packages/blocks/test/computed-display.test.tsx` | QU05.10 to .15 for the list, and a small detail of the test, with a fake `BlockRuntime.formulas`: marks, one note, no call without need, kept values, filling with fake timers, no sort button, filter fields, totals, sum |
| `packages/blocks/test/list/definition.test.ts` (extend) | `knownSort`, `isSortable`, `filterableFields`, `measureOf` with and without modes |
| new `packages/blocks/test/computed-board.test.tsx` (S07b), `computed-detail.test.tsx` and `form-block-formula.test.tsx` (S30) | the same requirements on the board, on the real detail page and on the real form; the order typed, copied, `defaults`, formula default |
| `packages/blocks/test/form/copy.test.tsx` of TUI09 (new cases, S30) | the joining function with its fourth source: each place in the order, a cleared field, no formula default given |
| `packages/server/test/background/records-formula-flow.test.ts` (extend, S11) | QU05.37: 3,000 records of a type of its own, made in the database as the other tests of the file make theirs; a changed formula; after the jobs every one has the right value and a sorted list answers |
| `packages/runtime/test/formulas.test.tsx` (extend) | `ruleId` kept; `null` in a create; computed values re-read after a write; `TotalsState.refetch` |
| new `packages/ui/test/formula-editor/suggest.test.ts` | the pure functions: words, paths, literals, nested calls, options by id |
| new `packages/ui/test/formula-editor/formula-editor.test.tsx` | QU05.16 to .21 with fake timers: one call per pause, late answer dropped, place over several lines and after an emoji, keys, ARIA attributes, `dir`, `issues` mode |
| new `packages/records/test/formula/modes.test.ts` | `computedModes` equals `plansOf` |
| new `packages/builder/test/schema-editor/formula-section.test.tsx` | QU05.23 to .29: bodies written, exclusions, dialog, refused stored, pattern, feature off and no API leave a body unchanged |
| new `packages/builder/test/formulas/tools.test.tsx` | `useFormulaTools` is null without the feature, without the API and without `config.edit.data` |
| new `packages/builder/test/formulas/names.test.ts` | every offered name resolves in `formulaEnv` (`@erp/records/formula`), and none of it is missing |
| new `packages/builder/test/schema-editor/rules-editor.test.tsx`, `…/field-status.test.tsx` | QU05.30, .31, .34 |
| new `packages/builder/test/forms/expr-with-formula.test.tsx`, `packages/builder/test/forms/queryable-pickers.test.tsx` | QU05.32, .33; without tools the `ExprEditor` alone; no formula tab with only `config.edit.pages`; `omit`: a `read` field is not offered, a stored rule on one stays as JSON; `expr-editor.test.tsx` is not changed |
| new `e2e/a11y/formulas.spec.ts` | QU05.35 to .38: one journey, scanned as it goes (section 4); S11 begins it, S31 lengthens it |
| new `e2e/a11y/state.ts` (S11) | `scanState`: the scan of an open state at both sizes and in both languages, with the sideways check (section 4) |

`e2e/a11y/formulas.spec.ts` runs on `globex` (admin `admin@globex.test`), which has `records.formulas` from the seed (S01); own record type with a
`unique()` key; afterwards `builder.rollback` to the version before (as `e2e/builder-schema.spec.ts` does). "Without the feature" is seen on acme. S11: the field is built in the builder and published, records come through the API, list and board show the values. The calculation is too quick to be seen in the browser, so
a second test sets the state itself: new helper `setComputedState(tenantId, fieldId, 'filling'|'ready')` in `e2e/db.ts`, written like
`recordEventOf` (`MIGRATOR_TENANT_DATABASE_URL`, `app.tenant_id` set); sort, see the message, set `ready`, see the
rows without a reload; `page.clock.fastForward` walks over the five seconds between two questions. S31 adds the form (live value, rule, default, show when, number) and the record page.

Existing suites that walk the changed code: `packages/blocks/test/{form,list,board,print,security}`,
`form-defaults.test.tsx`, `standard.test.ts`; frozen, must pass untouched:
`packages/blocks/test/contract/{boundary,define,hooks,migrate}`; `packages/runtime/test`;
`packages/builder/test/{schema-editor,forms,page-editor,roles-editor}`; `packages/formula/test/{messages,
bundle,imports}`; `packages/i18n/test`; browser: `e2e/blocks-form`, `blocks-list`, `blocks-board`,
`builder-schema`, `builder-flow`, `builder-page`, `builder-roles`, `crm`, `live-data`, `rtl`,
`e2e/admin/templates.spec.ts`, `e2e/a11y/{client,admin,role-apps}.spec.ts`.

## A6. Contracts and versions, import rule

- Frozen tests and `docs/contracts/*`: **no change**. The three changes in `B/hooks.ts` only add or widen. If
  a frozen file must change after all: `docs/HOWTO.md` "How to change a frozen contract" (`pnpm
  contract:record`, record line in `docs/DECISIONS.md`, review report with the full path).
- Block versions, `migrate`, settings schemas: **no change**, so no `pnpm ai:catalogue`. (S12 and S12b raise
  the versions of four blocks for their setting.)
- `MIN_CLIENT_BUILD`: **not raised**. Procedures are unchanged; an old client shows as today.
- Permissions: nothing in the server's rights changes, so the section 12 review for permissions is not
  triggered.

**Import rule (S03).** `.dependency-cruiser.cjs`: `packages/blocks` gets `T('records', {subs: [...exprModel, 'formula']})` **and** a new forbidden rule `blocks-formula-server`
from `^packages/blocks(-staff)?/src/` to `^(@erp/records/formula/server(/|$)|packages/records/src/formula/(server|load|plans|issues)\.ts$)`, because the subpath pattern also lets
`/formula/server` through; one **bad** case beside those in `tools/checks/fixtures/imports`, with its `expect.txt` (every folder there is taken for a violation by `pnpm check:selftest`; that the right import passes is shown by `pnpm check:imports`, because `form/formula.ts` makes it); the line of `blocks` in `docs/ARCHITECTURE.md` section 2.

**Changes of `B/hooks.ts` (S03)**, all additive or widening: `issues?: {path, code, ruleId?}[]`; `createRecord(typeId, values: ValuesPatch)`; `TotalsState.refetch?(): void`. In
`R/data/RuntimeDataProvider.tsx`: the create with `applyPatch({}, values)` for the row shown at once; `useTotalsImpl` returns `refetch`; `settle` also invalidates
`[...formulasKey(tenantId), 'computed']`. In `R/data/errors.ts`: `issuesOf` keeps `ruleId`.

## A7. Decisions, Missing, Risks

**Decisions** (defaults taken, nobody asked)

1. The editor is a subpath of `@erp/ui`, not a new package: that package is shared, may not reach builder or
   staff code, and is already covered by the Tailwind scan and the text, direction and colour checks. A new
   package would need about ten wiring files.
2. Checks run on the server (design 2.28). Only modes are derived in the browser, so pickers cost no call.
3. Options are inserted by id with the label shown beside it, because check and publish know ids only.
   `docs/FORMULAS.md` "Choice options" also promises labels; that is a server matter (Missing 3).
4. A required, empty field stays visible (QU05.5): otherwise the store refuses a save nobody can repair.
5. What the browser cannot decide is left to the server: never a block without a reason, never a guess.
6. The text of a condition formula is not stored; the condition is (UI_DEFERRED row 46).
7. "Index this field" is added to reference fields: without it a stored rollup built in the builder can only
   end in `needs_index`.
8. The feature stays off and in no plan; screens show only with it (part 59, question 1).

**Missing** (no server code is needed for S03 to S11, S30 and S31)

1. Staff: `apps/admin/src/views/tenants/config-source.ts` and `apps/admin/src/routes/templates/source.ts` hand the
   builder an `api` with `me` and a refusing `builder` only, and `packages/api-contract-admin/src` has no formula
   procedure. So staff see no formula controls and members stay as they are (QU05.28). Smallest addition
   later: move the pure `formulaCheck` (`packages/server/src/procedures/formulas.ts` 152) into
   `packages/records/src/formula/`, and let the staff builder call it on the draft it already holds; no procedure.
2. `formulas.status` for staff: same place; nothing planned.
3. Labels in formulas: `formulaCheck` line 164 and `plansOf` pass no `optionLabels`; `FieldDef.options` holds ids
   only. Left as it is.

**Risks**

- `B/blocks/list` and `B/blocks/board` are changed twice: S07 and S07b go first, S12 and S12b keep their `modes` arguments.
- The calling lines in form and detail wait for TUI09. If its commit comes very late, S30, S31, S27, S29 and S28 wait; everything before them is whole without it, and nothing half-built shows: without S30 the two blocks behave as today.
- `useFormulaPlans` cannot tell loading from none: on the first page of a session a show-when field can be seen for a moment, and a stored sort on a
  `read` field can fail once until the plans are there.
- The parser reaches the builder's chunk through `computedModes`. It must not move into the first load: `pnpm bundle:report` in S06 (it exits 1 when the parser is in the shell), and in S08, whose field form is the first to open the editor.
- Browser and server clocks differ: a default with `NOW()` or `TODAY()` is what the browser showed, because it is sent. Rules with them are decided again by the server.
- The 3,000-record test runs in `pnpm verify`: one test, its own type, records made by one statement; its seconds are in the report of S11 (at most 15).

# Part B: Saved views (S12 to S19, QU05.40 to QU05.69)

Rows 61 to 63 of `autobuild/UI_DEFERRED.md` (T09BS03 part, T09BS04, T09BS05). Design: `docs/design/part-09.md` 2.34 to 2.38 and 4.5. Everything below was read in the code; nothing was run.

A *view* is a configuration object of kind `view`: a saved filter, sort, columns, grouping and measures over one record type. The server side is finished. What is missing is a setting that lets a block use a view, and a screen to make one.

## B1. What stands

| Thing | Where | What it gives | Missing |
| --- | --- | --- | --- |
| `ViewBody`, limits | `packages/config/src/contract.ts:274-328` | `name, typeId, filter?, sort?` (1 to 3), `columns?` (1 to 50), `groupBy?, thenBy?, measures?` (1 to 10), `roles?` | nothing |
| `viewObjectBodySchema`, `viewFieldRefs` | `packages/config/src/index.ts:39-40` | the shape check; the fields a view names, each with its `place` | nothing |
| `viewRules` | `packages/config/src/format/stack.ts:500` | issues `invalid_condition`, `invalid_view` (messages `VIEW_ISSUE_MESSAGES`, `contract.ts:592`) | plain words on screen |
| `ResolvedView`, `ResolvedConfig.views` | `contract.ts:688`; `packages/config/src/resolve.ts:594` | the server gives a user only the views they may see whole | nothing |
| Feature `views.core`, grant `config.edit.pages` | `packages/server/src/config-edit-rules.ts:118,247` | the server refuses a view operation without either. No plan and no seeded tenant has the feature | nothing |
| `useView`, `useRecords({viewId})`, `useTotals({viewId})` | `packages/blocks/src/hooks.ts:641-659` | the view, or null; its records; its totals | no block uses them |
| `expandView` | `packages/runtime/src/data/views.ts:68-107` | view to `records.list` / `records.totals` query; filters joined by the private `joined()` (line 48) | does not send `thenBy` (line 100), although `TotalsQuery.thenBy`, `queries.ts:55`, `keys.ts:34` and the server take it |
| Blocks list, board, chart, figure | `packages/blocks/src/blocks/<type>/{settings,definition,Component}`, `query.ts` or `model.ts` | version 1 each; `migrate` is `settings.parse` | the setting `viewId` |
| Prefetch | `packages/runtime/src/nav/prefetch.ts:109` | calls `def.data(settings, scope)` | the views |
| Settings form | `packages/builder/src/forms/{schema.ts:63,SettingsForm.tsx:163,pickers.tsx,context.tsx:26}` | a widget per `x-widget`; pickers for type, field, page | widget `view` |
| Lookups | `packages/builder/src/page-editor/lookups.ts:5`, used at `PageEditor.tsx:62`, `PuckEditor.tsx:56`, `RolesEditor.tsx:75` | types, fields, pages of the draft | views, `indexed`, page parameters |
| Condition editor | `packages/builder/src/condition/` (TUI02, section 3) | lines, words, text; system fields, `in`, variables of the caller; never a partial condition | our fields, variables, names |
| `ListEditor`, `FieldPicker`, `FieldListPicker`, `RolePicker`, `LocalizedTextEditor`, `RecordTypePicker` | `packages/builder/src/forms/index.ts` | all rows, pickers and move buttons the editor needs | nothing |
| Sections | `packages/builder/src/sections.ts:25`; shown by grant and feature, `Builder.tsx:73` | the tabs of the builder | a tab "Views" |
| Draft store | `packages/builder/src/store.ts:54` `applyOps(ops): Promise<boolean>`, `objects`, `pages`, `state.issues` | writes through `builder.draftApply` | nothing |
| Preview client | `Builder.tsx:24`; type `PreviewApi`, `preview/Preview.tsx:22` | `config.resolved()` and the runtime calls, read-only | not in `BuilderContextValue` (`context.tsx:9`) |
| `AppRuntime`, `PageView` | `packages/runtime/src/AppRuntime.tsx:34`, `render/PageView.tsx` | draws a page from a `ResolvedConfig`; `children` replaces the page | nothing |

Pattern to copy for the editor: `packages/builder/src/schema-editor/SchemaEditor.tsx` (list, form, `newId()`, `slug`, `keyIssue`, `useKeyPrefix`, `store.applyOps`, `window.confirm`).

## B2. Requirements

**A view in a block (S12, S12b, S14, S15)**

- **QU05.40** `list`, `board`, `chart` and `figure` take an optional `viewId` (UUID). Their `version` is 2, and every settings object version 1 accepted is accepted unchanged.
- **QU05.41** With a view, the block reads the view's record type with the view's filter **and** its own filter. The list also takes the view's sort and columns, the board its sort, the chart its grouping and first measure, the figure its first measure. A member the view does not have comes from the block's own setting. A chart grouped by a system field (created per month, by owner) is drawn, and an id in a group is shown as its name.
- **QU05.42** When `useView` gives null, the block shows "This view is not available to you" (`records:view.unavailable`) and makes no `records.list` or `records.totals` call. It never falls back to an unfiltered query.
- **QU05.43** When the view's type is not the block's `typeId`, the block shows its existing "not available" text and makes no call.
- **QU05.44** Column totals, board sums, CSV export, the reader's own sort and the reader's own filter all work on top of the view's filter.
- **QU05.45** Two filters the store accepts are never joined into one it refuses only for having more than 100 arguments. When the joined filter is too large, the block shows `records:view.tooComplex` and makes no call.
- **QU05.46** Opening a page whose block names a view prefetches exactly the queries the block then makes; with a view the user is not given, it prefetches nothing for that block.
- **QU05.47** The settings form offers the draft's views of the chosen record type by name. It keeps an unknown view visible and can clear it. Without `views.core` it shows no such row, unless a value is stored.
- **QU05.48** Settings the chosen view supplies are not editable in the block: the form says "Comes from the view". Choosing the view removes the block's stored values for them. Changing the record type removes a view of another type.
- **QU05.49** Editing the settings of a version 1 node stores it with `v: 2`, in the tree editor and in the visual editor. An older client then shows its placeholder instead of the unfiltered list.

**The view editor (S13, S16, S17, S18)**

- **QU05.50** The builder has a tab "Views", shown only with `views.core` and the grant `config.edit.pages`. Its code loads when the tab is first opened.
- **QU05.51** A person can create a view (name, short key, record type), change it, and remove it. Each is one `draftApply`. The record type is fixed after creation.
- **QU05.52** Removing a view in use names the pages that use it before anything is removed.
- **QU05.53** Columns: 1 to 50 different fields in order, or none ("the block decides"). Sort: up to 3 different sortable fields with a direction.
- **QU05.54** The filter of a view is built with the shared condition editor of TUI02: lines joined by all or any, with the operators of the field's type plus `in`, `empty` and `not empty`, over the type's own fields and the system fields. The value is fixed, a page parameter, the current user (user fields), today (date fields) or now (date-time fields). An unfinished line is never left out of a stored view: while there is one, nothing of the filter is stored and Save is off.
- **QU05.55** For every filter the lines can show, expression to lines to expression gives the same JSON. A filter they cannot show is never rewritten: it is shown in words and stays as it is until the person edits it as text or replaces it.
- **QU05.56** The editor names the custom fields used in filter, sort and grouping that are not marked `indexed`.
- **QU05.57** Grouping has up to two levels with different fields. A period is offered only where `FIELD_TYPES[type].periods`, and is required where the type is not `groupable`. Choosing a grouping with no measure adds "Number of records".
- **QU05.58** Measures: 1 to 10 of count, sum, average; sum and average offer only `totalable` fields.
- **QU05.59** Roles use `RolePicker`, limited by `limitsOf(store.state).rolesPerItem`. No role means everyone.
- **QU05.60** The filter can be edited as text (JSON) in the shared condition editor's own text view; a text that is refused changes nothing, says why, and keeps Save off. There is no second JSON panel. The text view opens for a filter the lines cannot show, and for any filter once the shared editor offers it there.
- **QU05.61** The live preview shows the unsaved view's records, and its totals table when it has measures, within 1 second of the last edit plus the server's answer. It writes nothing.
- **QU05.62** The preview names why the server refused (see B3.4) and never shows records that ignore a part of the view.
- **QU05.63** An invalid view cannot be saved. Each problem is written in words at its part.
- **QU05.64** Issues the server reports for the view (`state.issues` with path `objects.<view id>`) are shown in the editor in words.

**All of it**

- **QU05.65** A user from whom a field is hidden is not given a view that names it. The block says so, and nothing in the page or the network answers names the field's values.
- **QU05.66** Every control has a label and works from the keyboard (component tests of every state; a column is moved by keys in the browser). No serious or critical axe finding in `en` or `ar-XB`, in the client and in the staff's template editor. Scanned on every run of `pnpm test:e2e` and `pnpm test:a11y`: the full view with filter, grouping, measures and preview, a page with a view that is not available, the staff's Views tab with its note. Scanned once, with their pictures: the empty tab, the new-view form, the filter as text with an error, the full view in the two other combinations.
- **QU05.67** At 390 px no screen of this section scrolls sideways (`scrollWidth <= clientWidth` of `document.documentElement`), measured in every scan of QU05.66, on every run or once as named there.
- **QU05.68** All text is in the catalogs `en.json` and `ar-XB.json`, and in every further locale file present when the step runs. Logical directions and token colours only.
- **QU05.69** The app shell stays inside K6 (`pnpm kpi:k6 --gate`), and `views-editor` is in no chunk that the first opening of the builder loads.

## B3. Screens

### B3.1 The four blocks with a view (S12 the helper, list, prefetch; S12b board, chart, figure)

**Place, who.** Any page. No new right: `ResolvedConfig.views` decides. Mock-ups: ShellDesktop (list), BlockBoard, BlockOverview (figures, charts); their look belongs to the design track, no markup changes here.

**Shared helper**, new file `packages/blocks/src/blocks/view.ts` (pure, no React; `standard.test.ts` counts folders, not files):

```ts
export type WithView<S> = { settings: S } | { problem: 'mismatch' | 'too_complex' };
export function listWithView(s: ListSettings, v: ResolvedView, type?: ResolvedRecordType): WithView<ListSettings>;
export function boardWithView(s: BoardSettings, v: ResolvedView): WithView<BoardQuery>; // BoardSettings & { sort?: RecordSort[] }
export function chartWithView(s: ChartSettings, v: ResolvedView): WithView<ChartSettings>;
export function figureWithView(s: FigureSettings, v: ResolvedView): WithView<FigureSettings>;
```

Each returns ordinary settings, so the inner components stay as they are. Rules, in order:

1. `v.typeId !== s.typeId` gives `mismatch`.
2. `filter = joinFilters(v.filter, s.filter)`. `joinFilters` is `joined()` moved unchanged from `packages/runtime/src/data/views.ts:30-59` to `blocks/list/query.ts` and exported from `packages/blocks/src/index.ts`; `expandView` imports it. Unbound filters may be joined first: `bindScope` runs over the result in each block, and gives the same expression.
3. List: `sort = v.sort ?? s.sort`. `columns = v.columns` as `{ field }`, else `s.columns`, else the first 6 fields of `type`. A column taken from the view gets `total` from the view's first sum or average measure on that field, only when the view has no `groupBy`.
4. Board: `sort = v.sort`. Column field, title, card fields and sum stay the block's.
5. Chart: `groupBy = v.groupBy ?? s.groupBy`; chart and figure: `measure = v.measures?.[0] ?? s.measure`. `thenBy` and further measures are not drawn.

**Settings.** In each `settings.ts`, at the **end** of the object (section 3, TUI06): `viewId: z.string().regex(UUID).optional().meta(label('viewId', 'Saved view', { 'x-widget': 'view' }))`. Then:

| Setting | Change | Added metadata |
| --- | --- | --- |
| `list.columns` | `.min(1)` becomes `.default([])`; `superRefine` on the object: with no `viewId` and no column, issue at `['columns']` | `'x-from-view': 'columns'` |
| `list.sort` | none | `'x-from-view': 'sort'` |
| `chart.groupBy` | `.optional()`; `superRefine`: with no `viewId` and no `groupBy`, issue at `['groupBy']` | `'x-from-view': 'groupBy'` |
| `measure` (`measureSettings`, `figure/settings.ts:27`, chart and figure) | `.default({ fn: 'count' })` before `.meta` | `'x-from-view': 'measures'` |

`typeId` stays required, so `migrate({ unexpected: true }, 1)` still throws (`standard.test.ts`) and `{ typeId, columns: [] }` is still refused (`test/list/definition.test.ts`).

**Components.** `ListBlock`, `BoardBlock`, and new thin outer components in chart and figure: call `useView(settings.viewId ?? '')`. No `viewId`: as today. Null: the text. A `problem`: the text. Otherwise pass `useMemo`'d resulting settings to the inner component. In chart and figure the present body moves into `ChartView` / `FigureView`, because `useTotals` must not run without a view (QU05.42). `FigureBlock` keeps `children` in its destructured parameters (`standard.test.ts:145` reads the source). `ChartView` is only drawn with a `groupBy`; without one: `chart.unavailable`. `Board` adds `...(sort ? { sort } : {})` to its `useRecords` query, through `knownSort`; `boardNeeds` sends the same.

**Chart, what it groups by (S12b).** `groupField` comes from `fieldOf(type, settings.groupBy.field)` (`blocks/list/query.ts`), not from `type.fields` alone: so `createdAt`, `updatedAt`, `ownerId`, `createdBy` and `updatedBy` work, with their label from `records:list.system.*`. `name()` shows an id as a name, through the hooks the cells use: `useLabels(refTypeId, ids)` for a
reference, `usePeopleNames(ids)` for a user and for owner and creators, the unit's name as `FieldValue` gives it for an org unit; each hook is called with an empty list when it is not needed; while a name loads or when it is unknown: `records:user.unknown` or the text the cell of that type shows, never the bare id. Null stays "—".

**Being calculated (S12b).** Chart and figure with a `totals` error whose issue is `field_not_ready` show `<Filling>` (A3.2) with `TotalsState.refetch`, not "could not be loaded", and follow by themselves every 5 seconds.

**Prefetch.** `BlockDefinition.data` (`packages/blocks/src/contract.ts:157`) gets a fourth optional parameter `views?: readonly ResolvedView[]`. `prefetch.ts:109` calls `def.data?.(settings, scope, undefined, rt.config.views)`; the third stays undefined so the calendar behaves as now. `listNeeds`, `boardNeeds`, `chartNeeds`, `figureNeeds` start with the same helper and return `[]` for a missing view or a `problem`; `chartNeeds` also without a `groupBy`.

**States.** Loading, empty and failed: the texts each block has. No permission: `view.unavailable`, in the block's own `<section data-slot="…-block">` with `data-view-state="unavailable"`, `text-muted-foreground`, no `role="alert"` (it is not an error the reader can act on). Phone, keyboard, screen reader, right-to-left: as the block has today.

### B3.2 The view in the block settings (S15; raising the version S14)

- `forms/schema.ts`: `WidgetKind` gains `'view'`; `widgetOf`: hint `view` on a string.
- `forms/pickers.tsx`: `ViewPicker` (section B4), a native `select` like `PagePicker`, offering `lookups.views` of `useTypeScope()`. None: hint `builder:forms.view.none`.
- `forms/context.tsx`: `FormLookups.views?: readonly PickerView[]`. Undefined means the feature is off. `FormLookups.viewsNote?: string` (section 2, item 15): when set, one muted line under the select, `data-slot="views-note"`.
- `page-editor/lookups.ts`: `lookupsOf(objects, { modes, features })` (section 2, item 2); `views` is filled only when `features` holds `views.core`; `indexed` always. Pass `features` in `PageEditor.tsx:62` and `PuckEditor.tsx:56` (both have it from `useBuilder()`).
- `SettingsForm` (its top-level loop, line 451): the chosen view is `lookups.views?.find((v) => v.id === value.viewId)`. For a property whose `x-from-view` names a member the view has, draw a `Row` with the label and the text `forms.view.fromView` instead of the editor. On a change of `viewId`, delete those properties. On a change of `typeId`, delete `viewId` when the view is of another type. The `viewId` row is left out when `lookups.views` is undefined and no value is stored.
- **Raising the version** (QU05.49): new `page-editor/raise.ts`, `raiseNode(def, node): BlockNode`. When `node.v < def.version`, it returns the node with `v: def.version` and `settings: def.migrate(structuredClone(node.settings), node.v)`; when `migrate` throws, the node unchanged. Used in `PageEditor.setSettings` (line 151) on the new settings. In `puck/save.ts` it is applied after `fromPuck`, only to nodes whose `settings` or `v` differ from the same node in `base`, and before the comparison with `base`; a node Puck still holds at `v: 1` then equals the raised one in `base` and is not saved twice.
- `puck/env.tsx`: `designRuntime(features, pageId, views?)` passes the draft's views (from `lookups.views`), so the canvas shows the same "not available" text as before for a block with a view, not the view text.

### B3.3 Views tab (S16, S17; its filter S13)

**Place, who.** Builder, tab "Views" after "Navigation": `{ key: 'views', Component: ViewsSection, grant: 'config.edit.pages', feature: 'views.core' }`. `sections.ts` holds `const ViewsSection = lazy(() => import('./views-editor/ViewsSection.tsx'))`; `Builder.tsx:212` wraps `<section.Component />` in `<Suspense>` with the text `builder:loading`. The admin app's tenant and template editors use the same `Builder` and get the tab too, for a tenant with the feature and for every template; for a template the line `viewsNote` stands under the title (section 2, item 15), because a customer without the function would read "This view is not available to you" where the list was. No mock-up exists for builder editors (first-cut plan): use Components (fields, buttons, badges, alert), BlockForm (label above field, error under it, Cancel then Save) and ShellMobile (one column).

```
Views            | Open deals                       [Remove]
 Open deals  ●   | Name · Record type (text)
 Won per month   | Columns · Filter · Sort
 [New view]      | Group by · Measures · Roles          <- S17
                 | "Not saved yet"        [Cancel] [Save]
                 | Preview                              <- S18
```

`grid gap-4 md:grid-cols-[14rem_1fr]`; under `md` the list stands above the editor. `data-slot`: `views-editor`, `view-list`, `view-form`, `view-work`, `view-status`, `view-preview`, `view-totals`.

**Calls.** `useBuilder().store.applyOps` (to `builder.draftApply`, input `{ expectedRev, ops }`) with
- create: `{ op: 'add', object: { id: newId(), kind: 'view', key: fullKey(shortKey, prefix), body: { name, typeId } } }`
- save: `{ op: 'update', id, body }`, the whole body: the stored one with the changed members, cleared members deleted
- remove: `{ op: 'remove', id }`

**Editor state.** `useState<ViewBody>` per view (`key={view.id}`), saved with a button as `FieldForm` does. Picking another view with unsaved changes asks `window.confirm`. A refused save keeps the edits on screen; the builder shows the store's error (`Builder.tsx:177`).

**Files** in `packages/builder/src/views-editor/`:

| File | Step | Content |
| --- | --- | --- |
| `model.ts` | S16 | `VIEWS_FEATURE = 'views.core'`; `viewsOf(objects)`, `addViewOps`, `updateViewOps`, `removeViewOps`; `viewUses(pages, viewId): { id, title }[]` (walks `root`, `children`, `slots` for `settings.viewId`); `viewIssues(body, type): ViewProblem[]`; `unindexed(body, type): string[]` |
| `ViewsSection.tsx`, `ViewForm.tsx`, `ViewEditor.tsx` | S16 | list, creation form, editor |
| `GroupingEditor.tsx`, `MeasuresEditor.tsx` | S17 | grouping, measures |
| `condition.ts`, `ViewFilter.tsx` | S13 | the filter on the shared condition editor |
| `ViewPreview.tsx`, `ViewTotals.tsx`, `preview-config.ts` | S18 | the preview |

`viewIssues` mirrors `viewRules` with `FIELD_TYPES` and `SYSTEM_FIELDS` of `@erp/records/model`, then `viewObjectBodySchema.safeParse`. `ViewProblem = { part: 'name' | 'columns' | 'filter' | 'sort' | 'groupBy' | 'measures' | 'roles'; code: string }`.

**Parts.**
- Name: `LocalizedTextEditor`, `textValid`. Type: `RecordTypePicker` when creating, text afterwards.
- Columns: `FieldListPicker` with `system`, `max={VIEW_COLUMNS_MAX}`; an empty list removes `columns`.
- Sort: `ListEditor`, `max={VIEW_SORT_MAX}`, each a `FieldPicker` (`system`, `queryable`, `types` = sortable types, `exclude` = the others) and a direction `select` (`builder:forms.option.asc|desc`).
- Filter: `ViewFilter` (below). `complete`: the filter of the edited body; `empty`: `filter` is deleted; `incomplete`: the body keeps its last complete filter, Save is off, and leaving asks as with any unsaved change.
- Index note under filter and sort (QU05.56), as `text-sm text-muted-foreground`. `PickerField` gains `indexed?: boolean`, filled in `lookupsOf` from `f.body.indexed === true`.
- Grouping: `FieldPicker` with `system`, `queryable`, `types` = types with `groupable || periods`, `exclude={['id']}`; a period `select` of `VIEW_PERIODS`, "None" only for a groupable type, `month` preset for `dateTime`. "Then by" appears with the first level; clearing the first clears both.
- Measures: `ListEditor`, `max={VIEW_MEASURES_MAX}`, `min={1}` with a grouping; function `select` (`forms.option.count|sum|avg`) and a `FieldPicker` with `queryable` of totalable types.
- Roles: `RolePicker` with `rolesOf(store.objects)` of `roles-editor/model.ts`.

**The view's filter** (S13), on TUI02's `ConditionEditor`:

```ts
// E/views-editor/condition.ts, pure
export function viewFilterFields(type: PickerType, t: TFunction, lang: string): ConditionField[];   // own fields without mode `read`, then id, ownerId, createdAt, createdBy, updatedAt, updatedBy
export function viewFilterVariables(pageParams: readonly string[], stored: Expr | undefined, t: TFunction): ConditionVariable[];
export function viewFilterNames(type: PickerType, variables: readonly ConditionVariable[], t: TFunction, lang: string): ConditionNames;   // all fields, `read` ones too: the words may need them
// E/views-editor/ViewFilter.tsx
export function ViewFilter(props: { typeId: string; value: Expr | undefined; onChange(change: ConditionChange): void; errors?: readonly string[] }): ReactNode;
```

- Variables, all of kind `value` and `mayBeEmpty: false` (a view gives no right, and the note about people without a unit would be wrong here): `user.id` "The current user" for `user` fields, `ownerId`, `createdBy`, `updatedBy`; `today` for `date`; `now` for `dateTime`; `page.<name>` "Page parameter: <name>" for every type that has `eq`. The page parameters are those of the draft's pages (`store.pages`) and any that the stored filter names.
- `check` is `parseExpr` (the default); `viewIssues` still looks at the whole body. `lookups`: units and people from what TUI02 brought for its role editor when the builder has it, else none (an id is typed, as today).
- `ConditionChange` goes to the caller as it is: `ViewFilter` never makes an expression itself. Texts of the editor are TUI02's; ours are `forms.valueKind.*`.
- There is no JSON panel of ours: the text view is the shared editor's.

### B3.4 Live preview (S18)

`BuilderContextValue` has `previewApi?: PreviewApi | undefined`, set in `Builder.tsx` (S22). Without it: `views:preview.none`.

1. `previewApi.config.resolved()` once on mount and again when `store.state.rev` changes. Output `{ version, config: ResolvedConfig }`.
2. `previewConfig(config, view, ids): ResolvedConfig | { problem: 'type' | 'field' }` (pure). `type`: the record type is not in `config.recordTypes`. `field`: `viewFieldRefs(body)` names a field that is neither a system field nor in that type's `fields`, or one marked `unpublished`. Otherwise a copy with `views: [view]`, one page (`ids.page`, title = the view's name) whose root is `{ id: ids.node, type: 'list', v: registry.get('list').version, settings: { typeId, viewId, columns: [], pageSize: 10, userFilter: false } }`, `homePageId: ids.page`, `navigation: []`, and `access.create`, `access.update` of the type set to `{ allow: false }`. `ids` come from `newId()` once per mount. `homePageId` is what makes the page open (`render/reach.ts`).
3. `<AppRuntime config registry api={previewApi} location={'/p/' + ids.page} navigate={() => {}}>` with children `<PageView />`, `<ViewStatus />`, and `<ViewTotals />` when the view has measures. No `key`, so an edit keeps the query cache.
4. The view goes in debounced by 400 ms, and only when `viewIssues` is empty; meanwhile the last good preview stays, with `preview.waiting`.

`ViewStatus`: `useRecords({ typeId, ...(filter ? { filter } : {}), sort: sort ?? [], limit: 10 })` with the previewed view's members. It must be this, not `{ viewId, limit }`: the list sends `sort: []` when there is none, `listKey` (`packages/runtime/src/data/keys.ts:13`) keeps that apart from no sort, and only equal keys share one call. `ViewTotals`: `useTotals({ viewId })` gives `{ status, groups: { key, key2?, values }[], truncated, capped?, error }`; a `Table` with one header per level and measure; keys through `FieldValue` of `@erp/blocks` (a period key as text, null as "—"), values through `FieldValue` too, with a field of type `number` or `money` (one line per currency; `formatMoney` is not exported from the package); at most 50 rows drawn, then `preview.moreGroups`. For this `expandView` sends `thenBy` when the view has both levels; the two assertions "without thenBy" in `packages/runtime/test/views.test.ts` (lines 58-73; not frozen) change with it.

| Answer | Text |
| --- | --- |
| `VALIDATION`, issue code `field_not_ready` | `preview.refused.fieldNotReady` |
| `VALIDATION`, issue code `unknown_field` | `preview.refused.unknownField` |
| `VALIDATION`, anything else, or reason `too_complex` | `preview.refused.filter` |
| `QUERY_LIMIT` | `preview.refused.queryLimit` |
| `FORBIDDEN` | `preview.refused.forbidden` |
| anything else | `preview.refused.other` |

When `ViewStatus` is refused, its text stands in place of the list (section 2, item 4): the list block itself would leave out a sort it cannot make and show rows all the same.

In the admin app the preview client answers no records (`config-source.ts`), so the list says "No records match.". A page parameter has no value in the preview and reads as empty: `preview.pageParam` says so when the filter names one.

### B3.5 States, phone, keyboard, reader, direction (the tab)

- Loading: `builder:loading`. No view: `views:none`. Nothing chosen: `views:choose`. Failed save: the builder's alert. No permission or feature: no tab; the server refuses in any case.
- 390 x 844: one column; picker rows full width; the preview's table scrolls inside its own `overflow-x-auto` box with `tabIndex={0}`, `role="region"` and a label. `Builder.tsx:160`: the section bar becomes `flex flex-wrap gap-1`.
- Keyboard: native `select`, inputs and buttons; order by the buttons of `ListEditor`; no drag. After "Create view" focus goes to the editor's heading (`tabIndex={-1}`); after "Remove" to "New view".
- Screen reader: one `role="status"` line for "Not saved yet" / "Saved" and the preview state. Problems: `ErrorList` (`role="alert"`), tied with `aria-describedby`. The list marks the open view with `aria-current="page"`.
- Right-to-left: `gap`, `ms-`, `text-start` only; keys and JSON in `dir="ltr"`.

### B3.6 Texts

`records`: `view.unavailable` "This view is not available to you"; `view.tooComplex` "The filter of this view and the filter of this block are too large together."; `list.settings.viewId`, `board.settings.viewId`, `chart.settings.viewId`, `figure.settings.viewId` "Saved view"; `list.op.in` "is one of".

`builder`: `forms.view.none` "There is no saved view of this record type yet."; `forms.view.fromView` "Comes from the view"; `sections.views` "Views"; `forms.valueKind.label` "Value kind", `.value` "Value", `.page` "Page parameter", `.user` "The current user", `.today` "Today", `.now` "Now"; `forms.valueKind.pageName` "Name of the page parameter".

`views`, a new top-level namespace, last in `en.json` and in `NAMESPACES`. S16:

| Key | English |
| --- | --- |
| `title` | Views |
| `intro` | A view is a saved filter, sort and set of columns. Blocks on your pages can use it. |
| `none` | There are no views yet. |
| `choose` | Choose a view, or create a new one. |
| `new` / `create` / `save` / `cancel` / `remove` | New view / Create view / Save / Cancel / Remove |
| `name` / `key` / `keyHint` | Name / Short key / It is chosen once and cannot be changed later. |
| `type` / `typeFixed` | Record type / The record type of a view cannot be changed. |
| `columns` / `columnsHint` | Columns / Without columns, each block shows its own. |
| `filter` / `sort` / `sortField` / `sortDir` | Filter / Sort / Field / Direction |
| `notIndexed` | With many records, filtering, sorting and grouping work only on fields marked as indexed. Not marked: {{fields}}. |
| `unsaved` / `saved` | Not saved yet / Saved |
| `confirmLeave` | The changes to this view are not saved. Leave them? |
| `confirmRemove` | Remove the view {{name}}? |
| `confirmRemoveUsed_one` / `_other` | {{name}} is used on {{count}} page: {{pages}}. Its blocks will say that the view is not available. Remove it? / {{name}} is used on {{count}} pages: {{pages}}. Their blocks will say that the view is not available. Remove it? |
| `issue.name` / `issue.key` / `issue.keyTaken` / `issue.type` | Give the view a name. / The short key needs a letter first, then letters, digits or underscores. / This short key is already used. / Choose a record type. |
| `issue.field` | Choose a field. |
| `issue.missing_ref` | A field of this view no longer exists. |
| `issue.invalid_condition` | The filter does not fit the fields. |
| `issue.field_of_other_type` | A field belongs to another record type. |
| `issue.measure_needs_number` | Sum and average need a number or money field. |
| `issue.not_groupable` | Records cannot be grouped by this field in this way. |
| `issue.not_sortable` | Records cannot be sorted by this field. |
| `issue.group_without_measure` | A grouping needs at least one measure. |
| `issue.other` | This part of the view is not valid. |

S17 and S18:

| Key | English |
| --- | --- |
| `groupBy` / `thenBy` / `period` | Group by / Then by / Period |
| `measures` / `measureFn` / `measureField` / `count` | Measures / Measure / Field / Number of records |
| `roles` / `rolesHint` | Only for these roles / No role chosen: everyone who may see its fields gets the view. |
| `json.open` / `json.close` / `json.label` | Edit as JSON / Show as rows / Filter as JSON |
| `preview.title` / `preview.loading` / `preview.waiting` | Preview / Loading the preview… / The preview follows when the view is valid. |
| `preview.none` | There is no preview here. |
| `preview.type` | The record type is not published yet, or you may not read it. |
| `preview.field` | The view names a field that is not published yet or that you may not see. |
| `preview.pageParam` | A page parameter is empty in this preview. |
| `preview.totals` / `preview.moreGroups` | Totals / Only the first {{count}} groups are shown. |
| `preview.failed` | The preview could not be loaded. |
| `preview.refused.fieldNotReady` | A calculated field is still being calculated. Try again shortly. |
| `preview.refused.unknownField` | The view uses a field that cannot be filtered, sorted or grouped, such as one calculated when it is read. |
| `preview.refused.filter` | The filter is too large or does not fit the fields. |
| `preview.refused.queryLimit` | There are too many records for this view. Mark a field of the filter as indexed. |
| `preview.refused.forbidden` | You may not read these records. |
| `preview.refused.other` | The records could not be loaded. |

Reuse: `builder:forms.option.*`, `records:list.system.*`, `records:list.op.*`. All of them are in the catalogs since S01b. `views:json.*`, `forms.valueKind.label`, `.value` and `.pageName` are not used any more (the shared editor has its own): S27 takes them out of `en.json`.

## B4. Shared parts for others

```ts
// @erp/blocks
export function joinFilters(a: Expr | undefined, b: Expr | undefined): Expr | undefined | 'too_complex';
// BlockDefinition
data?(settings: S, scope: Scope, recordTypes?: readonly ResolvedRecordType[], views?: readonly ResolvedView[]): DataNeed[];

// @erp/builder, forms
/** `node.v < def.version`: the node at `def.version` with `def.migrate(structuredClone(settings), v)`; `migrate` throws, or nothing newer: the node itself. */
export function raiseNode(def: BlockDefinition, node: BlockNode): BlockNode;   // page-editor/raise.ts (S14); S24 uses it before an apply
export interface PickerView { id: string; name: LocalizedText; typeId: string; body: ViewBody }
export interface ViewPickerProps {
  value: string | undefined; onChange(value: string | undefined): void;
  id?: string; label?: string; errors?: readonly string[]; optional?: boolean;
}
export function ViewPicker(props: ViewPickerProps): ReactNode;
// ExprEditorProps: omit?: ReadonlySet<string>   (S10)
// FormLookups: views?: readonly PickerView[]; viewsNote?: string;  PickerField: indexed?: boolean

// @erp/builder, context: for the AI help (part C) as well
export interface BuilderContextValue { /* … */ previewApi?: PreviewApi | undefined; viewsNote?: string | undefined }
// BuilderProps: viewsNote?: string (S15)
```

A view's `filter` is an `Expr`, never a formula text; the view editor does not ask for the formula tab (section 2, item 1).

## B5. Tests

| File | Step | Proves |
| --- | --- | --- |
| `packages/blocks/test/view/with-view.test.ts` (new) | S12 (list and the shared rules), S12b | each `…WithView`: precedence, `mismatch`, `too_complex`, inputs unchanged; 60 + 60 arguments give nested `and` (QU05.41, .43, .45) |
| `packages/blocks/test/view/list.test.tsx` (new, S12), `view/blocks.test.tsx` (new, S12b); `listRuntime` of `test/list/helpers.tsx` with `views` | S12, S12b | each block with a view; without it the text and no recorded query; totals, sums, CSV, own sort and filter carry the view's filter (QU05.42, .44) |
| `packages/blocks/test/figures/groups.test.tsx` (new) | S12b | a chart by `createdAt` per month and by `ownerId`, labels of reference, user and unit; `field_not_ready` in chart and figure: the text, 5 seconds, then the numbers |
| `packages/blocks/test/{list,board}/definition.test.ts`, `test/figures/figures.test.tsx` | S12 (list), S12b | version 2; a version 1 node opens unchanged; `columns: []` still refused; chart without grouping refused |
| `packages/runtime/test/nav/views-prefetch.test.tsx` (new), `test/views.test.ts` | S12 | prefetch key equals the block's key; nothing for an unknown view; `expandView` unchanged by the move of `joined` |
| `packages/builder/test/forms/view-widget.test.tsx` (new), `settings-form.test.tsx` | S15 | QU05.47, .48; the staff note when `viewsNote` is given, none without |
| `packages/builder/test/page-editor/raise.test.tsx`, `test/puck/raise.test.ts` (new) | S14 | QU05.49; no second save |
| `packages/builder/test/views-editor/{condition.test.ts,view-filter.test.tsx}` (new) | S13 | QU05.54, .55, .60: a table of field types, operators and our variables, through the editor and back; an unfinished line gives `incomplete`, never an expression; a filter the lines cannot show is not changed on opening; the text view with an error |
| `packages/builder/test/views-editor/{model,editor}.test.ts(x)` (new; `memorySource` of `test/schema-editor/helpers.tsx`) | S16 | QU05.50 to .53, .56, .63, .64; `viewIssues` agrees with `stackIssues` on a table of bodies |
| `packages/builder/test/views-editor/{grouping,preview}.test.tsx`, `preview-config.test.ts` (new) | S17 (the first), S18 | QU05.57 to .62; each refusal text; no write call on the preview client |
| `packages/runtime/test/views.test.ts` | S18 | `thenBy` is sent |
| `e2e/a11y/views.spec.ts` (new) | S19 | below |
| `e2e/a11y/template-assist.spec.ts` | S26 | staff: the tab with its note (scanned), a new view |

**`e2e/a11y/views.spec.ts`**, on globex, which has `views.core` from the seed (S01); its ids are those of the CRM template, the same as acme's. In `finally`: discard the draft and roll back to the version before (as `builder-schema.spec.ts:28`). One journey, one sign-in, one publish:
1. `admin@globex.test` builds "Open deals" in the tab (columns name and stage, one moved with the keyboard; filter stage is one of two values; sort by name; grouping by stage and count) and sees it in the preview; scanned.
2. Through the API, in the same draft: a second view with the column amount (`…011304`), hidden from `viewer`, and a page of the test with a list (first view), a board, a chart and a figure (first view), and a second list (second view). Publish. (Choosing a view in the block panel: `view-widget.test.tsx`.)
3. On that page the rows equal `records.list` with the same filter, and the numbers of board, chart and figure equal `records.totals`.
4. `viewer@globex.test` (cookie of `apiSignIn`, a context of its own) opens the page: "This view is not available to you" in the second list, the first one shows its rows; their `config.resolved` has no second view, and neither a request nor an answer names it or an amount; scanned.
acme, in the test of S11 that opens its builder: no tab "Views".

**Suites that walk through the changed code**, run in S19: `e2e/{blocks-list,blocks-board,builder-page,builder-flow,builder-schema,builder-preview,builder-permissions,builder-many-roles,builder-theme,crm,rtl,home}.spec.ts`, `e2e/admin/templates.spec.ts`, `e2e/a11y/{client,role-apps,admin}.spec.ts`.

## B6. Contracts and versions

- Block versions: list, board, chart, figure 1 to 2; `migrate` stays `(s) => settings.parse(s)`. `docs/HOWTO.md` "After adding or changing a block type": run `pnpm ai:catalogue` and commit the file.
- `MIN_CLIENT_BUILD`: no code change. It is a variable of the client project, set once at release to the new build's id (`docs/RUNBOOK.md` "Release a new build", items 4 and 6). S29 adds an item like 6 there and an item `5.TUI05-1` like `5.T04-1` in `docs/HUMAN_TODO.md`.
- Frozen contract tests and `docs/contracts/*.md`: none changes. `packages/blocks/test/contract/**` must pass untouched.
- No migration, no feature key, no API procedure. No change to sign-in, isolation or permissions, so no independent security review is due under `docs/REQUIREMENTS.md` section 12; QU05.65 is proven in the browser.

## B7. Decisions, Missing, Risks

**Decisions**
1. Blocks use `useView` and turn the view into ordinary settings; they do not call `useRecords({ viewId })`. Reason: totals, sums, CSV and the reader's sort each need the view's filter in another query. Data still comes only through the hooks.
2. The view wins, the block fills the gaps. Design 2.37 says what comes from the view, not what happens when the view leaves it open.
3. `typeId` stays required beside `viewId`: every settings editor, the field pickers and the hidden-field pruning read it. A view of another type is refused, not followed.
4. The filter is the shared condition editor of TUI02, not a second editor (board order 119). Nested groups therefore stay possible, although design 2.38 asked for one level.
5. `thenBy` is sent by `expandView`: the comment that `records.totals` takes one grouping is out of date.
6. The editor saves with a button. Leaving the tab with unsaved changes drops them, as the field form does.
7. Who sees the editor: whoever holds the right, when staff switched `views.core` on (default of question 1 of the first cut). No plan is changed.
8. A removed view does not block publishing (a block's `viewId` is not a checked reference). The editor warns instead.

**Missing** (procedures): none. All of it runs on `builder.draftApply`, `config.resolved`, `records.list`, `records.totals`, `me.get`.

**Risks**
1. *An old client showing an unfiltered list.* A version 1 client drops an unknown `viewId` silently. QU05.49 closes it; without `raiseNode` every existing block given a view has the fault. S14 closes it for both editors, S24 for a proposal of the AI, which may bring a list with `"v": 1` and a `viewId`.
2. *The AI's settings check gets looser.* `packages/server/src/ai/builder-help.ts:242` checks proposals against the JSON schema, which cannot say "columns, or a view" (tried with the installed zod: `anyOf` with `required` is written but not enforced when read back). A proposed list without columns, or chart without a grouping, is accepted there and shows a placeholder. The AI panel must run `def.settings.safeParse` on each proposed node: `settingsIssues` (S21), used by S24.
3. *Stale own settings.* If a view gains a grouping after a block chose it, the block keeps its old `groupBy`. When that names a field hidden from a reader, the server's pruning removes the whole block for them. No data leaks; the block is missing.
4. *Calculated fields.* A field calculated when read cannot be filtered, sorted or grouped. The configuration check does not refuse it in a view (`viewRules` looks at the type only); the preview names it.
5. *Preview of draft fields.* Records are answered from the published schema, so a view over an unpublished type or field has no preview until it is published.
6. *The shared editor changes after the merge.* TUI02 works on while S13 to S19 are built. We use only what `TUI02-CONDITION.md` names; S27 looks again.

# Part C: AI help while building (S20 to S26, QU05.70 to QU05.97)

Row 102 of `autobuild/UI_DEFERRED.md` (T13E: T13ES04, T13ES05, T13ES07, the parts put off). Rules:
design `docs/design/part-13.md` 2.29 to 2.32; archived spec `autobuild/archive/T13E/SPEC.md`
Q13.57, Q13.59, Q13.62. Where this section and an old brief differ, this part holds (section C7).

Words. *Draft*: the unpublished configuration. *Operation*: one change to the draft
(`DraftOp`: add, update with the whole new body, remove, restore). *Proposal*: a list of operations
with a summary, the problems found and the draft as it would be after them. A proposal is held in
the browser only; the server stores nothing.

## C1. What stands

| Thing | Where | What it gives | What is missing |
| --- | --- | --- | --- |
| `aiBuilder.propose` | contract `packages/api-contract/src/contract/ai-builder.ts:39`; handler `packages/server/src/procedures/ai-builder.ts:54` | in `{ description (1 to 2,000), focus: 'page'\|'data'\|'workflow'\|'any', pageId?, draftRev }`; out `{ ops (max 60), summary, issues: {path, code, message?}[], doc }`; feature `ai.builder`, any of the three edit grants; writes nothing | nothing |
| What the AI reads | `allowedKindsOf`, `proposeDraftOps`, `packages/server/src/ai/builder-help.ts` | only object kinds the caller may change, never `role`; already one repair round of its own; every touched block checked against the block catalogue | nothing |
| `templates.aiPropose` | `packages/api-contract-admin/src/contract.ts:265`; `packages/server-admin/src/procedures/templates-ai.ts` | the same for a template; in `{ templateId, description, focus, pageId? }`, **no revision**; permission `templates.write`; 200 calls a staff member a day | nothing |
| `DraftSource.propose?` | `packages/builder/src/source.ts:107`; tenant `:204`; template `apps/admin/src/routes/templates/source.ts:96` | `(state, { description, focus, pageId? }) => Promise<Proposal>`; absent without `ai.builder` | nobody calls it |
| Fallback source | `packages/builder/src/Builder.tsx:44`: `source ?? tenantSource(api)` | a draft source when the route loader handed none (second mount) | it passes no `features`, so `propose` is then absent: the button would vanish |
| Draft store | `packages/builder/src/store.ts`, `applyOps` `:54`, `:234` | sends operations with the revision it holds **at that moment**; a refusal reloads the draft | an apply bound to the draft the proposal was made on; the answer "changed since" |
| `builder.draftApply` | `packages/server/src/procedures/builder.ts` | checks grant per kind, features and `expectedRev` (`CONFLICT` `draft_rev`) | nothing |
| `templates.draftApply` | `packages/server-admin/src/procedures/templates.ts:119` | takes `draftRev` in its input but **never reads it**: the last write wins | see QU05.88 |
| Preview | `packages/builder/src/preview/Preview.tsx` | draws a `ResolvedConfig` that `api.config.resolved()` answers; records come from the preview client | a banner of its own; it can only show the stored draft |
| Resolving a draft for one person | `packages/config/src/resolve.ts`: `resolveConfig` `:844` (exported), `resolvePreview` `:874` (server only: needs the published stack) | the page tree, menu and record types a person sees | a form for a document that exists only in the browser |
| Pages that open | `packages/runtime/src/render/reach.ts` `openablePages` | a page opens only from the menu, the home page or a button | a proposed page nothing links to would show "Page not found" |
| Block settings check | `migrateNode(def, node)`, `packages/blocks/src/registry.ts`, exported by `@erp/blocks` | brings settings to the current version and checks them with the real schema | a walk over a proposal |
| AI badge | `<Badge variant="signal">`, `packages/ui/src/components/ui/badge.tsx` | the amber badge, tokens `signal` in every pack | nothing |
| Drawer, fields | `Sheet*`, `Textarea`, `Label`, `Checkbox`, `Alert` of `@erp/ui`; `selectClass`, `packages/builder/src/forms/parts.tsx` | parts of board 25 | nothing |
| Staff editor of one customer | `apps/admin/src/views/tenants/config-source.ts` | a source without `propose` | stays without the button (out of scope) |
| AI stand-in | `packages/server/src/adapters/model.ts:264` `setMockFixtures`, `STAND_IN_TEXT` `:828` | without a key the server answers "Thank you for your message." and no operation; scripts can be set only inside the test process | **no browser suite uses an AI stand-in today**: see section 5 |

## C2. Requirements

Asking (S20 to S22)

- **QU05.70** The builder's header has the button "Describe it" exactly when `source.propose` exists
  and `focusesOf` (section C4) is not empty. Without `ai.builder`, or without any of the three edit
  grants, there is no button and no other trace of the feature.
- **QU05.71** The fallback source of `Builder.tsx` gets the features of `me.get`, so the button is
  there on every mount of the builder.
- **QU05.72** The button opens a drawer with: the description (1 to 2,000 characters, spaces alone do
  not count, a counter from 1,800), "What is it about?" with only the focuses the person may use
  (left out when only one is left; that one is sent), the tick "Only the open page: <title>" when a
  page is open in the Pages section and the focus is `page` or `any` (ticked at first; sends
  `pageId`), and one line that says what the AI reads and what it does not.
- **QU05.73** "Propose" first sends the edits still waiting (`flush`). While an edit is held back as
  invalid (`store.invalid` not empty) it is disabled and the drawer says why.
- **QU05.74** While waiting: the form is locked, a status text says the AI is working, and "Stop
  waiting" gives the form back. An answer that comes after "Stop waiting", after closing the drawer
  or after a newer question is ignored. The description is kept until a proposal is applied or the
  builder is left.
- **QU05.75** A refused or failed question stays in the drawer with the text of the table in C3.4, the
  description kept; the draft and the screen behind are unchanged.
- **QU05.76** An answer without operations stays in the drawer: the AI's words, the problems, and
  "Nothing was proposed". There is nothing to apply.

Reading the proposal (S21, S22b)

- **QU05.77** An answer with operations closes the drawer and shows the proposal view in place of the
  open section: badge "AI", the heading, the summary, the list of changes, the problems, "Discard"
  and "Change the request" (opens the drawer with the same words; the proposal is dropped only when
  the new answer arrives).
- **QU05.78** The list of changes is worked out from the operations, never from the AI's summary: one
  line per operation with what happens (added, changed, removed, brought back), the kind and the
  name; under a change, which parts and which blocks were added, changed and removed. So a change the summary does not mention is still on the screen.
- **QU05.79** Summary, names and problem messages are drawn as React text (`dir="auto"`, line breaks
  kept). No Markdown, no HTML, no link is made from them. `dangerouslySetInnerHTML` does not occur
  under `packages/builder/src/assist/`.
- **QU05.80** While a proposal is open the sections, "Preview", "Discard draft" and "Publish" of the
  header are not usable, and nothing has been sent to the draft.
- **QU05.81** Each problem is shown with the name of its object and a catalog text for its code, in
  four groups (section C4, `issueGroup`): stops the apply; needs a tick; was left out; stays in the
  draft and stops publishing.

The proposed page (S23, S24)

- **QU05.82** The proposal view draws the proposed page in the builder's own `Preview`, read-only: no
  "Live actions", no "View as". Its banner says that this is a proposal and is in no draft yet.
- **QU05.83** The configuration drawn is `resolveProposed` (section C4): record types, access, grants
  and roles are those the server answered for this person's draft preview; only pages, menu and views
  come from the proposal; a field the proposal adds is marked `unpublished`, so the runtime draws it
  empty and never asks the record store for it.
- **QU05.84** Every record on the proposed page is read through the preview client given to the
  builder, so the server's own check of the person's rights decides, and a write is refused there.
- **QU05.85** With several proposed pages a choice names them; the first is shown. A proposed page
  that no menu item or button opens is drawn all the same, with the note that nothing opens it yet.
  A proposed page hidden from the person's roles, or a proposal without a page, shows a text instead
  of the preview. The page is drawn in the colours of the proposal's theme; a proposal that changes only the theme shows the home page.
- **QU05.86** "Apply" is the only way operations reach the draft, once per press, through
  `store.applyProposal` (`builder.draftApply`, `templates.draftApply`). A block whose settings the proposal changes is stored in its newest version (QU05.49). No other code path of
  `assist/` calls `apply`, `applyOps` or `publish`.
- **QU05.87** "Apply" is disabled while a proposed block's settings do not pass, on the server
  (`block_settings`) or in the browser (`settingsIssues`), or an operation needs a feature that is
  off (`feature_off`). The view names the block and the page. "Ask again with these problems" opens
  the drawer with the description and the problems written under it as text the person can edit; no
  second question is sent by itself.
- **QU05.88** A proposal belongs to the draft it was made on. When the draft has changed since (this
  window, another window, another person), nothing is written: the draft is loaded again and the view
  says so, with "Ask again" and "Discard"; "Apply" stays disabled for that proposal. For a customer's
  draft the server decides (`CONFLICT` `draft_rev`). For a template, which has no revision, the source
  compares the stored draft with the one the proposal was made on, just before the question and just
  before the apply.
- **QU05.89** What uncovers something needs its own tick before "Apply" is enabled, and is said in words: a field that would lose tags (`tags_removed`: a role that hides or locks by tag would no
  longer do so); a page, menu item, view or block that is no longer kept to its roles, or is given to more roles (`roles_removed`, `roles_widened`); a formula whose result is newly stored and then shown to everyone (`stored_result`, the warning of QU05.25).
- **QU05.90** After "Apply": the proposal closes, the first proposed page is open in the Pages section
  (when the person has that section), the header says "Unpublished changes", and a status text says
  that it was applied and that nobody else sees it before publishing. The published version is
  unchanged.
- **QU05.91** An apply the server refuses for another reason keeps the proposal on screen with the
  reason; nothing of it is in the draft (`draftApply` takes all operations or none).
- **QU05.92** "Discard" closes the proposal, sends nothing and leaves the draft's revision as it was.
  Leaving the builder does the same.

Staff (S26) and all

- **QU05.93** `/templates/<id>/edit` of the staff app shows the same button, drawer and view for staff
  with `templates.write`, with all four focuses, and with texts of its own for what the AI reads and
  for the daily limit. Staff-only code is changed in `apps/admin` only; `packages/builder` names no
  staff procedure.
- **QU05.94** The drawer and the proposal view are loaded only when first opened: the first load
  (K6) does not grow, and the builder's chunk grows only by the button and its state.
- **QU05.95** Everything works at 390 x 844 without sideways scrolling of the page, by keyboard alone (component tests), and in `ar-XB` (right-to-left); axe finds nothing serious or critical in the drawer and in the proposal view, client and staff. Scanned on every run of `pnpm test:e2e` and `pnpm test:a11y`: the drawer with a refusal, the proposal with problems and its page, the staff's proposal. Scanned once, with their pictures: the empty drawer, the staff's drawer, the blocked and the stale proposal, the proposal in the two other combinations.
- **QU05.96** A member who may only change pages is offered no data and no workflow focus.
- **QU05.97** No feature key, plan, grant, block version, contract or `MIN_CLIENT_BUILD` changes.

QU05.98 and QU05.99 are free.

## C3. Screens

### C3.1 The button

Header of `Builder.tsx`, before "Preview": `<Button variant="outline" data-slot="assist-open">`. Seen
by QU05.70. Disabled with `store.saving`. In the header of both apps, since both use `Builder`.

### C3.2 The drawer "Describe it" (`AssistPanel`)

Follows board 25 (`BlockForm`): `Sheet` at the end side, `className="w-full overflow-y-auto sm:max-w-[480px]"`
(full width at 390 px), header with title, badge and one line of help, form body, footer with
"Cancel" (outline) and "Propose" (default), at the end. Order of focus: description, focus select,
page tick, Cancel, Propose, Close. Description: `Textarea` rows 6, `maxLength` 2000, `dir="auto"`,
label, counter tied with `aria-describedby`. Focus: native `<select className={selectClass}>`.

| State | What shows |
| --- | --- |
| First opened (empty) | the form; "Propose" disabled until there is a text; two examples as plain text |
| Loading the chunk | `Suspense` fallback `builder:assist.loading`, `role="status"` |
| Waiting | form `disabled`, `aria-busy`, `role="status"` with `assist.working`, "Stop waiting" in place of "Propose" |
| Nothing proposed | `data-slot="assist-nothing"`, the AI's words, problems; the form usable again |
| Error | `Alert variant="destructive"` (`role="alert"`), `data-slot="assist-error"`, `data-code`, text of C3.4 |
| No permission | no button; if the right went away meanwhile: error `forbidden` or `off` |

Escape and Close close it and stop waiting. When it closes because a proposal came, focus goes to the
heading of the proposal view (`onCloseAutoFocus` prevented); otherwise back to the button.

### C3.3 The proposal view (`ProposalView`)

Place: the main area of the builder, instead of the section. One column. From the top:

1. Row: `<h2 tabIndex={-1}>` "Proposed changes", `<Badge variant="signal">AI</Badge>`; at the end "Discard"
   (outline), "Change the request" (ghost), "Apply to the draft" (default, from S24). At 390 px
   the buttons are full width under the heading.
2. The summary: `<p className="whitespace-pre-wrap" dir="auto" data-slot="assist-summary">`.
3. "What changes": `<ul data-slot="assist-changes">`, each line `data-op`, `data-kind`; under a "Changed" line up to three lines `data-slot="assist-parts"`: added, changed, removed (`changedParts`, C4), blocks by the name of their type.
4. "Problems" (`data-slot="assist-issues"`), only when there are some, grouped as QU05.81; the server's
   own `message` (English) only inside `<details>` "Technical detail", `lang="en" dir="ltr"`.
5. One tick for everything of QU05.89, when needed.
6. From S24: the page choice (native select, only with two or more), the note of QU05.85, and
   `Preview` in a `overflow-x-auto` container of its own.

| State | What shows |
| --- | --- |
| Loading the preview | `builder:previewLoading` of `Preview` |
| Preview failed | `builder:previewFailed` of `Preview`; changes, problems, Apply and Discard stay usable |
| No page to show | `assist.preview.none` or `assist.preview.hidden` |
| Applying | "Apply" disabled, `store.saving`, header says "Saving…" |
| Changed since | `Alert`, `data-slot="assist-stale"`, `assist.stale`; buttons "Ask again" (same words, new question), "Discard" |
| Refused | `Alert`, `assist.refused` with `describeError` |

After Discard focus goes to the button "Describe it"; after Apply too, and a status region that
`Builder.tsx` always keeps in the page (`role="status"`, `data-slot="assist-status"`) says the text
of QU05.90. "Apply" disabled has `aria-describedby` on the reason.

### C3.4 What each refusal says (`refusalKey(error)`, `assist/refusal.ts`)

| Answer | Key under `builder:assist.error.` | Text |
| --- | --- | --- |
| `NOT_FOUND`, `VALIDATION` `feature`/`feature_off` | `off` | AI help is not switched on here any more. |
| `FORBIDDEN`, `VALIDATION` `focus`/`not_allowed` | `forbidden` | You may not change this kind of thing. Choose something else. |
| `VALIDATION` `pageId`/`not_found` | `pageGone` | The open page is no longer in the draft. Choose another page and ask again. |
| `VALIDATION` `aiRequests`/`daily_limit` | `dailyLimit` (staff: the text given by the app) | The AI requests of this workspace are used up for today. Try again tomorrow. |
| `QUOTA_EXCEEDED` | `quota` | This workspace has used its AI allowance for this month. |
| `AI_UNAVAILABLE` `route` | `notSetUp` | No AI is set up for this. Nothing was changed. |
| `AI_UNAVAILABLE` `provider` | `unavailable` | The AI cannot be reached right now. Try again in a few minutes. |
| `AI_DECLINED` | `declined` | The AI declined this request. Describe it in another way. |
| `RATE_LIMITED`, `TENANT_BUSY`, `SERVICE_UNAVAILABLE`, `TENANT_MOVING` | `busy` | Too much is going on right now. Try again in a minute. |
| `TENANT_READ_ONLY`, `TENANT_LOCKED` | `readOnly` | This workspace cannot be changed until the payment is made. |
| `CONFLICT` (after the store loaded the draft and asked once more) | `changed` | The draft keeps changing. Wait until the other person is done, then ask again. |
| status 502 or 504, or no answer | `tooLong` | No answer came in time. Ask for something smaller. |
| anything else | `failed` | The question could not be answered. Try again. |

`QUOTA_EXCEEDED` also raises the client app's own notice (`apps/client/src/api.ts:109`): left as it is.
`UNAUTHENTICATED` and `REFRESH_REQUIRED` are handled by each app as everywhere; the drawer shows `failed`.

### C3.5 Texts

In the catalogs since S01b. Under `builder.assist`:

`open` Describe it · `title` Describe what you want · `badge` AI · `loading` Loading… ·
`help` The AI proposes changes to your draft. Nothing changes until you apply them. ·
`reads` It reads the parts of the draft you may change. It never reads your records. ·
`description` What should be made or changed? · `descriptionHint` For example: a page that lists open deals with their amount · or: a field "Priority" on companies with three choices ·
`counter` {{count}} of {{max}} characters · `focus.label` What is it about? · `focus.page` Pages and menu ·
`focus.data` Record types and fields · `focus.workflow` A workflow · `focus.any` Anything ·
`onlyPage` Only the open page: {{title}} · `invalidFirst` Some settings in the builder are not valid yet. Correct them first. ·
`propose` Propose · `cancel` Cancel · `working` The AI is working on it. This can take a minute. · `stop` Stop waiting ·
`nothing` Nothing was proposed. · `says` The AI says: ·
`proposal.title` Proposed changes · `proposal.changes` What changes · `proposal.problems` Problems ·
`proposal.discard` Discard · `proposal.edit` Change the request · `proposal.apply` Apply to the draft ·
`proposal.askAgain` Ask again · `proposal.askWithProblems` Ask again with these problems ·
`proposal.detail` Technical detail · `op.add` Added: {{kind}} "{{name}}" · `op.update` Changed: {{kind}} "{{name}}" ·
`op.remove` Removed: {{kind}} "{{name}}" · `op.restore` Brought back: {{kind}} "{{name}}" ·
`kind.page` page · `kind.nav_item` menu item · `kind.theme` theme · `kind.record_type` record type · `kind.field` field ·
`kind.workflow` workflow · `kind.view` saved view · `kind.data_source` data source · `kind.other` item ·
`group.stops` These stop the proposal from being applied · `group.confirm` Read this before you apply ·
`group.left` Left out of the proposal · `group.draft` These stay as problems in the draft and stop publishing ·
`issue.block_settings` {{name}}: the settings of the block "{{block}}" are not valid ·
`issue.feature_off` {{name}}: this needs a function that is switched off · `issue.tags_removed` {{name}}: the field loses its tags. Roles that hide or lock it by a tag no longer do. ·
`issue.kind_not_allowed` A change you may not make was left out · `issue.invalid_id` A change with an unknown target was left out ·
`issue.too_many_ops` The proposal was too long. Ask for less at once. · `issue.other` {{name}}: a rule of the configuration is not met ({{code}}) ·
`issue.roles_removed` {{name}}: this is no longer kept to certain roles. Everyone will see it. · `issue.roles_widened` {{name}}: more roles will see this: {{roles}} ·
`issue.stored_result` {{name}}: the result is calculated from all records and stored. Everyone who can see this field sees it, even when some of those records are hidden from them. ·
`parts.added` Added: {{names}} · `parts.changed` Changed: {{names}} · `parts.removed` Removed: {{names}} ·
`part.name` name · `part.roles` roles · `part.filter` filter · `part.columns` columns · `part.sort` sort · `part.groupBy` grouping · `part.measures` measures · `part.computed` calculation · `part.defaultValue` default value · `part.showWhen` show when · `part.rules` rules ·
`part.tags` tags · `part.options` options · `part.required` required · `part.order` order · `part.other` other settings · `part.block` block "{{type}}" ·
`confirmTags` I have read this and want it anyway · `blocked` Cannot be applied: see the problems. ·
`preview.banner` This is a proposal by the AI. It is not in your draft yet. · `preview.page` Page ·
`preview.none` This proposal changes no page, so there is nothing to show here. · `preview.hidden` Your roles do not see this page, so it cannot be shown here. ·
`preview.unlinked` No menu item or button opens this page yet. ·
`stale` The draft was changed after this proposal was made, so it cannot be applied. ·
`refused` The proposal was not applied. {{reason}} · `applied` Applied to your draft. Nobody else sees it before you publish. ·
`problemsText` Problems with the last proposal: · `error.*` as in C3.4.

Under `admin.templatesPage.assist` (staff texts; the old briefs said `admin:templates.assist.*`, main's
name is `templatesPage`): `reads` It reads this template only, never the data of a customer. ·
`dailyLimit` You have used your 200 AI requests for today. Try again tomorrow. Beside it `admin.templatesPage.viewsNote`: A workspace needs the function "Saved views". Without it, a block with a view says that the view is not available.

## C4. Shared parts

All new code of the panel is in `packages/builder/src/assist/`. Names other steps and tracks may use:

```ts
// packages/config/src/resolve.ts (beside resolvePreview: it uses its private helpers), exported from @erp/config
export interface ProposedInput {
  /** What config.resolved answered for the preview of the draft: the person's rights, by the server. */
  drawn: ResolvedConfig;
  layers: readonly ConfigLayer[];
  doc: ConfigDoc;        // the draft the proposal was made on (DraftState.doc)
  proposed: ConfigDoc;   // Proposal.doc
  features: readonly string[];
  user: PolicyUser;      // only { id }
  /** Opened although nothing links to it: becomes homePageId of the answer. */
  openPageId?: string;
}
export function resolveProposed(input: ProposedInput): ResolvedConfig;
```

Rules of `resolveProposed`, in this order; `held = drawn.heldRoleIds`,
`before = resolveConfig({layers, doc, features}, held, user)`, `after` the same of `proposed`:
1. `recordTypes`: those of `drawn`; to each are added the fields `after` shows of that type that are **new**, through the existing `unpublishedField`; sorted as `withDraftFields` does. New means: `drawn` shows it, or neither its id nor its key within the type is known anywhere: in no layer and in no entry of
   `doc`, live or removed (tombstones and overlays count). This is wider than "live nowhere in the draft": a field the draft removed, that is published and hidden from this person, must not come back by a proposed `restore`; nor a hidden field made again under another id.
2. Hidden fields: every field live in either stack that is not in the types of 1 and does not belong to a
   type that `after` shows and `drawn` does not (its blocks are drawn as "cannot read", as in today's preview). The browser cannot tell a type only the draft has
   from a published type this person may not read, so both are treated this way: the block frame shows, no record does. Pages through the existing `pagesFor` with these hidden fields.
3. `navigation` through `resolveNavigation` over the kept pages; `views` through `resolveViews` over 1.
4. `roles`, `heldRoleIds`, `grants`, `dataSources` from `drawn`, unchanged.
5. `homePageId`: `openPageId` when that page was kept, else `drawn.homePageId` when kept.
`resolve`, `resolveConfig` and `resolvePreview` are not changed. Where rule 1 leaves out a field that really is unpublished (removed in the draft, never published, brought back by the proposal), the answer shows less than the server's preview would: the second named difference of the oracle test (C5).

```ts
// packages/builder/src/source.ts: additive member of DraftSource
/** Whether `state` is still the stored draft. Absent: every write names its revision, so `apply` refuses a stale one. */
isCurrent?(state: DraftState): Promise<boolean>;

// packages/builder/src/store.ts: additive members of DraftStore
/** Sends waiting edits, makes sure the state is current, asks. A CONFLICT loads the draft and asks once more. */
propose(request: ProposeRequest): Promise<{ proposal: Proposal; base: DraftState }>;
/** Applies only on `base`: no flush, no write when the state is another one or an edit waits. */
applyProposal(p: { ops: DraftOp[]; base: DraftState }): Promise<'applied' | 'stale' | 'refused'>;
```

`base` is the state object itself; `stateRef.current !== base` means stale. In `applyProposal`:
stale state or a waiting edit → `'stale'`, nothing sent; `isCurrent(base)` false → load, `'stale'`; error
code `CONFLICT` → load, `'stale'`; any other error → load, `error` set, `'refused'`. It runs on the store's
chain like `applyOps`. `propose` does not hold the chain while the AI works.

```ts
// packages/builder/src/assist/
focusesOf(grants: Grants, features: readonly string[]): BuilderFocus[]           // focus.ts
//  page: config.edit.pages; data: config.edit.data; workflow: config.edit.workflows and 'workflows.core';
//  'any' last, only with two or more others. A copy of nothing: the server checks again (FOCUS_KINDS).
changesOf(ops: readonly DraftOp[], base: DraftState, doc: ConfigDoc): ProposedChange[]  // changes.ts
//  { op, id, kind, name: LocalizedText | null, key, parts: ChangedParts | null }; name: name, title, label or appName, else the key
changedParts(before: ConfigObject, after: ConfigObject): ChangedParts                    // changes.ts, for an update
//  { added, changed, removed: { part: string } | { block: string /* its type */ } []}: the members of the body that differ (texts under
//  `part.*`, else `part.other`, each once), and for a page the block nodes by id: new, gone, or with other settings, roles, `on` or `visibleWhen`.
//  A node only moved counts as `part.order`
uncovers(ops: readonly DraftOp[], base: DraftState, doc: ConfigDoc): DraftIssue[]        // issues.ts
//  { path: `objects.<id>` or `objects.<page>.nodes.<node>`, code, roles?: string[] }. For every updated page, nav_item and view, and every block
//  node with the same id before and after: roles before and none after -> `roles_removed`; a role after that was not in the list before -> `roles_widened`
//  (`roles`: the added ones). For every added or updated field: `computed.stored` true now and not before -> `stored_result`.
//  Compared on the effective objects of the base's stack and of the proposal's, so an overlay on a template object counts too
issueGroup(code: string): 'stops' | 'confirm' | 'left' | 'draft'                  // issues.ts
//  stops: block_settings, feature_off; confirm: tags_removed, roles_removed, roles_widened, stored_result; left: kind_not_allowed, invalid_id, too_many_ops; else draft
settingsIssues(registry: BlockRegistry, base: DraftState, proposal: Proposal): DraftIssue[]    // validate.ts
//  every node (children and slots) of every added or updated page: unknown type, or migrateNode throws ->
//  { path: `objects.<page>.nodes.<node>`, code: 'block_settings' }; a node that is the same in base is skipped,
//  as the server skips old problems; doubles of the server's issues (same path and code) are dropped
raiseOps(registry: BlockRegistry, ops: readonly DraftOp[], base: DraftState): DraftOp[]          // raise-ops.ts (S24)
//  `raiseNode` (B4) over every node, children and slots, of every added or updated page whose settings or `v` differ from the same node in base; what
//  `settingsIssues` checks and `applyProposal` sends is its result. An older client then shows its placeholder, never an unfiltered list
proposedApi(api: PreviewApi, config: () => Promise<ResolvedConfig>): PreviewApi   // proposed-api.ts
//  a Proxy that answers only `config` itself: the client is an oRPC proxy and cannot be spread (runtime/src/data/unpublished.ts)
//  `Preview` reads its page only when it is mounted and loads again whenever its client is another object. So `ProposalView` makes the
//  proxy with `useMemo` over (previewApi, proposal, page id) and gives `Preview` the `key` `<proposal>:<page id>`: another page is another
//  `Preview`, and one page makes exactly one call of `config.resolved`
refusalKey(error: unknown): string                                                // refusal.ts

export interface AssistTexts { reads: string; dailyLimit: string }
export interface AssistPanelProps {
  request: ProposeRequest | null;           // the words kept from before
  texts?: Partial<AssistTexts> | undefined;
  onProposal(p: OpenProposal): void;
  onClose(request: ProposeRequest): void;
}
export interface OpenProposal { proposal: Proposal; base: DraftState; request: ProposeRequest }
export interface ProposalViewProps {
  open: OpenProposal;
  previewApi?: PreviewApi | undefined;      // absent: no preview, changes and problems still show
  onEdit(description?: string): void;
  onDiscard(): void;
  onApplied(firstPageId: string | null): void;
}
```

`BuilderProps` gains `assistTexts?: Partial<AssistTexts>`. `PreviewProps` gains `banner?: string` (default:
`builder:previewBanner`). `ProposalView` gives `Preview` the `colors` `themeColorsOf(<the effective objects of the proposal>)`, not those of the
stored draft; for a proposal whose only drawable change is the theme `pageId` is null, so the home page is drawn. `sameDocument(a, b)`, exported by `@erp/builder` from `source.ts`, compares two
documents with `canonicalJson` of `@erp/workflow/canonical` (`draftApply` answers a document whose member
order may differ from the stored one). `AssistPanel` and `ProposalView` are default exports loaded with
`lazy(() => import('./assist/…'))` in `Builder.tsx`; they are not exported from `index.tsx` (that would pull
them into the builder's chunk).

For TUI16 and TAS4 (cards on which a person says yes or no): the pattern "changes from the operations, not
from the summary" and `issueGroup` may be reused; no shared component is made for them now.

## C5. Tests

Unit and component (`pnpm test <file>`; helpers `packages/builder/test/forms/helpers.tsx`,
`packages/builder/test/schema-editor/helpers.tsx` `memorySource`):

| File | Proves |
| --- | --- |
| `packages/builder/test/assist/store-propose.test.tsx` | flush before asking; `CONFLICT` once then answer, twice then error; `applyProposal`: applied, stale after a local edit, stale on `CONFLICT`, stale when `isCurrent` is false (then `apply` was not called), refused keeps the draft |
| `packages/builder/test/assist/logic.test.ts` | `focusesOf` for each grant and feature; `changesOf` for the four operations and all kinds, with `changedParts`; `uncovers`: roles removed and widened on a page, a menu item, a view, a block and a template object under an overlay, narrower roles and a new object give nothing, a result newly stored; `issueGroup`; `refusalKey` for every row of C3.4 |
| `packages/builder/test/assist/panel.test.tsx` | QU05.70 to 76, 96: button present and absent, fallback source, kept words, late answer ignored, each error text, nothing proposed |
| `packages/builder/test/assist/proposal.test.tsx` | QU05.77 to 81: a change the summary hides is listed; a summary, a name and a message holding `<img src=x onerror=…>`, `[x](javascript:…)` and `**b**` are text: no `img`, `a` or `strong` under the view; no `apply` before the press; header buttons disabled |
| `packages/builder/test/assist/validate.test.ts` | nested children and slots, unknown type, a schema refinement the server's JSON schema cannot express, an old problem left out, an older block version migrated |
| `packages/builder/test/assist/apply.test.tsx` | QU05.82 to 92 on `memorySource`: Apply disabled for each stopping problem, the tick for tags, for roles and for a stored result, applied, stale, refused, discard; several pages: choosing another draws it, with one `config.resolved` call per page and none on a render without a change; unlinked page drawn; a proposal with a theme is drawn in its colours, a theme alone on the home page; a proposed list with `"v": 1` and a `viewId` is sent with `v: 2`; the preview client gets no write |
| `packages/config/test/resolve-proposed.test.ts` | oracle: for drafts and proposals over the fixtures of `resolve-preview.test.ts`, pages, menu, views and record types equal `resolvePreview(proposed).drawn` (server rule), with a published hidden field, a field and a type only the draft has, a field the proposal adds; a hidden field made again under another id; a template field that is published, hidden from the person and removed in the draft, brought back by `restore`: not in the answer. Two named differences, each with its own test: a published type hidden from the person that the draft's role shows (rule 2); a field never published, removed in the draft and brought back (rule 1). In both the answer shows less, never more |
| `apps/admin/test/template-source.test.ts` (extended) | `isCurrent`: same document in another member order true, changed document false |
| `apps/admin/test/staff-catalog.test.ts` (unchanged) | runs over the changed catalog |

Browser. The suites run without an AI key and nothing in `e2e/` scripts the model. New helper
`e2e/assist.ts`: `answerPropose(page, procedure, answer)` answers `**/api/rpc/aiBuilder/propose` or
`**/api/rpc/templates/aiPropose` with Playwright `page.route`: success `{ "json": { ops, summary, issues, doc } }`
with status 200; refusal `{ "json": { "defined": true, "code", "status", "message", "data" } }` with that status.
`addPageAnswer(draft, title)` builds one `add` of a page with `newId()` ids and `doc` as the draft's objects plus the
new one with `rev: 1`. Only the AI's answer is scripted: `draftGet`, `draftApply`, preview and records are the real
server. The real procedure behind it is covered by `packages/server/test/ai/ai-builder.test.ts` and
`packages/server/test/ai/builder-help*.test.ts` (they stand; nothing to add).
globex has `ai.builder` from the seed (S01); acme has not, so "no button without the feature" is seen there.

| File | Proves |
| --- | --- |
| `e2e/a11y/ai-builder.spec.ts` (globex) | one journey, one sign-in. One unscripted question reaches the real procedure and shows "Nothing was proposed" with the stand-in's words (scanned); describe: the proposal with a problem and the page in its preview (scanned), Discard: `draftGet` has the same `rev`; again, and another session (`apiSignIn`) changes the draft between answer and Apply: "changed after this proposal", the other change is still there; "Ask again", Apply: the draft holds the page and `config.resolved` does not. `finally` discards the draft. No button on acme: one expectation in the acme test of S11 |
| `e2e/a11y/template-assist.spec.ts` | on a template of its own (created as in `templates.spec.ts`): the Views tab with its note (scanned), a new view; describe, preview (scanned), Apply, the draft holds the page, versions unchanged. A second staff change in between: `template-source.test.ts` and `apply.test.tsx`; support has no way to the editor: `e2e/admin/templates.spec.ts` |
| Component tests instead of the browser | Apply off for wrong settings and stale: `apply.test.tsx`; the texts of `AI_UNAVAILABLE` and `daily_limit`, the empty drawer, the way by keyboard: `panel.test.tsx`, `proposal.test.tsx`, `apply.test.tsx` |

Existing suites that walk through the changed code: `packages/builder/test/**` (all render `Builder`),
`packages/config/test/resolve*.test.ts`, `apps/client/test/page-data-builder.test.tsx`,
`apps/admin/test/template-source.test.ts`; `e2e/builder-*.spec.ts`, `e2e/admin/templates.spec.ts`,
`e2e/admin/overrides.spec.ts` (staff editor of a customer), `e2e/extras/puck.spec.ts`,
`e2e/a11y/client.spec.ts`, `e2e/a11y/role-apps.spec.ts`. Raise `minPassed` with
`node tools/accept/run.mjs --floor --raise` in S28, not per step.

## C6. Contracts and versions

QU05.97: none changes. `resolveProposed` is an added export of `@erp/config`; `resolve`, `resolveConfig` and `resolvePreview` stay as they are. S23 and S24 get an independent review by an agent that did not see
the work, against §8.3 of `docs/contracts/configuration.md`, and the line "Fable owed" (rights of the reader of a proposed page). S23 is built early, right after S03, so that a wrong design shows before anything stands on it.

## C7. Decisions, missing, risks

**Decisions (defaults, nobody is asked)**
1. The drawer asks; the proposal replaces the section in the main area instead of staying in the drawer: the
   page must be seen while deciding, also at 390 px.
2. No automatic second question from the browser (Q13.57 and design 2.31 wanted one): since T13ES02 the server
   checks every block and repairs once itself, and a second question costs the workspace another request. The person presses.
3. Problems that only stop publishing do not stop the apply: they are the same problems the builder shows for
   hand-made edits. Lost tags, wider roles and a newly stored result need a tick because they can uncover something; the server reports only the tags.
4. The proposed page is resolved in the browser over the server's own preview answer. The browser already holds the
   whole draft (`builder.draftGet`), so this shows nothing new, and records stay behind the server's check. Rejected: a
   resolved preview in the answer of `aiBuilder.propose` (new server code and a contract change for display only).
5. `Builder.tsx` gives its fallback source the features; this replaces the T13ES04 line "leave it".
6. The browser suites script only the AI's answer with `page.route`; no test switch is added to the server.
7. Who sees it: `ai.builder` is in no plan (owner question 1 of part 59: shown to who holds the right, staff decide per plan).
8. No undo of an applied proposal: "Discard draft" drops the whole draft; publishing stays the person's own act.

**Missing**
- No procedure is missing for these screens.
- Time limit, proof: `aiBuilder.propose` runs up to 8 model steps (`BUILDER_MAX_STEPS`, `builder-help.ts`) and passes
  no `timeoutMs`; the hosted function is cut at `maxDuration: 30` seconds (`tools/build/functions.mjs:61`). Long questions can
  end with a 504 online; the drawer then says `tooLong`. Smallest addition, for the hosting track and not for this one: a
  larger `maxDuration` for the client and admin functions. Until then do not put `ai.builder` in a plan without trying it online.
- `templates.draftApply` ignores `draftRev`. The compare of QU05.88 leaves a gap of one round trip in which another staff
  member's save could be overwritten, as for every template edit today. Smallest addition, if wanted later: a stored revision of
  a template draft (a migration); not needed for the screen.

**Risks**
- `resolveProposed` could drift from the server's preview rule: the oracle test against `resolvePreview` holds them together.
- `resolve.ts` could be pulled into the client's first load by the new import: `pnpm bundle:report` in S23 and S24.
- A proposed text block may hold a link the AI wrote; the text block draws it as elements and allows only http, https and
  mailto, as for any page. It is followed only when pressed.
- Clicking inside the preview goes to other pages of the proposed app: wanted, same as today's preview.
