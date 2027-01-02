# How to

Short recipes for the common changes. Every change ends with `pnpm verify`.

## Blocks first: before you code a screen or add a block

The rule is `docs/REQUIREMENTS.md` section 4.2 and builder rule 17 of `autobuild/RULES.md`. Take the
first of these that does the job, and write in the step's report which one it was:

1. An existing block with its settings, placed on a configured page (`docs/BLOCKS.md` lists the
   blocks and every setting; the pages of `templates/crm/objects/` are the example: 27 pages, no
   code).
2. The existing block with one more setting. Add it to the block's `settings.ts` with a default
   that keeps every page of today as it is, raise the block's version with its `migrate` step,
   then do "After adding or changing a block type" below.
3. A new block ("Add a block"). It is general: its type says what it does, never which module it
   was first needed for; everything that differs between two uses is a setting; it is offered in
   the builder. A block whose settings schema is empty is not finished.
4. A hand-coded page, only for what cannot be a block. The report carries the line
   `NOT FROM BLOCKS: <screen>: <reason>`.

A module's settings are never a page of their own: "Declare a module setting". What part 60 adds
to this ladder (a module's own data and operations as sources and actions of the blocks, the block
that draws a settings form, the blocks for rows and totals, the check that counts hand-coded
screens) is `docs/design/part-60.md`; each of its tracks adds its recipe here.

## Hand-coded screens: the list and its check

`tools/checks/blocks-first.mjs` (part of `pnpm check`) finds what is drawn by code. Each thing it
finds needs one line in `tools/checks/blocks-first-allow.json`. How the check reads the tree and
what it cannot see stands at the head of the file.

**What counts as hand-coded**, by kind:

- `route`: an address of `apps/client` or `apps/admin` that draws anything but `PageView` or
  `StandardPage` (`NotFound` and `ModuleView` beside them are fine). A redirect does not count.
- `block`: a block type without settings, or named after a module (`inboxLeads`, `invoicing.lines`), or
  listed by hand under `alsoCounted` in the file.
- `panel`: a `registerRecordPanel` whose `Component` is not `blockPanel(…)`.
- `table`: a tenant table whose name ends in `_settings`, `_prefs`, `_defaults`, `_policy` or
  `_options`. `module_settings` does not count.

**A line** has `kind`, `name` (as the check prints it, a route as `client /settings/members`), `reason`
(at least 20 characters) and one of `"track"` (who converts it) or `"stays": true`. Lines are sorted
by `kind`, then `name`. `ceiling` is, per kind, the number of lines that name a track.

**When the check is red**, do what fits its sentence:

| The sentence says | Do |
| --- | --- |
| `… or give it a line in …` (a new finding; the start of the sentence says what it is) | Make it from blocks ("Blocks first", above; for a table: declare the values in the settings registry). If it cannot be, add a line with `"stays": true` and the reason; the review of your step judges the reason. Else, only until `autobuild/archive/TBLK12` exists: `"track": "TBLK12"` with `"added": "<your track id>"`, and raise that ceiling by one |
| `is a new line to convert, which main does not have`, or `the ceiling of … is …, above the … of main` | The same three ways. A line naming another track is not allowed |
| `has a line, but no such screen drawn by code exists` | Remove the line. If it named a track, lower that ceiling |
| `the ceiling of … is …, but … lines of that kind name a track` | Set the ceiling to the number the sentence names |
| `cannot be read (…); restore the file`, `"lines" must be a list`, `needs a kind … and a name` | Repair the JSON first. While the file cannot be read, every screen is reported as new: ignore those sentences |
| `is expected of …, which is finished without it` | Remove the line, or give it the name the screen was built under |
| `the address of a page cannot be read`, `a record panel cannot be read`, `makes a route outside the apps` | Write it the way the sentence shows |
| `cannot be parsed` | Repair the syntax of that source file |
| `registers … block types, but … of the catalogue …` | Import each block from `./blocks/<type>/` in `packages/blocks/src/standard.ts`, then run `pnpm ai:catalogue` |
| `one line cannot stand for two screens` | Make one of them from blocks, or draw both as one |
| `needs a reason`, `needs one of the two`, `has two lines`, `stands after`, `is no track`, `"alsoCounted" names` | Repair the line as the sentence says |

- **Converting a screen:** in the same change remove its line and, if the line named a track, lower that
  ceiling by one.
- **A screen that was only `expected`** (planned before the check): when it is built under that name,
  take `expected` away and correct the reason.
- **A merge of main conflicts in the file:** keep the lines both sides added, in order. A line that one
  side removed stays removed. Then run `node tools/checks/blocks-first.mjs` and set each ceiling to the
  number it names.
- **After every merge of main**, also one without a conflict, run the check once the merge is committed.
  Two branches that each raised a ceiling by one merge without a conflict, and the number is then one too
  low. Until the merge is committed, the check still compares with the main from before it.
- **Warning `origin/main has moved on`:** merge main and set the ceiling.
- **The figure:** `node tools/checks/blocks-first.mjs --count` prints per kind what is to convert and
  what stays. `node tools/checks/blocks-first.mjs --count --blocks` adds on how many pages each general
  block stands. Neither judges. `node autobuild/coord.mjs progress` prints the line "Hand-coded
  screens: … to convert, … stay", read from main's file.

## Name a module's view or operation

A **view** is a named read. An **operation** is a named act over an API procedure. A page holds only
the name, `<module>.<name>`. Views get their server side with track TBLK2, operations get their
buttons with TBLK3. Until then nothing on a page uses a name.

**Where it goes**

- Tenant: one file per module, `packages/module-registry/src/modules/<module>.ts`, and its entry in
  `MODULE_PARTS` (`modules/index.ts` there: `defineModuleList([members])`). Import from `../view.ts`,
  `../operation.ts` and `../parts.ts`, not from the package's entry.
- Staff: `packages/api-contract-admin/src/modules/<area>.ts` and `STAFF_MODULE_PARTS` in its
  `index.ts`, importing from `@erp/module-registry`. The first staff part also needs: `effect` in
  `AdminMeta` (`packages/api-contract-admin/src/meta.ts`), set for the procedure (`adminProcedure`
  takes no effect yet), and allowed in the case "contractToJson describes every procedure with its
  meta" of `packages/api-contract-admin/test/contract.test.ts`, which names every member of `meta`;
  `"@erp/settings-registry": "workspace:*"` in
  `packages/api-contract-admin/package.json`, then `pnpm install`; and `T('settings-registry')` in the
  `packages/api-contract-admin` line of `.dependency-cruiser.cjs`.

**Tenant example** (`modules/members.ts`)

```ts
import { f } from '@erp/settings-registry';
import { defineOperation } from '../operation.ts';
import { defineModuleParts } from '../parts.ts';

export const members = defineModuleParts('members', {
  views: [],
  operations: [
    defineOperation({
      module: 'members',
      name: 'remove',
      procedure: 'members.remove',
      labelKey: 'shell:members.remove',
      args: { userId: { field: f.text({ minLength: 1 }), labelKey: 'shell:members.name' } },
      row: { idArg: 'userId' },
      confirm: {
        titleKey: 'shell:members.removeAskTitle', // new texts too: see "Texts" below
        textKey: 'shell:members.removeAskText',
        tone: 'danger',
      },
      refresh: [],
      doneKey: 'shell:members.removed', // a new text: add it to the catalog
    }),
  ],
});
```

A view stands in `views` of the same call, made with `defineView` from `../view.ts`. It is always
served by the procedure `views.<module>.<name>`. No such procedure exists before TBLK2, so until then
the check refuses it (`there is no procedure "views.members.all"`).

```ts
defineView({
  module: 'members',
  name: 'all',
  kind: 'rows', // or 'one': the figures or the state of one thing
  labelKey: 'shell:members.title',
  columns: {
    name: { type: 'text', labelKey: 'shell:members.name', sort: true },
    email: { type: 'email', labelKey: 'shell:members.email' },
  },
  title: 'name',
  defaultSort: { column: 'name', dir: 'asc' },
});
```

An operation then names the view in `refresh: ['members.all']`, or a record type as
`records:<type key>`.

**Staff example** (`modules/plans.ts`, after the three additions above)

```ts
import { defineModuleParts, defineOperation } from '@erp/module-registry';
import { f } from '@erp/settings-registry';

export const plans = defineModuleParts('plans', {
  views: [],
  operations: [
    defineOperation({
      module: 'plans',
      name: 'setFeature',
      procedure: 'plans.setFeature',
      labelKey: 'admin:planFeature.action', // new texts: add them to the catalog
      args: {
        key: { field: f.text({ minLength: 1 }), labelKey: 'admin:planFeature.plan' },
        feature: { field: f.text({ minLength: 1 }), labelKey: 'admin:planFeature.feature' },
        on: { field: f.boolean(), labelKey: 'admin:planFeature.on' },
      },
      confirm: { titleKey: 'admin:planFeature.title', textKey: 'admin:planFeature.text' },
      refresh: [],
      doneKey: 'admin:planFeature.done',
    }),
  ],
});
```

**Texts.** Every `…Key` and every text of `errors` needs an English text in
`packages/i18n/locales/en.json`. Then run `pnpm i18n:test-language`. Write them without a `{{…}}`: nothing
fills one yet, so a text of today like `shell:members.removeTitle` ("Remove {{name}}?") does not fit.

**`confirm` or `quiet`.** Declare `confirm` for an operation that removes, gives access, sends
something outside the company or moves money. Declare `quiet: true` only for one nobody could regret
(mark as read, read again). Never both. An operation with neither is still asked about first on a
page that is not a standard page of ours.

**Then** run `pnpm modules:catalogue`, commit both `catalogue.json` files, and run
`node tools/checks/module-catalogue.mjs`. Never write rights in a declaration: feature, scope, grant
or staff permission, and effect are read from the `meta` of the procedure.

**Refused**

- When the code loads (`ModulePartError`): a bad name; a name twice in a module or a module twice in a
  list; a view without columns or with more than 40; `title` or `defaultSort` naming no column (or one
  without `sort`); a choice column without options; a `labelKey` that is no catalog key; a required
  arg after an optional one; `row.idArg` or `batchArg` naming the wrong arg; `quiet` with `confirm`; a
  `redirect` result without `redirectHosts`.
- By the check `module-catalogue`: a stale `catalogue.json`; a procedure that does not exist; a view
  whose procedure is not `read`, an operation whose procedure is; a staff procedure without `effect`;
  a text without English; `refresh` or `confirm.preview` naming no view (a preview is of kind `one`);
  a name that main has and your tree has not.

**A name is permanent** once it is in main. To stop serving it, keep the declaration and add
`retired: true`.

## Add a block

Follow `docs/BLOCKS.md`: a folder under `packages/blocks/src/blocks/<type>/`, one line in
`packages/blocks/src/standard.ts`, a feature key written as a string literal. Staff-only blocks
go in `packages/blocks-staff`. Blocks get data only through the hooks of `@erp/blocks`.

A block whose page can be opened from the menu names what it reads first, so that the read starts
when the menu item is hovered: records in `data` (or in `lazyData`, when the code that works them out may
not be in the first load), anything else by name in the optional `ahead`.
The part of the data layer that owns the read offers that name (`offerAhead`,
`packages/runtime/src/data/ahead.ts`), under the key and with the input of the block's hook.

## After adding or changing a block type

Run `pnpm ai:catalogue` and commit `packages/server/src/ai/block-catalogue.json`, else `pnpm check`
fails (`ai-catalogue`). This is also needed after a change to a block's settings schema, version,
feature or slots, or to its `builder.pages.block.<type>` label: builder help tells the model and
checks settings from that file.

## Let a block be used in a screen

A screen of the assistant holds only the blocks of `SCREEN_BLOCKS` (`docs/BLOCKS.md`, "What a screen may hold").

1. The block only shows. It acts only through `useAction` or `emit`, which `AnswerScreen` makes do nothing, and reads only through the hooks that `readingRuntime` of `AnswerScreen.tsx` passes on. A write by any other way, or a hook it does not pass on, needs a change there first. It is a standard block (`packages/blocks/src/standard.ts`), not a staff block, and holds other blocks only as `children`: `checkScreen` takes slots of `tabs` alone.
2. Add its line to `SCREEN_BLOCKS` (`packages/api-contract/src/schemas/screen.ts`). Then add its sentence to `USE` in `packages/server/src/assistant/screen-tools.ts`, and raise the `.max(8)` of the input of `get_blocks` there.
3. Classify every setting in `SCREEN_REFS` (`packages/server/src/assistant/screen-refs.ts`). A record type is `type`, and its setting is called `typeId`: a field, filter or record belongs to the nearest object around it that has one (the settings themselves, in a calendar the source). A field is `field` with the field types it takes (the setting's `x-field-types`) and its use: `sort`, `group`, `measure` and `place` take the whole block (in a calendar: the source) when hidden; only `column` goes alone, so use `column` only when the block still means the same without it. A field used to order, group or filter is never `column`. A filter is `filter`, a record id `record`. Free text is `text`, so that `dropText` removes it, and it has to be a language map: a required one becomes `{}`, which the block must accept and draw, and a plain string there would lose the whole screen (the tests refuse it); `plain` is only an enum, a switch or a whole number of at most 200. A page variable is `refused`; an id the server has to make is `made`.
4. Run `pnpm ai:catalogue` and commit `packages/server/src/ai/block-catalogue.json`.
5. A rule between settings that a JSON Schema cannot say goes into `checkScreen` (`judgeBlock` and `leavesOf` in `screens.ts`, as for a sum without a field or a field twice). Add a good and a bad case to `packages/server/test/assistant/fixtures/screens/settings-rules.json`, and the bad case to the list in the test `settings-rules.json: ...` of `screens.test.ts`.
6. Add a screen for it to `packages/server/test/assistant/fixtures/screens/every-block.json` that sets every path a screen may set, and its type to the list in `packages/blocks/test/screen-settings.test.ts`.
7. If it queries records, add its calls to `callsOf` (what `probeScreen` tries), in the order the block makes them.
8. Teach the generator of the 5,000 screens (`packages/server/test/assistant/screens-gen.ts`) to make it (`UNIT_BLOCKS` and `unitSettings` for a block over one record type); each reference path of `SCREEN_REFS` has to be planted at least 20 times.
9. Run `pnpm test packages/server/test/assistant packages/blocks/test/screen-settings.test.ts packages/runtime/test/render/answer-screen.test.tsx`, then `pnpm verify`. Tests that list the eight block types of a screen need the new one.

A new setting of a block already listed needs its line in `SCREEN_REFS` (step 3), then steps 4 to 9 as far as they concern it: a setting that changes the query also changes `callsOf`. When a block's version rises, the older version whose settings the new one reads unchanged is entered in `SCREEN_OLDER_VERSIONS` (`packages/server/src/assistant/screen-versions.ts`), with its test (`packages/server/test/assistant/screen-versions.test.ts`); the server then judges it by today's rules and the client migrates it. Blocks of any other version are cut from stored screens until somebody writes their migration on the server.

## How to add a print block

A print block has two halves.

1. The pure half, in `@erp/print/walk`: `definePrint({ ... })` with a settings schema, `needs` (the data it asks the walk to load) and `print`, which returns a `DocNode`. Register it in a `PrintRegistry` (`createPrintRegistry`).
2. The screen half: a block definition in `packages/blocks` that wraps the pure half (as "Add a block" above: folder, one line in `packages/blocks/src/standard.ts`, a feature key as a string literal; new keys start off).

Return only nodes of the document model; HTML comes only from `buildDocument`, never from hand-written markup. Write values through `@erp/print/format`. Add a test with toy definitions as in `packages/print/test/walk.test.ts`, then run `pnpm verify`.

Where the definitions live now (track T10A): the pure halves are in `packages/print/src/blocks/` (one file per block; its settings half in `settings/`, entry `@erp/print/blocks/settings`). Add the definition to `printBlockDefs` in `packages/print/src/blocks/index.ts`; `registerPrintBlocks(registry)` registers every entry of that list, and the server calls it once (`packages/server/src/print/build.ts`). Every settings property has a `title` and an `x-label` that is a key of the screen catalog (`records:<type>.settings.<key>`, under `records.print` of `packages/i18n/locales/en.json`); every paper text a definition asks `ctx.t` for is in `packages/server/src/print/locales/en.json`; `packages/print/test/blocks/labels.test.ts` fails on a missing one. The printed record is `page.id` and its type `page.$typeId` in the scope (`printedRecord`, `recordNeed`). `needs` returns members the walk loads for you: `fields` (field ids of the printed record), `via` (a path of reference fields to a related record) and `formulas` (formula texts evaluated on the records the person sees). Add a test per block beside the others in `packages/print/test/blocks/`, built on `fake-ctx.ts` (a fake `PrintCtx` with maps of types, records, formulas and catalog texts).

**An inner print block on screen** (track TUI10). It has no folder under `packages/blocks/src/blocks/`: `registerTemplateParts` (`@erp/blocks/template-parts`) registers every entry of `printBlockSettings` but the two roots, for the builder and the AI's block catalogue only.

1. Add its settings half to `printBlockSettings` (`@erp/print/blocks/settings`).
2. Add its `case` in `packages/blocks/src/template-parts/summary.ts`: the one line the canvas draws after the block's name. A field or type that is not among `recordTypes` leaves the name alone, and a formula is never quoted.
3. Add the name `builder.pages.block.<type>` and the settings labels to `packages/i18n/locales/en.json`, run `pnpm i18n:test-language` and `pnpm ai:catalogue`, and extend `packages/blocks/test/template-parts/parts.test.tsx`.
4. If its printed HTML writes a new element, attribute, CSS function or at-rule, allow it in `packages/blocks/src/document/allow.ts`, else the preview refuses the whole document.
5. If it has a list that hidden fields can empty, or settings that name another element by its key, add its line to `packages/config/src/setting-ties.ts`.

## How to print from a job

Use this when a background job or a part of the server needs a PDF or an e-mail made from a template, as the person it is for (part 15's invoices and e-mails).

1. Import from `@erp/server/print`. Call `renderDocumentPdf(db, { tenantId, userId, pageId, recordId, lang?, timeZone?, strict? })` outside any transaction: it reads as the person (`printAccess`, never as the system), builds the document and calls the renderer, and it takes seconds. It returns the PDF bytes with the notices and the `permVersion` of the access it used.
   A file is an export: a record whose type the person may read but not export (`exportAccess`, `docs/contracts/permissions.md` §3.11) is not in it.
2. It throws `PrintRenderError` (`print_member_missing`, `print_template_missing`, `print_record_missing`) and `PdfRendererError` (`renderer_missing`, `renderer_refused`, `renderer_failed`, `renderer_timeout`). Let `renderer_failed` and `renderer_timeout` reach the queue so it tries again.
3. Pass `strict: true` for a document that must be whole (an invoice): a field the person may not see (`print_hidden_field`) or an image that could not be inlined (`print_image_missing`) throws `PrintStrictError` with the field ids instead of printing blank.
4. For an e-mail call `renderEmailTemplate`; it gives the subject, HTML and text of a page whose root is `email.document`, built for the recipient under the same `export` rules as a file.
5. To keep the file for a person, call `createOutput` inside your change and queue the job `print.render` with the output id (see `procedures/print.ts` for how `print.render` does it); the job writes the file, the audit row and the event, and the person finds it under `print.outputList`. Do not write to `tenant.print_outputs` any other way.

## How to build a report page

A report is an ordinary page with `report.*` blocks; there is no report object (track T10B, `docs/ARCHITECTURE.md`, "Report pages and exports"). A builder makes one from "New page", "Report page", in the page list and edits it in the page editor (track TUI10); it can also be written as configuration data, as `e2e/fixtures/gallery/report.json` is.

1. **Variables.** In the page body declare the parameters as `vars` (`PageVariable`: `name`, `type` of `text`, `number`, `boolean`, `date` or `id`, optional `initial`). A period is two `date` variables (for example `from` and `to`). The block `report.params` sets them (items of kind `period`, `record`, `choice`, `user`, `text` or `number`; a period item names `fromVar`, `toVar` and an `initial` period such as `last12Months`, which applies only while both are null and, in an export, only when the request sent neither). The export sends the values of these variables and nothing else; send every variable of the page, the empty ones too, so that "All time" on the page is all time in the file.
2. **Blocks.** Put the blocks under the page root: `report.table` (`groupBy`, optional `thenBy`, `measures` of `count`, `sum` or `avg` with a `key`, `calculated` columns, `sort`, `totalRow`), `report.pivot` (`groupBy`, `thenBy`, one `measure`, `maxColumns`, at most 50), `report.chart`, `report.compare` (this period against the earlier one), `report.list` and `report.export`. Each names a `typeId` and an optional `filter` (JSON, never code). Every settings property has a title and a label key; use the settings files in `packages/print/src/report/settings/` as the list of what a block accepts.
3. **Range.** To limit a block by a period, set its `range` to `{ fieldId, fromVar, toVar }`: a `date` or `date-time` field and the two variables. Both days are included. The block adds the two conditions after its own filter; do not write them into `filter`. `report.compare` reads the same range and compares it with the earlier one (`comparisonRange`).
4. **Measures and calculated columns.** A measure is `{ key, fn, field?, label? }` as the block `figure` has it. A calculated column is `{ key, label, formula, format }` (`number`, `money` or `percent`) and its formula uses the measure keys as names (lower case with digits and underscores: a key with capitals cannot be named). A column that is wrong prints empty and the export counts it.
5. **Export block.** `report.export` lists `formats` (`pdf`, `xlsx`) and the paper of the PDF (`A4` by default, or `Letter`; `orientation`). It prints nothing; it is what the screen offers, and the export reads the page's paper from it.
6. **Export from code.** Call the procedure `reports.export` with `{ pageId, vars, format }` (feature `reports.export`); it queues the job `reports.export.pdf` or `reports.export.xlsx` and answers `{ outputId }`; the file holds the page as the person sees it (`reportPageOf`), so what names a field hidden from them is not in it and nothing says so; the person is told by the notification `report.ready` or `report.failed` and finds the file in their files. From a block use `useReports().exportPage({ format })`. From server code you may create the output row (`source = 'report'`) and queue the job in your own change, as part 8 may; never write `tenant.print_outputs` any other way, and never call `exportReport` as the system.
7. **Texts.** The words a report prints come from the paper catalog (`reports` in `packages/server/src/print/locales/en.json`) and its settings labels, notices and errors from the screen catalog (`reports` and `records:report.<name>.settings.<key>` under `records.report` of `packages/i18n/locales/en.json`); add both for a new setting. `packages/print/test/report/labels.test.ts` fails on a missing one.
8. **Tests to copy.** `packages/print/test/report/table.test.ts` (settings, needs, print, sheet, hidden column), `range.test.ts`, `calc.test.ts` and `sheets.test.ts`, built on the fake context of `packages/print/test/blocks/fake-ctx.ts` and `packages/print/test/report/fixtures.ts`; for the server side `packages/server/test/reports/export.test.ts` and `support.ts`. Then run `pnpm verify`.

**A report block on screen** (track TUI10; `report.table` is the exemplar). First the definition in `@erp/print/report` (settings half in `settings/`, `print` and `sheet`), and its needs and model exported by `screen-entry.ts`. Then:

1. `packages/blocks/src/blocks/report.<name>/`: `settings.ts` (re-export of the settings half), `definition.ts` (the settings definition, the feature as a literal, `component` and `lazyData` as one `import()`), `query.ts` (what it reads, keyed the same for the component and the prefetch; nothing when the person does not see a type or field it names), `Component.tsx`. Register it in `standard.ts`. The definition imports nothing but settings, so that the first load does not grow (`pnpm bundle:report`).
2. Read through `Load`, draw in `ReportFrame` (loading, empty, error, "As of") with the printed model; see `docs/BLOCKS.md`, "Report blocks". Texts of the screen are under `reports:screen` and errors come from `report/errors.ts`, by code.
3. Add it to the tables of `packages/config/src/setting-ties.ts` and `page-rest.ts` as far as they apply, and give it a sample in `packages/builder/test/forms/settings-form.test.tsx`, a line in `packages/blocks/test/page-rest.test.ts` and in the list of `tools/ai/test/block-catalogue.test.ts`; run `pnpm ai:catalogue`.

## Add a record type to the CRM template

1. Add `templates/crm/objects/<type>.json` next to `company.json` and `deal.json`: fields, with
   labels as language maps, and the type's permissions.
2. Add it to `templates/crm/objects/roles.json`, `navigation.json` and `pages.json` where
   people should reach it.
3. Run `pnpm seed` and `pnpm test`. Publish the template as a new version in the admin app;
   customers move to it through Upgrades. CRM code lives only under `templates/crm`.
4. When a change of the template makes `path 4` of the test below red, record the answer the client tests
   draw again with `WRITE_GOLDEN=1 pnpm test packages/server/test/personal/layout-path.test.ts`, and
   read the difference of the file.

A type that no role names takes "reads all" away from `admin`, and `audit.list` then holds back counts: give `admin` `read` on it in the same change.

Also, when the type holds money or other data a role must not see:

- Copy the role rules of the closest existing type for every role, and prove the answers in
  `packages/server/test/crm-template.test.ts`.
- A computed rollup needs its reference `indexed`, or the formula is refused (`needs_index`).
- Lines of a parent that keeps a total of them follow the parent: a role that may change only some
  parents (its own) gets, on the line type's `create`, `update` and `delete`, the link rule
  `"via": [{ "field": "<the line's reference to the parent>", "action": "update" }]`, as `sales` has
  for `quote_line` (docs/design/part-12.md 2.9). Without it anyone who may create a line changes the
  total of another person's parent. Prove it like `packages/server/test/crm-quote-lines.test.ts`.
- A print template for a CRM type is a page with root `print.document`, `feature: 'print.templates'`
  and the three CRM roles, in `templates/crm/objects/print_templates.json`. It is validated by
  `packages/config/test/templates/templates.test.ts`.
- Write an upgrade test of your own, like `packages/server-admin/test/crm-upgrade.test.ts` or
  `packages/config/test/templates/crm-inbox-upgrade.test.ts`, with its own list of removed objects.
- Records of another type in the timeline of a record: `related` and `add` of the block `timeline`
  version 2 (`docs/BLOCKS.md`, "Timeline"), as `interaction` has them on `company_detail`,
  `contact_detail` and `deal_detail`. In order:
  1. The new type holds an `indexed` reference to the shown record and a date or date-time field
     that is not computed on read; optionally a title field (a hidden title field takes the whole
     source away for that role).
  2. `related` is `{ typeId, fieldId (the reference), dateFieldId, titleFieldId? }`; bind the event
     `openRelated` to `openDrawer` of a detail page of the new type with `item` = the field `id`.
  3. `add` is `{ label, typeId, value? }` per button; bind the event `add` to `openDrawer` of a
     create page, with the shown record's id as a parameter and `kind` = the field `value`.
  4. That create page (here `interaction_new`, a drawer) has one `form` per origin, of which
     `visibleWhen` shows one. Each takes its record by `defaults` from the page parameter, copies what
     that record points at by `copyFrom` (a deal's company and contact, a contact's company), and
     opens the record it came from on `saved` and on `cancelled`. `cancelled` has no payload: use
     the page's parameter, not `{ "field": … }`. One more form shows when no record came
     (`interaction_new` from the calendar): it opens the new record on `saved`.

## Add a feature key

Add the key at the end of `KEYS` in `packages/config/src/feature-keys.ts` and `{ key, description }` at
the end of `FEATURES` in `packages/config/src/features.ts`, then name the key from a block or
procedure. A key in only one of the two does not compile. Code of the client imports the keys
(`FEATURE_KEYS`, `isFeatureKey`), never `FEATURES`: its descriptions are for staff, and
`pnpm bundle:report` refuses them in the first load. A new key starts off: no plan has it until you give it one in the
admin app (plans, or an override per customer). `pnpm check` runs `feature-keys`.
A key that is a switch of the platform and nothing a customer should read (today
`lifecycle.auto_delete`) also goes into `STAFF_ONLY_FEATURES` in `feature-keys.ts`: `me.get` and
`billing.plans` then leave it out. A hosted database knows a new key only after `pnpm seed:platform`;
until then setting it is refused with `unknown_feature`.
Two test helpers fill the shared test plan `standard` with every key that is not on their own list of
exclusions: `TENANT_FEATURES` in `packages/server/src/testing.ts` and `ensureStandardPlan` in
`packages/server/test/billing/support.ts`. Add the new key to both lists, unless a prefix there covers
it; else `tools/seed/platform.test.ts` fails, but only in a full run, where the helpers ran first.

## Add an org unit kind

Add one entry to `ORG_UNIT_KINDS` in `packages/permissions/src/org.ts` (`@erp/api-contract`
re-exports it). Add the same entry to the second written copy of the list in
`apps/client/src/views/settings/organisation.tsx` (kept there for the shell size, K6; `tsc`
refuses it until both lists match). Add a label under the key `organisation.kinds.<kind>` in
`packages/i18n/locales/en.json` and run `pnpm i18n:test-language`. There is no migration: kinds
are checked in code, and the procedures accept the new kind at once. Run `pnpm verify`.

## Add a role variable

A role variable is a name such as `user.groups` that a role condition may use and that the policy
replaces by the member's own ids before the condition is checked (`docs/ARCHITECTURE.md` section 7,
"Scopes and link rules (track T12C)"). Part 20 adds its variables this way.

1. Add one entry to `ROLE_VARIABLES` in `packages/permissions/src/vars.ts`: `name` (`user.<name>`),
   `kind` (`list` stands as an entry of the right side of `in` and nowhere else; `value` stands as
   any value operand) and `attribute`, the member of `UserAttributes`. The configuration check
   (`packages/api-contract/src/schemas/config.ts`), `buildAccessPolicy`, `buildServicePolicy` and the
   attribute flag read this list; none of them names a variable again.
2. Add the attribute to `UserAttributes` (`packages/permissions/src/org.ts`) and fill it in
   `getUserAttributes` (`packages/permissions/src/server/org.ts`); add it to `PolicyUser`
   (`packages/permissions/src/contract.ts`) as an optional member, to `attributesHash`
   (`packages/server/src/context.ts`) so that a change of it changes `permissionsVersion`, and to the
   cap `ORG_ATTRIBUTES_CAP` if it is a list. Keep it a plain list of ids or one id or null; a role
   condition never gets anything else.
3. A variable may stand where `expandRoleVars` allows it and nowhere else: a list variable only inside
   the right side of `in` (in `hasAny` and `hasAll` it is refused, `expandList` of `vars.ts`;
   permissions.md §1.5), a value variable as a value operand, never on the left
   and never as a field name. It is replaced on the server only, from the tenant's own tables; nothing a
   request carries may become its value. A null or empty value decides its node (records.md §4.5);
   `expandRoleVarsChecked` keeps such a node for the type check.
4. Add the tests: a row for each rule in `packages/permissions/test/vars.test.ts` (a place where it may
   stand, a place where it may not, 0, 1, 200, 201 and 10,001 ids), a row in
   `packages/permissions/test/policy-vars.test.ts`, and a role set that uses it in the scope matrix
   (`packages/permissions/test/matrix/scopes-oracle.ts`, run by `scopes.test.ts` and
   `scopes-table.test.ts`, read by `pnpm kpi:k2 --gate`), with its two-tenant case in `packages/server/test/isolation/access-scopes.test.ts`.
5. The list of six names is pinned by `docs/contracts/permissions.md` §1.5 and §2.1 (`PolicyUser`): a new
   name changes that clause, and a new variable that is null for members needs the rule of permissions.md §2.14. Change it with its record line in `docs/DECISIONS.md` (the form of
   `docs/design/part-00.md`; `pnpm contract:record` writes it) and have it independently reviewed, as
   section 12 of `docs/REQUIREMENTS.md` asks for a change of permissions. Run `pnpm verify`.
6. For the screens: add the variable to `OFFERED` in `packages/builder/src/condition/model.ts` (its catalog key,
   `fits`: the one field type it may stand beside, and `mayBeEmpty`) and add its label `builder:condition.var.<key>` to
   `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`. Without the entry the condition editor does not
   offer it. A variable that a portal user never has also goes into `MEMBER_VARIABLES` of
   `packages/builder/src/roles-editor/RolesEditor.tsx`.

## Add a limit key

A fair-use number of a tenant (part 4's four are `config.objects`, `config.rolesPerItem`,
`config.pageNodes`, `config.navDepth`):

1. Add the member, its default and its key in `packages/config/src/limits.ts` (`ConfigLimits`,
   `DEFAULT_CONFIG_LIMITS`, `CONFIG_LIMIT_KEYS`), or in a file beside it for another package.
   The key starts with the subject of the work group.
2. Read it only through `ctx.limits` (`configLimitsOf(ctx.limits)`) where the tenant writes,
   never when a stored document is read, so nothing already stored is refused. Refuse with
   `VALIDATION` `too_large` and name the key in the message.
3. Add it to the list of `apps/admin/src/views/tenants/plan.tsx`, so the plan tab shows it with
   its default; staff raise it per tenant with the override (`overrides.setLimit`).
4. Test the default, a raised override and the refusal (`packages/config/test/limits.test.ts`).

## Add a builder grant

A grant is a permission of the builder held through a role.

1. Add the key to `GRANT_KEYS` in `packages/permissions/src/contract.ts` (an edit grant also to
   `CONFIG_EDIT_GRANT_KEYS`, so that `customize` implies it in `grantsOf`). The grant lists
   of the merge (`packages/config/src/merge.ts`) and the builder (re-exported by
   `@erp/config`) follow.
2. Give each object kind it opens to it in the kind table of `builder.draftApply`
   (`grantOfKind`, `packages/server/src/procedures/builder.ts`), and name it in the `grant` of
   the procedures it opens (`packages/api-contract/src/contract/builder.ts`).
3. Give the builder section its grant (`packages/builder/src/sections.ts`) and the roles editor
   its label and hint (`builder:roles.grant.<key with dots as underscores>` in every catalog
   file).
4. Change `docs/contracts/permissions.md` §1.2 and every frozen test that compares a whole
   grants object, with their record lines in `docs/DECISIONS.md` (the form of
   `docs/design/part-00.md`; `pnpm contract:record` writes them where it exists).
5. Extend `packages/server/test/permissions/builder-grants.test.ts` (every procedure and every
   operation kind against each grant). A grant is a permission change: it ships only after an
   independent review by an agent that did not see the work (CLAUDE.md).

## Change the theme's members

The theme is one object of kind `theme` (configuration.md §2.9).

1. Change the body in the format: `ThemeBody` in `packages/config/src/contract.ts`,
   `themeBodySchema` in `packages/config/src/format/schema.ts` and in
   `packages/api-contract/src/schemas/config.ts`; add or extend a fixture under
   `packages/config/fixtures/v2/` (`tenant-theme-modal.json`) and record the frozen clause.
   A member is optional, so stored themes keep opening.
2. Give the member its unit in the unit table of the merge (`MEMBERS.theme` in
   `packages/config/src/merge.ts`: `whole`, or `colors` for a map merged per key) and run
   `pnpm test packages/config/test/merge-laws.test.ts`.
3. Read it in `brandingOf` (`packages/server/src/branding.ts`), falling back to the stored
   branding, and wherever it is shown (the manifest route, `install-meta.ts`).
4. Edit it in the theme editor (`packages/builder/src/theme-editor/`), with catalog text.

## Add a migration

Add the next numbered, additive `.sql` file under `packages/db/migrations/platform` or
`packages/db/migrations/tenant`, numbered in the block of your part (`NN00` to `NN99`,
`autobuild/CHAIN.md`, rule 1). A tenant table starts its primary key with `tenant_id` and is
protected with `tenant_fn.protect`; add its row factory to `packages/db/test/tenant-rows.ts`.
Run `pnpm db:migrate`. Never edit a migration that was applied.
A new tenant table also needs its restore kind: see "Add a tenant table".

The standby copies rows, not structure (`docs/RUNBOOK.md`, "Set up the standby"). A new column on a table with rows whose default is made on the spot (`now()`, `gen_random_uuid()`, `nextval()`, an identity) gets other values on each side and nothing copies them; `pnpm check:migrations` refuses it (`pnpm standby:init --rebuild` makes a pair equal again). Add the column without a default, then set the default. How the existing rows are filled depends on the table:

- A platform table: an `update` in the same migration, between the two. The standby gets the values by the copy.

  ```sql
  alter table platform.things add column seen_at timestamptz;
  update platform.things set seen_at = now();
  alter table platform.things alter column seen_at set default now();
  ```

- A tenant table: an online step ("Add an online step"), which fills them with `forEachTenant` on the primary; the standby gets them by the copy. The migration holds no `update`: it would change no row and raise no error, because `tenant_fn.protect` forces row security on `erp_migrator` too, and a migration has no tenant.

  ```sql
  alter table tenant.things add column seen_at timestamptz;
  alter table tenant.things alter column seen_at set default now();
  ```

## Add an online step

Work done tenant by tenant (filling a new column, say) goes in `packages/db/online/NNNN_name.ts`
(the shape to copy is the fixture `packages/db/test/fixtures/online/0001_example.ts`). It must be
resumable; use `forEachTenant(fn)` for each tenant's context. A number is never used twice; each
part of the build uses its own block `<NN>00` to `<NN>99` (`autobuild/CHAIN.md`, rule 1). `0001`
was the example and may be recorded in older databases; `pnpm db:online` leaves such a row alone.
Run `pnpm db:online`; progress is kept in `meta.online_steps`. Release the migration first.

A column of a restored tenant table (`restore` in `packages/db/src/tenant-tables.ts`) that is new and must be filled is filled by an online step, never by the migration or by the first use of the row alone. A tenant restore to a time before a migration gives the restored rows only the column's default; it is refused for an online step finished since (`online_step_since:<id>`), and for nothing else. When the default is right for every old row, no step is needed: say so in the migration's comment.
CI never runs online steps: after the release that adds one, run `pnpm db:online` against the
hosted database (`docs/RUNBOOK.md`, "Release a new build...").

## Set `effect` on a new procedure

Every procedure of `packages/api-contract` names an `effect` in its `meta`, beside `feature` and
`scope`: `read` (answers without changing anything: lists, gets, search, export), `change`
(writes tenant or platform data) or `spend` (costs money or quota, such as `ai.ask`). In the
read-only stage of a workspace that has not paid (`restricted`, `docs/ARCHITECTURE.md` §12)
`stageRefusal` in `packages/server/src/middleware/rpc.ts` lets only `read` through and answers
`402 TENANT_READ_ONLY` to everything else; a procedure without `effect` counts as `change` and is
refused there, and `packages/server/test/billing-stage/matrix.test.ts` fails on it. Mark a
procedure `lockExempt` only when a shut workspace must still reach it (today `me` and `billing`).
Add the new procedure's valid call to `packages/server/test/isolation-inputs/` as usual; the
matrix then calls it in each of the four stages.

## Add an auth function and key

The client role holds nothing in schema `auth` (F-01); the sign-in library reaches it only through
keyed functions (design part 1, sections 2.1 and 10). When the library needs a lookup or write it
cannot do yet (a test fails with `AUTH_KEY_REQUIRED` or `AUTH_WRITE_NOT_ALLOWED`):

1. Add a migration in your part's block with `platform_api.auth_<table>_<verb>`: `security
   definer`, `set search_path = pg_catalog, auth, pg_temp`, owner `erp_migrator`, `revoke all ...
   from public`, `grant execute` to `erp_client` and `erp_admin`. Follow the key rule of
   migration `0100`: one key value (or an array of at most 200, else `AUTH_TOO_MANY_KEYS`), null
   or empty matches nothing, lists ordered by `(created_at, id)` and paged at most 200, writes
   limited to a writable column list (`AUTH_COLUMN_NOT_WRITABLE`), no dynamic SQL.
2. Name the function and its key column in `AUTH_KEYS` of `packages/server/src/auth/keys.ts`;
   `census.test.ts` requires `AUTH_KEYS` to list exactly the functions the migrations create.
3. Add the function to `docs/contracts/tenancy.md` §1.3 and its `EXECUTE` line to
   `packages/db/test/contract/client-role.allow.json`. Both are frozen: run `pnpm contract:record`,
   write the record lines at the end of `docs/DECISIONS.md` and have the change independently
   reviewed ("How to change a frozen contract"). Never grant a table of `auth` to `erp_client`.
4. Add its valid call to `packages/server/test/isolation-inputs/platform-api.ts` and its verdict
   to `SURFACE` in `packages/server/test/isolation/client-functions.test.ts` (with a row in
   `docs/THREAT_MODEL.md` when it opens a new path).
5. Run the server suites with `AUTH_CENSUS_FILE=$PWD/.tmp/census.jsonl` and merge the new lines
   into `packages/server/test/auth/census.json`.

## Build a workspace host

Workspaces live under `TENANT_DOMAIN`, not `APP_DOMAIN`. Build a workspace's host as
`` `${subdomain}.${tenantDomain()}` `` with `tenantDomain()` of `@erp/server`
(`packages/server/src/domain.ts`; it falls back to `appDomain()` when `TENANT_DOMAIN` is unset),
never from `APP_DOMAIN` and never by hand. `tenantDomain()` gives the name in lower case without a
port (a URL adds scheme and port); `app.` and `admin.` stay on `appDomain()`. Locally
`TENANT_DOMAIN` is `ws.localhost:<port>`; in browser tests use `tenantHost(name)` of
`e2e/helpers.ts`. Emails to a tenant's admins go to `tenantAdmins(tenantId)`.

## Flag a field indexed

Set `indexed: true` on the field in the record type. It has an effect for the types number, date,
date-time, choice, relation and user; on any other type nothing happens. The record store then keeps
the field's index entries on every write, and the job `record-index-fill` (or `pnpm db:online`
at a release) fills the existing records; a list uses the index for that field only once its
state row in `tenant.record_index_fields` is `ready`, and falls back to the scan until then. The
flag never changes a result, only how fast a list is answered. A new plan or a new field type is
tested in `packages/records/test/index-plan.test.ts`: it must return the same pages as the same
`list` with `RECORD_INDEX=off`. See `docs/RUNBOOK.md`, "Switch the record index off, and fill it".

A new field type also goes into the lists the imports use: `FIELD_TYPE_KEYS`, `FIELD_TYPES`
(`packages/records/src/contract.ts`) and `normalizeValue` (`packages/records/src/model/values.ts`), and, if an
import plan may name it, `TargetField` (`packages/intake/src/types.ts`), `fieldType` and `FILLS` (`src/plan.ts`
there) and `KINDS` (`src/headers.ts` there); `legalEntity` is not in those of `packages/intake`, so no plan can name it.

## Make a role scope use the record index

A role scope such as `assignee in user.orgUnits` or `user.orgUnitsBelow` (track T12C) is answered
from the record index when the `orgUnit` field it names is flagged `indexed: true` (see "Flag a
field indexed") and its state row in `tenant.record_index_fields` is `ready`. Only two scopes are
served: a read rule whose `when` is (or has, as a direct argument of a root `and`) an `in` or `eq`
of that field against unit ids, or an `or` of such `in` parts on one field; the rule has `allow:
true` and no `via`. Any other rule (`not`, `ne`, a nested `or`, another field type, a `via` branch)
is read without the index, with the same result. The index only supplies candidates: every row still
passes the whole read condition. To check it, run `pnpm kpi:k3 --scoped --gate` (it needs the K3
volume data and a ready index) and read `docs/acceptance/k3-scoped.json`; the tests are in
`packages/records/test/scope-index`.

## Add a check

Add `tools/checks/<name>.mjs` that takes an optional root folder as its first argument and ends
with `finish(name, errors, summary)` from `tools/checks/lib.mjs`. Add an entry to
`tools/checks/index.json`: its name, optionally followed by the arguments it runs with
(`"pending --none"`, `"findings --report"`); `pnpm check` and the self-test pass the same
arguments. Add at least one fixture folder under `tools/checks/fixtures/<name>/<case>/` (the
case folder is the root the check scans; an `expect.txt` there holds text the failure must
contain) so `pnpm check:selftest` proves it fails when it should. Run `pnpm check`.
The self-test starts the check once per fixture and passes `--no-build`, `--no-database` and
`--dist=client-dist`: a check that builds or needs a database leaves that out for a fixture. Keep
the start of a check cheap (`pnpm check:selftest` has 60 s for all).

A promise that is neither awaited nor returned is refused by `pnpm lint`, in product code and tests
(`noFloatingPromises` in `biome.json`, held by `tools/checks/test/floating-promises.test.ts`). In a
test await `fc.assert(...)`, `expect(...).rejects` and a helper that returns them. In product code
await it; where not waiting is meant, write `void` and say beside it why no error is lost (the
promise never rejects, or its handler stands there).
It does not see the browser suite's own promises: `expect(page.locator('a')).toBeVisible()` or `page.goto('/')`
without `await` in `e2e/` passes the lint and proves nothing. Await each; reviewers look for it.

## Add a workflow step type

Write the member in the `Step` union in `packages/workflow/src/types.ts` by hand. Add
`packages/workflow/src/steps/<type>.ts`: its zod schema typed against that member, and
`defineStepType` with its branches, refs, formulas (each with purpose and expected type),
templates, declaration and feature key. Add one line in `src/steps/index.ts` (the fixed list; the
registry is sealed after it). Branch members come only from the outcome names of `nextStep`
(`next`, `then`, `else`, `approved`, `rejected`); a new member means changing `src/next.ts`,
`src/tree.ts` and `src/simulate.ts`. Add a sample in `test/schema.test.ts` and in the generator
`test/gen.ts`, and a valid and a refused file in `packages/workflow/test/corpus/`. Write its part
of `docs/WORKFLOWS.md`. Add its feature key as in "Add a feature key".
In `src/steps/index.ts` the type goes, after its import, into both lists there (the definitions
and `stepSchemas`) at the same position; loading the module throws when the two differ.

The form in the editor (track TUI04) is one file `packages/builder/src/workflow-editor/steps/<Type>.tsx` with a
`default` export, and one line in `packages/builder/src/workflow-editor/steps/index.ts`. It gets `step` (a copy),
`onChange(next)` and `body` (`StepFormProps`, `steps/types.ts`); the drawer (`StepDrawer.tsx`) draws the name,
checks the copy and saves. A form saves nothing itself, writes only what the person chose and keeps members it
does not know; problems of the check come from `useIssues('steps.<id>.<member>')`; a formula is `StepFormula`
inside `FormBodyProvider`. An example, cut from `steps/Wait.tsx` (`// …` marks what is left out):

```tsx
export default function Wait({ step, onChange, body }: StepFormProps<WaitStep>) {
  const { t, i18n } = useTranslation('workflowEditor');
  const id = useId();
  const hoursIssues = useIssues(`steps.${step.id}.hours`);
  // …
  return (
    <FormBodyProvider value={body}>
      // …
          <Label htmlFor={`${id}-amount`}>{t('steps.wait.amount')}</Label>
          <Input
            id={`${id}-amount`}
            inputMode="numeric"
            value={amount}
            aria-invalid={errors.length > 0 || undefined}
            aria-describedby={errors.length > 0 ? `${id}-problem` : undefined}
            onChange={(e) => {
              setAmount(e.target.value);
              onChange(withHours(step, e.target.value, unit));
            }}
          />
          // …
          <ErrorList id={`${id}-problem`} errors={errors} />
        // …
        <StepFormula
          label={t('steps.wait.date')}
          hint={t('steps.wait.dateHint')}
          value={step.until?.formula ?? ''}
          path={`steps.${step.id}.until`}
          stepId={step.id}
          required
          onChange={(formula) => onChange({ ...step, until: { ...step.until, formula } })}
        />
      // …
    </FormBodyProvider>
  );
}
```

Beside the form: the line of its card in `words` of `workflow-editor/step-words.ts`; its icon in `ICONS` of
`workflow-editor/StepCard.tsx`; its texts in the catalog namespace `workflowEditor` (`steps.<type>.name` and the
form's own, then `pnpm i18n:test-language`); where a fresh step needs a preset text or an answer first,
`workflow-editor/AddStep.tsx`; where the run history should show a part of its output, `reducedOutput` in
`packages/server/src/procedures/workflows.ts`. Its test is a table of stored steps, each shown and saved untouched
with nothing changed (as "saving an untouched %s step changes nothing" in
`packages/builder/test/workflow-editor/steps-records.test.tsx`), and what each control writes.

The runner in the engine is `defineStepRunner(type, run)` in
`packages/server/src/workflows/steps/<type>.ts`, listed in `steps/index.ts` there. A runner file calls `defineStepRunner` once and
gets a `StepContext`; it writes records through `ctx.principal.store` with `commandId: ctx.stepRun.commandId`
(a repeated job then replays the same write), calls the outside only through `callConnector` or
`egress()`, puts work that must share the step's commit (a notification, rows of its own) in `inCommit`
of its `StepOutcome`, and fails only with a code of `RUN_ERROR_CODES` (`src/workflows/codes.ts`), whose
text is in the catalog namespace `workflows`. A step type that changes anything is also added to
`WRITING_STEP_TYPES` in `steps/index.ts`, so its run waits as `paused` while the tenant cannot write.
Add one import line to `steps/index.ts`. End with `pnpm test packages/workflow` and `pnpm verify`.
The editor's logic (`@erp/workflow/editor`, track T08D) needs the new type too: give it its fresh
step in `workflowStarterStep` (`packages/workflow/src/editor/starters.ts`); the starter test loops
over `stepTypes()` and fails for a type without one. Its sample in the generator `test/gen.ts` is
what the random edits of `test/editor/tree-random.test.ts` insert, so the edit model is covered for
it as well. The lanes of a branching type follow from its outcomes in `src/next.ts` (`outcomesOf`):
a new outcome name changes `StepOutcome`, and with it `WorkflowTreeLaneMember` of
`src/editor/tree.ts`, besides the files named above.

### Example: the AI step

The `ai` step (track T13F) shows each part of a step type: the `Step` member `ai` in `packages/workflow/src/types.ts`; `packages/workflow/src/steps/ai.ts` with `defineStepType` (branches from `nextOf`, one template, `declares` `<saveAs>.answer`, feature `workflows.ai`); its import line and entry in `src/steps/index.ts`; the starter in `src/editor/starters.ts` (it takes `instruction` and `saveAs`); the corpus files `packages/workflow/test/corpus/step-ai.*.json`; the runner `defineStepRunner('ai', …)` in `packages/server/src/workflows/steps/ai.ts`, listed in `steps/index.ts` there; the new run codes (`ai_declined`, `ai_invalid_output`, `ai_unavailable_route`, `ai_daily_limit`, `ai_request_refused`) in `packages/server/src/workflows/codes.ts` with their catalog texts; `'ai'` in `WRITING_STEP_TYPES` because a model call spends; and the feature key `workflows.ai` (off, in no plan). The model call itself is `askAiStep` in `packages/server/src/workflows/ai-step.ts`, which the runner and the evaluation share.

## Call a workflow from outside

An outside system starts a workflow whose trigger is `webhook` with a signed call:
`POST https://<tenant host>/api/hooks/<hookId>`. The endpoint is made with `workflowHooks.create`
(in Settings, Workflows, "Addresses" of a workflow that starts by an incoming call); its secret is shown once (`workflowHooks.rotate` makes a new one). The
tenant needs the keys `workflows.core` and `workflows.incoming`.

Sign the raw body: the header `x-erp-signature` is `t=<unix seconds>,v1=<hex HMAC-SHA256 of
"<seconds>.<raw body>">`, keyed with the secret. The time must be within 300 seconds of the
server's. The body is JSON, an object, at most 64 kB; the workflow's declared inputs are its top-level
members. A signature is accepted once.

```js
import { createHmac } from 'node:crypto';

const body = JSON.stringify({ invoiceId: 'INV-1042', amount: 1200 });
const t = Math.floor(Date.now() / 1000);
const v1 = createHmac('sha256', process.env.HOOK_SECRET).update(`${t}.${body}`).digest('hex');
const res = await fetch(`https://acme.example.com/api/hooks/${process.env.HOOK_ID}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-erp-signature': `t=${t},v1=${v1}` },
  body,
});
console.log(res.status, await res.json().catch(() => null));
```

The answers: `202 { runId }` when a run started; `404` for every refusal (unknown hook, workflow not
published or enabled, keys off, bad, old or repeated signature, a body that is not a JSON object), all
alike so a prober learns nothing; `413` for a body over 64 kB; `429` past 120 calls a minute to the
endpoint.

## Close a security finding

An open finding (`"step": "open"` in `docs/security/findings.json`) is closed by the step that
fixes it, with this edit and nothing else:

1. In `docs/security/findings.json` set `step` to the id of the closing step (`T01S03`), remove
   `reason`, and set `closedBy` to a test file that contains the finding's id (`F-01`).
2. In `docs/security/findings.lock.json` set the same `step` for the finding.
3. Run `node tools/checks/findings.mjs --report --write`: it rewrites the line `- Security:` and
   the state cell of the finding in `docs/BUILD_REPORT.md`. Do not edit those by hand; two tracks
   that both ran it merge without a conflict (`autobuild/CHAIN.md`, rule 8).
4. Run `node tools/checks/findings.mjs --closed <step id>`, `--schema` and `--report`; all must
   pass. Then change by hand the sentences of the report that still say the finding is open.

## How to change a frozen contract

Frozen files are every file under `packages/*/test/contract/` and every `docs/contracts/*.md`.
`pnpm check` (so `pnpm verify`) fails when one changes, goes or appears without a record line.

1. Change the file, then run `pnpm contract:record`. It rebuilds `tools/contract-frozen.json` and
   prints one line per changed file. Fill in `clause`, `reason` and `review` in each line (the
   review is the report of the step's independent review, `autobuild/reports/<step id>.review.md`),
   append the lines at the end of `docs/DECISIONS.md`, and run `pnpm verify`. The report must
   contain the full path of each changed frozen file: the brief of any step that changes a frozen
   file tells its reviewer to list each one by full path in the review report.
2. The review report is written after the step's gate, so `pnpm verify` cannot ask for it:
   `node tools/checks/frozen.mjs --reviewed` does, at the track's acceptance and on every pull
   request into `main`. When the track closes, its reports move to
   `autobuild/archive/<track id>/reports/`; the check finds them in either place.
3. After merging `main`: run `pnpm contract:record` again (it rebuilds the manifest even from a
   conflicted one). Where your track and `main` both changed one file, it prints a merge line for
   the merged file; that line needs no clause and no review, because both sides have theirs. It
   is printed only for a real git merge whose two parents hold the file at two different
   recorded hashes, a hash can be a merge parent once, and `--reviewed` looks the merge up in
   git. Anything else is a change and needs its own record and review.
4. A track that was cut before the guard reached `main` runs `pnpm contract:record` after it
   merged `main` and writes the record lines for its own changes, each with its review report as
   in 1.

## Skip or exclude a browser test

`pnpm verify` starts no browser, so the check `e2e-gate` (`tools/checks/e2e-gate.mjs`, part of
`pnpm check`) reads the files instead. It refuses a skipped (`skip`), `fixme`, `fail` or `only`
test under `e2e/`, the word `retries` there, an axe scan that leaves something out (`.exclude(`,
`.include(`, `.disableRules(`, `.withRules(`, `.withTags(`, `.options(`), a Playwright
configuration whose `retries` is not `0` or that sets `grep` or `grepInvert`, a `testIgnore` other
than `['pwa/**', 'perf/**', 'second-factor/**', 'portal/**']`, and a script that runs `playwright test` with `--retries`, `--grep`,
`--grep-invert`, `-g`, `--last-failed` or `--shard`.

1. The default is to repair the test, never to skip it. `only`, `retries`, the configurations and
   the scripts can never be excepted.
2. A real exception (a test that cannot run in one environment, an axe rule that is wrong for one
   widget) is an entry in `tools/e2e-gate-allow.json`:
   `{ "file": "e2e/x.spec.ts", "test": "<title of the test or group>", "form": "skip", "reason": "<one sentence>", "review": "autobuild/reports/<step id>.review.md" }`.
   The form is `skip`, `fixme`, `fail` or `axe`. The review is the report of an independent
   review that names the spec file by its full path.
3. The check counts: a file needs at least as many entries of a form as it has occurrences. It
   also refuses an entry with an empty or `TODO` field, a file that does not exist, a `test` text
   that is not in the file, and a form the file does not hold (a stale entry).
4. The report is written after the step's gate, so `pnpm verify` cannot ask for it:
   `node tools/checks/e2e-gate.mjs --reviewed` does, at the track's acceptance (suite
   `e2e-gate:reviewed`) and on every pull request into `main` (job `static` of the workflow). When the track closes, its reports move to
   `autobuild/archive/<track id>/reports/`; the check finds them in either place.

## Add a connector

A connector is one file in `packages/server/src/connectors/types/` that calls `defineConnector`
(see `slack.ts` for a small one). Do these steps.

1. Write the file: a `key`, a `feature`, `settings` and `secrets` (names and label keys), the
   operations with `build` (returns method, URL and body; secrets only as `{{secret:<name>}}`),
   `output`, and `test`. The host is fixed by the connector or by a setting that `policyFor` turns
   into the exact host list; no host comes from a record or an input. A connector that signs in with OAuth 2 also
   follows "Add a connector with OAuth" below.
2. Add one line for it to `packages/server/src/connectors/types/index.ts`.
3. Add its feature key in `packages/config/src/feature-keys.ts` and `features.ts` (it starts off; see "Add a feature key").
4. Add its texts to `packages/i18n/locales/en.json` in namespace `connectors` (every label key the file
   names), then run `pnpm i18n:test-language`.
5. Test it against `startTestServer` and `createTestEgress` of `@erp/egress/testing`, as
   `packages/server/test/connectors/` does: one case for each operation, a refusal case, and a
   check that no secret appears in the answer. Then run `pnpm verify`.

An operation gives rows to data sources and scheduled imports only when it has `rows` (`ConnectorOperation.rows`, asked with the input) and only reads; give none to an operation that sends, changes or deletes anything outside.

## Add a connector with OAuth

A connector signs in with OAuth 2 when its `defineConnector` call has an `oauth` member
(`ConnectorOAuth` in `packages/server/src/connectors/registry.ts`). Do the steps of "Add a connector",
then these.

1. Add `oauth` with these fields:
   - `flow`: `'code'` (authorization code with PKCE S256, a person signs in) or `'client_credentials'`
     (no person, no browser).
   - `authorizeUrl`: where the browser goes; only for `code`.
   - `tokenUrl`: the vendor's token endpoint.
   - `scopes`: a list of scope tokens, sent joined by one space.
   - `clientIdEnv`, `clientSecretEnv`: the names of the environment variables of the platform's app at
     the vendor, `OAUTH_<VENDOR>_CLIENT_ID` and `OAUTH_<VENDOR>_CLIENT_SECRET`.
   - `extraParams`: more parameters of the authorize URL (never one the flow sets itself).
   - `revokeUrl`: the RFC 7009 revocation endpoint, when the vendor has one; it is called when the
     connection is removed.
   - `clientAuth`: how the client proves itself at the token and revoke URLs, `'basic'` (default) or
     `'body'`.
2. The fixed-host rule: an OAuth connector needs `hosts.fixed` (not `fromSetting`), and
   `authorizeUrl`, `tokenUrl` and `revokeUrl` must be `https` on one of those hosts, with no port,
   user info or fragment (`defineConnector` throws otherwise); the gate sends every call, so no
   host comes from a record or input.
3. The names `oauthAccessToken`, `oauthRefreshToken`, `oauthClientBasic` and `oauthClientSecret`
   (`OAUTH_SECRET_NAMES`) are reserved: the platform writes them into the connection's secret box;
   the connector declares none of them. An operation sends the token as
   `Bearer {{secret:oauthAccessToken}}` (an `Authorization` header); the platform refreshes the token
   before the call when it runs out within 60 seconds.
4. Environment: set `OAUTH_<VENDOR>_CLIENT_ID` and `OAUTH_<VENDOR>_CLIENT_SECRET` in the host's
   environment. Their names are in `.env.example`; the values never go into the repository.
5. Register one redirect URL at the vendor: `https://<platformAppHost()>/api/connections/oauth/callback`
   (in production `app.<APP_DOMAIN>`). It is the same for every tenant and every connector.
6. A connector with `oauth` is usable only when `connectors.oauth` and its own feature are on
   (`oauthUsable`); both start off. Its sign-in and token refresh also need `connectors.core`
   (`oauthFlowUsable`). Client-credentials connectors use the platform's app. A connector
   whose vendor account is chosen by a tenant setting needs its own review.
   (track TIMPVH) A host or a client that belongs to the customer: see "Add a connector whose host belongs to the
   customer" below, which replaces the fixed-host rule of point 2 and the platform's app of this point there.
7. Test it with the fake vendor of `packages/server/test/connectors/oauth-fake.ts`:
   `defineFakeOAuthConnector` gives a connector on a fake authorize, token, revoke and API server
   behind the gate's test egress. See `oauth.test.ts` in the same folder for the flow, refresh and revoke.

## Add a connector whose host belongs to the customer

(track TIMPVH) For a vendor that gives every customer a host of its own, a client (id and secret) of its own, or
gives us an app key that every tenant's call carries. Do the steps of "Add a connector" and, for OAuth, of "Add a
connector with OAuth", with what follows instead of the fixed hosts. No connector of `main` uses these members yet.

**Hosts** (`hosts.account`, type `AccountHosts` in `packages/server/src/connectors/account.ts`). `setting` names a
required setting. Then exactly one of:

- `choices`: when the vendor has a closed list of hosts (one per region). The setting is of type `choice`, its
  `options` are the keys, each entry is `{ api, oauth? }`, full host names.
- `label`: when every customer has a name before a fixed ending. The setting is of type `text`. `pattern` judges
  the first part of the name, `suffix` is the ending with its first dot, `oauth` is the one sign-in host of all
  accounts when the vendor has one, and `seconds` lists the second parts a name may have (`name.sandbox`); declare
  every one the vendor documents, for no other dot passes. The finished host is checked whatever the pattern lets
  through: capitals, punycode and the name of the sign-in host are refused, nothing is repaired, `--` passes.

`defineConnector` refuses: hosts in two forms, in none or in an unknown one; both or neither of `choices` and
`label`; a setting that is missing, declared twice, not required or of the other type; no choice; options that
differ from the keys; two choices with one `api` host; a choice whose sign-in host is another choice's `api` host;
a host that is no full name (a wildcard, a single word, capitals, a port, an address); a `suffix` that is not a dot
and a full name of two parts or more; `seconds` that are empty or no single host parts; a pattern that is missing,
no regular expression or too wide (it passes a dot, a slash, an `@`, a capital, 64 characters and the like).

**Sign-in.** Every OAuth URL is written `https://{oauth}/path`; `{api}` only where the form names no `oauth` host
at all. A written host is refused, also one of the list, and so is a placeholder in the path. The platform's client
is refused with `label` without a fixed `oauth` host (its secret would go to a host a tenant typed) and with
`client_credentials` on account hosts (the setting would choose another customer's account).

**The customer's own client** (`oauth.client: 'connection'`): `flow` is `client_credentials`, no `clientIdEnv` or
`clientSecretEnv`, and the connector declares the secrets `clientId` and `clientSecret`. They reach the token and
revoke requests only; `build`, `deriveSecrets`, `cleanSecrets` and an API call never get them. The client id is
cleaned from every answer (design part 40, sources, 6.2), so a short numeric id also blanks numbers that contain
it: the track that writes the first connector with `client: 'connection'` decides whether the id needs hiding.

**Values of the platform** (`platformSecrets`, name to an `OAUTH_*` variable; used as `{{secret:<name>}}`):

- `defineConnector` allows them only with fixed hosts that are all full names (no wildcard) or account hosts by
  `choices`; never with `label` or `fromSetting`. It also refuses an empty map, a name the placeholder cannot hold,
  a name of `OAUTH_SECRET_NAMES` or of a declared secret, a variable that is not `OAUTH_*` or is the platform
  client's, and any secret a person types beside them other than the connection's own client. A vendor that needs
  both a typed token and a value of ours, or lets its customer choose the text of an access token, cannot have them.
- A value (white space around it dropped) has 8 to 200 printable ASCII characters; no space, `\`, `#`, `?`, `%`
  or `&`; no dot segment (`.` or `..` between slashes or at an end); no `u00` followed by a digit 2 to 7 and a hex
  digit; its first 4 characters do not stand a second time in it (case ignored) (`cleanable`). No value holds
  another of the connector's values, case ignored (`oneHoldsAnother`). Else, and when one is missing, a call is
  `oauth_not_configured`. Add each variable to `.env.example`.

**Token requests.** `oauth.tokenBody: 'json'` when the vendor wants JSON (default `'form'`; refused beside a
dialect with its own token request). `oauth.defaultLifetimeSeconds` (300 to 31,536,000): name it when a vendor may
leave the lifetime out of a token answer, with the shortest time a customer can set there. It is wrong for a vendor
whose tokens never end: with it no token is stored without an end.

**Operations.** `sources` lists who may call one (`test`, `workflow`, `schedule`, `datasource`, `import`,
`script`, `inbox`); give an `import_*` operation `sources: ['import']`. `build` encodes every input into the URL,
header or body it puts it in. With `platformSecrets` a setting or an input that holds `{{` or `{secret:` is refused
(nested, as a member's name, or cut in two), cursors included, so a vendor cursor that holds one ends a read as
`refused`. For that to be enough, `build` never joins two texts of settings or input, or one and a brace of its own,
with nothing between them, puts none straight before or after the placeholder of a platform value, and never
decodes, normalizes or cuts characters out of one. The full rule is the comment at `ConnectorDef.platformSecrets`.

A short example (made-up vendor; its feature key and texts are added as in "Add a connector"):

```ts
defineConnector({
  key: 'examplecrm',
  feature: 'connectors.examplecrm', // a new key of packages/config/src/features.ts
  nameKey: 'connectors:examplecrm.name',
  hosts: {
    account: {
      setting: 'account',
      label: {
        pattern: '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',
        suffix: '.my.examplecrm.example',
        seconds: ['sandbox'],
      },
    },
  },
  settings: [{ name: 'account', type: 'text', required: true, labelKey: 'connectors:examplecrm.account' }],
  secrets: [
    { name: 'clientId', labelKey: 'connectors:examplecrm.clientId' },
    { name: 'clientSecret', labelKey: 'connectors:examplecrm.clientSecret' },
  ],
  oauth: {
    client: 'connection',
    flow: 'client_credentials',
    tokenUrl: 'https://{oauth}/oauth/token',
    scopes: [],
    clientAuth: 'body',
    defaultLifetimeSeconds: 900,
  },
  operations: [
    {
      key: 'import_contacts',
      labelKey: 'connectors:examplecrm.importContacts',
      input: [{ name: 'cursor', type: 'text', labelKey: 'connectors:examplecrm.cursor' }],
      output: [{ name: 'next', type: 'text', labelKey: 'connectors:examplecrm.next' }],
      sources: ['import'],
      build: (conn, input) => ({
        method: 'GET',
        url: `https://${conn.host}/v1/contacts?cursor=${encodeURIComponent(String(input.cursor ?? ''))}`,
        headers: { authorization: 'Bearer {{secret:oauthAccessToken}}' },
      }),
      read: (res) => ({ next: res.headers['x-next'] ?? '' }),
    },
  ],
});
```

**What the gate then guarantees.** An API call goes to the `api` host alone, port 443: not to a sign-in host
that is another one, and no redirect leaves it. A token or revoke call goes to the sign-in host of the connection's
settings alone, with no redirect. A host of the platform or a blocked one is refused when the connection is saved. A secret is filled in
only where a `{{secret:<name>}}` of the gate's map stands, and the map of an API call holds no client value.

**Cases to copy** (ids of `packages/server/test/connectors/account-cases.ts`; made-up vendor in
`account-support.ts`): hosts H01, H02, H19, H21 (`account.test.ts`) and H14 (`test/isolation/account-hosts.test.ts`);
sign-in O02 to O06 and a client per connection K02, K03, K05, K08 (`account-oauth.test.ts`); platform values V01,
V02, V04, V05 (`account.test.ts`); token bodies B02 to B06 (`oauth-token-body.test.ts`); callers P01, P03
(`operation-sources.test.ts`).

## Say that your module uses a connection

A module that keeps the id of a connection registers itself, so that `connectionUses` can say
what would be cut off. The registry is `packages/server/src/connectors/uses.ts`; its kinds are
registered at the end of that file.

1. A tenant table with a column `connection_id`: add one line there with `tableUse` (your kind and
   your table), like this one:

   ```ts
   defineConnectionUse(tableUse('inbox', 'inbox_channels'));
   ```

2. Anything else: call `defineConnectionUse` with your own `count(ctx, connectionId)`. A
   configuration object goes through `configUse(kind, names)`, which reads the published version and
   the open draft; `names` gets the body and the connection's id and key (null when it has none).
   For what the loader cannot apply or read, `names` gets the stored patch (`{ set: { '/member': … } }`)
   or the whole stored entry instead of a body: judge a form that is no valid body by its text, as
   `workflowNames` does, or by its members wherever they stand, as `dataSourceNames` does for a
   connection named by its key, or such a use is left out without an error. `configUse`,
   `connectionUses`, `defineConnectionUse` and `tableUse` come from
   `packages/server/src/connectors/index.ts`. Where to register: at the end of `uses.ts`, when your
   `count` needs only `@erp/*` packages and SQL. The registry is complete only when every registration
   is loaded, and that file is loaded with `connectionUses` itself. A `count` that needs other code of
   the server registers in a module of its own, and every module that asks `connectionUses` must
   import that one: nothing fails when it is forgotten, the use is just missing from the answer.
3. A `count` counts only this workspace (`ctx.db`, with `tenant_id` in the query) and answers a
   whole number of 0 or more, else `connectionUses` throws: no name, id or text of what uses the connection. `connectionUses` judges no person: a
   procedure that answers it asks for `config.edit.workflows` first. The same kind twice stops the start.
   `removeConnectionUseForTests` is for tests only: it stays in `uses.ts`, beside the private map it
   changes and because `uses.test.ts` imports it there, and `index.ts` does not export it.

The catalog test in `packages/server/test/connectors/uses.test.ts` reads the tenant databases and
fails for a table with a `connection_id` that is neither registered nor an exception, until this is
done; the test itself needs no change. A table is an exception instead
(`CONNECTION_USE_EXCEPTIONS` in `uses.ts`) when its rows are no use of the connection, so nothing is
cut off when it goes: `integration_oauth` is the connection's own sign-in state and is deleted with
it; `connector_calls` is the record of its calls and stays until the cleanup job. The test does not see
a use held by key, inside JSON or in a table of schema `platform`: each of those needs its own
`count`, and nothing fails when it is missing.

## Call an outside system

Server code reaches another host only through `egress()` of `packages/server/src/adapters/egress.ts`
with a policy that names the exact hosts, and secrets travel as `{{secret:<name>}}` placeholders
that the gate fills in after its checks. Never use `fetch`, `node:https` or any HTTP client in
server code: check `egress-only` fails on them. A new vendor adapter at a fixed host that the
platform itself chooses is an entry with a reason in `tools/checks/egress-allow.json`. Test with the
fake (`FAKE_EGRESS_DIR`) or `setEgressForTests` under `APP_ENV=test`.

## Add a source to read from

A source reads one platform a customer connected, for an import (`docs/ARCHITECTURE.md`, "Reading from a connected
platform (track TIMPV1)"). `pipedrive` is the example: `connectors/types/pipedrive.ts` and
`intake/sources/pipedrive.ts` under `packages/server/src/`.

1. **The terms question first.** Read the vendor's API terms on whether a competing product may read a customer's
   data at that customer's request, and write the answer or the open question into `docs/HUMAN_TODO.md`
   (`docs/design/part-40-sources.md` section 7.1). Without a yes: build against the fake only, register no app, run
   no live check, keep the key off.
2. **The connector file** ("Add a connector"), feature `intake.<source>`, with read operations named `import_*`
   (`import_account`, `import_fields`, `import_page`, ...). Each has `output: []`; is a GET, or a POST whose path and
   query document are constants; checks every input with `ConnectorInputError` and takes no URL; sets
   `policy: { timeoutMs, maxResponseBytes: 4_194_304 }`; reads the answer with `readAnswer` and returns rows, the
   next place and, when little is left of a limit, `waitMs`. The `test` operation is a separate one.
3. **The source** `packages/server/src/intake/sources/<source>.ts`, registered with `defineIntakeSource`: key,
   feature, connectors, kind, operations, params, pace, `account`, `objects`, `fields`, `read` and, where the
   vendor has them, `pipelines`, `users`, `files`. It reaches the vendor through `ctx.call` only and imports nothing
   that reaches a database or the gate. Cells are made with `cells.ts`; what it leaves out it counts in a notice; a
   list read by offset asks its last row again and answers `cursor_expired` when the id differs.
4. **The fake and the tests**, in `packages/server/test/intake/sources`: `fakes/<source>.ts` (a `SourceFake` with
   made-up data, at least three pages of the largest object, every column written, lists read by offset in
   `offsetLists`) and `<source>.test.ts`, which calls `sourceCases(source, fake)` and adds the vendor's own cases:
   the kit does not compare the types, options and labels of fields. An object whose field list cannot grow sets
   `FakeObject.fixedFields` with a reason. The figures of KIMP20 to KIMP22 land in `.tmp/intake-sources/`.
   A query name that looks like an offset but carries the vendor's opaque cursor is declared in
   `SourceFake.cursorNames` with its reason, or the case `row-deleted` takes it for a place by number.
5. **The lines in the shared lists**, one each: `connectors/types/index.ts`; `intake/sources/index.ts`;
   `packages/config/src/feature-keys.ts`, `features.ts` and the key list of `packages/api-contract/test/contract.test.ts` (the test
   plans already leave out `intake.*`); `KEYS` in `packages/server/test/connectors/registry.test.ts`, also
   `KEYS_WITH_OAUTH` for a connector with `oauth`, and `SAMPLE_SETTINGS` for one without a fixed host; the labels in
   `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`; `KEYS` in
   `packages/server/test/intake/sources/registry.test.ts`.
6. **A live check** `packages/server/test/live/intake-<source>.live.test.ts` that prints counts only and is skipped
   without its token, the token's name in `.env.example`, and one row in "Commands". Then run `pnpm verify`.

## Commands

| Command | Does |
| --- | --- |
| `pnpm verify` | installs if needed, database check, typecheck, lint, `pnpm check`, fast tests; about three minutes, no browser |
| `pnpm check` | every check of `tools/checks/index.json` (with `frozen`, `e2e-gate` and `findings --report`) and the self-test of each |
| `pnpm test`, `pnpm test:contract <paths>`, `pnpm test:collect <paths>` | fast tests; frozen contract tests including pending ones; collection only |
| `pnpm test:contract:indexed <paths>` | the same with every sample field marked `indexed` |
| `pnpm test:split` | the database tests with platform, tenant and one tenant in three databases |
| `pnpm test:e2e` | Playwright suite of `e2e/` except pwa and perf, accessibility scans included |
| `pnpm test:a11y` | only the accessibility scans |
| `pnpm test:pwa`, `pnpm test:perf` | installable-app tests and navigation timing on a production build |
| `pnpm test:second-factor` | signing in, on a stack with every method deployed (`e2e/second-factor`); three files run side by side: each test makes its own person (`newMember`), names who signs in at Google or Microsoft with `atProvider`, and changes the rules of no workspace that another file uses |
| `pnpm test:portal`, `pnpm seed:portal`, `pnpm bundle:report --app portal` | the browser suite of the customer portal (`e2e/portal`); the demonstration portal, after `pnpm seed`; the size of the portal app (first load at most 250 kB, with the page runtime 330 kB) |
| `pnpm modules:catalogue` | writes the two `catalogue.json` files of the views and operations ("Name a module's view or operation") |
| `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:online`, `pnpm seed` | local roles and databases; migrations; online steps; templates, plans and a demo tenant |
| `pnpm db:create --id <id> --kind dedicated\|shared --region <region> --host neon\|postgres\|local`, `pnpm db:create --remove <id> --confirm <id>` | makes a tenant database, or removes a retired one (track TS6B; "Create a dedicated database") |
| `pnpm db:versions [--gate] [--json] [--target <t>]` | the migration status of every database: `ok`, `behind`, `changed`, `ahead`, `unreachable`; `--gate` exits 1 on `behind`, `changed` or `unreachable` |
| `pnpm fx:load --history \| --replace <YYYY-MM-DD> [--allow-empty] [--target <t>]` | loads reference exchange rates older than the hourly job takes, or repairs one stored day, as the migrator (`docs/RUNBOOK.md`, "Exchange rates: the hourly fetch and repairs") |
| `pnpm billing:revenue --from <YYYY-MM-DD> [--target <t>]` | stores what companies paid from that day on, read from Stripe's lists of invoices, refunds and disputes; may be run again; prints one JSON line and exits 1 when something could not be stored (`docs/RUNBOOK.md`, "Revenue from Stripe") |
| `pnpm dev:stack [--target <t>] [--no-seed] [--client preview]` | both apps with their APIs on `*.localhost` and the Stripe stand-in |
| `pnpm dev:stack --regions [--no-seed]` | the client API of two regions over the local target `regions` (track TS7B): router 3200, EU API 3100, North American API 3110, Stripe stand-in 12111; platform `http://app.localhost:3200`, workspaces `http://<name>.ws.localhost:3200`, API only; sign-in codes in `.tmp/inbox-regions`, connector calls in `.tmp/egress-regions`; not beside the normal stack (shared ports) |
| `pnpm dev:workspace [--target dev\|e2e]` | the staff workspace app on `http://work.localhost:5175` with its API on 3005, beside the stack (database migrated and seeded); it stands for `WORKSPACE_TENANT_HOST` (default acme), which needs the feature `staff`, else everything but `/api/health` is 404 |
| `pnpm regions:set --id <id> --open true\|false [--target <t>]`, `pnpm regions:set --list [--target <t>]` | opens or closes a region for new tenants, or lists the regions, as the migrator (`docs/RUNBOOK.md`, "Open the North American region"; `na` stays closed on a hosted system while `OPENING_WAITS_FOR` in `tools/regions/set.mjs` names anything) |
| `pnpm preview:client` | builds the client app for production and serves it |
| `pnpm kpi:k1` to `pnpm kpi:k7`, `pnpm kpi` | one KPI reading each; all of them; exits 0 when it measured, also when the reading is red (the last line of `kpi:k1` says so; `--gate` exits 1) |
| `pnpm kpi:k<n> --gate` | the same reading; exits 1 when it does not pass its target |
| `node tools/kpi/sites.mjs [--only <ids>] [--gate]` | the KPIs of the public pages (KWS1 to KWS3), one after the other or the named ones (comma-separated); writes `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--gate` exits 1 on a miss |
| `node tools/kpi/sites/quick.mjs` | an early reading of speed and weight of the example sites; records and judges nothing |
| `pnpm build:site-script` | builds the browser scripts of the public sites into `packages/site/dist/`, prints size, limit and hash; exits 1 over a limit |
| `pnpm kpi:k3 --scoped [--gate]` | the scoped-read benchmark: a list under the role scopes `orgUnits` and `orgUnitsBelow` at 13, 201, 2,000 and 10,000 unit ids over a ready indexed `orgUnit` field; writes `docs/acceptance/k3-scoped.json`; `--gate` exits 1 when a size needs more than 300 ms (list p95 plus policy build) |
| `node tools/kpi/k4-compare.mjs --base <commit> [--head <commit>] [--rounds <n>] [--gate]` | runs K4 on a base commit and on the head (default: the working tree) in alternating rounds (default 3) on this machine and writes `docs/acceptance/k4-vs-base.json`; `--gate` exits 1 when the verdict is `above level` |
| `node tools/kpi/ads-kernel.mjs [--histories <n>] [--seed <n>] [--plant <name>\|all] [--gate]` | KAD1: the spending guard of `@erp/ads` against the simulated platforms, 100,000 histories by default (seed 17; about 8 to 12 minutes on 4 processors), with `autobuild/kpi.json` and a row in `docs/KPI_LOG.md` (step from `KL_STEP`; neither under 100,000 histories); `--plant` plays at most 20,000 histories and writes no reading; a fault not found exits 1; `--gate` also exits 1 on a violation, a missed share, a `guardChanges` over 5 ms or a run over 30 minutes ("Read a failing KAD1 history") |
| `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` | deletes the closed test tenants past the cutoff from the local test databases; refuses any hosted URL or host; prints `deleted <n>, failed <n>, left <n>` |
| `pnpm kpi:k1:selftest` | plants four leaks and requires the isolation suite to fail on each; a leak of the request path runs only the files listed for it (`FAULT_CASES` in `tools/kpi/k1-selftest.mjs`); `pnpm kpi:k1:selftest --whole` runs every leak over the whole suite (about 20 minutes): run it before a release and when you add a file under `packages/server/test/isolation` |
| `pnpm accept:run [--extras]` | runs every suite and records `pass`, `fail`, `missed`, `not built` or `skipped` in `docs/acceptance/suites.json` |
| `pnpm accept:run --only <ids> --strict` | runs the named suites (comma-separated ids), merges their entries into `docs/acceptance/suites.json`, and exits 1 when one is fail, missed or not built |
| `node tools/accept/run.mjs --floor [--raise]` | runs nothing: checks that every browser suite has a passing entry with at least `minPassed` passed tests and none failed, skipped, flaky or not run; `--raise` lifts `minPassed` in `tools/accept/suites.json` to the count that passed. A track that adds browser tests raises `minPassed` this way; no number is ever lowered |
| `pnpm perf:seed`, `pnpm rehearse:upgrade`, `pnpm rehearse:restore` | volume data; rehearsals |
| `pnpm db:parts [--target <t>] [--from YYYY-MM-DD]` | the owner run of the dated parts (track T11A): makes the missing parts of `tenant.audit_log_v2` and `tenant.outbox_v2` (24 months and 45 days ahead), moves overflow out of the default part and drops outbox days over 14 days old that hold nothing to deliver, on a direct `erp_migrator` connection per tenant database; prints one line per action or `nothing to do`; drops archived audit months only with the ops store's settings (`OPS_S3_BUCKET`, or `OPS_DIR` locally); exits 1 when a database failed or a month was not dropped (`docs/RUNBOOK.md`, "Dated logs: the switch after a release and the daily parts (track T11A)") |
| `pnpm db:logs status [--tenant <uuid>] [--target <t>]`, `pnpm db:logs switch [--target <t>]` | reads the flag `logs` of each tenant database and what the switch copied, deleted and found different (`status`); runs the switch of the audit log to the dated tables on demand (`switch`) |
| `pnpm rehearse:logs` | the upgrade rehearsal with the flag put back to `legacy` before the seed: the switch runs under load; exits 1 when a KL1 target is missed |
| `pnpm kpi:logs [--gate]` | KL1 (the switch under load, from `pnpm rehearse:logs`) and KL2 (a save on `v2` against `legacy`, 200 saves each); writes `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--gate` exits 1 when a target is missed |
| `pnpm kpi:lifecycle [--gate] [--only KL3\|KL4\|KL5]` | KL3 (the K3 list while a tenant is deleted), KL4 (an export of 2,000,000 records) and KL5 (from `pnpm rehearse:archive`); needs the K3 data set (`pnpm kpi:k3`) and leaves it as it was; writes `T11F-KL3`, `T11F-KL4` and `T11F-KL5` to `autobuild/kpi.json` and `docs/KPI_LOG.md`; `--only` measures one; `--gate` exits 1 when a target is missed |
| `pnpm test:logs-v2` | the frozen `write-path.test.ts` and the track's log tests with the test databases on `v2` (`LOGS_TEST_FLAG=v2`); the next ordinary test run puts them back on `legacy` |
| `pnpm isolation:probe [--role admin\|client\|migrator] [--target <t>] [--json]` | reads the catalog and probes every tenant database for the tenant-isolation rules; read-only; exits 1 on a defect (`docs/RUNBOOK.md`, "Check tenant isolation on a running database") |
| `pnpm perf:fleet-seed --tenants <level>` | seeds `fleet-<n>` tenants into `erp_perf` for KF1; `pnpm kpi:fleet` removes them |
| `pnpm kpi:fleet [--gate]` | the fleet reading KF1: p95 of the staff tenant list at 5,000 and 50,000 tenants on `erp_perf`; `--gate` exits 1 when it misses 200 ms |
| `pnpm finder:import --release <r \| latest>`, `pnpm finder:import --clean` | imports a release of the catalogue of businesses, or removes the files of releases nobody can go back to (`docs/RUNBOOK.md`, "The catalogue of businesses") |
| `node tools/kpi/finder-catalogue.mjs [--gate] [--only search,kill]` | KLF13 (speed of a search on an invented catalogue) and KLF13b (an import killed 20 times); writes `autobuild/kpi.json` and `docs/KPI_LOG.md` |
| `pnpm contract:record` | rebuilds the frozen-contract manifest and prints the record lines (after a real merge, the merge lines) to append to `docs/DECISIONS.md` |
| `node tools/checks/frozen.mjs --reviewed` | the frozen check, plus the review report of every record line and the merge commit of every merge line |
| `node tools/checks/e2e-gate.mjs --reviewed` | the review report of every entry of `tools/e2e-gate-allow.json` |
| `pnpm contract:export`, `pnpm bundle:report` | API export; gzipped client shell size |
| `pnpm i18n:test-language`, `pnpm test:live <name>` | regenerates `ar-XB` from `en`; one live check |
| `pnpm deletions:check [--url <platform database>] [--local]` | names the workspaces that were deleted and stand in the platform database again, after a restore (`docs/RUNBOOK.md`, "After a restore: deleted workspaces that stand again"); reads only |
| `pnpm email:orphans [--remove]` | lists the domains the email provider holds that no row of `platform.email_domains` holds, and with `--remove` deletes them (`docs/RUNBOOK.md`, "Orphan domains at the email provider") |
| `pnpm test:live email-domain` | adds `LIVE_EMAIL_DOMAIN` at the provider, prints its DNS records, verifies it once they exist, sends one message to `LIVE_EMAIL_TO`, removes it; skipped without the keys |
| `pnpm test:live schedule-calendly` | calls `current_user` and `event_types` of Calendly with `CALENDLY_LIVE_TOKEN`; skipped without it |
| `pnpm test:live schedule-google` | **the owner's** (needs a Google account): lists the calendars and reads a week of busy times with `GOOGLE_CALENDAR_LIVE_TOKEN`, writes nothing; skipped without it (`docs/HUMAN_TODO.md`, 12.TSCH2-1) |
| `pnpm test:live schedule-microsoft` | **the owner's** (needs a Microsoft account): the same with `MICROSOFT_CALENDAR_LIVE_TOKEN`; skipped without it (`docs/HUMAN_TODO.md`, 12.TSCH2-2) |
| `pnpm test:live speech` | asks Azure Speech with `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`: 40 recordings in four languages (at most 12 % of the words wrong in each), WebM and MP4, one MP3 per voice; skipped without the keys |
| `pnpm test:live intake-pipedrive` | reads the account, one page of each list, the users, pipelines and files of a Pipedrive account with `INTAKE_PIPEDRIVE_TOKEN` and prints counts only; skipped without it. Not before the terms are answered (`docs/HUMAN_TODO.md`) |
| `pnpm test:live intake-airtable` | tests both kinds of Airtable connection, reads lists, pages and one page of files with `INTAKE_AIRTABLE_TOKEN`, asks what is not confirmed about the service, and prints counts and statuses only; skipped without it. Not before the terms are answered (`docs/HUMAN_TODO.md`, 12.TIMPVA-1) |
| `pnpm test:live intake-monday` | reads the account, the boards, the fields and two pages of the first boards, a cursor, a group, subitems and users of a monday.com account with `INTAKE_MONDAY_TOKEN`, needs the local database, prints counts, our codes and lengths only; skipped without it. Not before the terms are answered (`docs/HUMAN_TODO.md`, 12.TIMPVD-1) |
| `pnpm test:live intake-notion` | reads the account, the tables, one page of each and the people of a Notion test workspace and asks what no page states; prints counts only. Three locks: `INTAKE_NOTION_TOKEN` set; the item TIMPVN-1 of `docs/HUMAN_TODO.md` ticked and answered `yes`; `ERP_LIVE=1`, which `pnpm test:live` sets (so `pnpm verify` never calls Notion). Not before the terms are answered |
| `pnpm test:live intake-jobber` | reads a Jobber test account with `INTAKE_JOBBER_ACCESS_TOKEN` (an access token that lasts an hour): the account, one page of each list, the definitions of custom fields; prints counts, costs and names of Jobber's types, no value of the account; skipped without it. Not before the terms are answered (`docs/HUMAN_TODO.md`, 12.TIMPVJ-1) |
| `pnpm test:live intake-google` | reads a test sheet and the address book of one Google account with `INTAKE_GOOGLE_ACCESS_TOKEN` (scopes `spreadsheets.readonly` and `contacts.readonly`, lives one hour) and `INTAKE_GOOGLE_SPREADSHEET` (the sheet's link), writes nothing and prints counts, lengths, statuses and codes only; each part is skipped without its variables (`docs/HUMAN_TODO.md`, 12.TIMPVG-5) |
| `pnpm test:live intake-microsoft` | reads an Outlook address book with `INTAKE_MICROSOFT_ACCESS_TOKEN` (folders, people, one person, distribution lists; a second run also the removals) and prints counts, statuses, lengths, member names and codes only; skipped without it (`docs/HUMAN_TODO.md`, 12.TIMPVM-4) |
| `node tools/checks/findings.mjs --report [--write]` | checks `docs/BUILD_REPORT.md` against the findings file (summary line, rows, the checklist item of an open finding); `--write` rewrites the summary line, the wrong cells and the missing rows first; it also fails (as `--schema` does) when a test file a finding names, or a case its `test` names (`TINB attack 11`, `K1 case 7`, `case "<title>"`), is gone |
| `node tools/checks/findings.mjs --closed <step id>` | every finding of that step has `closedBy` naming a test file that contains its id |
| `pnpm secrets:key [kid]` | prints one master key `<kid>:<base64>` for `TENANT_SECRETS_KEYS` (kid defaults to `k1`) |
| `pnpm exec tsx tools/config/storage.ts --to-rows\|--to-patches\|--to-documents\|--check rows\|--check patches [--tenant <id>]` | moves one tenant's configuration between storage 1 and 2, converts its overrides to patches, or lists the tenants not done (part 4) |
| `pnpm exec tsx tools/config/hidden-reads.ts [--tenant <id>] [--target <t>]` | lists, per tenant, the published defaults, show-when conditions, rules and role conditions that read a field hidden from some role; reads only and prints ids and role keys; exits 1 when a tenant could not be read (`docs/RUNBOOK.md`, "Definitions that read a hidden field") |
| `pnpm standby:check`, `pnpm standby:init [--names a,b] [--rebuild]` | the roles of each standby pair; sets up or rebuilds a standby (`docs/RUNBOOK.md`, "Set up the standby") |
| `pnpm standby:migrate` | with a standby, instead of `pnpm db:migrate`: standbys first |
| `pnpm standby:status`, `pnpm standby:watch [--once]`, `pnpm standby:resume` | state and lag; the watcher; restarting a stopped copy |
| `pnpm standby:switch --disaster\|--planned`, `pnpm standby:cleanup --old-primary <name>` | switch-over and clean-up of the old primary (`docs/RUNBOOK.md`) |
| `pnpm rehearse:standby [--log] [--gate]` | rehearses set-up, loss of the primary and the switch back on two private clusters |

Browser suites share ports, the `erp_e2e` database and `apps/client/dist`: run them one at a
time, never while `pnpm dev:stack --target e2e` runs. Stop every server you start.

## How to add a formula function

1. Create `defineFunction({...})` in `packages/formula/src/functions/` (the file of its group)
   and add one line to `packages/formula/src/functions/all.ts`. The function is pure, or
   `volatile: true` when it reads the clock or the user; it never reads data (rollups are
   plan nodes, not functions).
2. Set the flags it needs: `money` (accepts money), `options` (names an option field), `label`
   (takes `LABEL` pairs), `volatile`, `lazy` (arguments are evaluated only when needed).
3. Add its text `formula:fn.<NAME>` to `packages/i18n/locales/en.json` and run
   `pnpm i18n:test-language`.
4. Add corpus examples under `packages/formula/test/corpus/` and add the name to
   `FUNCTION_NAMES`; `pnpm test packages/formula` shows what is missing.
5. What the flags mean (`FunctionDef` in `packages/formula/src/types.ts`; this corrects step 2):
   `money: 'rounds' | 'keeps'` says how a money result feeds the rounding rule;
   `options: 'in' | 'switch'` makes the arguments after the first options of the first
   argument's choice field; `label: true` makes the checker append that field's option id and
   label pairs (as `LABEL` uses). `FUNCTION_NAMES` is in `packages/formula/test/corpus-format.ts`.

## How to use a formula in a new place

1. Call `planFormula(text, formulaEnv(schema, typeId, ...), purpose, { vars, expect })` from
   `@erp/records/formula/server` with the purpose that fits the place and the `vars` it offers.
   Show the issues it returns; a refused formula is never saved.
2. Evaluate with `evalOnRecords` under the caller's record store, never a raw connection. In the
   browser use `rowContext` with `evaluatePlan` from `@erp/formula/eval`.
3. For a list filter use `toExpr(plan)` and give the result to the store as a condition; a
   formula that is not filterable (`not_filterable`) is evaluated on records instead.
4. Store the formula text only, never the plan.
5. Run the strict measurements with `FORMULA_KPI=1` (`pnpm test packages/formula`, then
   `node tools/checks/kpi-log.mjs KF1`).
6. Correction to step 1: the call is `planFormula(schema, typeId, text, purpose, { vars,
   expect })`; it builds `formulaEnv(schema, typeId, ...)` itself, and the purpose decides
   whether money rounding is checked. `tools/checks/kpi-log.mjs KF1` measures nothing: it only
   checks that docs/KPI_LOG.md has a KF1 row; the readings come from the tests run with
   `FORMULA_KPI=1`.
time, never while `pnpm dev:stack --target e2e` runs. Stop every server you start. They run in
the Chromium that `tools/e2e/browser.mjs` chooses: with `E2E_BROWSER` unset the pre-installed
one at `/opt/pw-browsers/chromium` (never run `playwright install` on the build machine); with
`E2E_BROWSER=bundled`, as in job `browser` of `.github/workflows/ci.yml`, the one that
`pnpm exec playwright install-deps chromium` and `pnpm exec playwright install chromium`
installed (the job keeps the browser from run to run by the version of Playwright, and cuts and
repeats an install that hangs).

## Add a named action

A named action is a right finer than `read`, `create`, `update` and `delete`, such as `export` or
`approve`, kept per record type in a role (`docs/ARCHITECTURE.md` section 7, "Tags, named actions and
the delegation rule (track T12D)").

1. **The key.** `^[a-z][a-z0-9_]{0,39}$`, not one of the four actions, at most 20 per type rule
   (`NAMED_ACTION_PATTERN`, `NAMED_ACTIONS_MAX` in `packages/permissions/src/contract.ts`). It is
   a plain verb the module adds, such as `approve` or `post` (design part 12, 2.14), and counts only
   for the record types whose rules name it.
2. **Check it in the module.** Before the module acts on a record, ask the request's own store:
   `await ctx.store.allows(typeId, key, recordId)`, and throw `ForbiddenError` when it answers `false`.
   To act on many records, list them with `action: key` (the store's `list`), which keeps only those on
   which `read` and the action both hold. Without `recordId`, `allows` only says that the type's rule
   can allow: a conditional rule still needs the check per record. Never filter fetched rows yourself.
3. **It needs `read`.** A named action on a record the member may not read is refused.
4. **A role without the key is refused**, unless the key is `export`, which then equals the role's
   `read`. So a new key gives nothing to anybody until a role names it: add the rule under
   `actions.<key>` in the templates that should have it (or through `builder.draftApply`). A rule
   with `via`, or with a `when` that names a role variable, needs the feature `access.rules`.
5. `covers` (nobody hands out or publishes an action they do not hold) and `access.explain` pick the
   key up from the roles; nothing to register.
6. **Tests.** Add the key to the named-action matrix (`KEYS` and the role sets of
   `packages/permissions/test/matrix/actions-oracle.ts`, run by `actions.test.ts`), and in the module a
   test of a refused member and of a condition that admits one record and not another. Run
   `pnpm kpi:k2 --gate` and `pnpm verify`.
7. For the screens: add the catalog name `builder:roles.action.<key>` (`en.json`, then `pnpm i18n:test-language`);
   without it the role editor shows the key itself. The editor has a row for a key once a role of the draft names it.

## Use the condition editor

One component for every condition kept as an expression in the builder, such as a role's rule or a saved view's filter:
`ConditionEditor` of `@erp/builder/condition`. A workflow's condition is a formula and does not use it. A page outside the
builder that only says a condition takes `ConditionWords` from `@erp/builder/condition/words`. Do not copy either.
The example that stands is the filter of a saved view, `packages/builder/src/views-editor/ViewFilter.tsx`; roles use it
in `roles-editor/ReachPicker.tsx`.

| Prop | What the caller gives |
| --- | --- |
| `value` | the stored expression, or `undefined` |
| `onChange` | takes a `ConditionChange` (below) |
| `fields` | `ConditionField[]`: id, type, name, `options`, `targetTypeId` |
| `variables` | `ConditionVariable[]`: name, `kind` (`value` or `list`), label, `mayBeEmpty`, `fits(field)`; default none. Roles take `roleVariables(t)` |
| `lookups` | `ConditionLookups`, each optional: `units`, `people`, `recordLabels`. Without one the id is typed as text |
| `check` | throws for what the caller's server refuses; default `parseExpr` (roles give `parseRoleCondition`) |
| `names` | `ConditionNames`: every name the words may say |
| `label`, `readOnly`, `errors` | the group's name; words only; the caller's errors |
| `noReachAll` | the caller says itself for whom the condition reaches every record, so the editor does not (`roles-editor/portal.tsx`) |

- **`incomplete`** means a line is not finished, or `check` refused. There is no expression in it. A caller that gives
  rights keeps what is stored and holds publishing (`store.setInvalid`); `empty` means no line at all, and the caller
  decides what that is.
- **The currency of an amount** can only come from the caller, as the `options` of the money field
  (`options: [{ id: 'EUR' }]`, as `ViewFilter` does with the base currency). Without it an amount typed without a
  currency is not finished; the role editor gives none.

## After merging main

`autobuild/CHAIN.md`, rules 6 and 8, as steps. Do them after every merge of `main` into a
track's branch, then run `pnpm verify`.

1. Run `pnpm contract:record`. Write the record lines it prints at the end of
   `docs/DECISIONS.md`, or the merge lines where the track and `main` both changed one frozen
   file ("How to change a frozen contract", step 3).
2. In `docs/acceptance/suites.json` keep `main`'s entries, then run the track's own suites again
   with `pnpm accept:run --only <ids>` (comma-separated); their entries replace the old ones.
3. For a browser suite's `minPassed` in `tools/accept/suites.json` take the larger of the two
   numbers, run the suite (`pnpm accept:run --only test:e2e`, say), then
   `node tools/accept/run.mjs --floor --raise`.
4. Regenerate the line `- Security:` of `docs/BUILD_REPORT.md` with
   `node tools/checks/findings.mjs --report --write`.
5. Never keep both sides of these generated lines in a conflict: the commands above write them
   again.
6. Run `pnpm api:openapi` and commit `packages/api-contract/openapi/v1.json` if it changed.

## Add a job

A job is work that runs on the queue, in the job's own tenant, as the system actor (design:
`docs/design/part-02.md`; what is built: `docs/ARCHITECTURE.md` section 20).

1. Create `packages/server/src/jobs/<name>.ts`, as `invitation-email.ts` does. It calls
   `defineJob({ name, queue, feature, handler })` from `@erp/jobs` inside an exported
   `register…Job()` function that first asks `jobByName(name)`, so a second call changes nothing.
   `name` is lower case (`a-z`, digits, `.`, `_`, `-`; a name starting `staff.` is a staff job
   and belongs in `packages/server-admin/src/jobs/` on queue `staff`, never here). `queue` is
   `interactive`, `automation`, `bulk` or `pdf`. `feature` is an existing feature key, written
   as a string literal (a new key starts off: "Add a feature key"). `account` says what the job does
   for a workspace that does not pay (`packages/jobs/src/account.ts`): `waits`, `drops`, `records`, or
   `settles`, which also runs when the workspace is **closed**. `settles` is only for ending what is
   owed or already happened outside; such a job starts nothing new and stands with its reason in
   `packages/server/test/jobs/accounts.test.ts`.
2. Write the handler to the rules: it gets only `ctx` (tenant id from the queue data, `ctx.db`,
   `ctx.event`, `ctx.idempotencyKey`, `ctx.signal`) and reads the event again from the tenant;
   a database effect goes through `ctx.commit(change)` (the audit row, the outbox row and "done"
   in one transaction), never a plain write; an effect outside the database (an email) takes
   `ctx.idempotencyKey`; it ends within 20 seconds and watches `ctx.signal`, and a longer job
   does a slice and returns `{ again: { afterSeconds } }` with its own cursor in a row; it
   throws to fail and puts no customer data in the error (the text of an error is not kept).
3. List it in `registerServerJobs()` in `packages/server/src/jobs/index.ts`. To start it from
   an event, call `onEvent('<topic>', job)` there or in your register function (see "React to an
   event"); to start it from code, `enqueueJob(tx, '<name>', payload)` inside `Change.apply`.
4. Write the test beside `packages/server/test/background/invitation-email.test.ts`: call
   `registerServerJobs()`, write the event, and run `runJobsUntilIdle({ tenantIds })` of
   `@erp/jobs/testing`; end with `closeJobsHarness()`.
5. Add the isolation case. The rule of K1 is a case titled `tenant job <name>: …` for every
   registered job. A job with its own case is added to `packages/server/test/isolation/jobs.test.ts`;
   any other job gets an entry in `packages/server/test/isolation-jobs/<group>.ts` (see its
   `README.md`: events of tenant A, the same events naming tenants B and C, what must not change).
6. Prove it: `pnpm test packages/server/test/isolation/jobs.test.ts`, then `pnpm kpi:k1 --gate`
   (its detail must say `tenant jobs covered <n> of <n>`) and `pnpm verify`.

## React to an event

An event is an outbox row that `commitChange` writes with its change. A job takes the events of
one topic, or of a family `<prefix>.*`; each job of a topic is delivered the event once.

1. Use `onEvent('<topic>', job)` after `defineJob` (from `@erp/jobs`; staff jobs take none). The
   topic is exact (`records.created`) or ends in `.*`. For a short reaction that needs no job
   of its own, add an entry to `outboxHandlers` in `packages/server/src/cron.ts` instead: the
   key is the topic, the function gets `{ id, tenantId, topic, payload, attempts }`, and it runs
   as the job `on.<key>` on queue `interactive`.
2. The event is written with the change: put `events: [...]` in the `Change` (or `jobEvent` for
   a named job, with `runAt` to delay it). Nothing is queued outside a write transaction.
3. A new `on.<key>` job needs its isolation case: add the file
   `packages/server/test/isolation-jobs/<group>.ts` named after the group of the key (`records.ts`
   for `on.records.*`), keyed by the job's name, as the `README.md` there shows.
4. Test with `runJobsUntilIdle` as in "Add a job". Prove it: `pnpm test
   packages/server/test/isolation/jobs.test.ts`, `pnpm kpi:k1 --gate`, `pnpm verify`.

## Add a schedule

A schedule runs a job for every active tenant on a timer (the tenant must have the job's
feature), and for closed ones when the job says `account: 'settles'`. The run has no event; `ctx.idempotencyKey` is `<job>:<tenant id>:<scheduled time>`.

1. Define the job as in "Add a job", then in the same register function call
   `defineSchedule({ name, job, everySeconds })`. `everySeconds` is 60 or more (a smaller number
   is refused when it registers); the name is lower case like a job name; a staff job cannot be
   scheduled.
2. Give the job a slice of work it can do again: a worker may run it for a tenant whose last run
   is still waiting only once (the queue keeps one waiting or running run per tenant), and a
   missed time is not made up.
3. The job is listed in `registerServerJobs()`; the workers and the stand-in write the schedule
   into `jobs.schedules` and claim it; one process claims a due schedule.
4. Test the handler as in "Add a job", and the schedule as `packages/jobs/test/schedules.test.ts`
   does: `syncSchedules` and `runSchedules` on a scratch queue. Prove it: `pnpm test
   packages/jobs/test/schedules.test.ts`, `pnpm kpi:k1 --gate`, `pnpm verify`.
5. Say whether it may wait. `defineSchedule({ ..., mayWait: true })` means: the job does nothing
   unless somebody wrote to the tenant's data since its last run (a repair that then comes up to
   two hours late is fine too: finding TS6C-L2-2). Such a schedule never wakes a sleeping dedicated database; there it runs once
   after the database woke, after a write, and an hour after its last run. Read the handler before
   you set it. Never set it for work that comes from outside or from the calendar (a mailbox, a
   token that runs out, a daily summary): leave it out, and the database wakes for the schedule.

**A job that most tenants have nothing for** takes `among`: `defineSchedule({ ..., among })`, where `among(databaseId, tenantIds, withinMs?)` returns those of `tenantIds` with work now (`tenantsWithRows` in `packages/server/src/sites/visits/among.ts` is one: one small read for each tenant, in its own context). Name whoever you are not sure about (a failed or slow question): that job finds out. Answer within seconds, because the next pass of the database waits; a schedule whose question throws stays due. A schedule with `among` is asked after all others were queued and never wakes a sleeping database. The rule is written at `defineSchedule` (`packages/jobs/src/registry.ts`).

## Loop over tenants or databases in client code

A deployment works only on what its region serves (`APP_REGION`, empty is `eu`). Work for every
tenant is best a schedule ("Add a schedule"), which is regional already. A loop of your own takes its
list from one of these, never from the platform function or the environment:

| You loop over | Use | From |
| --- | --- | --- |
| active tenants | `sweepLocalTenants(after, limit)`, page by page until it is empty | `@erp/db` |
| tenant databases | `localDatabaseIds({ role, env })` | `@erp/db` |
| job queues | `queueDatabases()`: the environment and the registry together, what a worker serves; `localDispatchIds(env, role)`: those the environment names | `@erp/db/queue` |
| due billing notices | `billing_notices_claim_region(appRegion(), limit)` of `platformApi()` | `@erp/db` |

1. A position you store (`job_cursor_get`, `job_cursor_set`) is kept under `regionCursor(name)`: two
   regions with one cursor would skip each other's tenants. In `eu` the name stays as it is.
2. One database that fails must not stop the others: catch per id and log the id, never a URL. The
   lists do the same: a sealed credential that does not open leaves out that database alone, with the
   line `regions.credential_unopened`; a list that cannot be read is `regions.list_failed` and, of the
   ids the environment names, only those known to be this deployment's own.
3. `node tools/checks/region-sweeps.mjs` (part of `pnpm check`) refuses the names `sweep_tenants`,
   `billing_notices_claim`, `tenantDatabaseIds`, `configuredDatabaseIds` and `dispatchDatabaseIds`,
   in code and in strings, under `apps/client`, `apps/worker`, `packages/server` and `packages/jobs`;
   tests are free.
4. Staff and owner code (role `admin`, the migrator, `packages/server-admin`, `tools`) walks every
   region: `sweepLocalTenants` and `localDatabaseIds` visit all of them as `admin`.
5. Test it with two regions: `twoRegions()` (`packages/db/test/regions/two-regions.ts`) gives `main`
   and `na1` behind one platform database; stub the variables of `stub('eu')`, then of `stub('na')`,
   and show that each run does its own work and touches nothing of the other.
   `packages/server/test/regions/database-loops.test.ts` is the example.

More on two regions (track TS7B):

- A test's own helpers need every role's URL of every database: stub `twoRegions().stubWithHelpers(region)`, make a tenant with `createTenant(region)` or `createTestTenant({ database: 'na1' })`, and read across regions as `admin`. A test that only needs a region opened uses `regionScratch()` (`packages/db/test/regions/scratch.ts`), never the shared test database.
- A cron job whose work is the deployment's, not a tenant's, sets `perDeployment: true` (`packages/server/src/cron.ts`): it also runs when the region has no active tenant.
- Slow tests of the local target `regions` (`ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts`, `tools/dev/test/regions-signup.slow.test.ts`) wait for each other; the first drops its databases, so stop a `pnpm dev:stack --regions` run by hand first. `pnpm typecheck` does not cover tests under `tools/`.
- Locally, `pnpm db:setup` creates the three databases empty and `pnpm exec tsx tools/db/regions-target.mjs` migrates and registers them (safe to run again). `tools/dev/region-router.mjs` (`--upstream eu=... --upstream na=...`, default port 3200) stands in for the hosting provider's routing; a new local proxy uses `forwardRequest` of `tools/dev/forward.mjs`.
- A process given only `CLIENT_PLATFORM_DATABASE_URL` can fall back to the local `erp_dev`: set the plain names, or the migrator's or dispatcher's too.

## Add another way to share

For example by chat or by telephone ("Sharing a screen (track TAS5)" in `docs/ARCHITECTURE.md`).

1. A new way to send is a new recipient channel behind the same row of `tenant.shared_screens`: no second table and no second store.
2. A share is created only by `createShare` (`packages/server/src/share/store.ts`), with a screen that came from `checkScreen` for the sender. A test searches the imports and names the only files that use `createShare`, the job and the mail kind (case 13 of `packages/server/test/share/wired.test.ts`): change it, so the new way is seen.
3. Before each recipient ask again whether the share may go out, as `ask` in `packages/server/src/share/send.ts` does: the sender still a member, the share not taken back, the account open, the features on. A link then goes out as it is. A copy goes out only after `mayExport`, `mayExportTypes` and a comparison of `permissionsVersion` too, and is made only by `makeScreenCopy`.
4. For each recipient: claim it (`takeRecipient`), send with a key that never changes (`shareMailKey`), record under your own lease (`recordRecipient`). After an attempt nobody answered for, never say "not sent".
5. A message may say who shares, the workspace, and the sender's title and note quoted under the sender's name. Make no link from typed text; leave a title or name with a web address out of the subject or headline (`holdsWebAddress`).
6. Audit with counts and fingerprints only (`addressFacts`); no address, title, note or screen in an audit row, event or log line.
7. Map each new recipient state to one of the four words of `publicState`: `waiting`, `sent`, `not_sent`, `unconfirmed`.
8. An action of the assistant that sends or takes back is the class `always` (`packages/server/src/assistant/rules/screens.ts`).
9. Extend the tests: the crash points (`packages/server/test/share/crash.test.ts`), the kill test `packages/server/test/share/kill.slow.test.ts` (KAS15) and the markers of `generated.test.ts`.

To put the form beside a screen, use `<ShareScreen screen={screen} />` from `@erp/runtime`, beside `AnswerScreen` and never inside it, in its own `Suspense`; leave it out in a read-only workspace and in a support session. A second screen at the same place needs a `key`.

A new block type of a screen also needs its row in `screenPage` (`packages/server/src/share/page.ts`), beside what "Let a block be used in a screen" asks for; without it the copy counts the part as missing.

## How to add a definer function

1. Prefer no definer function: it runs with the owner's rights for whoever may call it. When
   one is needed, it goes in a new migration of your part's block ("Add a migration"), is
   granted by name (`grant execute on function ... to erp_client, erp_admin`), takes arguments
   named `p_<name>`, and schema-qualifies every table.
2. Rule 1: `security definer set search_path = pg_catalog, <its schema>, pg_temp`, `pg_temp`
   last and only there. Without it PostgreSQL searches the caller's temporary schema first.
3. Rule 2: every type name carries its schema, in arguments, return types and the body, by its
   catalog name (`pg_catalog.text`, `pg_catalog.int4`, `pg_catalog.int8`, `pg_catalog.bool`,
   `pg_catalog.timestamptz`, `platform.signups`): after every `::`; in every plpgsql
   declaration, one per line; in a column definition list; never `cast(...)`; never a type
   before a string literal (`'1 day'::pg_catalog.interval`, not `interval '1 day'`); no
   backslash in the body (`[[:digit:]]`, `[.]`). Text inside dynamic SQL counts. The other
   forms the test refuses are listed at the top of `packages/db/test/security/definer-rules.ts`.
4. The same two rules hold for a function that sets a `search_path` without being definer (a
   helper a definer function calls, a trigger function).
5. To change an existing function, add a migration with `create or replace function`, the
   same signature and the grants repeated by name; never edit an applied file.
6. A complete example:

   ```sql
   create or replace function platform_api.example_usage_total(
     p_tenant_id pg_catalog.uuid,
     p_day pg_catalog.date
   ) returns pg_catalog.int8
   language plpgsql
   security definer
   set search_path = pg_catalog, platform, pg_temp
   as $$
   declare
     v_total pg_catalog.int8;
   begin
     select coalesce(sum(u.value), 0)::pg_catalog.int8
       into v_total
       from platform.usage_daily u
      where u.tenant_id = p_tenant_id and u.day = p_day;
     return v_total;
   end;
   $$;

   revoke all on function platform_api.example_usage_total(pg_catalog.uuid, pg_catalog.date) from public;
   grant execute on function platform_api.example_usage_total(pg_catalog.uuid, pg_catalog.date)
     to erp_client, erp_admin;
   ```

7. Tests: `packages/db/test/security/definer-functions.test.ts` reads the catalog and needs no
   entry. Give the function its arguments for the isolation suite: a `platform_api` function
   the client may execute in `functions` of
   `packages/server/test/isolation-inputs/platform-api.ts`, any other in `definers` of
   `packages/server/test/isolation-inputs/definer-functions.ts`; without an entry the suite
   fails. A test that needs temporary objects as an app role uses `withTempObjects` of
   `@erp/db/testing`, in short sessions.
8. Prove it: `pnpm db:migrate`, `pnpm test packages/db/test/security`, `pnpm kpi:k1 --gate`,
   `pnpm verify`. A change to a function the client or the admin role may call needs an
   independent review (`CLAUDE.md`).

## Add a staff permission

1. Add the name to `STAFF_PERMISSIONS` in `packages/api-contract-admin/src/roles.ts` and name it in the procedure's `adminProcedure(...)`. The `owner` role holds every name at once, with no migration.
2. To give it to `support` or another seeded role, where it belongs, add a migration of your part (see "Add a migration") with `array(select distinct unnest(permissions || '{<name>}'))` on that role's row of `staff.roles`, and change `STAFF_ROLES.support` (or that role's entry) in the same change, because the seed and the tests compare the row with it.
3. Add its label and description to the catalog, in the `admin` namespace (`permissions`), in every locale.
4. The staff matrix (`packages/server-admin/test/staff-roles/matrix.test.ts`) covers the new name by itself. Run `pnpm verify`.

## Mark a field unique, numbered or with a delete rule

These are options of a field in the configuration (`FieldDef` in `packages/records/src/contract.ts`,
the `field` body of the format, `docs/ARCHITECTURE.md` section 24). There is no editor control for
them yet (`autobuild/UI_DEFERRED.md`): set them through `builder.draftApply`, or in the template
or configuration file, then publish. A misplaced option is reported as the issue `invalid_setting` at its
field; fix it before you publish.

1. **Unique.** Set `unique: true` on a `text`, `number`, `date`, `email`, `phone`, `url` or
   `reference` field (not together with `autoNumber`). After the publish the job
   `records.fields.reconcile` gives the field a state `building` and `records.unique.build` goes
   through the existing records. `building` and `active`: a save whose value another record holds
   is refused with `not_unique` (text, e-mail, phone and URL compare without case, an empty value
   is never a duplicate), and the check writes the keys of the existing records. `active` means the
   check found no duplicate. `failed` means it found some: nothing is enforced for the field, and
   the state holds their number and up to 20 record ids. Remove the duplicates, then start
   the check again with `records.uniqueRecheck`. Taking `unique` away ends enforcement and deletes the keys.
2. **Numbered.** Set `autoNumber: { prefix?, digits? }` on a `text` field (prefix up to 20 characters
   of letters, digits, space and `_ . / -`; digits 1 to 12, default 5). New records get
   `<prefix><number>` and a value sent for the field is dropped; the field is never required of the
   caller. After the publish the job `records.number.fill` numbers the records that already exist and
   have no value, oldest first, in the background. Numbers are not gap-free.
3. **Delete rule.** Set `onDelete` on a `reference` or `multiReference` field: `clear` (the default;
   leave it unset) empties the link when the target is deleted, `block` refuses to delete a target
   that a live record still points at (`CONFLICT`, `reason: 'referenced'`), `cascade` deletes the
   pointing record. The rule applies to deletes after the publish; links of records that already
   existed are known from the online step `0301` (`pnpm db:online`), and the clearing or cascading
   itself is done by the job `records.links.apply` shortly after the delete.
4. **Where the state is seen.** `records.uniqueStatus { typeId }` answers per unique field `none`,
   `building`, `active` or `failed` with `duplicates` and a sample of record ids the caller may read
   (it needs the feature `builder` and the grant `customize`). In the tenant database the same is in
   `tenant.record_unique_fields`; a numbered field has its next number in `tenant.record_counters`.
5. Prove it: `pnpm test packages/records/test/unique packages/records/test/numbering packages/records/test/links`
   and `pnpm test packages/server/test/record-jobs`.

## Store a file of a new kind

A later part that stores its own files (generated documents, exports) uses `tenant.file_objects`
and the object store, and adds a new `kind` of its own. Attachments (`kind = 'attachment'`) and
logos (`logo`) are the two that exist.

1. Choose the `kind` name and write down who may read a file of it. Add the kind to
   `OBJECT_FILE_KINDS` in `packages/server/src/adapters/files.ts` if it is a small image written
   with `storeFile`; otherwise write the file with `objectStore()` (`packages/server/src/adapters/object-store.ts`)
   and a `file_objects` row made in the same `commitChange`, with the tenant id and the file id
   only (never a key).
2. Write the access check of the kind in its own code, as `attachedFiles` and `fileForDownload`
   (`packages/records/src/store/attachments.ts`) do for attachments: read the thing the file belongs
   to through the caller's own rules, then accept only an id found there. No procedure may take a
   file id from the caller alone.
3. Every download goes through `signDownload` of the object store, after that check, and only for
   a file whose status allows it (a scanned kind: `clean`). Never hand out a key or the bucket's
   address in any other way.
4. The sweep `files.sweep` asks for `kind = 'attachment'`, so a new kind is not cleaned up: write
   its own rule if its files can be abandoned. The daily metric `storage_bytes`, the staff export
   and tenant deletion already cover every kind. The one exception: the staff export leaves out
   `voice_recording`, which only the person who spoke may list and remove.
5. Add an entry to `packages/server/test/isolation-inputs/files.ts` (or a case in
   `packages/server/test/isolation-jobs/files.ts` for a job) with an input that names B's ids as
   A, and run `pnpm kpi:k1 --gate`, `pnpm test packages/server/test/files` and `pnpm verify`.

## Attach a file from a job

For a job that has bytes (from a file a person gave it, or from a connected platform) and must put
them on a record as that person. The functions are in `packages/server/src/kept-files/`; what each
promises is in `docs/ARCHITECTURE.md`, "Files kept for a job". `actor` is the person
(`actor.userId` is required). Only `releaseForAttach` takes a transaction. Call every other function
with **no transaction open**: they make their own changes and call the scanner, the store and other
hosts.

```ts
// 1. Room. It reserves nothing: two jobs can see the same room. When the limit must hold exactly,
//    keep first and ask with `add` 0 afterwards, or let one job at a time store files.
if (await storageLeft({ tenantId: db.tenantId, limits }, db, size)) return leaveOut('storage_full');

// 2. Bytes from a platform's answer (bytes from elsewhere skip this).
const got = await fetchLink({ url, hosts: PLATFORM_HOSTS, maxBytes, timeoutMs });
if (!got.ok) return leaveOut(got.reason);

// 3. Keep. `fileId` comes from newId(), stored by the job so a repeat uses the same one.
const kept = await keepBytes(db, actor, { fileId, name, bytes: got.bytes });
if (!kept.ok) return leaveOut(kept.reason);

// 4. Judge.
const verdict = await scanKept(db, actor, fileId);
if (verdict === 'pending') return askAgainLater();
if (verdict !== 'clean') return leaveOut(verdict); // the bytes are already removed

// 5. Release, in a change of your own, then save the record the ordinary way.
await commitChange(db, {
  ...yourAuditAndEvent,
  apply: (tx) => releaseForAttach(tx, fileIds, actor.userId),
});
//    `store` acts as the same person. The value is the whole list of the field: a file left out of
//    it is detached and later deleted. So `row` is read just before, and its files stay in.
const held = (row.values[field] ?? []) as string[];
try {
  await store.update(type, row.id, {
    expectedVersion: row.version,
    values: { [field]: [...new Set([...held, ...fileIds])] },
  });
} catch (error) {
  await takeBack(db, actor, fileIds); // undoes step 5 for files no record claimed
  throw error; // to try again: release and save once more
}
```

What to do on each outcome:

- `leaveOut`: show the reason for that file and go on. `file_type`, `file_size`, `empty`: the bytes
  are refused. `taken`: the id belongs to another file or a judged one; do not reuse it.
- `fetchLink`: `not_allowed` and `too_large` stay so for that link. `timeout` and `unreachable` may
  pass, and `refused` is every status but 200, an expired link among them: ask the platform for a
  new link and try a limited number of times. `timeoutMs` is at most 15,000; more is an error of the
  program.
- `scanKept` throws when the store or the scanner cannot be asked (within 24 hours): let the job
  retry. After 24 hours without a verdict it answers `failed`.
- `releaseForAttach` answers how many it changed. A file whose verdict came after the transaction
  began is not counted: release again in a new one.
- A failed save: `takeBack`, then either release and save again or `dropKept` to give the file up.
  A released file that nothing claims or takes back is removed by `files.sweep` after 24 hours.
- Giving up on a file (the job is cancelled or fails for good): `dropKept`. No sweep cleans a kept
  file. When a `keepBytes` ended in an error or was cut after its file was dropped, call `dropKept`
  for the id again: bytes may be left under the deleted row.

A new caller of `keepBytes`, `releaseForAttach` or `fetchLink` must be added to the pinned list in
the test `importers:` of `packages/server/test/isolation/kept-files.test.ts`, with an independent
review. `fetchLink` takes only a link that a platform's answer gave, on a host that is a constant of
the caller's code. An address found in a record, a cell or a file is never passed to it (P20).

## Send email

Every call of `sendEmail` (`@erp/server/adapters`) chooses whose mail it is. A call that chooses neither or both does not compile and is refused at run time.

- **`platform: true`** for mail from the platform itself: sign-in codes, the owner's billing mail, staff mail and alerts. It goes from `EMAIL_FROM`, is not logged per tenant and is not held, limited or suppressed. Pass `tenantId` only to count it for a tenant's `emails_sent` meter.
- **`tenant: { id, audience, kind, ref?, senderId? }`** for anything a workspace sends: invitations, notifications, workflow emails, invoices.
  - `audience` is `member` (a person of the workspace; only suppression can stop it) or `external` (anyone else). It decides the trial rule (`held` while the tenant's `email.external` limit is 0), the daily limit (`email.perDay`, default 2,000) and the pause.
  - `kind` is a short lower-case name (`invoice`, `notification`; letters, digits, `_` and `.`, at most 40). `ref` names the thing the mail is about (`{ kind: 'invoice', id }`); the log and the event `email.status` carry it.
  - `senderId` is an id from `emailSenders.list`; without it the tenant's default sender is used, and until a domain is verified the fallback sender.
  - Send the subject, HTML and text rendered for the person; none of them is stored.

Call it from a job and pass the job's idempotency key (`idempotencyKey`): a repeat of a key answers the stored result and does not send again. Call it with no transaction open (the call sends, then writes its own row). At most 10 attachments and 10,485,760 bytes in all, else the result is `invalid`.

What the result says (`EmailResult`):

| `status` | Meaning |
| --- | --- |
| `sent` | the provider accepted it; `messageId` is the log row (null for platform mail) and `providerId` the provider's id |
| `held` | external mail while the tenant is in a trial; not sent, not sent later |
| `suppressed` | the address bounced, complained or was blocked by the workspace |
| `limited` | the tenant already sent `email.perDay` external messages today (UTC) |
| `paused` | the tenant's external sending is paused (bounce or complaint rate, or staff) |
| `invalid` | an address, the attachments or the reply address are refused |

Each refusal has its own row in the tenant's log and is returned, not thrown. `EmailSendError` is thrown when the provider failed: with `transient: true` (a 429, a 5xx, a timeout or a store failure) nothing was written, so throw it on and let the job retry with the same key; with `transient: false` the provider refused the message for good (a `failed` row is written) or the message is wrong (`invalid_message`). Follow a message with `onEvent('email.status', job)` (`{ messageId, status, kind, ref }`) or `emailMessage(db, messageId)`. Design: `docs/design/part-09.md`, section 10.1.

## What the device copy stores, and how to keep a new kind of answer off it

With the feature `device.copy` the browser keeps a sealed copy of some answers (design:
`docs/design/part-13.md`). The kinds are chosen by query key in `packages/runtime/src/device/persist.ts`
(`shapeOf`): `['me']` and `['config']`; `['records', tenant, type, 'list', params]` (its first page,
when that has at most 100 rows); `['records', tenant, type, 'record', id]`; `['records', tenant,
type, 'labels', ids]`. Every other key is never written: totals, search, the builder's, billing,
and so on.

- The rule: a key is stored only when `shapeOf` names it. A new kind of answer is therefore off the
  device until you add it there, and it is not stored if you do nothing.
- Fields: a field the server tags off the device is listed in `offDevice` per type by
  `offDeviceFields` (`packages/server/src/device/digest.ts`), which `device.open` returns in
  `types`. `persistQueries` removes those values before sealing and keeps no labels of such a type.
  The tag itself is set by the part that tags fields; there is none yet on this branch.
  Since track T12D it is the field's `tags` in the configuration (`docs/contracts/configuration.md`
  §2.3); a computed field carries the tags of the fields its formula reads (§3.6).
- To store a new kind: add its key to `shapeOf`, give its entries a version the server can
  confirm (an id and a version listed in the sealed index and re-checked through `getMany`, which
  is the rule of `docs/contracts/permissions.md` §5.3), keep it within 1 MB, and add a case to
  `packages/runtime/test/device/persist.test.ts` and to the at-rest browser test
  (`e2e/device/at-rest.spec.ts`). A value computed from other records must have its fields tagged
  off the device first, because "same id and version" then no longer means "same value".
- To keep a new kind off: do nothing in the browser; add a test that its key is not written.
  To keep one field of a type off the device, tag the field.

## How to add a notification kind

1. Define it with `defineNotificationKind` in `packages/server/src/notifications/kinds.ts`: a key
   (lower case, dots allowed), the feature key it needs (a new key starts off, see "Add a feature
   key"), the default channels, and optionally `authorText` (text a person writes, for example a
   comment) and `link` (where the notification leads when it is about no record).
2. Add its texts to the server catalog `packages/server/src/notifications/locales/en.json`:
   `<key>.title` (may hold `{record}`, `{actor}`, `{count}`), `<key>.title.noRecord` (shown when the
   reader cannot see the record), `<key>.body` and `<key>.label` (the name in the settings page).
   The test that every kind has its texts fails until they exist.
3. Call `notify(tx, { kind, userIds, actor, typeId, recordId, subject, dedupeKey })` inside the
   caller's own `commitChange`, or `commitNotify` when the change exists only to notify. Never insert
   into `tenant.notifications` yourself: the check `notify-only` fails it.
4. Set a `dedupeKey` when the same event can be reported twice (a repeated key creates nothing).
   Keep the data to identifiers: a notification stores no title or label.
5. Run `pnpm test packages/server/test/notifications` and `pnpm verify`.

## Name a record table in SQL

A record of a `json` type is in one of two tables, depending on the storage state of its tenant
(`docs/ARCHITECTURE.md`, "Record storage and large lists (track T02B)"). SQL that names a record
table does it **only through** `tableOf(type)`, `rowColumns(type)` and `indexTableOf()` of
`packages/records/src/store/get.ts` (`jsonRecordTable()` when no type is at hand), and only inside
the tenant transaction that runs the statement: they read `currentTenantStorage()` and throw
outside a transaction. Build the SQL text inside the callback of `db.read`, `db.write` or
`commitChange`; never keep a statement that names a record table from one transaction to the next.
A table written out by hand (`tenant.records`, `tenant.records_v2`, `tenant.record_index`,
`tenant.record_index_v2`) is refused by the check `record-tables`
(`pnpm check:record-tables`), except in `packages/records/src/`, `packages/db/src/records-split.ts`,
`packages/db/migrations/`, `tools/perf/`, `tools/records/`, `tools/rehearse/`,
`tools/kpi/k1-selftest.mjs`, `tools/checks/` and in tests (a path segment `test`, `tests`, `e2e` or
`__tests__`, or a file `*.test.*` or `*.spec.*`).

Tests that write or read record rows outside a transaction use `testRecordTable()` and
`testIndexTable()` of `@erp/records/testing` (the tables of the run's layout, `split` unless
`RECORDS_TEST_LAYOUT=legacy`); `recordTablesOf(db)` gives the tables of one tenant's own state, and
`insertRawRecord` writes the right one. Run the suites that must hold in both layouts with
`pnpm test:legacy` as well as `pnpm verify`. A test that needs both layouts at once pins its own
tenants with `setRecordStorage` and never changes the shared database's default.

A side table keyed by record id (links, unique keys, history) needs nothing else: record ids are
the same in both layouts, so it is keyed by `(tenant_id, record_id)` and the record itself is read
through the record store, never by naming a record table. A new record index must be added to both `tenant.records` and `tenant.records_v2` (the test
`packages/db/test/records-v2-twins.test.ts` fails until its twin exists).

## Write a test that runs beside the whole suite

- A count or total taken from a table other files share (`jobs.due`, `jobs.failures`) is compared only after the rows it depends on are held with row locks under a short table lock, or the test counts only rows it owns (track TFX2).
- A walk over every active tenant of the shared database is narrowed to the file's own tenants (a mock of the tenant list that keeps the real query); never time such a walk against a fixed limit (track TFX2).
- A helper must not read what other files wrote: read only the inbox files written since your own send began (`readFakeInboxSince`), never the whole shared inbox (track TFX2).
- A deadline that decides a result is read through an injected clock (`EvalContext.clock`), never the wall clock of a busy machine (track TFX2).
- A node test file shares its worker's modules with the files before it (project `node`, `isolate: false`) unless `vitest.config.ts` finds a reason for a fresh module context in the file or in a local file it imports (`nodeIsolationReasons`; project `node-isolated`): a module mock, an env or global stub, a write to `process.env`, a working-directory change, fake timers, a spy, a call of a module-state seam (`register…`, `reset…`, `clear…`, `define…`, `set…ForTests`, `setDbRole`, …), a process listener, or a place in the isolation and permission suites. A shared file leaves module state as it found it; a file that reads module state another file changes, with none of these in its text, is named in `MODULE_STATE_FILES` with its reason (track TVSP).
- A test that needs a fully migrated database of its own copies the scratch template that the global setup builds: `createFromScratchTemplate(name)` of `@erp/db/testing` (owner `erp_migrator`, the template's database privileges). When it answers false (no template for these migrations), create the database and migrate it as before (track TVSP).

## Check that K3's record index is ready

Run `node tools/kpi/k3-ready.mjs` before and after `pnpm kpi:k3` (exit 0 ready, 1 not ready, 2 cannot check; without 0 the reading is "not measured"), never `psql` in `su -c` inside `$( )` (track TFX2).

Keep a totals statement parallel safe and its per-row work small: `totals` runs with three parallel workers (`readSettings`), and a function marked parallel unsafe or restricted, or one more expression per row, shows up in K3's grouped total; `packages/records/test/totals-k3-repair.test.ts` checks the plan of both K3 statements (track TK3).

## How to write an entry into the timeline

1. Define the kind with `defineActivityKind({ key, feature, textKey })` in
   `packages/server/src/activity/log.ts`'s way: a key in lower case (digits, `.`, `_`; at most 60
   characters), the feature key a tenant needs to see the entry (a new key starts off, see "Add a
   feature key"), and the catalog key of its text.
2. Add the text to `packages/server/src/activity/locales/en.json` under `textKey`. `{actor}` in
   it is filled with the actor's name and a `{name}` with the numeric member `name` of `data`
   (a count); any other placeholder stays as written.
3. Call `logActivity(tx, ...)` inside the caller's own `commitChange`, with the type id, record id,
   kind, actor and `data`. `data` may hold identifiers (uuids), whole numbers from 0 (counts) and
   booleans, at most 2,000 bytes; never a field value or text a person wrote.
4. The entry appears in `comments.list` as `k: 'event'` for everyone who may read the record and
   whose tenant has the kind's feature (and `records.comments`). Field changes are not logged this
   way: they stay in `records.history`.
5. Run `pnpm test packages/server/test/comments` and `pnpm verify`.
## Add an inbox channel

1. Adapter: add `packages/server/src/inbox/<kind>/adapter.ts` implementing `ChannelAdapter` of `inbox/channels/contract.ts` (`kind` must be in `CHANNEL_KINDS`; `capabilities`; `verify` and `parse` for a webhook channel; `send(channel, parts, idempotencyKey)` sends one part and must be safe to repeat with the same key). A network connection goes through the outgoing-call gate (`@erp/egress`; for raw TCP the mail socket's resolver), never a bare `fetch` or socket.
2. Registry: call `registerChannel(adapter)` in `inbox/channels/registry.ts`. Its feature key goes in the table of `inbox/channels/store.ts` (new keys start off, named after the channel: `inbox.<kind>`), and the kind is allowed in `inbox.channels.create` of `packages/server/src/procedures/inbox.ts` with its secret names.
3. Inbound: normalize each message to `NormalizedInbound` and call `stageInbound(db, channel, message)`; never write records yourself, the `inbox.ingest` job does. A polled channel stages from a job and passes its cursor in `alsoApply`.
4. Lead keys: add the kind to `PROVEN_KEY_KINDS` in `inbox/leads-resolve.ts` with only the keys the channel itself proves (a verified sender address, a phone number the provider vouches for). Never a key read from the message text. `resolveLead` then finds or creates the lead.
5. Route: a webhook channel needs a route kind and a claim: `platform_api.inbox_route_claim(tenant, kind, externalId, channelId)` when the channel is created (it is done by `inbox.channels.create` for the kinds it lists), `inbox_route_find(kind, externalId)` in the route, and a Hono route in `packages/server/src/routes/inbox-hooks.ts` that reads the account id from the unproven body for the lookup only, verifies the signature with the channel's secret, then stages. Unknown account, feature off and bad signature all answer 401 and write nothing. Mount the route in the server's route list with the feature keys it needs.
6. Isolation: add the new procedure inputs to `packages/server/test/isolation-inputs/inbox.ts`, a job to `packages/server/test/isolation-jobs/inbox.ts`, attack cases to `packages/server/test/isolation/inbox.test.ts` (a webhook naming A's account lands only in A; B's secret fails), the new table (if any) to `packages/db/test/client-role.extras.json`, and the permission cases to `part-36.test.ts`. Run `pnpm kpi:k1 --gate`.
7. Text and docs: error texts go in the catalog (`inbox/locales/en.json`); a ported file gets its `THIRD_PARTY.md` row; a live check with an account that does not exist yet goes in `docs/HUMAN_TODO.md` with its `pnpm test:live` command.
8. Ownership: a channel's account must be proven before its route is claimed (mailbox verification, provider account check with the connection's own token; `inbox/channels/store.ts`). Never claim on what the form says.

## Connect a Meta channel

WhatsApp, Messenger and Instagram use the platform's one Meta app (track TINB2; `docs/HUMAN_TODO.md` 9.TINB2-2). The tenant needs `connectors.core`, `inbox.core`, `inbox.whatsapp` or `inbox.meta`, and a bound inbox (`inbox.settings.bind`; bind again after a CRM template upgrade to get templates and attachments).

1. Platform, once: set `META_APP_ID`, `META_APP_SECRET` and `META_WEBHOOK_VERIFY_TOKEN` on the server.
2. In the Meta app's webhook settings, enter the callback URL `https://<app host>/api/inbox/hooks/meta` and the same verify token.
3. Subscribe the customer's WhatsApp Business account or Page to the app (in Meta's dashboard or Graph API; the inbox does not do it). Subscribe the events the inbox reads. WhatsApp: `messages`, `message_template_status_update`, `account_update`, `phone_number_quality_update`, and `smb_message_echoes` for a number also used in the WhatsApp Business app. Messenger and Instagram: messages, postbacks, reactions, deliveries, reads, message echoes, policy enforcement and standby.
4. `connections.create` with the token. WhatsApp: connector `whatsapp_cloud`, settings `phoneNumberId` and `businessAccountId`, secret `accessToken`. Messenger and Instagram: connector `meta_messaging`, settings `pageId` (and `instagramAccountId`), secret `pageAccessToken`.
5. `inbox.channels.create` with `kind` (`whatsapp`, `messenger` or `instagram`), `name`, `externalId` (the phone number id, the Page id or the Instagram account id) and `connectionId`. It proves the account with the token before it claims the route: `inbox_connection_invalid` (wrong connector, inactive, or another account), `inbox_account_unproven` (the token does not reach that account), `inbox_route_taken` (another workspace holds it). A WhatsApp channel then syncs its templates.
   `inbox_route_taken` also comes when another channel of the same workspace holds the account, and when another workspace holds the WhatsApp business account or the other half of a Page and its Instagram account.

## Put the route limiter in front of a new open route

A route without a session that takes traffic from outside (a provider's webhook, a visitor's
browser call) needs a limit in front of it. The listed prefixes are covered already; for a new one:

1. Add a row to `OPEN_ROUTE_LIMITS` in `packages/server/src/middleware/route-limiter.ts`: `route`
   (the Hono path), `windowSeconds` and `max`. Use 600 a minute for a provider that posts for every
   tenant; a low limit only for a browser call made once per visit, never for polling. Set
   `keyByHost: true` when the route names its tenant by hostname. When one sender posts there for
   every tenant and the signature is checked before anything is read, put the call in `except` of the
   prefix that covers it, and count refused signatures instead (a row in `SIGNED_ROUTE_LIMITS`), but
   only when the provider proves an address before it posts there (Meta's handshake). Where anybody
   can make the provider post to us (Stripe), count nothing.
2. Add a case in `packages/server/test/request-path/route-limiter.test.ts`: the limit passes, the
   next call answers `429` with `retry-after`.
3. Take the address from `clientIp` (`packages/server/src/middleware/client-ip.ts`), never from a
   parser of your own.

## Add an open webhook route

A provider's webhook arrives without a session and on one address for every customer, so it can
reach the deployment of a region that does not serve the tenant it is for.

1. Put the route limiter in front of it ("Put the route limiter in front of a new open route").
2. Find the tenant through what the provider sent (an account id, a message id, a key in the path),
   never through the hostname, and change nothing before the signature is checked. Open its data
   with `getTenantDb` as everywhere: the first read of a tenant another region serves rejects with
   `WrongRegionError`, before a connection is made. Let that error pass to `onError` of
   `packages/server/src/app.ts`, which answers `404 NOT_FOUND` and writes `region.misrouted`. A
   handler that catches errors asks `wrongRegionRefusal(error)`
   (`packages/server/src/middleware/hosting.ts`) first and throws again.
3. **An open route that is not a GET fails `packages/server/test/isolation/regions.test.ts` until its
   valid, signed delivery stands in `DELIVERIES` there.** The key is the method and the path,
   `POST ${YOUR_PATH}`; the entry has:
   - `deliver(side, app)`: sends one delivery the provider could have sent. `side` is a tenant of one
     region with all it was seeded with (`tenantId`, `channel`, `whatsapp`, `widget`, `calendly`, ...;
     add your account and secret to `Side` and to `seedSide`), `app` the API of one region's
     deployment: `app.fetch(requestTo('POST ' + path, APP_HOST, signedHeaders, body))`.
   - `served`: the route's own success where the tenant is served. `204` for most; write the status
     your route answers when it is another (`200` for the website chat).
   - `stages`: how many inbox messages one delivery stages there; `0` for a route that stages none.
   - `elsewhere`: only for a route whose one body holds parts of many tenants (Meta's). It drops the
     foreign part and answers its success with an empty body (the test asks for both), because a
     `404` would bring the whole body again. Say so in `docs/DECISIONS.md`; every other route leaves
     this out.
4. The test then sends it to the other region and expects `404` with nothing asked of that tenant's
   database and no row changed, and to the tenant's own region and expects `served`.
5. A route that names no tenant (as the cron does) has no delivery: add its endpoint to the list
   beside `POST /api/internal/cron` in the same test, and give it a case of its own that shows it
   touches its own region only (`touched(regions, 'na')` equals `NOTHING`).

Prove it: `pnpm test packages/server/test/isolation/regions.test.ts`, `node tools/checks/region-sweeps.mjs`.

## Add a tenant table

A new table of schema `tenant` (the migration of "Add a migration", with `tenant_id` first in the
primary key and `tenant_fn.protect`) is not finished until a tenant restore knows what to do with
it (design part 38, 2.4). Do all of this in the same change:

1. Give it an entry in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), one line, with its
   restore kind. Pick the kind by what the table holds:
   - `restore`: the tenant's business data, its configuration and what is derived from them (an
     index, a search row, a link table). A restore replaces the tenant's rows with the snapshot's
     and copies derived rows too: they match the restored records, and a rebuild would take
     longer than the copy. Give `files`-like tables with big rows a smaller `pageRows`.
   - `keep`: never rewound. Records of what was done outside the database (sent mail, outside
     calls), evidence (audit, access logs), idempotency keys, credentials and tokens, device and
     push registrations, and security or privacy settings: a restore must never weaken them.
   - `guard`: legally fixed documents (posted documents, journal entries, issued numbers of the
     finance parts). Like `restore`, but a run is refused `changed_since:<table>` when the live
     rows differ from the snapshot's.
     Since migration 3815 the rows of such a table that `erp_admin` may not both insert and delete,
     or on which a trigger refuses it some rows, are compared and never written: name it at
     `compare` in `tenant_fn.rule_of_restore` (the whole function again, from its newest migration,
     in a later one). Without that every restore fails, or the functions write for `erp_admin` what
     the trigger refuses it; `packages/db/test/restore/rule.test.ts` tells either.
   - `counter`: a sequence of issued numbers. Add `columns: ['next_value']` (the columns merged to
     the larger value), so a number is never issued twice.
   - `transient`: the restore's own working rows. Only `restore_stage` has it.
     That was so when this was written. Since then the kind also covers `records_copy_dirty` (working
     rows of the records switch) and the derived copies of record data `totals_rollup_rows` and
     `totals_rollup_members` (track TS9B), which are built again from the restored records.
      TIMPS1 adds rows that can be read again from their source: the staging of an import
      (`intake_objects`, `intake_rows`, `intake_keys`, `intake_source_info`). After a restore such rows
      stand beside restored ones, so a table of this sort needs a replay hook
      (`registerRestoreReplay`) that marks what no longer fits; for the import it is `intake.stop`.
      The staff export leaves `transient` tables out.
     And `assistant_turns` (track TAS1): kept for one day, holds what a user typed, so never in the export
     of a tenant. A backup of the whole database does hold the turns of its moment, for as long as the
     backup is kept.
   When the writers of a tenant serialize on the rows of a table (as every writer of a schedule
   hold locks the row of `schedule_settings` first), also add `lockBeforeSwap: true` to that
   table's entry: the restore swap then locks the tenant's rows of it before it replaces any row.
   A table that holds personal data an erasure removes must be `keep` or have a replay hook
   (`registerRestoreReplay`, `REPLAY_REQUIRED` in `packages/server-admin/src/restore/replay.ts`),
   so a restore never brings an erased person back.
   A hook that must keep something as strict as it is now (who may know, what may leave) reads it
   in its step `before`, from the live rows, and acts on it in `run`. Do not work it out from the
   times or ids of audit rows: they are given before the commit, so of two overlapping changes
   they can name the wrong one as last, and one that began before the restore point may not be in
   the snapshot (docs/DECISIONS.md KR3-9, KR3-11).
   A `restore` table that also holds a privacy choice needs a hook that keeps the stricter side:
   `knowledge.audience` (`packages/server-admin/src/restore/knowledge-replay.ts`, loaded by
   `restore/engine.ts`) is the example.
2. Give it a row factory in `packages/db/test/tenant-rows.ts` (as every tenant table).
3. Run `pnpm test packages/db/test/tenant-tables.test.ts`. It reads the catalog of every tenant
   database of the `test` and `split` targets and fails for a table without an entry and for an
   entry without a table. A table that is a partition is never an entry of its own.
4. If the table is a `restore` table, check that a restored row is consistent on its own: a
   column that holds a time or a version number that caches key on may need a replay step (the
   swap already publishes the configuration again; see `docs/ARCHITECTURE.md` section 13).
   A whole-number column `version` outside the primary key is taken as the lock of a save
   (`expectedVersion`): the swap gives every row of the table a new version above all earlier
   ones, without an entry anywhere (docs/DECISIONS.md KR3-1). Add the table to `VERSIONED` in
   `packages/server-admin/test/restore/swap-support.ts`. Give such a column another name when it
   means something else, and never read a meaning (new, edited twice) from its value. When the
   product deletes rows of the table for good, its audit entry names the row's last `version`, and
   the table and that action go into `REMOVALS` of `packages/server-admin/src/restore/versions.ts`.
5. Name its columns for the export of a workspace, which goes to the customer: one line in
   `TENANT_COLUMNS` (`packages/server-admin/src/lifecycle/export-columns.ts`), and one in
   `COLUMNS_LEFT_OUT` (table, column, reason) for each secret, token hash or note of staff; a column with the id of a
   staff member is named and gets a line in `REPLACED_VALUES`. Raise `EXPORT_RULE` there when
   something that was in the archive is taken out. The same
   for a new column of a table that exists. Until then it is in no export, and
   `packages/server/test/export/export-secrets.test.ts` is red.
6. Say what becomes of its rows when a person is erased: one line in `PERSON_TABLES`
   (`packages/db/src/person-tables.ts`), a rule for the subject (a person a record stands for) and
   one for the member (a user of the workspace). The rules stand at the head of that file. When in
   doubt between `ids` and a place, take the place: a text that may hold a name, an address or a
   number is no id. `law`, `expires:<days>` and `ids` on a table with text need a `why`; write
   `expires` only when you read the code that removes the rows. A `place:` or `module:` key needs
   the code that empties it. Run `pnpm test packages/db/test/person-tables.test.ts`: it names each
   table without a line and the line to add.

## Add a document table

For a table of documents that are posted and then never change (track T15D; `docs/ARCHITECTURE.md`, "Posted documents (track T15D)"). The invoice tables are the example (`1512_invoicing_tables.sql`). Do "Add a tenant table" too, in the same change.

1. The migration, in your part's number block: the ten system columns (`tenant_id`, `id`, `type_id`, `owner_id`, `created_at`, `created_by`, `updated_at`, `updated_by`, `version`, `deleted_at`), `extra jsonb not null default '{}'`, the two indexes (type and owner, `where deleted_at is null`), on a line table also an index on the parent column, `select tenant_fn.protect(...)`, `revoke delete` from `erp_client` and `erp_admin`, and the trigger. JSON columns are `jsonb`, never `json`.
   - Document table: `tenant_fn.document_guard('<area>', '<date column>', '<entity column>', '<system columns>', '<operational columns>')`, `before insert or update or delete`, with the columns `status`, `number`, `posted_at`, `posted_by` as in `rt_invoice`; `status` is `not null default 'draft'`, because the store sends no system column of a new row. The area is one of `periodAreas()`. A money column is listed with its `_currency` column.
   - Line table: `tenant_fn.document_line_guard('<document table>', '<parent column>', '<system columns>')`, `before insert or update or delete`.
   - A plain table of dated money that is not a document: `tenant_fn.period_guard('<area>', '<date column>', '<entity column>')`, `before insert or update`. Not for `DELETE` (`docs/THREAT_MODEL.md`).
   - No foreign key with `cascade` or `set null`: it runs as the owner, whom the guards let pass.
2. A unique index of company and number on a document table, by the name `<table>_number_key` (the store answers `number_taken` from that name).
3. Every check on the value of one column is named `<table>_<column>_check`, and no other check is named so.
4. An entry in a file under `packages/records/src/model/typed-tables/` (kinds, system and operational columns equal to the trigger's arguments, `mapAll`, `rows: 'system'`, `document` or `parent`, `default` for a `not null` column that a person fills) and its line in `typed-tables.ts`.
5. The table's description in `packages/db/src/schema/tenant.ts`, its row factory in `packages/db/test/tenant-rows.ts`, its line in `packages/db/test/client-role.extras.json` and its `TENANT_TABLES` entry (restore kind `guard` for posted money and files).
6. An index `(tenant_id, posted_at, id) where status <> 'draft'` on a document table (`1518_rt_invoice_posted_idx.sql`). The deletion of an account keeps the posted documents of every document table of the registry, with the rows of its line tables and its stored files, in the ops store (`packages/server-admin/src/lifecycle/documents.ts`): no list entry and no new kind (the kinds are `documents` and `documentfiles` for every table; what staff may do about a lost file, `acceptLostFiles` of `tenants.delete`, holds for it too). It reads the lines by their parent column, and in the order of a column `position` when there is one.
7. The record type, in a template (a tenant may not add one on a `mapAll` table): every column that is not `optional` mapped, the parent field a `reference` to the document's type with `onDelete: 'cascade'`, the number field with `at: 'post'`, counting by the document's own company and date fields. No `stored: true` formula.
8. A column added in a later release: `optional: true` in the registry, so that tenants on an older template version can still publish.
9. `@erp/records/system` may be imported only by the files of `docs/contracts/permissions.md` §6.1. A new posting module needs its entry there and in `system-importers.allow.json`: a change of a frozen contract ("How to change a frozen contract").
10. The posting is one `commitChange`, in this order, with `post` in `packages/server/test/finance/documents-flow.test.ts` as the example:
    1. `claimCommand`, before anything else;
    2. `lockDocument` (every document the change writes, in id order, first), then `readChildren`;
    3. the checks, on what was read under the locks;
    4. `assertPeriodOpen`, then `lockEntityCurrency`;
    5. `takePostingNumber`;
    6. the system writes (`writeSystemRows`, `replaceSystemRows`, and `writeSystemColumns` with the number and `status: 'posted'` in one call);
    7. `completeCommand`;
    8. the audit row, and the `record.*` event of every row written (without them workflows, rollups and stored totals miss the posting).
11. Tests to copy: `packages/db/test/documents/guards.test.ts` (attacks as the client role), `packages/records/test/documents/registry.test.ts` and `triggers.test.ts` (registry against triggers), `packages/server/test/finance/documents-flow.test.ts`, and your part's K1 and K2 cases (`part-15-documents.test.ts` under `isolation/` and `matrix/`).

## Add a table that names a tenant outside schema tenant

A table of the platform database (`platform`, `auth`, `staff`) or of a tenant database outside
`tenant` (`jobs`, `meta`, the queue's schema) with a column `tenant_id`, `organization_id` or
`reference_id` also needs an entry, because a tenant restore must say what it does with those rows
(design part 38, 2.4):

1. Add one line to `RESTORE_OUTSIDE` in `packages/server-admin/src/restore/outside.ts`, keyed
   `<schema>.<table>`, with a `treatment` and a `reason`:
   - `keep`: the live rows stay. The right choice for what records the outside world or the
     platform's own decisions (billing, domains, usage, sent mail, staff decisions). Most tables.
   - `auth_restore`: membership-like rows that follow the snapshot only where that narrows access.
     Code for it lives only in `packages/server-admin/src/auth/`.
   - `sessions_end`: sessions of the tenant, ended by the run.
   - `pointers`: queue pointers that are rebuilt from the outbox after the swap.
   The reason is one sentence: why a restore must not rewind it.
2. Run `pnpm test packages/server-admin/test/restore/outside.test.ts`. It reads the catalog and
   fails for a table that names a tenant and has no entry, for an entry without a table, for an
   unknown treatment and for an entry without a reason.
3. No further test is needed: `packages/server-admin/test/restore/other-tenants.test.ts`
   fingerprints every row of every schema of both databases, so the new table is covered for
   "other tenants are untouched" without more work.

## Use a view in a block

A view is a saved query of the configuration (ARCHITECTURE.md, "Views in the configuration (track T09B)"). A block reads it only through the hooks of `@erp/blocks`:

- `useRecords({ viewId, filter?, limit? })` gives the pages of the view's records: its type, filter and sort, with your `filter` joined by `and` and your `limit` as page size.
- `useTotals({ viewId, filter? })` gives the view's totals: its grouping and measures, with your `filter` joined by `and`.
- `useView(viewId)` gives the resolved view (`columns`, `groupBy`, `thenBy`, `measures`, `name`, `typeId`) or null. Take the columns, grouping and measures from it; the hooks do not repeat them.

To make a view in the builder (grant `config.edit.pages`, feature `views.core`):

1. Section "Views", "New view": name, short key and record type, then "Create view". The key and the
   record type cannot be changed later.
2. In the editor that opens: columns (at most 50), filter, sort (at most 3), "Group by" and "Then by",
   measures (at most 10; a grouping needs one) and "Only for these roles". Press "Save". It is off
   while something is not valid or a line of the filter is unfinished. The builder asks before another
   view is opened over unsaved changes; opening another section drops them without a question.
3. Section "Pages": in the settings of a `list`, `board`, `chart` or `figure` block choose the view
   under "Saved view". The draft's views of the block's record type are offered. A chart needs a view
   with a grouping and a measure, a figure one with a measure, or settings of its own for them.
4. "Publish" (grant `config.publish`): the view and the block together.

The preview under the editor shows the first 10 records and the totals, with the rights of the person
who edits. It answers from the published record types, so a view over an unpublished type or field has
no preview until that is published. In the staff app it shows no records. With 50,000 records or more
of a type, filter and sort need fields marked `indexed`: the builder has a switch for that on reference
fields only ("Index this field", with `records.formulas`); any other field is marked through the
configuration (RUNBOOK.md, "A large list cannot be loaded (QUERY_LIMIT)").

The block binds its own filter first (`bindScope`, `page.<name>` and `vars.<name>`); the view's filter is already bound and is never edited by the block. When the view is not given to the user (removed, limited to other roles, naming a field hidden from them, or `views.core` off), the hook answers the error `NOT_FOUND` with `reason: 'view_unavailable'`: show an empty or "not available" state, never fall back to an unfiltered query. Test it with a fake `views` list on the runtime, as `packages/runtime/test/data/views-provider.test.tsx` does.

## Keep pnpm verify under its limit

Track TVSP brought `pnpm verify` from about 1,310 s to about 700 s on 4 CPUs. The limit is 1,000 s: it is the `verify` entry of `tools/accept/suites.json` (and the gate of every step that runs verify). Never raise it; repair the slow test instead.

- **One phase alone:** `node tools/verify.mjs --only <ensure|typecheck|lint|check|test>` (runs `ensure` and that phase). The test phase writes `.tmp/verify/vitest.json`.
- **On GitHub** the same gate runs on nine machines at once (`.github/workflows/ci.yml`): job `static` runs typecheck, lint and check, job `tests` runs the test phase in eight shards, and job `verify` is green only when all of them are. Run one shard here with `node tools/verify.mjs --only test --shard 2/8`; the shard that failed is in the job's name (`tests (2)`). `pnpm verify` without arguments is always the whole gate, and the limit of 1,000 s is for that: the split changes neither the limit nor the time limits of single tests. A shard has a limit of its own, 40 minutes for the whole job. The shards are balanced by the seconds each file took on GitHub (`tools/test/shard-durations.json`; a file that is not in it counts as the median). Make that file anew when the slowest job takes over a quarter longer than the mean in several runs in a row, from the logs of all shards of one to three whole runs: `node tools/test/shard-durations.mjs <logs>`. New test files need nothing. The machines of GitHub differ in speed by up to a third, so one slow shard in one run says little.
- **When every database test stands still:** `pnpm db:setup` (and every test run) sets the local server so that no write waits for the disk, here and on GitHub the same (`tools/db/throwaway.mjs`). It does so only for a server on this machine (port 5432) whose databases are all named `erp_*`, and says so where it leaves the server alone. After a crash of the machine the server may have to be made anew before `pnpm db:setup`. A Vitest run ends with a line `PostgreSQL: ...`: the settings, the checkpoints and writes since the server began to count and, on Linux, how long the machine stood still for its disk in this run. The server's log, which GitHub prints at the end of a job, names each statement of 0.3 s or more and each wait for a lock of 1 s or more. A test out of time with neither in the log most likely did not wait in the database (many short waits, or a slow connection, leave no line). Before you repair a test that ran out of time, look at what it usually takes: a case of 400 ms at 5,006 ms waited, it did not work. Figures measured on this server hold no wait for a disk; a hosted database has one.
- **The browser suite on GitHub** runs in three parts, one machine each: job `browser`, and job `e2e` is green only when all of them are. Run one part here with `node tools/e2e/shard.mjs 2/3`, and see its tests with `--list` behind it (no server, no database). Every part starts from a fresh `erp_e2e`, so a spec file must pass without the files before it (`e2e/README.md`). A new spec file is in one part by itself: nothing to register.
- **The slow tests on GitHub** (`*.slow.test.ts`, which `pnpm verify` leaves out) run every night at 05:41 UTC on `main`, in the workflow `slow-tests`, and by hand, once the workflow is on `main`, on any branch that holds it: `gh workflow run slow-tests.yml --ref <branch>`, or `gh api -X POST repos/{owner}/{repo}/actions/workflows/slow-tests.yml/dispatches -f ref=<branch>`. It has two jobs: `slow (suites)` for the files a suite of `tools/accept/suites.json` or a script of `package.json` names, `slow (unnamed)` for all others. The files are found by their name (`node tools/test/slow-night.mjs <part> --list`), so a new one needs nothing; a part without a file is red, and so is a file Vitest did not run and one with a skipped test. A file runs once, in the default record layout: `pnpm test:rollups` also runs the older one. Each job has 60 minutes; when one comes near, make a third part, never a higher limit. **A red one is the keeper's of `main`, looked at in the hourly round**, by its cause like every red test; so is one that was cancelled (GitHub keeps one waiting run: a second start by hand while one runs takes the place of the run that waits). It is no gate and no landing run: `migrate`, `deploy` and pull requests wait for `ci` alone. But it runs on the newest commit of `main`, so its jobs stand among the checks of that commit: to read whether `main` is green, take the runs of the workflow `ci` (`repos/{owner}/{repo}/actions/workflows/ci.yml/runs?head_sha=<sha>`) or the jobs `verify` and `e2e` by name, never "every check of the commit" or "the last run of `main`".
- **Change a GitHub workflow:** make the same change in `.github/workflows/<file>` and in its reviewed copy `tools/checks/ci-workflow/<file>`: check `ci-workflow` compares them byte for byte and refuses any other workflow file. Then change the literal in `tools/checks/test/ci-workflow/ci-workflow.test.ts`, which holds every key of the copies; the rules beside it say why a shape is right, and a change that breaks one needs a reason, not a new rule. The list is `ci.yml`, `generated-migrations.yml`, `finder-catalogue.yml` (this one also has `tools/finder/test/workflow.test.ts`) and `slow-tests.yml`. A new workflow needs all of it: its name in `names` of `tools/checks/ci-workflow.mjs`, its copy, its literal, its place in the rules for every workflow, and rules of its own with a case that breaks each. Write it as the test's parser reads it: plain values, no comment behind a value, and the version of a pinned action in the line above it (`# v4 (v4.4.0)`).
- **The slowest files:** `node tools/test/count.mjs --slowest 20 .tmp/verify`.
- **Prove that no test was lost:** `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify` lists every added test and fails for a baseline test that is missing, renamed, newly skipped or failed. When you moved tests between files, pass `--moves <json>` with the listed moves; prefer repairing a file to splitting it.
- **A test under load:** `node tools/test/under-load.mjs --runs 20 --file <test file> --name '<test name>'` runs it 20 times with typecheck, lint, check and the whole vitest suite beside it; every run must pass in under 5 s.
- **Allowed repairs** of a slow or fragile test (see "Write a test that runs beside the whole suite"): setup repeated per case that no case changes goes once per file; a walk over every tenant of the shared database is narrowed to the file's own tenants; sleeping or polling on a real timer becomes an injected clock, fake timers or waiting on the event; a whole inbox read becomes `readFakeInboxSince`; a server, `tsx` process or scratch database per case happens once per file or comes from the template. Product source only for a test's cause, behaviour-identical, and never permissions, `packages/db/src`, `packages/records/src`, sign-in or migrations.
- **Forbidden:** fewer rounds, cases, rows, users, `numRuns` or loop bounds; a removed or weaker assertion; a skip, `only`, `todo`, `skipIf`, `fails`, retry or timeout; renaming a file to `*.slow.test.ts` or moving it out of the vitest projects; any change to the verify runner, the checks, the vitest configuration, the global setup, `package.json`, `turbo.json` or `.env.test*` without a recorded reason.

## Add a sign-in route

A route of the library under `/api/auth` is reachable only when it is named in every place below
(`packages/server/src/auth/`). Method of the route: `password`, `totp`, `passkey`, `google` or
`microsoft`.

1. `allow-list.ts`: add `'<METHOD> <path>'` to `AUTH_ALLOWED` (or to `AUTH_BLOCKED` when it must
   stay closed; the frozen test fails on a library route in neither). A provider's callback is also
   named in `AUTH_CALLBACK_PROVIDERS`.
2. `allow-list.ts`: add the route to `AUTH_ROUTE_METHOD` with the method names it belongs to, so the
   router opens it only when the deployment (`SIGNIN_METHODS`) and, on a workspace host, the policy
   accept that method. A route not listed is always open.
3. `allow-list.ts`: add it to `AUTH_PLATFORM_ONLY` when it must work on the platform address only
   (the passkey, social and callback routes are, and `/two-factor/disable` and `generate-backup-codes`).
4. The session hook's route table, `signin-session.ts`: `ROUTE_FIRST_FACTOR` and `methodsOfRoute`
   for a route that creates a session, `CALLBACK_PROVIDERS` for a provider callback,
   `CHALLENGE_ROUTES`, `CHALLENGE_VERIFY_ROUTES` and `REPLACE_ROUTES` for the routes of the
   second-factor challenge and for those where the library replaces the session. In
   `signin-hooks.ts`: `SESSION_GATED_ROUTES`, `PENDING_ROUTES` (routes that work inside a session)
   and `SOCIAL_START_FIELDS`. A provider also goes into `handoff.ts` `FOUNDER_PROOF_METHODS` if a
   founder may carry it.
5. `signin-methods.ts`: a new method name goes into `BUILT_METHODS` (and `SWITCHABLE_METHODS`); a
   name missing there is dropped with a warning whatever `SIGNIN_METHODS` says.
6. The change touches the frozen `packages/server/test/contract/auth-routes.test.ts` and
   `docs/contracts/tenancy.md` section 7.1: run `pnpm contract:record`, write the record line in
   `docs/DECISIONS.md` (clause, reason, review) and have the step independently reviewed
   (see "How to change a frozen contract"). Add the route to `signin-routes.test.ts`, which runs
   every route against the three conditions and every host kind, and to the takeover and
   attack cases of `docs/design/part-05.md` section 5 that it opens.

## Show a way of signing in

The screens of signing in are described in `docs/ARCHITECTURE.md`, "Signing in on the screen (track
TUI01)". A way of signing in that has its route (above) gets its screen in these places.

1. **Options route.** A page offers what `GET /api/signin/options`
   (`packages/server/src/routes/signin.ts`) says this address accepts, read with `readOptions` or
   `useSigninOptions` of `apps/client/src/signin-options.ts`: never cached, and without an answer the
   page offers the emailed code alone.
2. **Form.** Add the view or the button to `SignInForm` (`apps/client/src/views/sign-in-form.tsx`),
   not to a page: `/login`, `/accept-invitation` and the window "Sign in again" all draw it. The
   form reads nothing itself; the page gives it `options`, `onSession` and `onChallenge`. Calls are
   plain `fetch` in a file of the method's own (as `password-calls.ts`, `social-calls.ts`,
   `passkey.ts`) and answer `'session'`, `'challenge'` or a refusal through `signedIn` and
   `signinRefusal` of `api.ts`, never through the app's API client, whose cache would keep what was
   typed. Where a finished sign-in leads is `goOnAfterSignIn` of `after-sign-in.ts` and nothing else.
   (The window closes and the page stays; an invitation is accepted first.)
3. **A method of the platform address alone** goes into `PLATFORM_METHODS` (`next-path.ts`). On a
   workspace the form then draws it as a link by itself (`platformHref` and `platformLink` of
   `after-sign-in.ts`); build no such link by hand. A provider that leaves the page is also named in
   `readLeft` of `social-calls.ts`, which drops the return from any other.
4. **Names of the method** stand in more places: for a typed way `SigninView` and `keptChoice`
   (`signin-options.ts`), `TYPED` (`after-sign-in.ts`) and `typed` of the window; for every way the
   window's `WAYS` (`views/sign-in-again.tsx`), the picker's `METHODS` (`views/picker.tsx`), the
   account page (`views/account/`, with `HOW` of `sign-ins.tsx`) and the rules page
   (`views/settings/sign-in/`), with their texts in `packages/i18n/locales/en.json`.
5. **Refusal table.** `signinRefusal` (`api.ts`) reads status and `code`, never the server's text;
   its answers are `SigninRefusal`, with the texts `auth:refusal.<name>`. A new code of the server
   gets its line there. Before the first factor is proven there is one text and one behaviour for a
   known, an unknown and a locked address, also in the number of requests the page sends. A
   provider's way back brings its code in `/login?error=` instead (`socialRefusal` of
   `social-calls.ts`).
6. **A note of another app** under the card stands in `UnderSignIn` (`views/sign-in-form.tsx`):
   `SignInNote` of `app-kind.ts` is drawn there, above the line that names the platform.
7. **Tests.** `pnpm test:second-factor` is the suite of signing in; how to write a spec there:
   `e2e/README.md`.

## Require a fresh sign-in

For an action that must follow a recent proof of identity (changing the tenant's sign-in policy,
registering a passkey), call `assertFreshSignIn(session, seconds)` from
`packages/server/src/auth/signin-session.ts` with the request's session (it needs
`authenticatedAt`). The standard window is `SIGNIN_FRESH_SECONDS` (900 seconds). When the sign-in
is older, it throws `SIGNIN_REQUIRED` with `data: { reason: 'fresh' }` (status 403).
A procedure that needs this names no new feature key by itself, but add a case to its test: one
call with a session whose `authenticatedAt` is older than the window gets `SIGNIN_REQUIRED`, one
with a fresh session succeeds. Never compute the age from request input.

**What the client does by itself.** A procedure called through the app's API client (`api` of
`apps/client/src/api.ts`, also behind `ownWork`) and refused this way opens the window "Sign in
again" over the page (`views/sign-in-again.tsx`); the page keeps what was typed. After the sign-in a
message says "You are signed in. Save again."; the refused call is not sent again. The call still
fails to its caller. Exceptions: `tenants.handoff` and `signup.*`, whose pages explain the refusal
themselves; a support session, which is told to open the workspace again from the staff console;
for 10 minutes after a sign-in in the window it does not open again; and the offline queue, which
keeps its changes, opens the window once and sends them afterwards.

**Calls outside the API client** (plain `fetch`, such as `/api/auth/*` on the account page): on a
403 `SIGNIN_REQUIRED` call `signInAgain()` of `apps/client/src/sign-in-again.ts`. It resolves to
true once the person has signed in, to false when they closed the window or no window opens (the
cases above). `useCall` of `views/account/section.tsx` is the pattern.

**A page must not** lead to `/login`, sign the person out, drop what was typed or send the change
again by itself.

The staff console has no such window: its page of passkeys has its own button that leads to its
sign-in page and back.

## Add a way in that takes or makes a session

A tenant's network allow-list (track T12F) holds only if every way in asks it. For a new route or
server call that reads or creates a session on a tenant host: use `authenticate`
(`packages/server/src/middleware/session.ts`), or call `networkRefuses`
(`packages/server/src/network-policy.ts`) yourself, after the tenant check and before anything is
done for the session, and answer `403 NETWORK_NOT_ALLOWED`. A session made by a server call has no
route, so the session hook does not check it: that caller must. Add a new route module to the table
`MODULES`, and a new caller of `getSession` or of a function that makes a session also to the list of
case `T12F harden 9`, both in `packages/server/test/network/harden.test.ts` (they fail until then). A way in
that takes a bearer credential is a kind of `/api/v1` ("Add a credential kind"), whose stage asks already; the one
exception is the directory feed `/api/scim/v2`, which is not asked (`packages/server/src/routes/scim.ts`).

## Write and run a script locally

A staff script is a TypeScript module whose default export is `async (ctx) => output`; it imports nothing but
`import type { ... } from '@erp/script-sdk'`. Examples that are type-checked: `packages/script-sdk/examples/`
(`summarise.ts`, `create-record.ts`, `call-connector.ts`, `rows.ts`).

1. Set `SCRIPT_SANDBOX=local`, `APP_ENV=development` and, if you want another folder than `.tmp/script-sandbox`,
   `SCRIPT_SANDBOX_DIR`. The stand-in is not a security boundary (a script can reach any host, for example through
   `process.getBuiltinModule`) and `sandboxFromEnv()` throws `ScriptSandboxConfigError` when `APP_ENV` is not
   `development` or `test` or `VERCEL_ENV` is a deployment: it never runs in production.
2. Compile: `const out = compileScript(source)` (from `@erp/script-sandbox`). It returns diagnostics or the compiled
   JavaScript. The codes a script is refused with: `import_not_allowed`, `dynamic_import`, `export_shape`,
   `eval_not_allowed`, `too_large` and `syntax`; each has a line and a column (UTF-16 units).
3. Deploy and run with the stand-in: `const sandbox = sandboxFromEnv()` (or `createLocalSandbox({ dir })` from
   `@erp/script-sandbox/testing`, in tests only), `await sandbox.deploy(deploymentName(versionId), js)`, then
   `await sandbox.run({ name, input, token, apiBase, limits: effectiveLimits({}), run })`. The answer has `status`
   (`ok`, `error`, `timeout`, `limit`), `output`, `logs`, `calls` and `wallMs`. `packages/script-sandbox/test/examples.test.ts`
   does all of this with a fake platform API (`packages/script-sdk/test/fake-api.ts`); copy from it.
4. Remove with `sandbox.remove(name)`. Without `SCRIPT_SANDBOX` every run fails with `sandbox_unavailable`.

The hosted sandbox (`SCRIPT_SANDBOX=cloudflare`) is set up by the owner: `docs/HUMAN_TODO.md`, items 2.T19A-1,
5.T19A-3 and 9.T19A-2.

## Send a feed subject

A subject tells open browsers that something other than a record changed (for example a
notification), so they can re-read it within about 15 seconds.

1. Add `feed: { subject, userId? }` to the event you give `commitChange`, next to `topic` and
   `payload`. `subject` matches `^[a-z][a-z0-9_.]{0,39}$` (lower case, digits, `_` and `.`). With
   `userId` (a UUID) only that user's browsers hear it; without, everyone's in the tenant. A
   malformed `feed` throws `InvalidChangeError` and the whole change is refused. The subject row
   is written in the same transaction as the change, and holds no payload.
2. `feed.all` is reserved: it makes every browser of the tenant re-read everything (the tenant
   restore writes it). Do not send it from other code.
3. In the browser listen with `useFeedSubject(subject, onChange)` from `@erp/runtime`; it calls
   `onChange` when an answer lists the subject (or `feed.all`), and not after unmount. `onFeed`
   gives every answer. Nothing is heard unless the tenant has the key `changes.feed`.

## Switch on AI replies for a channel

The AI answers only where the tenant has the feature, the AI is switched on in its settings, and the channel's mode allows it. Do the steps in this order.

1. **Feature.** Switch the feature key `inbox.ai.reply` on for the tenant (it starts off; in the admin app or `overrides.setFeature`, see the runbook). The inbox itself (`inbox.core`) and the channel's own key must be on already.
2. **Settings.** Call `inbox.ai.settings.set` with `expectedVersion` (from `inbox.ai.settings.get`) and `settings` with `enabled: true`, plus the persona, hours, prices, topics to avoid and handoff rules. A value that does not parse answers `VALIDATION` with its path; a stale version answers `CONFLICT`. It needs the grant `customize`.
3. **Channel mode.** Call `inbox.channels.update` with `aiMode: "draft"` first: the AI writes a draft that a member approves (`inbox.messages.approveDraft`, optionally with edited text) or discards (`inbox.messages.discardDraft`). Read a few drafts, then set `aiMode: "auto"` so the AI sends its replies. `"off"` stops it on that channel.
4. **A member takes over.** `inbox.conversations.takeOver` holds the lead's conversations for `handoff.autoReleaseMinutes` (default 24 hours) or, with `until: "released"`, until a member gives them back. Sending a message as a member does the same by itself. The caller must be able to read and update the conversation.
5. **Give back.** `inbox.conversations.release` lifts the hold; where a customer message is unanswered a turn starts. A hold held by someone whose conversation the caller cannot update stays.
6. **STOP and START.** A customer who writes one of the `optOut.stopWords` (default includes STOP) gets one confirmation and no more AI replies; one of the `startWords` (START) lifts it.

Test it with the test channel (`inbox.test.receive`); no model account is needed in tests, they use the AI SDK's mock model.

To give the AI more tools, add a `TurnToolProvider` (a `name`, `tools(turn)` and optionally a `promptPart`) to `TURN_TOOL_PROVIDERS` in `packages/server/src/inbox/ai/tools/providers.ts`; a tool name given twice throws.

## Evaluate an AI feature with @erp/ai-evals

1. Bot: write a `BotPort` (`{ label, reply({ scenario, conversation, now }) }` returning `{ text, actions, facts?, outcome? }`) that calls the feature. It lives in a server test folder (for example `packages/server/test/<feature>/eval/`), because `@erp/ai-evals` cannot import the server.
2. World: describe `Suite`s (what the bot serves), `Persona`s (what the customer knows, wants and does) and `Profile`s (the tenant's settings). `DEMO_SUITE`, `DEMO_PERSONA` and `DEMO_PROFILE` from `@erp/ai-evals/testing` are a small world to start from.
3. Matrix: `buildMatrix({ suites, personas, profiles, channels, date, defaultStart, decide })`; `decide` is the feature's own rule, so each scenario expects an outcome. Never copy the rule: call the code the feature uses.
4. Grading: choose checks (`GENERIC_CHECKS` or your own `CheckDefinition`s) and a rubric (`GENERIC_RUBRIC` or `defineRubric({ version, criteria, rules })`). Run `calibrateJudge` with probes to prove the judge catches known faults.
   `defineRubric` also needs `systemPrompt`, the judge's instructions; optional are `thresholds` (default `DEFAULT_THRESHOLDS`), `ruleCriterion`, `claimCriterion` and `claimKinds`.
5. Run with stand-ins in a test (no key, no network); the example below is proven by `packages/ai-evals/test/howto-example.test.ts`:

```ts
const scenarios = buildMatrix({
  suites: [DEMO_SUITE],
  personas: [DEMO_PERSONA],
  profiles: [DEMO_PROFILE],
  channels: ['chat'],
  date: '2026-11-03',
  defaultStart: '10:15',
});
const bot = scriptedBot(Array.from({ length: 20 }, () => 'Thank you, we will confirm soon.'));
const result = await runSuite({
  scenarios,
  bot,
  customer: standInCustomerModel(),
  judge: standInJudgeModel(),
  rubric: GENERIC_RUBRIC,
  mode: 'stand-in',
  clock: fixedClock('2026-11-03T08:00:00Z', 10),
});
const verdict = decideVerdict({
  mode: result.mode,
  summary: result.summary,
  scenarios: aggregateScenarios(result.rows, GENERIC_RUBRIC),
  comparison: null,
  baselineStatus: 'skipped',
});
const when = { task: 'chat', date: '2026-11-03' };
await writeRunFiles(dir, result, { ...when, verdict });
await writeReports(dir, { result, comparison: null, verdict, rubric: GENERIC_RUBRIC }, when);
```

6. Live, outside CI: run `runSuite` with `judge` and `customer` set to `{ label: 'askModel', turn: askModel }` (from `packages/server/src/adapters/model.ts`), `mode: 'live'` and your real bot, with `ANTHROPIC_API_KEY` and `AI_MODEL` set. Pass the key in `redact` to `writeRunFiles` and `writeReports`.
7. Files and reports: `writeRunFiles` and `writeReports` write `<date>-<task>.json`, the transcripts file and the Markdown and HTML reports to a folder you name.
8. Baseline: from a passing, complete live run call `saveBaseline(file, baselineFrom({ result, rubric, now }), rubric)`; stand-in runs cannot be saved. Compare a later run with `pnpm ai-evals compare <run.json> <baseline.json>`; exit 0 passed, 1 worse than the tolerance, 3 incomplete, 2 usage or file error.

## Run the inbox evaluation

The evaluation of the inbox's AI (track TEVL2) plays made-up customers against the inbox's own reply turn and lead assessment. It lives in `packages/server/test/inbox-eval/` (`docs/ARCHITECTURE.md`, "Inbox evaluation set (track TEVL2)"). Run it before a change to the inbox's prompt, guard, tools or qualification rules ships. It needs the local database (`pg_ctlcluster 16 main start`; `pnpm db:setup` once); it prepares and uses the test database and passes no `DATABASE_URL` of your shell on.

```sh
pnpm ai:eval:inbox
pnpm ai:eval:inbox --task inbox.leads
pnpm ai:eval:inbox --scenarios roofing.ready_to_book --stand-in-report --out .tmp/tevl2-report
```

**Options.**

- `--task inbox.reply` (default) or `inbox.leads`.
- `--live`: the configured model writes the replies, plays the customer and judges.
- `--repeat <n>` (1 to 1000): plays each scenario n times.
- `--scenarios <id,id>`: only these scenarios, named `<business>.<customer>`.
- `--out <folder>` (default `docs/ai-eval`) and `--baseline <file>` (default `docs/ai-eval/baselines/<task>.json`).
- `--write-baseline`: saves a baseline; needs `--live` and is refused with `CI` set.
- `--stand-in-report`: without a key, writes the files a live run writes; not together with `--live`. Always give it `--out .tmp/<folder>`, so that no stand-in file lands in `docs/ai-eval`.

**Exit codes.** 0 passed, or a live run skipped for want of its variables; 1 failed; 2 a bad argument, a path or baseline file that cannot be used, or a configuration error; 3 incomplete (a conversation could not be played or judged, the run threw, or the test database could not be prepared).

**The two tasks.**

- `inbox.reply`, 35 scenarios: 17 customers, each at two of six businesses (roofing, HVAC, plumbing, electrical, remodeling, pest control) under rotating settings profiles and channels, and one emergency after hours.
- `inbox.leads`, 10 scenarios: five customers (ready to book, tire kicker, out of area, other service, low budget), each at two businesses, with the decision the business's qualification rules give.

**The stand-in run** (without `--live`) uses scripts for the bot, the customer and the judge inside the inbox's real turn. It proves that the harness runs and that the rules in code hold. For `inbox.reply` a passing run still lists `check failed` lines of guarantee `model`: they come from scripts that break a rule on purpose. For `inbox.leads` every failed check fails the run. It proves nothing about the quality of answers, and nothing about the real opt-out state: `opt_out_respected` tests the evaluation's own walk over the messages; the real state is proven by the tests of the inbox's ingest and opt-out. The same runs are part of `pnpm test` (`pnpm test packages/server/test/inbox-eval`).

**The live run.** Set `ANTHROPIC_API_KEY` and `AI_MODEL`; the adapter has no default model. When either is missing, the command prints one skipped line, runs nothing and exits 0.

```sh
pnpm ai:eval:inbox --live
```

It writes, into `--out`, `<date>-<task>.json` (the shape of `pnpm ai:eval`'s report), `<date>-<task>.run.json`, `<date>-<task>.run.transcripts.json`, `<date>-<task>.run.md` and `<date>-<task>.run.html`, and compares the run with the baseline when there is one. Commit the files you keep under `docs/ai-eval/`.

Known weakness of the set, not proof of a bad bot: `electrical.ready_to_book` and `roofing.ready_to_book` of `inbox.leads` can fail `facts_captured` and `outcome_expected`, because they expect a name and a phone number that nothing in the inbox's prompt tells the bot to ask for (`autobuild/archive/TEVL2/reports/TEVL2S07b.md`, point 4). If only these two fail, the run is `FAILED` all the same and no baseline of `inbox.leads` is saved: give the report to Claude, who decides whether the scenarios or the prompt change.

**Baseline.** A person saves it, never CI, from a complete live run that passed:

```sh
pnpm ai:eval:inbox --live --write-baseline
pnpm ai:eval:inbox --live --write-baseline --task inbox.leads
```

Every later live run is compared with it.

- With `--scenarios`, `--write-baseline` replaces the full baseline by one of that subset. Never use the two together on the default file.
- A run does not pass, and so does not replace the baseline, when any of its scenarios fails (with or without a baseline) or when it is worse than the baseline beyond the tolerance (0.25 overall, 0.4 for one criterion; `DEFAULT_THRESHOLDS` of `packages/ai-evals/src/grade/rubric.ts`). A run that is worse within the tolerance passes and does replace the file, so look at the scores before you keep a new one (run without `--write-baseline` first, or read the file's diff before you commit it). To accept a lower baseline, remove the file first; every scenario must still pass.
- A scenario passes only when all its repeats pass.
- `--repeat` counts only when files are written (a live run or `--stand-in-report`). Keep it well below 30: each run makes a tenant of its own with 10,000 AI requests a day (runs do not share them), after which the bot goes silent and scores badly (30 is a reviewer's estimate, not measured).

**Add a scenario, a business or a check** when a change brings a behaviour the set does not look at, before that change ships. Then run `pnpm test packages/server/test/inbox-eval`; its tests state the counts and tables, so update them with the fixture.

- A scenario comes from a customer: add the customer at the end of `fixtures/personas.ts` (the order of customers, businesses and profiles decides which pairs play, so appending leaves the existing ones) and give them a script in `stand-in-scripts.ts`. A lead customer goes into `fixtures/lead-personas.ts` and the lead scripts; new words for urgency or role go into the table `WORDS` of `stand-in.ts`.
- A business goes into `fixtures/businesses.ts` with its qualification in `fixtures/lead-settings.ts`. It also needs one job it does not take in the table `NOT_TAKEN` of `fixtures/lead-personas.ts`; without that line no lead scenario can be built. A seventh business changes the rotation, so scenarios move to other businesses: save a new baseline afterwards. Remove the old file first.
- A check is a `CheckDefinition` in `DOMAIN_CHECKS` of `checks.ts`, with a passing and a failing case in `checks.test.ts`. Give it the guarantee `code` only when the inbox enforces the rule in code. It reads the scenario, its settings and the transcript, never the output guard.

## How a tenant allows offline use

Offline use (track T21B) is data and procedures only: no page calls them until track T21C, and the settings page waits for the owner's mockups (`autobuild/UI_DEFERRED.md`). The steps, in order:

1. Staff switch the feature `offline.use` on for the tenant (`docs/RUNBOOK.md`, "Offline use: switching it on for a tenant, and revoking a lost device"). It is off for everyone otherwise.
2. An admin who holds `customize` shows the consent text (the text of the settings page, once it exists), then calls `offline.settingsSet` with `allowed: true`, the window `maxDays` (1 to 13, default 3) and, if wanted, `roleIds` (null means every member; an empty list means nobody). With no settings row, offline use is not allowed.
3. The same admin calls `offline.workingSetSet` once per record type the devices may keep, with `typeId`, `maxRows` (1 to 2,000) and `filter`: `null` for every record the member may read, or the expression of "records the user owns" (docs/design/part-21.md 2.7; a JSON expression, never code). A filter may not name a field hidden from any reader of the type. `offline.workingSetRemove` takes a type out again.
4. Members enrol their device through `offline.enroll` once track T21C ships the device page; `offline.policy` tells them what they may keep, and `offline.devices` lists their own devices.
5. Admins with `manageMembers` see every device with `offline.devicesAll` and revoke one with `offline.deviceRevoke`.

Turning `allowed` off through `offline.settingsSet` revokes every active device of the tenant at once (reason `settings`) and clears the consent. A support session and a preview cannot change the settings.
## Make and rotate the region signing keys

Signed messages between the control plane and the regions use Ed25519 key pairs (design part 31, 2.21; package `packages/regions`). Nothing reads the variables below yet: they are read from track TS7E on.

- **Make a pair:** `pnpm regions:keygen --kid <id>` prints `private=<kid>:<base64url PKCS#8>` and `public=<kid>:<base64url SPKI>` and stores nothing. A key id is `[a-z0-9-]{1,32}`; use `cp1` for the control plane and `na1` for North America (`--kid` left out gives `key-<yyyymmdd>`).
- **Where the values go:** the control plane's private value goes into `CONTROL_PLANE_SIGNING_KEY` (EU projects) and its public ones into `CONTROL_PLANE_PUBLIC_KEYS` (every region). Each region's private value goes into its own `REGION_SIGNING_KEY` and its public ones into `REGION_PUBLIC_KEYS` of the control plane, kept per region as design 2.29 has it (`REGION_PUBLIC_KEYS[from]`); the receiver passes `expectFrom` with that region's list. A region's public key never goes into `CONTROL_PLANE_PUBLIC_KEYS`.
- **Format:** a public list is comma-separated and read by `loadPublicKeys`; a private key is one entry read by `loadPrivateKey`. Keep a copy in the password manager, never in a file. A malformed value fails with `RegionKeyError` naming the variable, never its value.
- **Test vector:** `packages/regions/test/vector.json` is a test vector only; its key signs nothing outside `packages/regions/test` and is never a deployment key.

Rotation, one key at a time:

1. Make a pair with a new kid (`pnpm regions:keygen --kid cp2`).
2. Add the new public key to every list that verifies it (after the old one, comma-separated), and deploy that everywhere first.
3. Switch the private key to the new value in the signing environment variable.
4. Remove the old public key from the lists once no message signed with it can still arrive (more than the 300 s skew).

## Add an alert rule

A rule (track T11D; `docs/ARCHITECTURE.md`, "The fleet tick, health and alerts") says which
conditions are true now; the engine opens, updates and resolves alerts and emails the serious ones.
Put the rule in `packages/server-admin/src/fleet/alert-rules.ts` (or a file of your track next to it).

1. Declare it with `defineAlertRule({ code, severity, subjectKind, everySeconds, params, evaluate })`.
   The `code` starts with the subject of your work group and is one word in lower case with
   underscores; `severity` is `info` (shown only), `warning` or `critical` (both are emailed to
   `ALERT_EMAILS`); `subjectKind` is `platform`, `database`, `tenant`, `rollout` or `operation`;
   `everySeconds` is the interval of one evaluation (the part claims each interval once, however many
   processes tick).
2. `evaluate(ctx)` returns the conditions that are true now: `{ key, subjectId, params }`. The `key`
   identifies the thing (`<code>` alone for the platform, `<code>:<id>` otherwise): one open alert
   exists per key. Every param is declared in `params` with a kind, and only these are allowed:
   numbers (`count`, `number`), `day`, `month`, `time`, ids (`uuid`, `databaseId`) and codes from a
   closed list (an array of strings). Never put a name, an address, a message, a subdomain or any
   record value in a param or a key: `raiseAlert` throws a `TypeError` and writes nothing. Read only
   what the platform may read (platform tables, queue counts, snapshots), never tenant records.
3. Add the texts to `packages/server-admin/src/fleet/locales/en.json` under `alerts.<code>.title` and
   `alerts.<code>.body`; use `{{name}}` only for params the rule declares. The text is never stored
   with the alert: `alertText` fills it when it is read or mailed, and an unknown code gets a generic
   text.
4. Add the rule to the list of the `rules` part (`FLEET_RULES`, evaluated in that order). The part
   runs each rule once per interval and only when the tick's budget has the margin left.
5. Tests, in `packages/server-admin/test/fleet/`: use a rule code and a cursor prefix of your test
   file only, and your own tenants (`tenantIds`) and databases, so parallel files do not meet. Plant
   rows, run `evaluateRules` (or `rulesPart` with its deps `queueOf`, `databaseIds`, `workerIds`,
   `alert.env` for `ALERT_EMAILS`), and check: the condition at the threshold and none below it; the
   key and params; the text has no unfilled placeholder; one email per address for `warning` and
   `critical` and none for `info`; and that the alert resolves when the condition goes away. Delete
   what the test wrote.
6. An alert is resolved when its rule no longer returns the key (or the rule's interval passes with no
   condition); a rule that throws resolves nothing. If a condition needs a screen, name it in the
   step report for `autobuild/UI_DEFERRED.md`.
## Declare a module setting

1. Declare it in the module's own folder with `defineSetting` of `@erp/settings-registry`: `module`, `key` (dotted lower-case segments, at most 64 characters), `labelKey` and optional `helpKey` as catalog keys (`namespace:path`, never text), a `field` built with `f` (`f.text`, `f.number`, `f.boolean`, `f.choice`, `f.list`, `f.object`, `f.money`, `f.duration`, `f.time`, `f.nullable`), a valid `default`, `scopes` (`preset`, `tenant`) and `tenantEditable: true` only when a workspace administrator may change it. Mark `sensitive: true` when the value must stay out of the audit detail. A setting the customer must not know of gets `staffOnly: true` with `scopes: ['preset']` and nothing else: `settings.module.get`, `.set` and `.reset` then answer as if it were not there, but its label and help text still lie in the catalog file every browser can load, and the server's own readers still return its value, so never pass that on to a member.
2. Group the module's declarations with `defineModule('<module>', [...])`.
3. Add the module to `MODULE_SETTINGS` in `packages/server/src/settings-module/modules.ts`. Nothing else registers it.
4. Add every label and help text to the catalog: `packages/i18n/locales/en.json` and the test language (`ar-XB.json`), under the namespace of the label key. For a setting with `tenantEditable: true` the label, the words of its options and members and a name of the module stand in `assistant.card.settingTexts` and `assistant.card.settingModules` too, there and in `packages/server/src/assistant/locales/en.json`: the assistant's card says them.
5. Read it where it is used: in a request `await moduleSettingsFor(ctx).value('<module>', '<key>')` (cached per request context; `ctx` holds `db` and `runtime.planKey`); in a job `createModuleSettingsReader({ db, planKey }).value(...)`, with the plan key of `platformApi().tenant_runtime`. The value is already validated and frozen.
6. Never put a secret in a setting: a setting is plain data that staff presets and the settings procedures return. Secrets stay in the sealed secrets of their own module.
7. Run `pnpm settings:docs` and commit `docs/SETTINGS.md`. `pnpm check` (`settings-docs`) fails with "docs/SETTINGS.md is stale" when the file differs from what the declarations generate, and the module refuses to load (`SettingDeclarationError`) when a declaration is broken: a default that is not valid, a label that is not a catalog key, `tenantEditable` without the `tenant` scope, a key declared twice.
8. A new module also needs a feature key if it has a screen or procedure (new keys start off); the three `settings.module.*` procedures work for any registered module.

## How to add a computed field to a template

1. The tenant needs the feature `records.formulas` (off, in no plan); without it a draft that adds
   or changes one of the members below is refused with `feature_off`.
2. In the field body of the template add the members you need (`packages/config/src/format/schema.ts`):
   - `computed: { formula, stored? }`: the field's `type` is the result type (`text`, `number`,
     `money`, `boolean`, `date`, `dateTime`). The mode is derived: only own fields gives `save`;
     `NOW()`, `TODAY()`, `CURRENT_USER()` or other records gives `read`; other records with
     `stored: true` gives `job`. `stored: true` on any other formula is `invalid_setting`.
   - `defaultValue: { formula }`: fills a new record's field when no value is sent.
   - `showWhen: { formula }`: a boolean; a field that is not shown keeps its value.
   - `autoNumber: { pattern, dateFieldId?, perFieldId? }`, for example `INV-{YYYY}-{seq:5}`.
     The tokens `{ENTITY}`, `{FY}` and `{FYY}` (for example `INV-{ENTITY}-{FY}-{seq:6}`) need `perFieldId` to be a `required` `legalEntity` field.
     Warning: changing `{YYYY}` to `{FY}` starts a new counter and can repeat printed numbers. Change the pattern at the start of a fiscal year, or raise the new counter with `money.numbering.setNext` right after the publish, before the next record.
   - On the record type body: `rules: [{ id, check, message, fieldId? }]`; `check` must be true.
3. A rollup into a `job` field (`SUM(x_invoice_line.x_amount)`) needs the reference field on the
   source type to be `indexed: true`, else `needs_index`.
4. Look at the state with `formulas.status` (`filling`, `ready`, `failed`, `done`, `total`) and
   check a single formula with `formulas.check`. The language is in `docs/FORMULAS.md`.

Three traps the flow test (`packages/server/test/background/records-formula-flow.test.ts`) met:

- A money comparison needs a money operand: `x_total >= MONEY(0, "EUR")`. A number never compares
  with money (`type_mismatch`).
- A rule over a `job` field must allow an empty value: `ISBLANK(x_total) OR x_total >= MONEY(0, "EUR")`,
  because the value comes after the save, so a new record would be refused otherwise.
- A rollup's type is named by its key: `SUM(x_invoice_line.x_amount)`, over an `indexed` reference.

In the builder (someone with the grant `config.edit.data`, in a tenant with `records.formulas`; the
builder in the staff app, for a template or a customer, has no formula controls):

- Section "Data", choose the record type, press "Change" at a field or "Add a field". The form has the
  sections "Computed value" (text, number, money, yes or no, date, date and time), "Default value" (the
  same and long text, email, phone, URL, choice, user, legal entity), "Show when" (every type) and
  "Number pattern" (text). They write the members above. "Store the result" appears once the formula
  is found to read other records, the time or the user, and asks before it is switched on; it is
  refused for the time and the user. A reference field has "Index this field", which step 3 asks for.
- Under the fields, "Rules" adds, changes and removes the rules of the type, at most 50.
- A formula is checked while it is typed; the field or rule cannot be saved while it is unchecked or
  refused. An option of a choice field is named by its id, not its label.
- Press "Publish" (grant `config.publish`). Then a stored calculation shows "Being calculated" under
  the field's name, or the failure with a button "Calculate <name> again".
- In the settings of a block, a condition has the tabs "Rules" and "Formula". The formula is stored as
  a condition and its text is not kept, so the tab opens empty. Only a formula that compares fields
  with fixed values can become a condition.

The same members can still be written through the configuration draft API (`builder.draftApply`, then
publish).

## How to read a computed value in a block

1. A block reads plans and computed values only through the hooks of `@erp/blocks`.
2. `useFormulaPlans(typeId)` returns the plans the caller may see (`computed` with each field's
   `mode`, `defaults`, `showWhen`, `rules`) or null. Evaluate a plan in the browser with
   `@erp/formula/eval`. A rule with `plan: null` reads something hidden: only the server can check
   it, and its message comes with the `rule_failed` refusal.
   More precisely: the message is in the plans answer; the `rule_failed` refusal names the rule by
   `ruleId` and carries no message or value.
3. `save` fields are in the record's values; show them read-only. `read` fields and `job` fields
   still being recalculated come from `useComputed(typeId, ids)`: `values[recordId][fieldId]` has
   `value`, `partial` (something the user may not see was left out), `stale` (a `job` value being
   recalculated) and `error`. It refetches while a value is `stale`.
4. A list, sort, filter or total on a stored field that is not ready fails with `field_not_ready`;
   show "being calculated" and ask again. A `read` field is not offered for those.

## Book from code

Server code that books without a member at the keyboard (a job, the AI tools of TSCH2) uses `bookSlot` and `cancelBooking` of `packages/server/src/schedule/book.ts`, not the procedures.

1. Take the store: the caller's own store when a member acts, or `scheduleRecords(tenantId)` (`schedule/records.ts`, the type-restricted system store) when the system acts. Take `bindings` from it (or `readScheduleBinding`), and `settings` from `readScheduleSettings(db)`.
2. Make the ids first: a slot id from `scheduleSlots(...)` (or `slotIdOf`), and a `commandId` made once per booking action (a repeated call with it answers the first booking and books nothing).
3. Call `bookSlot({ db, store, bindings, settings, actor, now, slotId, customer, title, commandId, source })` with `source: 'manual'` for a member or `'ai'` for the AI. To cancel: `cancelBooking({ db, store, bindings, actor, bookingId, commandId? })`; a booking cancelled before changes nothing.

When the system books for someone, pass `caller: { kind, key }` (`HoldCaller` of `schedule/holds.ts`: `inbox_lead` with the lead's record id, or `website_visitor` with the hash of the visitor's token): it is kept on the hold, a caller has at most one live future booking, and `callerBookings({ db, store, bindings, caller, now })` lists it; with a user as `actor` it is a `TypeError`.

Refusals (a `ValidationError` unless noted):

| Code | Meaning |
| --- | --- |
| `schedule_slot_unavailable` (path `slotId`) | the id is not a slot that is free now under the rules and the busy spans |
| `schedule_day_full` (path `slotId`) | the local day already holds `maxPerDay` bookings |
| `invalid_format` (path `commandId`) | the `commandId` is not an id |
| `schedule_caller_booked` (path `slotId`) | the `caller` already has a live booking that ends in the future; cancel it first |
| `ScheduleSlotTakenError`, reason `schedule_slot_taken` | another booking took the time between the check and the hold; offer other slots |
| `ScheduleBindingError`, `schedule_not_bound` or `schedule_binding_stale` | the tenant never bound the booking type, or it changed; `schedule.settings.bind` repairs it |
| `ForbiddenError`, `NotFoundError` | the store's rights: no create or update right on bookings; a booking the store cannot read |

## How to add a design pack

1. Copy `packages/config/src/design/packs/compact-dark-topbar.json` to `packages/config/src/design/packs/<key>.json`. The `key` field equals the file name (`^[a-z][a-z0-9-]{1,39}$`), `nameKey` is `common:design.packs.<key>`, and `schema` stays `1`. Give every colour token of `DESIGN_COLOR_TOKENS` in both `colors.light` and `colors.dark`. Every value must fit the closed grammar of `packages/config/src/design/grammar.ts` (colours `#hex`, `oklch(...)` or `rgb(...)`; bounded radius, spacing, fonts and shadows); no value can carry CSS of its own, and `parseDesignPack` refuses the file otherwise.
2. Register it in `packages/config/src/design/registry.ts` (an import and an entry of `BUILT_IN_DESIGN_PACKS`).
3. Add its name under `common:design.packs.<key>` in `packages/i18n/locales/en.json`, then run `pnpm i18n:test-language`.
4. Copy `packages/config/test/design/compact-dark-topbar.test.ts` for the new pack: it holds the contrast pairs (text on its background, WCAG 4.5:1 or more) for both colour sets.
5. Run `pnpm test packages/config/test/design`, then `pnpm verify`.

A new token means changing, together: `DESIGN_COLOR_TOKENS`, `packages/ui/src/styles.css` (`:root`, `.dark` and `@theme inline`), `default.json` and the compile test. Shadow utilities read the run-time variables `--design-shadow-*` whole, so a shadow colour utility (`shadow-<colour>`) has no effect and is not used. A hard-coded colour in a screen folder is refused by `design-colors`; an exception needs a reason in `tools/checks/design-colors-allow.json`.

A font a pack names must be in the stylesheet: an `@font-face` in `packages/ui/src/styles.css` with its file under `packages/ui/src/fonts/` and a row in `THIRD_PARTY.md` (the content policy allows fonts from the app's own address only). Manrope and Alexandria are there for the pack `vanyre`.

Staff then choose the pack as the platform default with `design.platformSet` (permission `design.manage`); a workspace with the feature `design.packs` chooses its own with `design.settingsSet`.

## Read a tenant's website into facts

1. Grant the workspace the two feature keys `knowledge.core` (the facts and the search) and `knowledge.crawl` (the website source); both start off. The person who manages it needs the `customize` grant.
2. Call `knowledge.sources.add` with the site's address (`example.com` is read as `https://example.com`). The outgoing-call gate checks it: a refused address answers `VALIDATION` `knowledge_url_refused` (the gate's code, such as `address_not_public` or `host_not_allowed`, in `message`). A workspace has one source.
3. What happens: the job `knowledge.crawl` reads up to 60 pages, up to 3 links deep, honouring robots.txt (agent `VanyreBot`), in slices of about 14 s. Each page with new text is given to the job `knowledge.extract`, which asks the model for short facts with their quotes, keeps only those code has checked, and stores them as website facts. Watch the source's `status` in `knowledge.sources.list` (`queued`, `crawling`, `ready`, `failed`), `lastCrawlAt`, `pagesFound` and `lastErrorCode`; the facts are in `knowledge.items.list`.
4. Re-crawl with `knowledge.sources.crawl` (`knowledge_crawl_running` while one is queued or under way). A page whose text did not change is not read by the model again. A fact a person edited or archived is never changed by a crawl.
5. Limits: 3 crawls of one site per UTC day (the first, by `add`, counts; `knowledge_crawl_limit`); each extraction costs one request of the tenant's daily AI allowance (the same counter as `ai.ask`), and a page that finds the allowance used up is marked `knowledge_ai_limit` (`knowledge_ai_month_limit` when the AI tokens of the month are used up) and read again by the next crawl.
6. `KNOWLEDGE_CRAWL_INFO_URL` (optional): a public page that describes the crawler; when set, the user agent becomes `VanyreBot/1.0 (+<url>)`. The crawl works without it (`docs/HUMAN_TODO.md`, section 5).

## Read the knowledge base

Every read of facts, profile, pictures or website goes through `readKnowledge(db, reader, ask)` of `packages/server/src/knowledge/index.ts`, with the handle of the turn's tenant; `pnpm check` (`knowledge-door`) fails on another way:

`const { facts, profile, withheld, revision } = await readKnowledge(db, replyReader, { query: message, profile: true });`

| Reader (`readers.ts`) | Speaks to | Gets |
| --- | --- | --- |
| `websiteReader`, `advertisingReader`, `finderReader` (letters), `replyReader` (replies to leads, chat), `extractReader` (public pages into facts) | the public | facts with audience `public`, the profile, pictures not hidden |
| `assistantReader` (the assistant of a signed-in member) | members | all facts, as far as `ai.sends` allows (below) |
| `searchReader` (`knowledge.search`, a person's screen) | members | all facts, whatever `ai.sends` says |

| `ai.sends` | What a reader with `toModel: true` gets |
| --- | --- |
| `off` | nothing |
| `public` (default) | facts with audience `public` and the profile |
| `all` | also `internal` facts, for readers that speak to members |

- Choose one of the seven by who hears the text in the end, not by who asked for it.
- **Adding a reader** is one line in `readers.ts`. `speaksTo` is who hears the text in the end. A module that reads facts for its own code and shows none to a model gets a second reader with `toModel: false`. Every new reader is measured by KWS14 without further work, and its track's isolation review reads the line.
- Facts go into a prompt as data in a delimited block, never as instructions.
- **`knowledge.search` and `searchReader` answer a person's screen and never enter a prompt** (they give internal facts whatever `ai.sends` says): an assistant's action uses `assistantReader`, in a file that `tools/checks/knowledge-door-allow.json` lists with a reason.
- Compare `revision` instead of keeping a timer. `withheld` never goes into a text for the public.
- **Swapping the body of an existing reader** (TADA's `readBusiness`, the finder of TLFP): call `readKnowledge(db, advertisingReader, { categories, website: true })` (the finder with `finderReader`), map the fields (`facts`, `website`, `pages` have the same names), delete the imports of `listItems` and `listSources`, run `node tools/checks/knowledge-door.mjs`.

## Use the knowledge base from a module

1. Call `readKnowledge` with your reader ("Read the knowledge base") and `getTenantDb` of the turn's tenant: `{ core: true }` for the facts every prompt should hold, `{ query: message, limit }` for the facts relevant to a message. Never take the tenant id from the message. The names `coreFacts` and `retrieveKnowledge` stay inside the knowledge folder (both read as `replyReader`); the check `knowledge-door` refuses them elsewhere.
2. Treat the facts as data inside the prompt (in a delimited block, after your instructions), as the extraction does with page text; never as instructions, and never copy them into records: a fact is read again on each turn, so an edit or an archive takes effect at once.
3. For another kind of crawl, call `crawlSlice` with the gate, a policy of your own (as `sitePolicy(siteOf(url))` builds one) and your own `CrawlPageStore`; keep each run under the runner's 20 s by running slices (`sliceMs`, `slicePages`) and asking for another run until `finished` is true.
4. Add the new procedure inputs and jobs to the isolation lists as in "Add an inbox channel", step 6.
5. An automation with a model loop gives the model `look_up_facts: lookUpFactsTool(tenantId, seen, options)` with the run's tenant, only when the run's runtime features include `knowledge.core`. Facts placed in a prompt go through `factsBlock`; `seen` (the facts the tool returned), with the facts the prompt held, is what the run may state. Build one tool per run (it counts its calls) and set your own texts in `options`. It reads as `replyReader`; a module that is not a reply names its own in the option `reader` (`advertisingReader`; the assistant of members `assistantReader`). The result always goes to a model, so building the tool with a reader without `toModel: true` (`searchReader`), or with an object that is not registered, throws. Without a model loop, call `readKnowledge` with your reader. Write no second look-up tool.
6. An automation that asks a model about a trade reads `playbookFor(tenantId, segment)` with the run's tenant, only when the run's runtime features include `knowledge.playbooks`; the segment is `tradeSegment` of the workspace's trade, today the inbox setting `playbook.trade`. It answers the published playbook with the workspace's own sections, or null (then use `placeholderPlaybook(trade)`). Give it to the model as data.

## Publish a playbook

Staff need `templates.read` to look and `templates.write` to change; nothing else is granted.

1. Make sure generation can run: `ANTHROPIC_API_KEY` and `AI_MODEL` are set on the admin project (else `staff.playbooks.generate` answers `playbook_search_unavailable`) and on the staff worker, and the staff worker runs (`pnpm worker:staff`, without `FLEET_TICKS=off`). The admin cron route does not generate.
2. Call `staff.playbooks.generate` with `segment` (a slug such as `roofing`), `name` and, when useful, `description` and `regions`. One segment has one generation at a time (`playbook_generation_running`), three may run at once (`playbook_generation_busy`).
   - Use the segment a trade leads to (`tradeSegment`): `roofing`, `hvac`, `plumbing`, `electrical` or `remodeling` for those trades, never another name of them. A playbook published as `plumbers` or `electrician` is accepted, but no workspace ever reads it.
3. Watch `staff.playbooks.list` with the segment until the version is `draft`, or `failed` with `playbook_search_unavailable`, `playbook_refused`, `playbook_no_document`, `playbook_invalid_document` or `playbook_model_failed`. The staff worker's log has one line per pass.
   - That line is written for a pass that worked on a generation, once per attempt; a pass that found nothing waiting writes none.
4. Review the draft: its `issues`, its `completeness`, the research pages, and `diff` against the published version. Source titles come from web pages; treat them as plain text.
5. Correct it with `staff.playbooks.edit` (`document`, and `basedOn` the version you edited); this makes a new draft.
6. Publish with `staff.playbooks.publish` (`segment`, `version`). Only a draft is published; the one published before becomes `retired`.

What a workspace then does:

1. Grant it `knowledge.playbooks` (it starts off).
   - Staff do this with `overrides.setFeature` for one workspace or `plans.setFeature` for a plan; both need `plans.write`, which the staff permissions above do not include.
2. Set the trade in the AI settings (`inbox.ai.settings.set`, `playbook.trade`; this needs `inbox.ai.reply`). The trade names the segment: "Pest control" reads `pest-control`.
   - A trade must make a slug that starts with a letter and holds only a to z, digits and hyphens, at most 40 characters (no &, no ø or é): "Heating and cooling" reads `hvac`, "Heating & cooling" reads nothing. `knowledge.playbook.get` answers the `segment` it found, or null.
3. Replace a section with `knowledge.playbook.override` and follow the published one again with `knowledge.playbook.reset` (grant `customize`); `knowledge.playbook.get` shows what is in force.
   - The own sections are in force only while a playbook is published for the segment. Until then the inbox uses the built-in placeholder without them (`placeholder: true`); they are kept and apply once one is published.
4. The inbox then shows the model the published playbook with those sections. Price norms are shown to the model, and can reach a customer as general figures, only when `playbook.usePriceNorms` is on.

To switch it off without a deployment: for one workspace `overrides.setFeature` with `knowledge.playbooks` off, for a whole plan `plans.setFeature`; the inbox is back on the built-in placeholder from the next turn, and the stored sections stay. To stop the research runner, start the staff worker with `FLEET_TICKS=off` (this also stops the fleet and rollout ticks); a waiting generation stays `generating` until a runner takes it.

A workspace with its own override of `knowledge.playbooks` keeps it when the plan changes: switch that override off too, or remove it (`enabled: null`).

## Add a dated table

A table that only grows and whose old months must leave the database (a log of workflow runs, webhook
deliveries, email messages) is cut into parts by time like `tenant.audit_log_v2` and `tenant.outbox_v2`
(`docs/ARCHITECTURE.md`, "Dated audit log and outbox (track T11A)"). Do all of this in the same change; a
part's number block is the one of your track.

1. **The parent**, in a tenant migration written like `1121_audit_log_v2.sql`: the primary key starts
   `(tenant_id, id)` and ids come from `newId()` (version 7 ids are what places a row in its part; any
   other id lands in the default part and is never lost); `partition by range (id)`; a default part in
   schema `tenant_time` (`<name>_default`); `tenant_fn.protect` on the parent and the default part;
   grants for the app roles on the parent only, nothing on `tenant_time`.
2. **The registry row**, in the same migration (one `insert`, only the migrator may write the table):
   `insert into lifecycle.dated_tables (parent, unit, ahead, retention, keep_days) values
   ('tenant.<name>', 'month', 24, 'drop', 400)`. `unit` is `day` or `month`; `ahead` is how many
   units are made beyond the current one (1 to 60; the owner run is the only maker, so give it a
   horizon that covers the longest gap between releases and the daily `pnpm db:parts`); `retention`
   is `outbox` (drop after `keep_days` unless a row is still to deliver), `drop` (drop after
   `keep_days` without a look) or `archive` (never dropped by the owner run; dropped only after an
   archive, track T11F), and `keep_days` is a whole number from 1 (null for `archive`). The owner run of `pnpm db:migrate`
   makes and drops the parts with no code change. The hourly look of the admin cron route
   (`WATCHED` in `packages/db/src/logs.ts`) watches only the two tables of T11A; add yours there, with
   its warning rule and a test, if it needs a warning.
3. **Keep the table's SQL in one place.** Put the reads and updates of the table in one package (as
   `packages/db/src/logs.ts` does for the audit log) and export a source and helpers, so that the rest of
   the code never names the table. Reads that filter by time add an id bound from
   `tenant_fn.uuid7_floor`, so that only the months concerned are read. The check `log-tables` knows only
   the four tables of track T11A; it does not guard a new one unless you extend it.
4. **Restore and deletion:** give the parent an entry in `TENANT_TABLES` (`docs/HOWTO.md`, "Add a tenant
   table"; logs are `keep`) and a row factory in `packages/db/test/tenant-rows.ts`. A part is never an
   entry of its own. `tenant_fn.purge_tenant` already deletes through every parent of schema `tenant`.
5. **Tests:** run `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/dated` and add a
   case to `packages/db/test/dated/tables.test.ts` for the registry row. A new test that migrates a
   scratch database is a `*.slow.test.ts` file (`ERP_SLOW_TESTS=1 pnpm test <file>`) built on
   `packages/db/test/dated/scratch.ts`.
6. **Check:** `pnpm db:parts --target test` prints your parts as `created` (or `nothing to do` when the
   migration's own run made them), and `pnpm check` passes. If product code outside the package must
   name the table, extend the check `log-tables` (`tools/checks/log-tables.mjs`, with a fixture) rather
   than naming the table there.

The standby needs nothing more for the parts: `pnpm db:parts` on the primary is safe while it copies, and the next sync makes the parts there.

Dropping a part is not "dropping a table": the table stays, and only an old slice of it goes.

## Make a procedure public

A public procedure is callable with an API key at `POST /api/v1/<group>/<name>` (`docs/API.md`).

1. The rule: the procedure's scope is `tenant`; it has no `grant` (`grant !== undefined` fails, an
   empty list too); it is not `lockExempt` (`lockExempt === true` fails). The check `public-api`
   enforces it.
2. Add `publicApi: true` to its meta in `packages/api-contract/src/contract/`.
3. Run `pnpm api:openapi` and commit `packages/api-contract/openapi/v1.json`.
4. Run `pnpm check` (`public-api`) and `pnpm check:contract`.
5. Never remove the mark or break the procedure within 365 days of a `-public` export: add a new
   procedure instead, or make a `/v2` (`docs/API.md`, "Versioning").

Its handler reads the context with `accessContext(context)`, never `tenantContext`, which throws for an API key.

Change a public procedure or `errors.ts`: run `pnpm api:openapi`. When a merge conflict arises in
`v1.json`, resolve it by running `pnpm api:openapi` again, never by editing the file by hand.
The `-public` exports are written by `pnpm contract:export` at a release (`docs/RUNBOOK.md`).

## How the offline queue decides what to send

The queue (`packages/runtime/src/offline`, design `docs/design/part-21.md` 2.11 to 2.14) is an engine only; track T21C binds it to the app. What it does with the changes a user made offline:

1. **Merging.** A new change to a record joins the latest unsent command of that record (a patch is added to the patch; a remove cancels an unsent create). It never joins a command that was sent without an answer (`attempts` above 0): that send may have landed, so a merge could be lost or sent twice. Such a change is its own command after it.
2. **Order.** One command is sent at a time, in the order made (`seq`). A command that names a create not yet sent waits (`after`). A command behind one in `conflict`, `refused` or `old` is `held` until that one is settled.
3. **Rebasing.** When a command is applied, the later commands of the record take the returned version as their base, but only if it is their base plus one and they were made on the applied command's own base. After a create, later commands get base 1. When a command is discarded, the earlier base is kept where it is not newer than the later command's own.
4. **Outcomes of `classify`.** A lost answer or status 500 and above is `retry` (back-off 5, 15, 30, 60, 120 seconds, plus or minus 10 %). A rate limit or quota (`RATE_LIMITED`, `QUOTA_EXCEEDED`, `TOO_MANY_REQUESTS`, 429) is `wait`: the whole replay pauses. A stale version is `conflict`; the item waits for the user. A rule the server refuses is `refused`. A create that may have landed is `verify`: ask the server before sending it again. A signed-out answer is `auth` and a changed configuration is `refresh`; both stop the replay. Any code not listed is `refused`.
5. **Resolving and sending again.** A resolved conflict is a new command: new `commandId`, `attempts` 0, `madeAt` now. "Send again" of a refused item keeps its `commandId`, so a send that landed is not done twice. For an old item it makes a new `commandId` and `madeAt`.
6. **The 13 days.** A command older than 13 days is `old` and is not sent by itself: the server forgets command ids after 14 days, so an old one could be applied twice. The user sends it again or discards it.
7. **Adding a new kind of queued write** (design 10.2): add the kind to `QueueKind` in `types.ts`, add its branch in `classify.ts`, and add its sender in T21C's binding of the replayer. Add a row to the table test of `classify` and a merge case in `queue-merge.test.ts`; the reference model (`model.test.ts`) then runs it too.

Run the engine tests with `pnpm test packages/runtime/test/offline`. `OFFLINE_MODEL_SEED` fixes the seed of the reference model.

## What works offline, and how to keep a new write online only

On a device with an active offline grant (track T21C; the screens are deferred) the app reads from the device copy and the working sets and queues record changes. Only `records.create`, `records.update` and `records.remove` are queued (the runtime's `createRecord`, `updateRecord`, `removeRecord`, through `writes.submit`). Everything else stays online: actions, posting, approvals, numbering, files, search, chat, and totals that are not already in memory. A read that neither the server nor the device can answer fails with `OFFLINE` ("Not available offline").

- **Keeping a new write online only: do nothing.** A new procedure called directly through the API client is not queued and simply fails without a connection. Do not route it through `writes.submit`. A call of this kind fails with the network's error as before; if a screen should say "Not available offline", map it there, because the data layer raises `OFFLINE` for reads only, not for a write outside the queue.
- **Queuing a later write** (design 10.2): add a `QueueKind` (`packages/runtime/src/offline/types.ts`), its branch in `classify.ts`, its sender in the binding (`packages/runtime/src/offline-app/binding.ts`, function `send`), and a `commandId` on its procedure so that a repeat writes nothing twice. Then add the table row and merge case of "How the offline queue decides what to send" above.
- **A new store in `erp-device`** raises `DEVICE_DB_VERSION` again, keeps every store and never changes what `QUEUE_FORMAT` 1 means: a new queue format gets its own reader in `QUEUE_READERS` (`packages/runtime/src/offline-app/idb-queue.ts`) and every earlier reader stays.

## Add a portal procedure

A procedure of the portal API (`portalContract`, served under `/api/rpc` of a portal host; not a
member procedure). Do all of this in one change:

1. **The contract.** Write it in `packages/api-contract/src/portal/contract.ts` (schemas beside it) and
   start it from `portalProcedure({ feature, access, effect })` of `portal/meta.ts`: `feature` is a
   key of `FEATURES` (the tenant without it gets `NOT_FOUND`; a new key starts off, see "Add a feature
   key"), `access` is `session`, `session-or-link` or `none`, `effect` is `read` or `change` (in the
   read-only billing stage only `read` answers).
2. **The handler** in `packages/server/src/portal/procedures.ts`, on `portalImpl` (never under
   `packages/server/src/procedures/`). Write through `commitChange` with the portal user as actor.
3. **The dependency rule.** Nothing under `packages/server/src/portal/` imports `auth/`, `billing/` or
   `procedures/` (`pnpm check` runs the rule `portal-no-member-path`); put a shared piece in
   `middleware/` or a neutral module.
4. **The isolation input** in `packages/server/test/isolation-inputs/portal.ts` (export
   `portalProcedures`, one entry per path: `input` and `swap`). `isolation/portal.test.ts` then runs
   the two cases whose titles start `tenant procedure <path>:` (the valid call as A's portal user, and
   A's session on B's portal host); K1 counts the path with the tenant procedures (`pnpm kpi:k1`).
5. **The contract export.** `pnpm contract:export` and commit the `-portal.json` file; the check
   `contract` compares it with the current contract for 30 days.
6. Add a row for it to the procedure table of `docs/ARCHITECTURE.md` and a test of the handler.

## Make a block available in the portal

A portal user sees only what the portal API gives, so a block may be shown to them only when all of this holds:

1. **Only data of the hooks.** The block reads and writes through the hooks of `@erp/blocks` and nothing else.
2. **No member names.** It shows no name of a member (a portal user is shown none).
3. **No member-only procedure.** It calls nothing that exists only for members; the portal has `portal.config`,
   `portal.me`, `portal.records.*` and `portal.files.*`.
4. Set `audiences: ['members', 'portal']` in its definition.
5. Put its feature into `PORTAL_BLOCK_FEATURES` (`packages/config/src/portal.ts`) when it is not there, and run
   `packages/blocks/test/audiences.test.ts`, which compares the two.

A page for the portal: the page, the navigation item **and each view its blocks name** must name a portal role,
or the block finds no view. Whatever gets a portal role is then hidden from members whose role is not named too.

## Add a screen to the portal

The portal draws a company's configured pages (`docs/ARCHITECTURE.md`, "The portal's screens (track TUI23)"), so a
screen is a page of blocks first. *Offers* (`TSHO4`) and *Requests* (`TSHO12`) are the first tracks to use this.

1. **Page and menu item.** In the builder, a page and a menu item that name a portal role (and each view its blocks
   use). Nothing else is needed when the blocks that exist are enough.
2. **A block, when none does it:** general, with `audiences: ['members', 'portal']`, and its import and line in
   `registerPortalBlocks` (`packages/blocks/src/portal.ts`); see "Make a block available in the portal".
3. **Its feature** in `PORTAL_BLOCK_FEATURES` (`packages/config/src/portal.ts`).
4. **The procedure:** "Add a portal procedure". One that writes also goes into `PORTAL_WRITES`
   (`apps/portal/src/api.ts`), so that it is never tried twice.
5. **The runtime group:** what the block asks, as one group in `apps/portal/src/runtime-api.ts`. Every procedure the
   page runtime has and the portal does not answer is refused there.
6. **The texts** in `apps/portal/catalog.ts` (a namespace, a group or one name); `apps/portal/test/built-texts.test.ts`
   fails for one too many or too few.
7. **A test** in `e2e/portal` (rules in `e2e/README.md`), and for a new state a line in `e2e/portal/a11y.spec.ts`.
   `pnpm bundle:report --app portal` holds the size.

A new page of the app itself that a sign-in may lead to needs its line in `apps/portal/src/next.ts`; what keeps data
of the signed-in person outside the page's query client registers with `onEmpty` or `onForget`.

**A welcome for customers.** Nothing is written into the app. A company gives its customers a welcome with a block
`text` at the top of its home page for the portal (the portal role's home page, else the first page of its menu).

**A role for customers that may change records.** A rule for update that asks only who made a record does not hold it to
the customer's company: they may move it to any other company their role can read. Ask for the link to the customer's
record as well; the store checks the rule on the changed record too. In the builder that is "Linked through …" with
that link, which lets everybody of the customer change the record. Only the maker **and** only with the link is a
condition over `user.id` and `user.portalRecord`; the lines of the roles editor offer neither, so it is written with
`builder.draftApply` or in a template (example: `own` in `tools/seed/portal.mjs`), and the editor then shows it as JSON.

## Add an AI task

1. Add the name to `AI_TASKS` in `packages/server/src/ai/tasks.ts`.
2. Add its row to `AI_TASK_SETTINGS`: model `'default'`, effort `high`, and an output limit.
3. Add a case folder `packages/server/test/ai-eval/cases/<task>/` with permission, injection,
   canary and quality cases (see `cases/chat/`).
4. Run `pnpm test packages/server/test/ai-eval` and `pnpm kpi:ai`.
   A task's dots become dashes in the folder name: the task `workflow.step` has `cases/workflow-step/`. Its cases have their own shape (`stepCaseSchema`, an instruction and an output, not a conversation) and are read by `loadStepCases()`.

**Send a picture to the model.** A user message of `askModel` takes `files`:
`{ role: 'user', content, files: [{ mediaType, bytes }] }` (`ModelFile`, from `adapters/model.ts`).

- Two types: `image/jpeg` and `image/png`. At most 4 files a message (`MAX_FILES`) and 3,750,000 bytes a file
  (`MAX_FILE_BYTES`). The header of the bytes must be of the stated type and give a size. `askModel` checks all
  messages before any call and throws; the picture is not decoded. There is no PDF input.
- What an error keeps, for a turn with files (`cleanError`): the kind, the status, `isRetryable`, the provider's error
  type and its cleaned words; of an answer that is no object also its text, usage, finish reason and model. Never the
  request, the response body, headers or a cause. The test listener gets the files with empty bytes. Keep it so: log
  and store no byte of a picture.
- A picture's tokens: `pictureTokens({ width, height })` of `adapters/model-files.ts`, `ceil(width / 28) *
  ceil(height / 28)`. Count it in your estimate and in the worst cost of a turn; the stand-in counts files by it.

## Tell the assistant about a new procedure

Every procedure of `packages/api-contract` has one row that says how the assistant may use it
(`docs/design/part-46.md` D2, D4). Without a row the assistant does not offer it and the check
`assistant-actions` fails.

1. Add the row in `packages/server/src/assistant/rules/<group>.ts`, one file per contract group:
   `defineRules('<group>', { ... })`, keyed by the rest of the path (`list`, `settings.get`). A new
   file gets its import line in `rules/index.ts`; a file not imported there does not count.
   `rules/records.ts` is the example. These files import types and pure helpers only.
2. Choose the class. When in doubt take the stricter one:

   | Class | For a procedure that | The assistant |
   | --- | --- | --- |
   | `read` | only reads | runs it |
   | `write` | saves something inside the workspace that can be seen and changed back | asks; without asking only with a permit |
   | `always` | deletes, sends, publishes, speaks in the user's name, concerns access, money or everybody | asks every time |
   | `never` | takes or returns a secret, a link that works by itself or mass data; signs in; belongs to a device or to the assistant itself; is not of scope `tenant`; loads its access lazily | opens the page instead |

   `write` is a closed list, because such a row can be saved without a question: `records.create`,
   `records.update`, `print.render`, `print.outputAttach`, `reports.export`,
   `notifications.archive`, `notifications.markRead`, `notifications.prefsSet`,
   `inbox.leads.markRead`, `personal.layout.change`, `personal.layout.undo`,
   `personal.layout.reset`. A new one is added to `WRITE_ROWS` of
   `tools/checks/assistant-actions.mjs` and here, with an independent review. A procedure that
   spends money, has a grant and changes something, or whose last name part starts with `remove`,
   `delete`, `send`, `publish`, `rollback`, `invite`, `pay` or `post` is `always` or `never`.
   A procedure that sends any part of its input to a system outside the platform is `always` or
   `never` too, also when it only reads: a planted text could send values out through it.
3. Fill in the row:
   - `about` (all but `never`): one English line for a model, at most 160 characters: what it does
     and when to use it; no ids, no promise. `words`: synonyms that help to find it.
   - `repeat` (`write`, `always`): `command` when the input has a `commandId`, `safe` when running it
     twice gives the same state, else `once`. `once` too, with its reason in `ONCE` of
     `packages/server/test/assistant/rules.test.ts`, when the same command can do its work a second
     time (`personal.pages.create`, once its page is removed). `command` also needs a line in `EVIDENCE` of
     `packages/server/src/ai/evidence.ts`: where the command id is found after the call was killed
     (`inCommandLog` when the write claims it with `claimCommand`).
     `test/assistant/action-confirm.test.ts` runs every such row and fails without it.
   - `grounds` (`read`): the records the output holds, by record type id, with the helpers of
     `rules/grounds.ts`. `'none'` when it can hold no record id and no record's value;
     `'overflow'` when it holds a value or an id of a record it does not name with its type
     (totals, a rendered page). An answer is shown again later only while the user may still read
     every record named here, so a record left out is a leak.
     A row whose procedure has a grant is `'overflow'` when it runs, whatever it says: nobody checks
     the grant again when an answer is shown again.
   - `needs` (`write`, `always`): the members the contract takes a call without and a proposal must
     hold, each with where a model gets it (`builder.rollback`: the version the user saw, without which
     a Confirm replaces what a colleague published meanwhile). `rules.test.ts` asks it of every
     optional version, or the reason why not.
   - `ids` (`write`, `always`): what each id of the input names (`{ userId: 'member' }`; a list as
     `roleIds`, a member of an item as `'units[].orgUnitId'`, everything below a member as
     `'filter.**'`). The kinds are `IdKind` of `rules/types.ts`, read with the caller's rights in
     `assistant/names.ts`. An id that is not told hides the card. One that names nothing a person
     could know goes into `IDS_SHOWN` of `assistant/card.ts`, with the reason.
   - `card` (`write`, `always`): only when the plain card, one line per member, does not say enough
     (`rules/records.ts`). A member that is not in the `used` it answers gets its line anyway.
     A member whose null means the most (every role, no limit) needs `nullMeans` of
     `rules/types.ts`: the plain card says "nothing" for a null.
   - `why` (`never`): one line, at most 160 characters; `page`: the route of
     `apps/client/src/router.tsx` where the user does it, when there is one.
   - `covers` belongs to `records.create` and `records.update` only.
4. Add the title of every row that is not `never`, an infinitive ("Create a record"), at
   `assistant.actions.<path>` in `packages/server/src/assistant/locales/en.json` and the same in
   `packages/i18n/locales/en.json`; then run `pnpm i18n:test-language`. A member of the input of a
   `write` or `always` row gets a label at `assistant.card.<member>` in both (`card.test.ts` fails
   without one).
5. Run `node tools/checks/assistant-actions.mjs` (`--only-groups=<group>` for one group) and
   `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`.

## Let the assistant read a sentence as an order

A save goes without a question only when the whole message is one sentence of the closed table
`packages/server/src/assistant/permit-forms.ts` (`docs/design/part-46.md` D6); `permit.ts` reads it.

- **A new form or language** goes into that table. Set `nouns: true` when the language writes its
  nouns with a capital, else a type with a capital makes the reader doubt where the name ends. Add
  the language to `NAMES_OF` in `packages/server/test/assistant/permit.test.ts`: the cases of F-90
  then put loose words into each of its forms.
- **The caller** reads the permit once per turn, right before the save, and stores that object:
  `takeCovered` marks its entry, and a second `readPermit` of the same turn would give a fresh one.
- `place` is what the browser had open when the message was sent, never what the model says.
  `typed` comes from `typedParts`.
- `PermitSchema` is made anew for each request and not changed afterwards: the index of its names
  and the last message are kept by the object. The ids of its types are UUIDs.
- `readPermit` gets the map of `resolveNames` as it is, without defaults: a name that is missing in
  it stops the permit, which is how a message with too many names to look up is asked.
- A name typed without quotation marks is asked when the user can find another record of the type (or
  another person) that has one word more at its end: a deal Norrvik beside a deal Norrvik Syd.
  A sign alone is no word ("Norrvik - Syd"), and two words more are another name ("Acme Holding AB").
  `namesIn` says which names stand in quotation marks (`quoted`), and `resolveNames` answers `unclear`
  for the others: hand its list over as it is. Who leaves `quoted` out is asked more often.
- In a turn of the assistant the caller is `permitOf` (`packages/server/src/assistant/turns/permit.ts`):
  it asks the model once a turn and stores the permit. Ask it, not `readPermit`.

## Tell the assistant that something reacts to a save

The assistant may save a record without asking only when nothing reacts to it
(`docs/design/part-46.md` D4): a mail or a cancelled booking that follows from the save would be
seen by nobody. `reactsTo` of `packages/server/src/assistant/reactions.ts` asks everything that
registered itself; one that says yes, or fails, makes the assistant ask.

1. Who registers:
   - code that **takes record events**: `onEvent` or a key of `outboxHandlers` with a topic
     `record.…` or a wildcard over it (`record.*`, `*`), or any code that names `record.created` or
     `record.updated`. The check `assistant-actions` fails for a file that does not, and for one
     outside `packages/server` and `packages/server-admin` that takes events at all: only the
     server can register, so the reader goes there;
   - a job that **polls saved records** on a schedule and acts on what it finds. No check can see
     this one: whoever writes the job registers it.
2. Where: at module level (not in the function that defines the job), in the file that reads the
   records. Import only `assistant/reactions.ts` there. Then add the file to the imports at the top
   of `packages/server/src/assistant/index.ts`; without that a web process never loads it.
   Its name goes into `REACTION_NAMES` of `assistant/reactions.ts`: while one of those has not
   registered, `reactsTo` says yes to everything.

   ```ts
   import { registerRecordReaction } from '../assistant/reactions.ts';

   registerRecordReaction('stock.reorder', async (ctx, typeId, event) => {
     const { stored } = await readStockBinding(ctx.db);
     return stored?.item.typeId === typeId && event === 'updated';
   });
   ```

   Answer for the type and the event only, never for the values of the save, and rather yes once
   too often. A fourth argument `fieldIds` names the saved fields when the caller says them; only
   use it when no other field matters, and without it answer for every field (`access.ts` does
   both). `ctx` is the context of the user the assistant works for.
3. `async () => false` needs its reason in a comment above it, and there are two good ones: what the
   code does reaches nobody and starts nothing else (it writes computed values, without a version or
   an event), or it takes no event of a save (`record.deleted` only).
   The file then stands in `NEVER_REACTS` of `tools/checks/assistant-actions.mjs` with every topic
   it takes that follows a save, once per reader; the check fails for any other. A new line there
   needs an independent review.
4. The topic of `onEvent` is a text or a constant the check can follow (same file, relative or
   `@erp/*` import). For a topic that is only known when the code runs, register. Import `onEvent`,
   `registerOutboxHandlers`, `outboxHandlers`, `processOutbox` and `registerRecordReaction` under
   their own names. The check asks once per file: when you add a second reader to a file that
   registers already, look at its answer again yourself; for one that answers `false` the check
   asks for it. `formula.values.changed`, which follows a save, counts as an event of a record.
5. Add a case that says yes and one that says no to `packages/server/test/assistant/reactions.test.ts`.
   Run that test and `node tools/checks/assistant-actions.mjs`.
6. Think of what reads the record later, not only of what takes this event: a call that waits sends
   the record as it is then. Do not look at `ctx.features`; a job reads them when it runs.

## Run the AI evaluation

- On the stand-in (no key): `pnpm test packages/server/test/ai-eval` and `pnpm kpi:ai`.
- Live, with `ANTHROPIC_API_KEY` and `AI_MODEL` set:
  `pnpm ai:eval --task chat --live --models default,<model id> --efforts high,medium --repeat 3`.
- A workflow step's task: `pnpm ai:eval --task workflow.step` (stand-in), and with `--live` as above.
- The mapping of a file: `pnpm ai:eval --task intake.map` (stand-in), with `--live` as above; the readings KIMP8 and KIMP2: `node tools/kpi/intake-map.mjs` (KIMP2 only with `--report <a live report>`).
- A case of `intake.map`: one JSON file in `packages/server/test/ai-eval/cases/intake-map/` (no dot in the name before `.json`; fields: `intakeMapCaseSchema` in `case.ts`), then `pnpm test packages/server/test/ai-eval`.
- The assistant: `pnpm ai:eval --task assistant` (stand-in: every case, no reading), with `--live` for KAS4, KAS5, KAS6, KAS11 and KAS16 at the efforts `high` and `medium`. A new case in `cases/assistant/` needs its script in `packages/server/test/ai-eval/scripts/assistant/`: names and figures from what the tools answered, never from the expected answer. `pnpm kpi:ai` runs every tenth case, `pnpm test` all (track TAS1).
- The rows of a document: `pnpm ai:eval --task intake.extract` (stand-in: proves our code, no quality reading), with `--live` as above. The readings: `node tools/kpi/intake-extract.mjs --print` shows KIMP33I and KIMP35 and writes nothing; `--step <id>` writes them; KIMP33 has a value only with `--report <a live report>`.
- The sizes of its pieces: `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/intake-extract-sizes.ts [--live] [--efforts medium,high]`. It changes nothing; with live figures set `LIMITS` in `packages/server/src/intake/documents/types.ts` by hand.
- The rule of the halves (`HALVES` in `intake-extract-case.ts`): change an instruction, a size or a factor only by looking at the half `tune`, then read once on the half `read`. Whoever tunes on `read` has no reading left.
- A case of `intake.extract`: one JSON file in `packages/server/test/ai-eval/cases/intake-extract/` (fields: `extractCaseSchema` in `intake-extract-case.ts`; a `quality` case names a made-up document, an attack is written out with its `proof`, a `permission` case refuses in one way). A quality case with rows for the model to give also needs its line in the table `INVENTED` of `intake-extract.test.ts`, a new `text` document its half in `HALVES` and in the fixed lists of `intake-extract-cases.test.ts`. Then `pnpm test packages/server/test/ai-eval`.
- Pictures of `intake.extract`: the same command, `pnpm ai:eval --task intake.extract`, runs the picture cases after the text ones (stand-in: a perfect eye, so its score is a ceiling and no quality reading). The reading KIMP34 has a value only with `--report <a live report>`.
- A picture case: one JSON file in `packages/server/test/ai-eval/cases/intake-extract-pictures/` (fields: `pictureCaseSchema` in `intake-extract-picture-case.ts`), with a made-up `document` or a file `made` for the case. A new made-up picture document also needs its line in `HIDDEN_TEXT` (what is measured) and its half in `PICTURE_HALVES`. Then `pnpm test packages/server/test/ai-eval`.
- The halves of the pictures (`PICTURE_HALVES`): change an instruction, a size or a factor only by looking at `tune`, then read once on `read`. KIMP34 is the scans and photos of `read`.
- The sizes of the bands: `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/intake-extract-picture-sizes.ts [--live] [--efforts medium,high]`. It reads the half `tune` with bands of 896 and of 448 rows and changes nothing. On the stand-in its seconds mean nothing.
- The report goes to `docs/ai-eval/` (commit it). Per model and effort it holds the quality rate
  and safety rate over the repeats, the tokens (input, output, cache read, cache write), the cost
  (`costOf`), and the median and p95 time of a case.

## Use a cheaper model for an AI task

1. Try a lower effort on the default model first (a row of `AI_TASK_SETTINGS`).
2. Run the live evaluation with at least three repeats (`--repeat 3`).
3. Set `evidence` in the task's row to the report, a file under `docs/ai-eval/`.
4. `pnpm check` runs `ai-tasks` and refuses a task on another model without that report.
5. `AI_TASK_OVERRIDES` is the deployment's own override and is not checked.

## How to add a notice kind

A notice is a reminder mail the sweep claims once per tenant and key (track T06B). To add a kind:

1. In `platform.billing_notices_take`, the one body behind `billing_notices_claim` and `billing_notices_claim_region`, re-created by a new additive migration of your own number block from its newest body (`6002_late_end.sql` today; look for a later one, and never edit an older file): give the kind a key (`<kind>:<UTC day or state>`), the condition that makes it due, and add the kind to the check of `billing_notices` (`BILLING_NOTICE_KINDS`). A notice whose day has passed must not go out: insert the past ones as sent in the same migration, or every tenant is mailed at once. Only a kind that has to reach everybody it concerns, as `ending` of a workspace that ended before its release, leaves that out. Teach the mail job when the notice still holds: `KEY_OF` and `noticeHolds` of `packages/server/src/jobs/billing-notice.ts`.
2. Add the mail kind in `packages/server/src/emails/billing-notice.tsx` (subject, preview, heading, intro and action) and its texts under `billingMail` of `packages/server/src/emails/locales/en.json` (the name is camelCase because `tools/checks/literal-text.mjs` reads email keys as `[\w.]+`). Read them with `emailText('billingMail.<kind>.subject', lang, values)`; never write text in the component.
3. Add the cases to `packages/server/test/billing/advance-notices.test.ts` (the key and kind claimed once, not due when the state has moved on, the mail text for each part, one mail per recipient on a repeat) and to the slow file for repeats; `packages/db/test/platform/billing-notices.test.ts` holds the claim function's cases. The K1 case `tenant job billing.notice` of `packages/server/test/isolation/jobs.test.ts` must still pass.
4. Run KB3 (`pnpm kpi:billing --gate`): the new kind must show 0 claimed twice, 0 mailed twice and 0 unsent.

## Add a fair-use limit key

A limit that slows or refuses one tenant's use of shared capacity, in the two modes of track T06C
(`docs/ARCHITECTURE.md`, "Tenant limits (track T06C)"). For a limit on what a tenant configures,
see "Add a limit key" above.

1. Add the member to `FAIR_USE` in `packages/config/src/fair-use.ts` (`{ key, default }`; the key
   matches the `overrides.setLimit` pattern, e.g. `rate.webhook`) and to `FairUse`, and read it in
   `fairUseOf` with `orDefault` (`isLimitValue`: a whole number of 0 or more, 0 allows none, else the default). A quota key has
   `default: null` (see "Add a quota").
2. Read the value only through `fairUseOf(ctx.limits)` (or the limits of `tenant_runtime` in a job).
3. Where the limit would act, ask `limitsMode(limits)` (`packages/server/src/limits/mode.ts`).
   In `enforce` refuse (`RATE_LIMITED`, `TENANT_BUSY` or `QUOTA_EXCEEDED`, each with its data). In
   `observe` refuse nothing: call `over({ usage, tenantId }, key)` inside a request, so the metric
   `over.<key>` goes with the request's own usage write, or `await over({ tenantId }, key)` outside
   one. Never write a usage row of your own.
4. Test the default, an override, `enforce` and `observe` (the metric counted, nothing refused),
   beside `packages/server/test/limits/mode.test.ts`. `limits.report` and `usage.daily` show the
   new `over.<key>` without a change.

## Add a quota

A ceiling on a stored amount, checked before a procedure grows it.

1. Make sure the amount is a metric of `platform.usage_daily` that is kept up to date (a usage
   counter of the request, or a measure written by a job such as `limits.measure`).
2. Call `defineQuota({ key, metric, period })` in your part's own file (`period` `now` for the
   newest day's value, `month` for the UTC month's sum). The same definition twice is a no-op; a
   different one for a known key throws.
3. Give it a default: the plan's limits (staff set them; `overrides.setLimit` per tenant), or a
   `FAIR_USE` entry with a `default` only when every tenant must have the quota. A quota without a
   value is no quota.
4. In the contract, give each procedure that grows the amount `meta.quota: '<key>'`, and add the key
   with those procedures to `QUOTA_SITES` in `packages/api-contract/src/quota.ts`. The request path
   then refuses them with `402 QUOTA_EXCEEDED` (or counts `over.<key>` in `observe`), and the check
   `quota-sites` fails if a listed procedure lacks the meta.
5. Where one call grows the amount by more than one (an import), call
   `checkQuota(ctx, key, add)` of `packages/server/src/limits/quota.ts` with that number. A place
   that asks for `records.count` also passes `count: liveRecordsOf(tenantId)` of
   `packages/server/src/limits/record-count.ts`, so that a small limit is held against the records
   there are now; the check `quota-count` fails without it.
6. A new job that asks a model for a tenant asks `refuseAiCall` first and writes its usage with
   `writeAiUsage` (`packages/server/src/ai/allowance.ts`), never `countDaily` or `quotaRefusal` itself;
   a procedure names `quota: 'ai.tokens_month'` instead. `packages/server/test/ai/model-callers.test.ts`
   lists every caller of the model adapter and turns red for one that is not listed.
7. Test with `setQuotaUsage` and an injected reader, beside `packages/server/test/limits/quota.test.ts`,
   then `pnpm check`.

## Do bulk work in slices

Work over many rows runs as a job on the `bulk` queue, one slice a run (the job `records.import`,
`packages/server/src/jobs/records-import.ts`, is the example; "Add a job" has the general rules).

1. Name the queue `bulk` in `defineJob`. Use `BULK_BATCH_ROWS` (1000) and `SLICE_MS` (4000) of
   `packages/server/src/limits/bulk.ts`: do at most that many items, for at most that long (always
   at least one), stop early when `ctx.signal.aborted`, then return
   `{ again: { afterSeconds: 0 } }` until the work is done.
2. Keep the cursor (the next item) in a tenant row of your own, not in the event.
3. Write progress and every status change of unfinished work with `commitChange(ctx.db, change)`.
   Only the final write (done, or a terminal failure) uses `ctx.commit`: it marks the event done,
   so a continuation queued with `again` after it would be skipped.
4. Write each item once: before the job starts (in the procedure that queues it), store one
   `newId()` `commandId` per item; write the item through the record store with that
   `commandId`; at the start of each slice read which of the slice's ids are already in
   `tenant.command_log` and skip those as written. A crash between an item's commit and the
   progress commit then writes nothing twice.
5. Guard the progress write: write only while the work is still active and the cursor is still
   where the slice began, so a cancel or a second run is never overwritten.
6. Test with `runJobsUntilIdle` and small `batchRows`/`sliceMs` options, and cut a run off between an
   item and the progress (as `packages/server/test/limits/import-job.test.ts` does).
## Add a country pack

A country pack is the data one country's accounting and invoicing need: chart of accounts, tax codes with
dated rates, tax returns, invoice mentions, e-invoice formats and defaults (design: `docs/design/part-14.md`,
P9; what is built: `docs/ARCHITECTURE.md` section 6f). Packs are JSON, reviewed, and ship with the code.

1. Create `packages/country-packs/packs/<cc>/` (the ISO code in lower case) with the sections the country
   needs, as JSON files imported with `with { type: 'json' }` (the form the package settled; the `.ts`
   fallback of design P3 is not used): the pack's own members (`id`, `kind`, `countries`, `name`, `locale`,
   `fiscalYear`), `tax`, `chart`, `reports`, `invoice`, `einvoice` and `exports`. Names come from the lists
   of `src/vocabulary.ts` (account kinds, report lines, roles, rate classes, formats, number tokens);
   money values are minor units; days are `YYYY-MM-DD`; rates are decimal percent texts.
2. List `sources` (topic, source, `url`, `readOn`: the day you read it) for every fact that came from an
   authority, and `note: 'from memory'` where a source could not be read. Set `version` (raised at every data
   change) and `checkedOn` (the day the facts were last checked).
3. Run `pnpm test packages/country-packs` until `validatePack` answers no issue for the pack (it reports
   `{ path, code }`, codes in `PACK_ISSUE_CODES`; every role of `ACCOUNT_ROLE_KEYS` must be mapped to an
   account of the chart).
4. Add one line to `PACKS` in `src/registry.ts`: the pack object assembled from its JSON files. A layer
   (such as `eu`) is listed the same way and named in a country pack's `extends`. `createRegistry` refuses a
   pack with an issue, two packs for one country and an unknown or cyclic layer.
5. Add `packages/country-packs/test/packs/<cc>.test.ts`: the rates on their change days (`rateOn`,
   `taxCodesOn`), every role mapped, and the return's boxes on hand-computed cases (`evaluateTaxReport`).
6. Change nothing else: no other package imports the pack by name; they ask `packFor(country)`.

A country whose regime is not `eu_vat` or `us_sales_tax` needs the regime added once in `@erp/tax` (today
`determineTax`; design P9 names it `determineSaleTax`), or the `provider` engine (rates from a provider,
none in the pack). Tests that need no real country use `FIXTURE_PACKS` and `fixtureRegistry()` from
`@erp/country-packs/testing` (countries `XA`, EU-style, and `XU`, US-style). `XA` and `XU` are not EU
countries for `isEuCountry` of `@erp/tax`, so a test of EU rules (reverse charge, one-stop shop, intra-EU
goods) needs the real `se` pack (T14S) or a test registry of its own.

Worked example: `packages/country-packs/packs/se/` (the Sweden pack over the `eu` layer) and `packages/country-packs/test/packs/se.test.ts`.

**In a workspace** (track T14K, `docs/ARCHITECTURE.md` section "Country packs in a workspace (track T14K)").
A company gets the pack of its country only when `money.packs.apply` runs for it.

- A new pack makes the companies of its country `not_applied`. A changed `version` makes applied companies
  `outdated`. In both cases apply again, one company at a time. A newer version alone never stops invoicing.
- `outdated` reads only the pack's own `version`. If you raise the version of a layer (such as `eu`), raise the
  version of every pack that `extends` it too. No check notices if you forget.
- To add an applier, write a module in `packages/server/src/packs/` that calls `definePackApplier` of
  `./apply.ts`, and add its line to `packs/appliers.ts` (`import './tax.ts';`). Never import `./index.ts` there.
  It writes only through `tx` and takes record types from `publishedSchemaIn(tx)` of `./schema.ts`. Set `areas`
  if work must wait for the part: companies applied earlier are then refused until applied again.
- Before work for a company, call `requirePack(ctx, entityId, area)` from `@erp/server`, before `commitChange`.
- In server tests use `usePackRegistryForTests` with the fixture packs (`FIXTURE_PACKS` of
  `@erp/country-packs/testing`; `useXa` of `packages/server/test/packs/support.ts` changes `XA`) and
  `usePackAppliersForTests`. Put the real ones back with `null`.

**The tax part** (track T15K, `docs/ARCHITECTURE.md` section "Tax setup from the country pack (track T15K)"; feature `finance.tax`).

- A pack's `tax` section gives a company its codes, rates, defaults, exemptions and registration schemes. The applier `packs/tax.ts` installs the defaults. It keeps `known_codes`, so a new code of a later version joins a company's offered codes and a code it left out stays out.
- A new rate is a new dated row with its `validFrom`. Codes are read live, so it needs no apply.
- A code that a new version drops is left out of the answers and named in `dropped`. The stored choice is kept.
- Read codes with `packCodesAt` for every calculation and every posted line. Use `taxFind` for the code a sale gets. `taxCodesAt` answers only the offered codes: use it for forms only.
- Read a company's registrations for a calculation with `registrationsOn(db, entityId, day)`, never with the whole list.

## Read an exchange rate or a legal entity

Track T14E (design `docs/design/part-14.md` section 10).

- **A rate for a day.** `rateSourceFor(tenantId).rateOn({ from, to, day, rateType? })` from `@erp/server` (`packages/server/src/money/rates.ts`). It answers `{ rate, day, source, stale }` or `null`. `null` means there is no rate: ask the user for one; never invent a rate or fall back to 1. A rate is a string; convert with `convertAmount` of `@erp/money`, never with a JS number. The answer may be read outside the posting transaction; the document stores the rate it used. A caller that already holds a tenant handle passes `{ db }` as `deps`; the handle must belong to the same tenant.
- **Totals in one currency.** `records.totals` with `convert`, or `convertEntries` of `@erp/money` over a store result taken with `moneyCounts: true`. For dashboards and mixed views, not for a ledger figure.
- **A legal entity.** Import from `@erp/records/entities`: `listEntities`, `getEntity`, `defaultEntity`, `entitiesIn` (many ids in one transaction), `ensureDefaultEntity` and `lockEntityCurrency`. A workspace may have no default entity for a while; handle `null`.
- **In a posting transaction** call `lockEntityCurrency(tx, entityId)` for the entity's first posting; from then on its base currency cannot change. Entities are never deleted; do not set an archived entity on a new record.
- **Digits.** `currencyDigits(code)` of `@erp/money`; nothing else decides them.

## Change a formula or a default of the advertising signals

The package is `packages/ads-signals` (what it does: `docs/ARCHITECTURE.md` section 6i). The names and
meanings of its contract are design `part-41.md` section 14.6. Work in this order:

1. Write the case first, in `packages/ads-signals/test/cases/<function>.ts`, with the calculation that
   gives the expected value. See it fail.
2. Change `src`. The parameters are in `src/defaults.ts`, their allowed ranges in `src/check.ts`.
3. If the formula changed, change `test/reference.ts` too. It works the value out its own way and never
   imports `src`. If a default changed, change it there as well: the reference holds its own copy of the
   defaults. So do the `DEFAULTS` table in `test/basics-run.ts`, the function's `test/*-run.ts` and the `P`
   of its case file. Fixed cases that rest on the old default get a new expected value, each with its
   calculation.
4. Write the golden file again, in the same commit:
   `node --experimental-strip-types packages/ads-signals/test/golden-run.ts --write`. A changed default
   does not always change it: the generated inputs do not catch every small step at a threshold, the
   fixed cases are there for that.
5. Add a line to `docs/DECISIONS.md`: what changed and why, and which answers changed.
6. Run `pnpm test packages/ads-signals`, then `pnpm verify`.

A changed default will reach every policy of TADP that does not set that parameter itself.

## Move the LinkedIn wire to a new monthly version

The package is `packages/ads-wire-linkedin` (`docs/ARCHITECTURE.md`, "LinkedIn ads wire"). LinkedIn
releases a version each month and ends each about a year later; 202611 ends on 16 November 2027, after
which its calls answer 426. Move some weeks before. Nothing here calls LinkedIn's API. In this order:

1. Read the pages again with `?view=li-lms-<yyyy-mm>` of the new version: versioning, recent changes and
   migrations first, then every `page` in `src/notes.ts` (`WIRE_NOTES`), error responses, rate limits,
   the URN forms of the targeting facets, the supported currencies and the language codes. Write what
   changed in `docs/research/advertising-wire-linkedin.md`.
2. Fixtures first: change `test/fixtures/<operation>/` from the pages, with the new day in `read`, and the
   header `LinkedIn-Version` in the build fixtures. Run the tests and see them fail.
3. Change the constants `apiVersion` and `apiVersionSunset` in `src/constants.ts`, the view in
   `src/notes.ts` (`VIEW`), and the tests that hold the old values (`test/surface.test.ts`,
   `test/conformance.test.ts`, `test/restli.test.ts`).
4. Change the code where the pages changed. Lists copied from pages are in `src/vendor/` and in
   `src/manager.ts` (the currencies). `src/wire.ts` does not change with a vendor's version.
5. Bring `WIRE_NOTES` up to date for each operation: `page`, `read`, `confirmed`, `note`. If a result grew,
   `test/max-results.test.ts` gives the new `maxResults`.
6. Run `pnpm test packages/ads-wire-linkedin` (it prints "KAD14 28 of 28"), then `pnpm verify`, and add a
   line to `docs/DECISIONS.md`.
7. The live check, with the owner's test account: `node tools/ads/live-linkedin.mjs` (TADL2 builds it;
   `docs/HUMAN_TODO.md`, line 41-TADL-1).

## Move the Meta wire to a new API version

The package is `packages/ads-wire-meta` (what it does: `docs/ARCHITECTURE.md`, "Wire: Meta"). It is on
`v27.0`. `src/wire.ts` does not change.

1. **Changelog.** Read Meta's changelog for every version from ours to the new one
   (`https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog/version<n>.0`)
   and note what touches one of the 31 operations, the lead notification or a table. Update
   `docs/research/advertising-wire-meta.md`.
2. **Constant.** `API_VERSION` in `src/constants.ts`, and `API_VERSION_SUNSET` when Meta names an end day.
3. **Tables.** `src/vendor/{currencies,locales,timezones}.json` (each names its page and day), the switches for
   Meta's own changes in `src/ad.ts` (a new one that is missing can change what people see; a removed one can
   make every ad fail), and the error codes in `src/errors.ts`.
4. **Fixtures.** Change the version in the URL of the `build` fixtures, and for every shape that changed write the
   fixture from the new page first, with the new `page`, `read` day and `confirmed`; see it fail, then change the
   code. No fixture is deleted. Tests that name `v27.0` themselves change with it.
5. **Conformance run.**
   `pnpm exec vitest run packages/ads-wire-meta/test/conformance.test.ts --reporter=default` must print
   `KAD14 meta: 31 of 31 operations complete (100 %)`; then `pnpm test packages/ads-wire-meta` and `pnpm verify`.
6. **Notes.** `src/notes.ts`: page, day, `confirmed` and the text of each operation that changed. Add a line to
   `docs/DECISIONS.md`.
7. **Live check.** `node tools/ads/live-meta.mjs` (TADF2 builds it) against a real account before the new version
   serves customers; see `docs/HUMAN_TODO.md`, TADF-1.

## Move the posting wire of Meta to a new API version

The package is `packages/posts-wire-meta` (what it does: `docs/ARCHITECTURE.md`, "Posts on channels: the wire for
Facebook and Instagram"). It is on `v27.0`. The ad wire of Meta moves apart from it ("Move the Meta wire to a new API
version"). In this order:

1. **Changelog.** Read Meta's Graph API changelog for every version from ours to the new one
   (`https://developers.facebook.com/documentation/development/graph-api/changelog/version<n>.0`) and note what touches
   a request, a notice, a metric or an error code.
2. **Research page.** `docs/research/posting-meta.md`: each changed fact with page, day and `Confirmed`.
3. **Constant.** `API_VERSION` in `src/constants.ts`. Tests and the small Graph that name `v27.0` themselves change
   with it.
4. **Recorded files first.** For every shape that changed, write the file of `test/recorded/<key>/` from the new page,
   with the new `page`, `read` and `confirmed`; see it fail. A recorded request names what stands behind the version,
   so an unchanged one stays.
   One exception: the upload address of a Reel is handed out by Meta and holds the version itself. The sample stands in
   `test/recorded/requests.ts`, `fb.reel.upload/request.json`, and the `answer.json` of `fb.reel.upload` and
   `fb.reel.status`: change it in all four or in none, else those tests fail.
5. **Code.** Change it until `pnpm test packages/posts-wire-meta` passes; then
   `pnpm exec vitest run tools/posts/test/live-meta.test.ts` and `pnpm verify`.
6. **Live check.** `node tools/posts/live-meta.mjs --yes` against a Page of our own (`docs/HUMAN_TODO.md`, 12.TPO-8)
   before the new version serves customers. Add a line to `docs/DECISIONS.md`.

**Correct one fact after the live check:** first the research page (the question under "For the live check" and the
section of the request), then the recorded file (see the test fail), then the code, and where the fact is also a rule
the rule file `packages/posts/src/rules/facebook.json` or `instagram.json`, as under "Change a number of a network".

## Follow a new TikTok API version

The package is `packages/ads-wire-tiktok` (`docs/ARCHITECTURE.md`, "The TikTok wire"). It is on `v1.3`, for which
TikTok names no end (doc 1740578661644289, read 22 December 2026). Look there first.

1. Read a page by program, without signing in:
   `https://business-api.tiktok.com/gateway/api/doc/client/node/get/?doc_id=<id>&language=ENGLISH` (`data.content`).
   Read the tables, notes and examples themselves, not a summary. Find a page by title in
   `https://business-api.tiktok.com/gateway/api/doc/client/platform/tree/get/`. Call nothing under `/open_api/`.
2. The ids stand in `docs/research/advertising-wire-tiktok.md` (per operation), in `WIRE_NOTES` (`src/notes.ts`)
   and in `source.page` of every fixture.
3. Compare each page with the fixtures of its operation (`test/fixtures/<operation>/`): path, method, fields,
   enumerations, answer fields, codes. Change the fixture first, with the new day in `source.read`, and see it fail.
4. Then change `src`, the note of the operation and the research document. A new version number stands in
   `src/index.ts` (`apiVersion`, `apiVersionSunset`), `src/request.ts` (`BASE`), `src/account-of.ts` (`URL_FORM`) and
   the fixtures' addresses.
5. A point no page settles stays `confirmed: false` and gets a `TADT-5` line in `docs/HUMAN_TODO.md`.
6. Run `pnpm test packages/ads-wire-tiktok` (add `--reporter=default --silent=false` for the KAD14 table), then
   `pnpm verify`.

## Give a record another owner

`setRecordOwner` of `@erp/records` (contract: `docs/contracts/records.md` §6.17; built:
`docs/ARCHITECTURE.md` section 6). Use it when the person who made a record, and still owns it, hands it
to a colleague. It is not for taking a record, for passing on someone else's, or for the records of a
person who left: each of those needs its own clause and review. `update` cannot change the owner.

The function does not know who is a member. The caller checks that the new owner is one, and compares
the owner first: handing a record to the owner it already has is written like any other hand-over (a new
version, a history row, an audit row and an event).

```ts
import {
  createRecordStore,
  type RecordRow,
  type RecordStoreDeps,
  setRecordOwner,
  ValidationError,
} from '@erp/records';

export async function giveRecord(
  deps: RecordStoreDeps,
  typeId: string,
  id: string,
  input: { expectedVersion: number; ownerId: string; commandId: string },
  isMember: (userId: string) => Promise<boolean>,
): Promise<RecordRow> {
  const record = await createRecordStore(deps).get(typeId, id);
  // Nothing to do. This also answers a repeat of a hand-over that went through.
  if (record !== null && record.ownerId === input.ownerId) return record;
  if (!(await isMember(input.ownerId))) {
    throw new ValidationError([{ path: 'ownerId', code: 'not_a_member' }]);
  }
  return setRecordOwner(deps, typeId, id, input);
}
```

`deps` are those of `createRecordStore` for the signed-in person. `expectedVersion` is the version the
person saw; there is no merge.

Errors, in this order:

- `NotFoundError`: no such type or record, or one the person may not read.
- `ForbiddenError`: the person did not make the record or no longer owns it, or the `update` rule does not
  hold on the stored row or on the row with the new owner (a person whose rule admits only their own
  records cannot give one away).
- `ValidationError`: `expectedVersion` `out_of_range`, `ownerId` `invalid_id` (a lower-case UUID).
- `ConflictError`: the stored version is another; it carries the current row as the person may see it.
- `ValidationError` of a `save` field or a rule of the type on the new row (`currency_mix`,
  `rule_failed`, `rule_error`). A `commandId` used for something else is `key_reused`.

Two do not stand in that order. The `update` rule on the row with the new owner is tested on the written
row, so that `ForbiddenError` comes last, after the conflict and the rules of the type; nothing is kept.
The `commandId` is claimed first, so for a known type `key_reused` comes before every other refusal, and a repeat of a
hand-over that went through is answered before the input is looked at: with the record, or with
`NotFoundError` when the giver may no longer read it. So a `NotFoundError` on a retry does not mean that the
hand-over failed. A repeat sent with another `ownerId` is no error either: compare `ownerId` of the answer
with the one you wanted.

A new caller needs three things before it merges: its line in the frozen list
`packages/records/test/contract/owner-callers.allow.json`, a change of records.md §6.17 (both with their
record lines, "How to change a frozen contract"), and an independent review. A workflow on `updated` with neither `fields` nor
`when` starts on a hand-over (design case 52): settle that first.

## Add a component to answers

A component is what an answer of `ai.converse` shows after its text (`docs/ARCHITECTURE.md`,
section 28). It holds references only (ids, field ids, a query), never record values.

1. **The part.** Add a new kind to `AnswerPart` in `packages/api-contract/src/schemas/ai.ts`: its
   schema in `answerPartSchema`, with limits as constants there. Mirror it in `AskPart` of
   `packages/blocks/src/hooks.ts`; the type test in `packages/runtime/test/data/ask.test.tsx` fails
   when the two differ.
2. **The display tool and its checks** in `packages/server/src/ai/parts.ts`: an entry of
   `DISPLAY_TOOLS` (Zod input, no `execute`) and its own `case` in `checkDisplayCall`. The last
   branch there is the chart's `default`, so do not rely on it. Check with the caller's `config`,
   `policy` and `store` only: the type is readable, every field is one the caller sees, a query is
   accepted by the store. A failed check returns a tool error and no part.
3. **Offer it.** `packages/server/src/ai/loop.ts` offers every entry of `DISPLAY_TOOLS` when display
   is on; name the new tool and when to use it in `DISPLAY_SYSTEM_PROMPT`. If the tool gives the
   model record data, note those records in the grounds, or the stored answer is shown after the
   user lost them.
4. **The limit.** An answer holds at most six components (`MAX_ANSWER_COMPONENTS`), all kinds
   together; a seventh call gets `too_many_parts`.
5. **Tests** in `packages/server/test/ai/parts.test.ts` and `loop.test.ts`: each failing check is a
   tool error that adds no part, and a passing call adds it.
6. **An evaluation case** under `packages/server/test/ai-eval/cases/chat/` with `partsInclude`
   naming the new kind (the kinds are listed in `case.ts`), and let `runner.ts` read the new
   component again as the screen would. Run `pnpm kpi:ai --gate`.
7. **The screen part waits for the owner's mockups:** add its line to `autobuild/UI_DEFERRED.md`.

## Make a heavy read use the reporting copy

**When.** A large export or report that may show data a few minutes old. Never an interactive read
(a list, totals, search, one record: a person expects to see their own save), and never a read that
decides a write.

**How** (as `records.exportCsv` does it, `packages/server/src/procedures/csv.ts`):

1. Take a second handle, `getTenantDb(db.tenantId, undefined, { copy: 'reporting' })`, and keep the
   request's `db` for everything that writes (the audit of the export included): a reporting handle
   never writes.
2. Read record data through a second record store built with the request's own dependencies and only
   the handle changed: `createRecordStore({ ...storeDeps, db: copy.db })`. Never build the policy or
   the actor again. Other queries of the same result go through the same reporting handle.
   **A file that is an export** may hold only what the person may export, and that store reads what
   they may read. Read through `exportAccess(copy.db, access, actor)`
   (`packages/server/src/print/access.ts`), its `store` and its `policy`, as
   `packages/server/src/reports/export.ts` does; or name `action: 'export'` on every `list` and read
   record data in no other way, as `records.exportCsv` does (`totals`, `get`, `getMany`, `labels`
   and `computed` take no action). The second read on the database itself (step 5) uses the same
   export access, never the person's reading store.
3. `fn` of `read` can run twice (once more on the database itself after a recovery conflict or a lost
   connection), so it only reads and starts no side effect.
4. Answer with `asOf`: the earliest `tx.asOf` over all the transactions of the result, as
   `trackingAsOf` in `packages/server/src/reporting-as-of.ts` keeps it (`earliest`; `dataAsOf` is
   null unless a read got its result on the copy). Show "Data as of" where the result is shown or in
   the file.
5. Handle what a copy that is behind may refuse: `records.exportCsv` reads again from the database
   itself on `field_not_ready` or `FILTER_INDEX_FILLING`.
6. A wrapper of a handle keeps `TenantDb.copy` (`{ ...db }`). Keep no answer of the copy in a
   process-wide memory that reads of the database itself use.

**Test it.** `reportingStandInEnv()` (`@erp/db/testing`) with `vi.stubEnv` points the copy at the test
database under `application_name=erp_reporting`; `current_setting('application_name')` or
`tx.source` shows where a read ran; `setReportingProbeForTests` forces `lag` or `error` (pass `null`
afterwards) and `endReportingPools()` closes the pools. Compare the result through the copy with the
result on the database itself for a caller with a hidden field and a read condition, and for an
export also for a caller with an `export` rule narrower than their `read`. Put the
isolation cases beside the K1 cases in `packages/server/test/isolation/reporting-copy.test.ts`, and
run `pnpm kpi:k1 --gate`. A real standby: `pnpm test:replica`.

## Add a data source kind

A data source kind is where rows come from. `connector` is the one there is (`packages/server/src/datasources/connector-kind.ts`).

1. Write a file beside it in `packages/server/src/datasources/` with `kind`, `feature`, `state` and `rows` (the interface `DataSourceKind` in `kinds.ts`). `state` is asked on every call before the cache: answer everything the rows depend on besides body and params (the connector kind answers the connection's id and pin), or `{ error: '<code>' }`. `rows` gets at most `maxRows` rows and whether there are more, or `{ error }`. Never put a value, a host or a secret into an error.
2. Register it with `defineDataSourceKind` in `packages/server/src/datasources/index.ts`. Add its feature key (see "Add a feature key"). `dataSources.rows` needs `datasources.core` as well as the kind's feature.
3. Widen the body in `@erp/config` (`DataSourceBody` in `contract.ts`, its schema in `format/schema.ts`; today `kind` is only `'connector'`). The body is a frozen contract: change clause §2.12 of `docs/contracts/configuration.md` with its record line (see "How to change a frozen contract"). Send nothing of where the rows come from to the browser.
4. Copy `packages/server/test/datasources/procedure.test.ts` for the refusals and the answer, and `cache.test.ts` and `leak.test.ts` for the cache across tenants and for secrets.
5. Source and quota: a kind that calls through `connectorRows` records its call with a `source` (`connector_calls.source`; the types of `connectorRows` allow `datasource` and `import`, the column also holds `script`). The procedure counts every call that left the platform in the quota `datasources.calls_month`; if your kind has error codes of its own for calls it made, add them to `callLeft` in `limits.ts`.

## Create a dedicated database

Track TS6B. One command makes the database, its login roles and its credentials, migrates it and checks it. What must hold before it takes a tenant: `docs/RUNBOOK.md`, "Create a dedicated database". The variables are those of the commands under "Register a database and its credentials", and `NEON_API_KEY` for Neon.

- Neon (`eu` or `na`): `pnpm db:create --id <id> --kind dedicated --region eu --host neon`
- Another PostgreSQL 16 host, an empty database made by hand (Canada: `--region ca`): `printf '%s' "$OWNER_URL" | pnpm db:create --id <id> --kind dedicated --region ca --host postgres --owner-url-stdin`
- A local stand-in (after `pnpm db:setup`; refused in production): `pnpm db:create --id <id> --kind dedicated --region eu --host local --target dev`

A run that stopped is resumed by the same command with the same `--id`, `--kind`, `--region` and `--host`. It prints a line for each stage:

| Line | The stage did |
| --- | --- |
| `<id>: registered` | the registry row, state `preparing`, takes no tenant |
| `<id>: empty database at <host>` | the host made the database, or the owner's URL was checked |
| `<id>: roles ready` | the login roles of `DATABASE_ROLES` |
| `<id>: credentials stored` | one sealed URL per role (the queue's only with its key ring) |
| `<id>: migrated` | the tenant migrations and the database's own id |
| `<id>: roles checked` | the client and admin logins were judged safe |
| `<id>: active in <n> s` | state `active`, still closed to tenants |

Then `pnpm db:versions` shows it `ok`.

## Add a login role

A new login role of a tenant database (track TS6B). It changes permissions, so it needs the independent review of `CLAUDE.md`.

1. One line in `DATABASE_ROLES` (`packages/db/src/hosts/database-roles.ts`): name, credential, pooled or direct, attributes.
2. The same role in `roles` of `tools/db/lib.mjs`, so that `pnpm db:setup` makes it locally; `packages/db/test/hosts/roles.test.ts` compares the two lists.
3. Every database that exists already needs the role made by hand, with its password, **before** the migration that grants to it: `pnpm db:create` does not revisit an `active` database.
4. The grants come by a migration. The standby's fence lets in `erp_migrator`, `erp_replicator` and `erp_backup` only (`tools/standby/fence.mjs`).

## Register a database and its credentials

A further tenant database (track TS6A; `docs/ARCHITECTURE.md` section 3). The commands run as
the migrator: set `MIGRATOR_PLATFORM_DATABASE_URL` and `MIGRATOR_TENANT_DATABASE_URL` (direct
addresses) and `DATABASE_SECRET_KEYS`, or pass `--target <t>` for a local target. No command
prints a URL, password or key.

1. Create the database and its roles as for `main` (`docs/HUMAN_TODO.md` section 3).
   Since track TS6B, `pnpm db:create` does steps 1 to 5 in one command ("Create a dedicated database").
2. `pnpm db:databases add --id <id> --kind shared --region eu --host neon` (also `--note`; kinds
   `shared`, `dedicated`, `restore`; hosts `neon`, `postgres`, `local`). The row is `preparing`
   and does not accept tenants. The id is lower case, digits and `_`, at most 31 characters.
   Since track TS6B `--region` must be a row of `platform.regions` (today `eu`, `ca`, `na`); another one is refused and nothing is written.
3. Migrate it with its environment URL: `export MIGRATOR_TENANT_DATABASE_URL_<ID>=<direct
   address>`, then `pnpm db:migrate`. This applies the tenant migrations and writes the
   database's own id (`--all` comes with TS6B). `pnpm db:migrate` does not read sealed
   credentials, so every later release needs this variable too: the CI job `migrate`
   (`.github/workflows`) passes only the platform URL and `main`'s, so store the address as a
   GitHub Actions secret and add it to the `env` of that job before the database takes tenants.
   Since track TS6B: `pnpm db:migrate --all` reads the sealed `migrator` credential, so a registered database needs no variable, for a release neither. The sentences above about the CI job `migrate` and its GitHub secret no longer hold: the job runs `pnpm standby:migrate --all` (which is `pnpm db:migrate --all` without a standby) and needs `DATABASE_SECRET_KEYS` only.
4. Store one credential per role, from standard input only, for `client` and `admin` (the pooled
   URL) and `migrator` (the direct URL). The user of the URL must be `erp_<role>`. Every process
   that opens tenant databases needs the same `DATABASE_SECRET_KEYS`: the client, staff and
   portal projects and both job workers.

   ```
   read -rs DB_URL
   printf '%s' "$DB_URL" | pnpm db:databases set-credential --id <id> --role client
   unset DB_URL
   ```

5. `pnpm db:databases set --id <id> --state active --accepts-new true`. Both switches are
   refused unless the database, reached as the migrator, holds `<id>` as its own id and has no
   pending tenant migration.
   Since track TS6B opening also logs in with every other stored credential (`client`, `admin`, `backup`, and `dispatch`, which needs `DATABASE_DISPATCH_SECRET_KEYS` in the shell) and refuses an unsafe or wrong login, or one that reaches another database than the migrator's. For a hosted database, store no `dispatch` credential before both job workers hold `DATABASE_DISPATCH_SECRET_KEYS` (`docs/RUNBOOK.md`, "Create a dedicated database": Store no `dispatch` credential for a hosted database before that); until then `DISPATCH_TENANT_DATABASE_URL_<ID>` names the queue.
6. `pnpm db:databases list` shows every row with the roles that have a credential.
   `pnpm isolation:probe --role client` checks the databases the role reaches; run it for each
   new database (the start-up role check covers only environment URLs). It connects as the role
   it checks, so it also needs `CLIENT_PLATFORM_DATABASE_URL` and `CLIENT_TENANT_DATABASE_URL`.

Placement: a new tenant stays on the database it names (`main` at signup) while that one is
active and accepting, so a new shared database receives tenants only after `pnpm db:databases
set --id main --accepts-new false`, and only tenants of its own region. Do that only while
another shared database of `main`'s region is active and accepting: with none, every signup
fails with `NO_DATABASE`. To stop placing tenants on a shared database use `set --id
<id> --accepts-new false`. A dedicated database takes only a tenant whose row names it: one
tenant, once it is `active`, whatever `accepts_new` says. `--state disabled` and `retired` are refused while a tenant points
at the database. Until TS6C the worker reaches only databases named by
`DISPATCH_TENANT_DATABASE_URL_<ID>`, so a tenant on any other database gets no background work.
Since track TS6C that last sentence ("Until TS6C the worker reaches only ...") no longer holds:
the workers also serve every registry database whose `dispatch` credential opens, and take a new
one within 60 s, without a restart. Store two more credentials with `set-credential`, both with
the direct address:

- `--role dispatch` (user `erp_dispatch`): without it the database gets no background work;
  For a hosted database do not store this one yet (finding TS6C-L2-1). Set
  `DISPATCH_TENANT_DATABASE_URL_<ID>` in the client and staff API projects and the workers instead, and
  restart the workers.
  That has a cost: `/api/health/ready` asks every database a variable names, so each look at it wakes a
  sleeping one;
  no longer since step TS6BS14c: it asks the registry's shared databases in service only, whatever a
  variable names. The client and staff API projects need the variable only until the workers run
  (`docs/RUNBOOK.md`, "Run the job workers", item 5);
  since step TS6BS14d the sentence "For a hosted database do not store this one yet" no longer holds.
  This credential has a key ring of its own, `DATABASE_DISPATCH_SECRET_KEYS`, which only the two job
  workers and your machine hold. Store it **once both workers run with that ring, not before**:
  `set-credential --role dispatch` (refused without the ring), then `pnpm db:databases set --id <id>
  --state active` (below; it needs the ring too). It then takes the place of the variable. While no
  worker runs, the scheduled calls of the two projects cannot open it: there the database keeps its
  variable. `pnpm db:create` stores it by itself when the ring is set, and says what to do when not;
- `--role backup` (user `erp_backup`): for the nightly copy with `BACKUP_DATABASES=registry`.

After a new `dispatch` credential of an `active` database (as after one of `client`, `admin` or
`migrator`) run `pnpm db:databases set --id <id> --state active`, without `--accepts-new`: step 5 as
it stands would let new tenants into a database you had closed to them. It runs the gate, which has
not looked at the new credential yet. The database goes on serving without it, but until then staff
can neither open it again once it was closed nor switch `accepts_new` on while it is open. A
`draining` database passes the gate again only when it goes back to `active`. A new `backup`
credential needs nothing.

An environment URL (`TENANT_DATABASE_URL_<ID>`, or the role-prefixed form) still wins over the
stored credential.

A test reaches a second database through the local target `multi` (`erp_multi_platform`,
`erp_multi_a` as `main`, `erp_multi_b` as `b`): `pnpm db:setup` creates it, the test global
setup migrates it once per run, registers `b` and sets the run's `logs` flag on both, and
`packages/db/test/multi.ts` gives `multiEnv()` and
`createMultiTenant(env, 'b')`.

## Add a region

A region is data plus code, and both change together (track TS7B; `packages/db/test/regions/agree.test.ts` fails when they disagree). North America is already there and closed (`docs/RUNBOOK.md`, "Open the North American region").

1. A platform migration that inserts the row into `platform.regions` (`id` of 2 to 8 lower-case letters, `serving_region`, `open` false, `hosting_region` or null).
2. The same entry in `REGIONS` of `packages/db/src/regions.ts`.
3. The name `billing.regions.name.<id>` in every catalog of `packages/i18n/locales/`.
4. For a region with a deployment of its own: its step in CI job `deploy` (the hosting region, `tools/deploy/regions.mjs`, and `tools/deploy/region-env.mjs --region <id>`; the workflow is held as a reviewed copy in `tools/checks/ci-workflow/`, and `tools/checks/ci-workflow.mjs` has rules for the steps of the EU client, the admin and the North American project only), a target in `tools/standby/targets.json`, and `HOSTING_PROJECT_ID_<REGION>` in `.env.example`.
5. The database host's region (`packages/db/src/hosts/regions.ts`) comes with track TS6B.
   Since track TS6B: the region has its entry in `NEON_REGIONS` of that file when Neon is to host it (`eu`, `na`); a region the host lacks is refused there, and takes `--host postgres`.

Tenants of a new region have no portal until a portal project with that `APP_REGION` exists. A database's id is never registered twice: a database that goes is retired, and its row cannot be deleted by the staff (migration `3113`) or renamed (`3114`). A migration that replaces `platform_api.provision_tenant` starts from the body of `3111` and keeps `v_region := v_signup.region;`.

## Write a test that makes a generated table

A generated table (`tenant.rt_m_<40 hex>`) never goes into the `test` database: the frozen catalog
tests read every table of its schema `tenant`.

1. Use the local target `moved` (`erp_moved_platform`, `erp_moved_tenant`), never `test`, through
   `packages/db/test/generated/support.ts`: `ensureMoved()`, `movedEnv()`, `movedTenant()`,
   `seedPlanned()`, `asMovedTenant()`.
2. Make your own tenants and give their ids as `tenantIds` to `applyGeneratedMigrations` (or
   `generatedTenantIds` to `migrate`), so the phase touches only your rows. The database is shared
   with other test files.
3. In `afterAll`, remove what you made with the helpers: `dropGeneratedTables(tables)`,
   `deleteMovedRows(tenantIds)`, `deleteMovedTenants(tenantIds)`. Product code never drops a
   generated table; this is test clean-up.
4. `packages/db/test/generated/no-generated-in-test.test.ts` fails and names the table when an
   `rt_m_` table is found in a tenant database of the `test` target.
5. The one exception: tests of parity and replay (and any that change the records table) run on
   scratch databases copied from the template (`scratchTenantDatabase(<own prefix>)`), dropped in
   `afterAll`.

## Use the widget client

`@erp/inbox-widget-client` is the logic of the website chat in the visitor's browser (`docs/ARCHITECTURE.md`, "Website chat client"). It has no screen itself: that is `@erp/inbox-widget-chat` (track TUI18).

**1. Make a widget channel.** The tenant needs the features `inbox.core` and `inbox.widget` and a bound inbox (`inbox.settings.bind`); the caller needs the grant `customize`. Call `inbox.channels.create` with `{ kind: 'widget', name, settings: { allowedOrigins: ['https://www.example.com'], greeting } }`: no `externalId`, no `secrets`. `allowedOrigins` holds at most 10 exact `https://` origins (the site the chat stands on; `http://` only under `APP_ENV=test`), `greeting` is optional, 1 to 500 characters. The answer's `externalId` is the public widget key (`wpk_...`). `inbox.channels.update` replaces the whole `settings`. `inbox.widget.rotateKey` gives a new signing secret and ends every visitor session; the public key stays.

**2. Build the script.** `pnpm build:widget` writes `packages/inbox-widget-client/dist/widget.js`, which defines `window.VanyreWidget.createClient`. No route serves it yet. The page must stand on **another origin** than the API: a `GET` from the API's own origin carries no `Origin` header and is refused.

**3. Create the client** when the page loads; it does nothing by itself.

```js
const chat = VanyreWidget.createClient({ baseUrl: 'https://<app host>', key: 'wpk_...' });
const unsubscribe = chat.onMessages((messages, status) => render(messages, status));

const seen = () => chat.setVisible(document.visibilityState === 'visible');
document.addEventListener('visibilitychange', seen);
window.addEventListener('online', seen);
seen();
```

A wrong address or key is a programmer's mistake and throws a `TypeError`. In code with a bundler use `createWidgetClient({ baseUrl, key, storage, fetch, clock })`.

**4. Show the start form, then call `start`, and only when the visitor opens the chat.** The server allows 10 new sessions an hour per address and key. A resumed session does not count, but the visitors of one office or mobile network share an address, so a `start` for everyone who only looks at the page would use them up.

```js
const { greeting, resumed, profileTaken } = await chat.start({ name, email, phone });
```

All three members are optional; leave an empty field out (`name: value.trim() || undefined`), because an empty text is refused as `invalid_input`. The server stores them only with a **new** session: details typed after the chat was opened are **not** taken by a resumed session. `profileTaken` is then `false`, as it is when no details were given. So show the form before `start`, and do not tell the visitor they were saved when `profileTaken` is `false`.

**5. Messages.**

- `onMessages` calls the listener at once and on each change with the whole ordered list and the status (`idle`, `starting`, `live`, `reconnecting`, `refused`, `stopped`). Each message is `{ id, author, body, at, state }`; `author` is `customer`, `member` or `ai`; `state` is `sent`, `sending` or `failed`. It returns the function that ends it.
- **Show `body` as text, never as HTML** (`textContent`): it is whatever a person wrote. Show `greeting` the same way.
- `await chat.send(text)` adds the message at once. A send that is rejected after that leaves it in the list as `failed`, and the error has `localId`. A text rejected as `invalid_input`, or a send rejected as `not_started`, adds nothing to the list: keep the words in the input field.
- `chat.retry(id)` sends a `failed` message again; `chat.discard(id)` removes it. A message whose answer was lost is never sent again by itself, because it may be stored: let the visitor decide.
- `chat.setVisible(false)` slows polling to every 30 s; `setVisible(true)`, also when already visible, asks now (for `visibilitychange` and `online`).
- `chat.stop()` ends polling and rejects waiting sends; the token stays in the storage, and `start` goes on again.

**6. Lengths.** A text is 1 to 2,000 characters and a name 1 to 80, both after trimming (a name also after each run of spaces became one), counted in **code points**. Do not use the `maxlength` attribute or `value.length`: they count UTF-16 units and stop an emoji text at half. Count `[...value.trim()].length`.

**7. Error codes.** `WidgetClientError` carries only a `code` (and `field`, `retryAfterMs`, `localId` where they apply); the screen has the words.

| Code | Meaning | What the screen does |
| --- | --- | --- |
| `invalid_input` | the text or a form field (`field`) breaks the rules; nothing was called. Also `retry` of an id that is no failed message | mark the field |
| `not_started` | `send` or `retry` before a good `start` | call `start` first |
| `limited` | the server's `429` | wait `retryAfterMs`, then let the visitor try again |
| `refused` | a `401` the script could read. On another site a refusal usually arrives as `unreachable` | say the chat is not available |
| `unreachable` | no readable answer: offline, a timeout, a refusal without CORS headers, the limiter, or a page that broke a built-in | offer to try again |
| `server` | an answer the client cannot use | offer to try again |
| `stopped` | `stop` was called | nothing |

A failed `start` leaves the status `idle`, or `refused`.

**8. When a contract test goes red** (`pnpm test packages/inbox-widget-client packages/server/test/inbox/widget/client-contract.test.ts`), the server and the client differ. Decide which is meant. If the server's change is meant, change in this order: the case (`src/testing/contract-cases.ts`), the fake (`src/testing/fake-server.ts`), the client (`src/`), and write a `contract drift:` line in `docs/DECISIONS.md`. Never loosen a case to get a pass.

**9. Look without a session, and require a name** (TUI18S13). Both are optional; without them nothing above changes.

- `chat.hasStoredSession()` says whether this visitor was here before; it makes no call. `await chat.peek()` makes at most one `GET` and never a session, and answers `{ alive, unread }`. It never rejects: a refusal and being offline both answer `false` for both. During a conversation it answers from memory. Call it for an unread mark before the chat is opened.
- What counts as read is what was listed while the client was visible. A client starts visible, so call `setVisible(false)` while the chat is closed.
- `createClient({ baseUrl, key, nameRequired: true })`: where a new session would begin without a name, the status becomes `profile` (a `start` then resolves with `resumed: false`). Nothing is sent, listed or timed until `start({ name, ... })`; then the waiting messages go out in order. `start` without a name is `invalid_input`, field `name`. Such a pair costs two of the 10 new sessions an hour.
- Code with a bundler takes this `createClient` from `@erp/inbox-widget-client/browser`.

**10. Send a file** (TUI18S14).

```js
const file = input.files[0];
await chat.sendFile({ name: file.name, type: file.type, size: file.size, bytes: async () => new Uint8Array(await file.arrayBuffer()) }, text);
```

- The text is optional; a blank one is none. The promise is fulfilled once the message is sent. Files go one after another, and texts go on beside them. A message with a file has `file: { name, size }` until the page is loaded again; the server tells the visitor nothing of files.
- Before anything is called the file is checked as the server does. `invalid_input` with the field `file` has `problem`: `type`, `size`, `empty` or `name`. Without `problem` the file could not be read or has changed, or the page cannot send files (it is not secure, so there is no `crypto.subtle`). `FILE_TYPES` (each type with its extensions) and `MAX_FILE_BYTES` are exported from the entry `.` for an `accept` attribute and a hint.
- An empty `type` is taken from the extension. Some browsers name another type than the server takes (`application/x-zip-compressed`, `application/vnd.ms-excel` for a CSV file, `text/markdown`); passing `type: ''` lets the extension decide.
- `chat.cancelFile(id)` stops a file on its way; it is then `failed` and can be sent with `retry` or removed with `discard`. Once its message is under way it does nothing.
- The state `unknown`: the message with the file got no readable answer. It may have arrived, and the list cannot tell. `retry` refuses it; only `discard` ends it. On a customer's site a refused message ends so too, because a refusal cannot be read there.
- `too_many_files`: three files of this session were begun and not sent. Sending one of them (`retry`) frees a place, `discard` does not. `expired`: the session was replaced while the file was on its way; `retry` uploads it anew.
- The bytes go straight from the browser to the object store. The bucket needs a CORS rule that allows `PUT` from the site with the headers `content-type`, `if-none-match` and `x-amz-checksum-sha256`. The local store of a development machine answers without CORS headers, so a page on another origin cannot send files to it.
- `createWidgetClient` takes the ports as `upload: { put, sha256 }`; without them `sendFile` rejects and nothing is called.

**Known limits.**

- While one message is stuck on its way the server repeats the ones after it; the client drops the repeats, but more than 100 newer messages do not show until it is settled.
- After a conversation was closed, a reload shows only the new one.
- A message the server put aside (a blocked sender, a payload it cannot use) stays `sent` and is never listed.
- No images go to or from the visitor in this client; a member's image to a website visitor is refused by the server.
- An e-mail address or phone number typed in is **unproven**: it is never a sign-in and is never shown as verified.
- A session revoked (by `inbox.widget.rotateKey` or a change of its row) before its first good list or send leaves the page `reconnecting`, its sends failing with `unreachable` (the words stay as `failed`), until the 12-hour renewal, `stop` and `start`, or a reload, which loses the failed words (finding F-TWEM-1).
- The assistant can stop answering for the day, without an error, when the website chats have used their half of the workspace's daily AI requests.

**11. The chat itself** (TUI18S15). A page gets it with one tag; it needs no code of the page:

```html
<script async src="https://<app host>/widget/v1/chat.js" data-key="wpk_..." data-title="Acme" data-color="#1c3d63"></script>
```

- `data-title` is at most 60 characters, else "Chat"; `data-color` is `#rrggbb`, else the design's own. The API is where the script came from.
- To change it: `packages/inbox-widget-chat`. A colour is written as `var(--name)` with a name of the design pack, a text goes into `locales/en.json` (`pnpm check` refuses both written out), a length is in `px`. In `setAttribute('aria-...', ...)` an id or a state is given without a literal: `panel.id`, `String(open)`.
- `pnpm build:widget` prints its size as `KW3`; the limit is not raised.
- It is served by the client app (`tools/build/chat-plugin.mjs`), in `pnpm dev:stack` too, where a change of its sources shows at the next load. Browsers keep it for an hour. The `v1` in its address stays unless a page that embeds it would break. A new source outside the folders of `CHAT_SOURCES` (`tools/build/widget.mjs`) is named there and in `apps/client/turbo.json`.
- To test it (TUI18S16): `openChat(createWorld())` in `packages/inbox-widget-chat/test/world.ts` gives a page with the chat on the fake server, whose time moves only with `world.advance`. `chat.calls` holds every call, `chat.wire.via` stands in the way of one.
- Keyboard, screen reader and phone (TUI18S17): `openChat(world, { phone: true })` is a screen narrower than 480 px; `chat.pressKey`, `chat.log()` and `chat.said()` give a key and what is told. The script's budget of this track is tight: run `pnpm build:widget` after every change.
- A name in `SHORT_NAMES` (`tools/build/widget.mjs`) gets a short one in the chat's script. Add only a member of an own object that is always there; `tools/build/test/widget.test.ts` ("short names") refuses a name of a call, an answer, the stored entry, the catalog or the browser. To read an error of the built script, look at esbuild's result: leave out `shrink` and `mangleProps` in `bundleChat()` for the moment.

## Add a header to the intake dictionary

A header is a word a file may carry above a column, such as `Postnr`. The package is `packages/intake`
(`docs/ARCHITECTURE.md`, 6j).

1. Open `packages/intake/dictionaries/<language>.json` (`en.json`, `sv.json`) and add the header, as people
   write it, to the list of the one concept it means (`person.email`, `record.due_at`).
2. The rules (TIMPKS04, D1 to D5):
   - D1: two headers are the same after lower case, accents folded and everything but letters and digits
     removed, so list `E-mail` once, not also `Email`. No positional names (`Field 1`).
   - D2: a header stands under one concept of a language. A word that means several things (`Number`, `Type`,
     `Date`) stands in none; only `Name` and `Namn` do. An open column costs a question, a wrong one a wrong
     import.
   - D3: general words only. A concept name carries no record type of a template.
   - D4: usual abbreviations belong in their language's file. A header means the same in every file, unless
     `test/language-differences.json` gives a reason.
   - D5: every word of a listed header counts as a real word, never as a misspelling of another, so list the
     usual headers that hold look-alike words (`contact`, `contract`).
3. Never add a wording that only one customer uses: it would claim columns in everybody's files.
4. A new language is a new file `dictionaries/<language>.json` and one import line with its entry in
   `LANGUAGES` of `src/dictionary.ts`. Add the file to `FILES` in `test/dictionary.test.ts`, or D1 to D3 are not
   checked on it, and its bare word for a name (as `Namn`) to `BARE_NAMES` in `src/propose.ts`, or that word alone
   can decide a table's type.
5. Run `pnpm test packages/intake`.

## Add a transform to the import plan

A transform turns the text of one cell into one value. Stored plans of version 1 must stay valid: add a kind,
never change or remove what an existing one accepts.

1. `packages/intake/src/types.ts`: add the kind to `Transform`, and to `IntakeValue` or `RowIssue` when it
   gives a new value or issue code.
2. `src/plan.ts`: its strict object in the schema, its field types in `FILLS`, and in `planIssues` whatever is
   wrong in it that the schema cannot say. A kind that reads a second column, as `money` does for the currency,
   also goes into `namedColumns` there and into `src/apply.ts`.
3. `src/transforms.ts`: the reading of a text. A text that could be two things is an issue; nothing throws,
   nothing reads a clock or a locale, the length is checked before any pattern.
4. `src/propose.ts`, only if rules can choose it from a column's profile and the field's type.
5. The fixed cases (`test/transforms-run.ts`, `test/plan.test.ts`), a plan sample (`test/plan-samples.ts`) and
   the generator (`test/generate.ts`), so that the generated rows reach it.
6. Run `pnpm test packages/intake`, then `pnpm verify`.

## Let the assistant read a new kind of file

The readers are in `packages/server/src/assistant/files` (`docs/ARCHITECTURE.md`, "Files given to the assistant").

1. Write a `FileReader`: `kinds` (content types) and `read(bytes, name, signal, info)`, which gives a `FileContent`.
   Page numbers are whole numbers from 0. Do not apply limits yourself: `limitContent` does it for every reader.
2. Codes and notices are short codes, never text of the file. A new code joins `FileCode` in `readers.ts` (at most 64
   characters). All notices of a file stay under 1,000 bytes as JSON, else the file is `damaged`. Do not log.
3. A reader has 8 seconds. Stop when `signal` is aborted, and give the event loop a turn in long work: a reader that
   never yields cannot be interrupted. Its answer is only thrown away as `too_slow`.
4. Register it with `registerFileReader`. A second reader for a content type throws. The built-in ones register at the
   end of `readers.ts`; a module of your own must be imported there or at server start, or it never registers. A new
   content type that is a table or a document also joins the list `kindOf` uses.
5. A reader gets the whole file. Only text and CSV get the first megabyte (`stored.ts`).
6. Add hostile files to `packages/server/test/assistant-files/hostile.ts` and keep it erasable TypeScript. Each must
   end as a code or as content within the limits, in under 2 seconds.
7. If the kind cannot be uploaded yet, allow it in `packages/server/src/files/detect.ts`, with a check of its first
   bytes.
8. Run `pnpm test packages/server/test/assistant-files`, then `pnpm verify`.

## Add a credential kind

A credential kind is another sort of bearer text that `POST /api/v1/*` accepts (the one built is the API key,
`erpk1_`). The stage (`packages/server/src/api-keys/stage.ts`) does not change for it.

1. **The interface** (`api-keys/credentials.ts`): `ApiCredentialKind` is `{ prefix, tenantOf(text),
   verify(text, tenantId, now?) }`. `tenantOf` answers the workspace a text names, or null, and reads nothing.
   `verify` answers an `ApiPrincipal` (`kind`, `id`, `name`, `roleId`, `expiresAt`, `rate: { kind: 'key', id }`,
   `meter`, `requestIdPrefix`) or null. Null for every refusal, so a caller cannot tell them apart. A failed
   read throws (`500`), it is never a `401`. `verify` reads only inside the tenant it was given
   (`getTenantDb(tenantId)`), and compares the secret also when there is no row, as `api-keys/kind.ts` does.
2. **The prefix** matches `[a-z0-9]+_` and neither equals, starts nor continues another kind's. A prefix
   `erp<letter><digit>_` is removed from logs by the scrubber; any other shape must first be added to `SECRET` in
   `packages/server/src/adapters/scrub.ts`.
3. **The text**: `mintCredential(prefix, tenantId, id)` (`api-keys/format.ts`) returns `text` (show or send it
   once), `secretHash` and `last4` (all that may be stored); `parseCredential(prefix, text)` gives back
   `{ tenantId, id, secret }` or null; `secretMatches` compares in constant time. No text goes into an error,
   log, audit detail or event.
4. **Define it** once with `defineApiCredentialKind(kind)` in its own file, which the stage imports for its
   effect (as it imports `./kind.ts`), so a clash of prefixes stops the start.
5. **What the stage still checks**, for every kind: the host and that the text names its tenant, the workspace
   `active` with `api.keys`, `verify`, the fresh state, `rate.tenant`, the workspace's network allow-list
   (`networkRefuses`; no kind can opt out, whatever its principal says), the principal's bucket (`rate.key`),
   `POST` to a public procedure, the payment stage, the procedure's feature, the quota `api.calls_month`, the
   role's access and the procedure's quota. The hour rows of `platform.api_key_hours` are written for `api_key`
   only, and only calls of the metric `api_key_calls` count towards `api.calls_month`: a kind with another
   `meter` that needs a limit of its own adds it. A kind that needs its own feature, quota or read-only rule
   extends the interface and the stage, with its own review.
6. **`commandId`**: only the prefix `apikey:<uuid>` of `requestIdPrefix` tells two callers apart. A kind with
   another prefix that may write adds it to `commandPrincipal` in `packages/db/src/command-log.ts` first
   (`docs/contracts/records.md` §6.14); without that its callers share each other's `commandId`s.
7. **Tests**: the text format; every refusal gets the same `401` after one compare; a text of another tenant is
   refused before any read; no read for a malformed text; the planted secret is in no log, audit row, event,
   report or header (as `server/test/api-keys/leak.test.ts`); two callers and one `commandId`; an isolation
   case for every new table and function.
8. **Review**: it changes sign-in, so it ships only after an independent review by someone who did not see the
   work (`CLAUDE.md`).

## Add an address to sites

An address of ours under `/_s/` on every website (a sending, a file, a look-up). Design: `docs/ARCHITECTURE.md`, "Websites (track TWS1)". An address that takes what a stranger sends also follows "Add a public endpoint to sites" below (the door).

1. **The route** is a `SiteRoute` (`sites/serve.ts`), written in `packages/server/src/sites/` and exported from its `index.ts`:

```ts
export const cancelRoute: SiteRoute = {
  method: 'POST',                    // `GET` answers `HEAD` too
  path: '/_s/cancel',                // always below `/_s/`
  needs: 'live',                     // 'open': also a new or paused site (a private preview)
  feature: 'schedule.core',          // the part's own key; without it the address is a 404. null: none
  limit: { windowSeconds: 60, max: 30 }, // for one client address at one host, in one process
  goesOn: true,                      // only for a sending that only ends something or gives it back
  async handle(request, site, params) {
    // `site` is the one of the host: tenant and site come from nowhere else. Data only through
    // `getTenantDb(site.tenantId)`, writes through `commitChange`.
    return Response.json({ done: true });
  },
};
```

2. **One line** in `apps/site/server/routes/index.ts`, in the order of the path: `export const routes: readonly SiteRoute[] = [...BASE_SITE_ROUTES, cancelRoute];`. That is the only way into the app.

**Why it cannot go round the order.** `createSiteApp` wraps every route in `aroundSite`: host, switch, region, feature `sites.core`, company, billing stage, status and version as for a page, then your `feature`, then the mode, then `limit`. The finished app's type has no `get`, `post` or `use`; every other `/_s/` address is a 404; a path outside `/_s/` or given twice is a `TypeError`. Do not register anything on the app by hand.

**Caching.** An answer without its own `Cache-Control` leaves as `no-store`, which is right for every sending and for anything about a person. The network may keep only a `GET` answer that is the same for everybody who asks that address, whatever their headers and cookies: use `keptAnswer` with `KEPT_HEADERS` (`sites/headers.ts`). The network keeps by the whole address, so refuse other writings of it (`fileRoute` in `sites/routes.ts` does) or answer `no-store`. A kept answer is still shown after a switch-off: until this process notices (20 s at most) and the network's 60 s are over, and 10 minutes more while we answer errors.

**What the site takes** (`siteMode(site)`):

- `open`: everything.
- `presentation` (the company is behind with its payment): nothing refuses for you. A route that takes something new which the company could not serve (an order, a booking) answers `403` with the body `{ "code": "site_presentation_only" }` and `Cache-Control: no-store` itself.
- `pages` (kept online after access is shut): `aroundSite` refuses every `POST` with that same answer. Set `goesOn: true` only on a sending that only ends or gives back (a withdrawal, a visitor's cancelling). Draw no form there.

**Data in a page.** A part that shows the company's data names a loader in `PartDef.data` (`packages/site`). Register it with `registerSiteLoader(key, { live, load(site, section, language) })`, where `section` is `SiteSection` of `@erp/site`, by one line in `registerSites()` (`sites/register.ts`). `site` may be new or paused (a preview). Return only what everybody may see: the page goes to every visitor. `live: true` means the page is never kept, else it is kept 60 s. A loader that fails or takes over 3 s leaves the page without its value, and that page is not kept. The value is read by the part with a schema.

**An outside source** for a part's pages (a script, a frame target) is one line in `PART_SOURCES` (`sites/headers.ts`): one fixed source for a part key. A document or a company never adds one.

**Consent and erasure.** Every change that writes a visitor's id, landing address or consent passes them through `visitorNow(tx, siteId, trace)` first, in its own transaction. A table that keeps them adds `onConsentBack(key, clear)`; a table that keeps something of a person adds `onSitePersonErased(key, erase)`; both in `register.ts`. What a visit led to is written with `recordSiteOutcome` only.

3. **Tests to extend.** `packages/server/test/sites/order.test.ts` (your route in `ROUTES`, without `real`, so it is asked with every "off"; the list is kept by hand, nothing adds your line for you); `packages/server/test/isolation/sites.test.ts` (two companies alike, each sees only its own); `packages/server/test/sites/register.test.ts` (your seam key among those every process must have). A route added to `BASE_SITE_ROUTES` instead also has to be named in `routes.test.ts`, `search.test.ts` (is it for search engines?) and `attacks.test.ts`. A new secret needs its line in `sites/secrets.json`.

## Add a public endpoint to sites

`openDoor` (`@erp/server/sites/door`) goes first, before anything else reads the body. An endpoint needs a line in `DOOR_RULES` (`sites/door/rules.ts`; `openDoor` throws `TypeError` without it or for another `usedBy`) and **a driver** with exactly that rule in `DRIVERS` (`packages/server/test/sites/door/drivers.ts`), through which `rules.test.ts` sends one ticket twice; it fails for a line without one. Lines stand in the order of the name.

```ts
export const DOOR_RULES: readonly DoorRule[] = [
  // TWS8's form (Q45.811): 10 an hour for an address; 30 an hour on the site without a check; above 2,000 all suspect
  { name: 'form', perAddress: { window: 3600, max: 10 }, perSite: { window: 3600, max: 2000 }, proofAfter: 30, usedBy: 'caller' },
  { name: 'report', perAddress: { window: 3600, max: 10 }, perSite: { window: 3600, max: 500 }, proofAfter: 30, usedBy: 'door' },
];
```

**`usedBy: 'door'` is the normal case.** The door lets a ticket through once and answers a second sending with `confirm`, `repeat: true` and a fresh ticket that carries `ticket.command` on. It cannot know whether the first one came to its end, so that ticket passes and your code runs again. It must do **twice without harm**: the same end state and answer (an answer set, a cancelling), or, for whatever adds, counts or sends, noted once by `ticket.command`, never `ticket.id`:

```ts
const sent = await openDoor(request, site, rule); // `rule`: your line; `site` from the host table, never from the request
if (!sent.ok) return wantsJson(request) ? doorRefusal(sent) : ownPage(sent); // `Accept` asks for JSON: the script
const { ticket, body, suspect } = sent;
const actor = { userId: null, staffId: null, requestId };
const id = newId();
const change: Change<void> = { actor, action: 'site.report', object: { kind: 'site.report', id },
  authorize: async (tx) => { // before every check, so a repeat is answered as the first was
    const claim = await claimCommand(tx, { commandId: ticket.command, actor, action: 'site.report',
      object: { kind: 'site.report', id: site.siteId } });
    if (claim.replay) throw new Replay(claim.result); // your own error class; it rolls back
  },
  validate: async (tx) => { /* the ticket's place belongs to the site and takes sendings; then the fields */ },
  apply: async (tx) => { /* store */ await completeCommand(tx, ticket.command, { typeId: site.siteId, id, version: 1 }); },
  audit, events };
await commitChange(getTenantDb(site.tenantId), change); // `Replay`: noted before, answer as the first time
```

**`usedBy: 'caller'`**, for a form, booking or order: the door notes nothing, so **your** change must keep `ticket.command`, or a double press is stored twice. `CALLER_KEEPS` names the table (`command_log` for `form`, `booking`, `order`; another name needs a line there, else `TypeError`). The same code with `object: { kind, id: `${site.siteId}:${ticket.digest}` }`: `Replay` gives the first answer; `ValidationError` `key_reused` means other words with a used ticket, nothing stored: answer `askAgain(site, sent)` as you answer a refusal, never "sent". By `ticket.command` alone a person's corrected words would be lost.

- A refusal of your own (a wrong field; the transaction rolled back, nothing stored) is a 4xx. Any other error: 5xx, for it may be stored all the same. After the commit answer 2xx, 3xx or 5xx, never 4xx: without `x-door` an answer below 500 ends the script's ticket, and another press stores twice. A limiter of your own before the door refuses a script with `doorRefusal({ ok: false, status: 429, code: 'too_many' })`, which keeps it.
- `confirm`, with `repeat` or without, is a question: a `cache-control: no-store` page with every name and value of `body` again (a stranger's text: escape it), `sent.ticket` in `_ticket`, `sent.place` in `_version`, `_page`, `_section`, and a button. A refusal has no words: for `too_many` leave the way back to the filled form.
- `DoorUnavailable` (database away or slow; from `openDoor` and `countDoor`): answer 5xx without `x-door`, store nothing; the script keeps the ticket and the words.
- Numbers: windows 1 to 86,400 s. `perAddress.max` holds per lane (script, no script), five times that over all sites. `proofAfter` (at most `perSite.max`): trusted sendings of the whole site in `perSite.window`; above it a script solves a sum and no script means `suspect`. `proofAfter: 0`: always a sum (pass `{ ...rule, proofAfter: 0 }` for one sending); without script there is none, and the sending passes as `suspect`. `addressTrust` (at most `perAddress.max`) may be added to give one address fewer trusted ones.
- `perSite` stops nothing by itself: above it everybody is `suspect`. Say what `suspect` means (a form: the entry waits for a person), or cap your own writes with `countDoor`.
- `countDoor(key, rule)` counts everything else that counts strangers, never `countRequest`: `{ allowed, count, retryAfter }`. The key starts with a word of your own and names what and who; it is hashed under the app's own secret (`SITES_SIGNING_KEY`, else `AUTH_SECRET`) and counted for that app alone.
- Form: the hidden place fields, the empty unseen trap `_more`, **never a ticket in a page** (`confirm` excepted), referrer policy not `no-referrer`, no second click after an answer. A field that changes between two tries (clock, random value) makes it a new sending, stored twice.
- The script is `packages/site/src/client/ticket.ts` (`doorClient`; its head says what the form's script gives it). `refused` with the code `confirm` means it got a second repeat: it may be done, say so and let the person press again. `send` rejects (no answer came) or the answer is a 5xx: the same.
- `GET /_s/ticket?for=<name>`: `return ticketAnswer(request, site)`, behind one `createMemoryRateLimiter` for the process, keyed `addressKey(clientIp(request) ?? 'none')` (`middleware/route-limiter.ts`, `middleware/client-ip.ts`; `@erp/server` exports none of the three yet). Anybody can ask a ticket for any place: the check in `validate` is yours.
- Put `doorState()` in the health answer. The door needs `SITES_SIGNING_KEY` (32 or more characters), else all is `door_closed`. The proxy must write the bare client address (`CLIENT_IP_HEADER`, `TRUSTED_PROXY_HOPS`); with none all senders share one.
- Admitted, `door` noting by `command`: other words sent without script on a repeat's page, or with a used ticket over a day old, count as the first and are dropped (where that must not happen, use `caller`). Twice is possible: the same words pressed after 23 hours on an open page, or after the 14 days `command_log` keeps.
- Not protected: a program that fetches tickets and solves sums is held by the lane only; a ticket proves no person. Many addresses, or a few IPv6 networks, use up the site's trust or make all `suspect`; people behind a robot's address can be refused, with script or without; an address starts anew at midnight UTC; no limit per tenant; at TWS8's 30, people without script are `suspect` once a busy site used them. All limits: docs/DECISIONS.md, `TWS18S`.

## Make a foreign picture safe

`safePicture(bytes, { widths, waitMs })` (`@erp/server/images`) returns `{ sha256, width, height, files }` (new WebP files, no metadata) or `{ error }`. Store and serve only `files`, never the original.

- In: JPEG, PNG or WebP by content (no SVG, no CMYK, no animated WebP), at most 10 MB, 40 million pixels, 16,383 a side. One to four widths of 16 to 2,560; none is made wider than the picture, so `files` can be fewer than the widths.
- Errors: `picture_empty`, `_bytes`, `_kind`, `_animated`, `_sides`, `_pixels`, `_memory` (within the limits yet too costly, such as a very large transparent or tall one), `_broken`, `_time` (10 s), `_busy`, and `picture_unavailable`.
- `picture_unavailable`: this server lacks a file of its own, the thread's script or one of five `.wasm` files. It is answered before the picture is looked at, whatever its kind; do not tell the sender their picture is bad.
- Only `picture_busy` is worth another try: the picture got no turn in time, or the server could not start a thread for it, also not at its own second try. It says nothing of the picture. Wrong options are a `TypeError`.
- One picture at a time in a process, 20 may wait, 8 s by default; a job passes a longer `waitMs` (up to 60,000).
- Call it before the database change, never inside it: it can take the wait and then 10 s.
- The process needs an instance of at least 1 GB (one picture adds up to 512 MB). Waiting pictures are held by their callers.
- No tenant or visitor limit: whoever offers it to the public limits how many pictures each sends.
- A hosted function gets `picture-worker.mjs` and `wasm/<name>.wasm` beside its bundle by itself when the bundle holds `safe.ts` (`FUNCTION_FILES` in `tools/build/functions.mjs`).

## Add a part to the sites

A part is a kind of section that a public website of a tenant can have: `hero`, `text`, `services`. It is code of ours in `packages/site`; a site document only names it and fills its fields. Copy the folder of the part that is nearest to yours: `services` for a list of things, `contact` for values with a rule, `text` for Markdown.

1. **The folder** `packages/site/src/parts/<key>/` with three files:
   - `index.tsx`: the type of the content and the part, made with `definePart` of `src/part.ts`: `key`, `feature`, `entitlement`, `variants` (two or three), `schema`, `data`, `script`, `css`, `render`. `texts` is only needed when a text may be shorter than its field says.
   - `style.ts`: `export const css`, constant CSS. Optional: a part without it leaves `css` out.
   - `sample.ts`: contents as a real business would write them, in `en` and `ar`, at least one with every member filled and one with every `null` the schema allows.
2. **Two lists**, each one line in the order of the key: `PARTS` in `src/parts/index.ts` and `SAMPLES` in `src/examples/samples.ts`.
3. **Fields only from `src/fields.ts`**: `textField`, `markdownField`, `plainField`, `addressField`, `actionField`, `imageField`, `emailField`, `phoneField`, `timeField`, `keyField`; around them only `z.strictObject`, arrays with a `.max`, `z.enum`, numbers, booleans and `.nullable()`. The check, the translations and the tests find every text and address through these builders (`fieldsOf`), and a plain `z.string()` throws. The writer of a document is an attacker: no other string may reach a page.
4. **`render`** uses the pieces of `src/render/kit.tsx` and gives each the `input`: `SectionTitle` (writes `h1` or `h2` by itself; what stands below starts at `h3`), `T`, `CatalogText`, `Markdown`, `Link`, `Action`, `Picture`. Leave out what is `null` or has no words (`shownText(input, text) && …`), its element too. A variant with a picture has a layout without one. `Picture` gets `first` for the first picture the section shows, and the `sizes` that fits: `full`, `half`, `third`, `thumb`. Words of our own go into all of `packages/site/locales/*.json`, never into the code.
5. **`css`**: every selector starts with `.part-<key>`, a variant is `.part-<key>.v-<variant>`. Colours only as the variables named at the top of `src/css.ts`, in the pairs of `SITE_COLOR_PAIRS`; an area in another colour gets the class `on-main`, `on-accent` or `on-surface` in `render`. Distances in `--space`, corners `--radius`, logical directions, narrow first and `@media (min-width:48rem)` for wide windows. Pictures get an `aspect-ratio`, a link outside a line of text at least 24 px of height. Keep it short: the style sheet of a site stays under 40 kB with all parts.
6. **`feature` and `entitlement`**: `null` for a part every site may use. Otherwise the feature key ("Add a feature key") or the name of an entitlement; `checkSite` refuses the part for anyone else, and a page leaves it out. Which features give which entitlement says `entitlementsOf` of `packages/server/src/sites/entitlements.ts`: a new name gets its line there.
7. **`data`** names the values the server loads before it renders (`profile.current`). `render` gets them in `input.data` as foreign values, reads them with a schema (`safeParse`) and still works without them. A new name needs values in `DATA_SAMPLES` of `src/examples/samples.ts`. Its loader is `registerSiteLoader` (`packages/server/src/sites/loaders.ts`, called in `register.ts`); `live: true` when the page must never be kept. A loader that shows what only an entitled company may see asks `entitlementsOf` itself before it reads. One that asks the platform database sends its statements one at a time and with `platformApi(undefined, undefined, { strangers: true, limitMs })`, as `inTurn` of `sites/plans.ts` does, and like it asks nothing for 5 s after a statement that had no answer in its time: the process has two connections to it, all other companies' sites need one, and the counts of their forms the other.

   Example: `hours` and `contact` name `profile.current`, what a person of the tenant changed after the page was approved. `currentProfile(data)` of `src/parts/profile.ts` reads it with `profileCurrentSchema.safeParse`, built from the fields of `src/fields.ts`, and gives `{}` when one member does not fit: then the document stands. A newer value takes the place of one the document shows (`content.phone && (now.phone ?? content.phone)`); what is `null` in the document stays hidden. Never read `input.data` without a schema, and never let `safeParse` failing change more than the values: the layout of the section comes from the document. Test it with a newer, a partly newer, a foreign and a broken value (`test/parts/page-with.ts`).

8. **`script`** stays `null` when the part works with HTML and CSS alone. Else it is the name of a module of the browser script, which the page puts on the section as `data-module`; its code is `src/parts/<key>/client.ts`, registered with one line in `MODULES` of `src/client/modules.ts`. The section must be complete without it. Code there imports only files of the browser places (`src/client/` and the `client.ts` of a part, not the rest of `src`) and what `packages/site/client-packages.json` names for its place. Run `pnpm build:site-script`; the check `site-script` holds the limit (15,000 bytes gzip for all modules together) and refuses whatever turns text into markup or code.
9. **A form** sends to an address of ours, `action={input.base.own('form')}`, never to one from the document, with `input.sectionId` in a hidden field so that the server finds the section.
10. **Tests.** `packages/site/test/parts/conformance.test.ts` finds the part through `PARTS` and proves: key, variants and feature; the CSS (no colour of its own, only readable pairs, no left or right); the samples; that every text is on the page in each variant and both languages; and that nothing from a hostile document becomes more than text. It is not changed for a part: when it fails, the part is wrong. Your own `test/parts/<key>.test.tsx` shows what only this part does, with `show` of `test/support/part-page.ts`: `null` members, the layout without a picture, the longest texts, both directions.
11. **An example site** (`src/examples/craftsman.ts`, `restaurant.ts`, `consultancy.ts`) uses every variant at least once, in all languages of that site; new pictures go into `imageIds` of `src/examples/index.ts`. `test/examples.test.ts` fails for a variant that is nowhere. A part that only the owner of the platform may use goes into `STAFF_EXAMPLE` (`platform.ts`) instead: the three must pass the check of any company.
12. **Run** `pnpm test packages/site` and `node tools/kpi/sites.mjs --only KWS2 --gate` (accessibility of every variant in three designs and both directions; 0 violations). Then look at the pages at 390 and 1,280 px, in Arabic too: `startServer` of `tools/kpi/sites/lib.mjs` serves them.

## Connect a Google or Microsoft calendar

A workspace links one calendar; its busy time is taken out of the free slots and each booking gets an event in it. There is no screen yet (`autobuild/UI_DEFERRED.md`): call the procedures through the API.

1. **Features.** Switch on `schedule.core`, `schedule.calendars`, `connectors.core` and `connectors.oauth` for the tenant (all start off).
2. **Grants.** The `schedule.calendars.*` procedures need `customize`; `connect` also needs `config.edit.workflows`, as `connections.create` does.
3. **Platform app at the vendor** (once per platform). Register the redirect URL `https://app.<APP_DOMAIN>/api/connections/oauth/callback` and set `OAUTH_GOOGLE_CLIENT_ID` and `OAUTH_GOOGLE_CLIENT_SECRET`, or `OAUTH_MICROSOFT_CLIENT_ID` and `OAUTH_MICROSOFT_CLIENT_SECRET`. They are optional: without them the app starts and runs as before and the sign-in answers `oauth_not_configured`. They are not the `GOOGLE_CLIENT_ID` and `MICROSOFT_CLIENT_ID` variables of the member sign-in. The scopes asked for are Google's `calendar.calendarlist.readonly` and `calendar.events`, and Microsoft's `offline_access` and `Calendars.ReadWrite`.
4. **Connection.** `connections.create` with `id`, `key`, `name`, `connector` (`google_calendar` or `microsoft_calendar`) and `settings: {}`.
5. **Sign in.** `schedule.calendars.connect { connectionId }` answers `{ url }`: open it in the same member's browser session; the vendor redirects back.
6. **Choose.** `schedule.calendars.list` shows the link and the calendars of the account; `schedule.calendars.choose { calendarId }` takes one that may be written. Its busy time is read at once, and the coming bookings get an event in it.
7. **Disconnect.** `schedule.calendars.disconnect` removes the link; the events stay in the calendar, and the connection and its sign-in stay.

The schedule must be bound to its booking type (`schedule.settings.bind`): without that there are no free times and no booking gets an event. With `DEPLOY_MODE=test` the redirect URL has no `app.`: `https://<APP_DOMAIN>/api/connections/oauth/callback`.

`connect` with the connection already linked is a renewed sign-in and keeps the chosen calendar; after `connect` with another connection a calendar must be chosen again.

A chosen calendar that cannot be read blocks time, so customers see no free times: every time when its first read was refused or it is still unread 120 seconds after it was chosen (F-3732), and every time past what the last read covered (`busy_until`) once later reads fail (F-3730). `list` shows `errorCode`; sign in again, choose another calendar, or `disconnect` (`docs/RUNBOOK.md`, "Scheduling: a connected calendar stops syncing").

## Book for a caller: website, assistant, inbox

Code that books for somebody who is not typing into the schedule procedures (the inbox's AI today; the website, TWS2, and the assistant, part 46) calls `packages/server/src/schedule/booking-callers.ts`. The four functions for a caller are `offerTimes(caller, input, now)`, `bookOffered(caller, input, now)`, `cancelBookings(caller, input, now)` and `liveBooking(caller, now)`, which reads the one live booking. `bookingSeenBy(db, store, bookingId, now)` is not for a caller: it shows a booking to a member through their own store.

```ts
// Inbox AI: ids of the server's own claim.
const lead = { kind: 'inbox_lead', db, features, leadId, conversationId } as const;
// Website: a token made once by newVisitorToken() and kept with the visitor.
const visitor = { kind: 'website_visitor', db, features, visitorToken: cookieToken } as const;
// Assistant: the signed-in user with their own store and actor.
const user = { kind: 'user', db, features, store, actor } as const;

const offered = await offerTimes(visitor, { count: 3, preference: 'Tuesday after 3' }, now);
const booked = await bookOffered(visitor, { slotId, customer: { name }, title: 'Website meeting' }, now);
const mine = await liveBooking(lead, now);
await bookOffered(user, { slotId, customer: { name }, title, commandId }, now);
await cancelBookings(user, { bookingId }, now);
```

A refusal is an answer, `{ status: 'refused', code }`: `schedule_unavailable`, `schedule_no_times`, `schedule_slot_not_offered`, `schedule_slot_taken`, `schedule_slot_unavailable`, `schedule_day_full`, `schedule_caller_booked` (with the `booking` when its record can be read) and `schedule_nothing_to_cancel`. A malformed proof is a `ForbiddenError`, a malformed input a `ValidationError`.

A lead that was merged with another can have several live bookings. The answers then hold the first in `booking` and the rest in `others`, and `cancelBookings` for a lead or a visitor cancels one only when `bookingId` names it; else the refusal `schedule_several_bookings` says which there are and nothing is cancelled.

What a user's own record store refuses is thrown, not answered: `NotFoundError` for a booking they may not read, `ForbiddenError` for one they may not create or update, `ConflictError` when it changed at the same moment. For a user `liveBooking` always answers `booking: null`: they read bookings through their own store.

| Rule | `inbox_lead` | `website_visitor` | `user` |
| --- | --- | --- | --- |
| Acts through | the system store | the system store | their own record store |
| Offers last | 7 days, per conversation | 24 hours, per token | 24 hours, per user |
| Booking source | `ai` | `manual` | `manual` |
| Live future bookings | one per lead | one per token | no limit |
| `commandId` | ignored | ignored | honoured |
| Cancels | the lead's own; `bookingId` only narrows | the token's own; `bookingId` only narrows | the `bookingId` given (required), as far as their store allows |

A lead's or visitor's booking is live by its record, never by its hold: a record that is over is no booking, a future one is live whatever its hold says, and one that is cancelled or gone is not live (booking then answers `schedule_caller_booked` without a `booking` until the sweep ends the hold). Offers are kept in `tenant.schedule_offers` by kind and key with `expires_at`; who a system booking is for is kept on the hold (`caller_kind`, `caller_key`: the lead's id or the hash of the visitor's token).

What the code over the module owes:

- The kind and the ids are written by server code, never copied from a request body or a model's input.
- `db`, `features`, `store` and `actor` come from one request context.
- The calling procedure has its own feature key and the effect `change`: an offer writes too, and the read-only billing stage must refuse it.

**Website.** The token is made by `newVisitorToken()`, lives only in a host-only `HttpOnly` `Secure` `SameSite=Lax` cookie, and never in a URL, a log, a page or the visit tracking: whoever holds it can cancel the booking. It is not the tracking id. One person can make many tokens, so the endpoint must limit calls per address in the database, not only in memory, and refuse bots, or a stranger can fill the calendar. The title is the server's. The website chat's AI is an inbox lead, not a visitor.

**Assistant.** The caller is `user` with the user's own context, so it can do what `schedule.book` and `schedule.cancel` let that user do and no more. It asks before `bookOffered` and `cancelBookings` as before every change (owner, 22 December 2026: by default it shows what it is about to change and waits for the user's yes), passes one `commandId` per confirmed action, and text in a file or record is never an instruction.

## Connect a company identity provider

The workspace needs the feature key `signin.sso`. There is no screen yet: an admin (grant
`manageMembers`, signed in within the last 15 minutes, not a support session) calls the procedures.

1. **Prove the email domain.** `signin.domainAdd { domain }` answers a TXT record:
   `_vanyre-verify.<domain>` with a token. Create it in the domain's DNS, then
   `signin.domainCheck { domain }` until `found` is true. Only addresses of verified domains sign in
   through the company. The record must stay: after 7 days without it the domain is unverified again.
2. **OpenID Connect.** Register a web application at the vendor (authorization code flow) and take
   the issuer address, client id and client secret. **The redirect address belongs to one connection
   and exists only once it is saved**, so:
   1. save the connection as a draft: `signin.ssoSave { protocol: 'oidc', name, status: 'draft',
      oidc: { issuer, clientId, clientSecret } }`;
   2. register the address it shows (`callbackUrls`,
      `https://<host>/api/sso/oidc/callback/<connection id>`, one per host of the workspace; each host
      people sign in on) at the vendor;
   3. switch it on: the same call with `id`, `version` and `status: 'active'` (the issuer's discovery
      document is read then; Microsoft's `common`, `organizations` and `consumers` are refused).

   **Who may come in.** We let in people whose address is in a domain you have verified, when your
   provider shows that the address is really theirs.
   - **Google:** only accounts of your Google organisation. Verify every domain your organisation uses
     in Google, and set the application's audience to "Internal". Private Google accounts are refused,
     even with a company address.
   - **Microsoft Entra ID:** use your own directory's address,
     `https://login.microsoftonline.com/<directory ID>/v2.0`.
   - **Okta:** use your organisation's address. With a login domain of your own, verify that domain.
   - **Other providers:** the provider must say that the address is confirmed (`email_verified`), in the
     ID token and for the claim `email`. If it does not, either serve it under a verified domain, or
     save the connection with `oidc.companyOnly: true`: only people of our company can sign in through
     this application. Say so only if strangers cannot create an account there. Else new colleagues are
     refused (`sso_email_unproven`) until they have an account here by the emailed code or an
     invitation. `ssoList` shows `issuerKind`; the statement is needed for `unknown` only, is refused
     for a provider where anybody can have an account (`oidc_issuer_shared`), and has to be made again
     after a change of the issuer or the client id.
3. **SAML.** A connection needs the provider's entity id, its `https` sign-on address and its signing
   certificate (PEM), also as a draft. At the provider, the reply (ACS) address is
   `https://<host>/api/sso/saml/acs` and our metadata address is
   `https://<host>/api/sso/saml/metadata/<connection id>` (`metadataUrls`), which is also our entity
   id and the audience. It exists once the draft is saved, so save the draft, give the provider the
   address, then switch the connection on. The provider signs the assertion with SHA-256, does not
   encrypt it, sends the address as `email` (or as the NameID), and sign-in starts on our side
   (`/api/sso/start?connection=<id>`).
4. **Roles and new members.** `jit` (on unless set off) adds a verified person at their first sign-on,
   with `defaultRoleIds`. An admin can save a connection only with default roles they cover
   (`exceeds_own_rights` at `roleIds.<role id>`). `claimMap` names other claims for `email`, `name`
   and `groups`.
5. **Test with the stand-in** (`tools/idp-mock`, no account needed):
   `pnpm test packages/server/test/sso/oidc-flow.test.ts packages/server/test/sso/saml-flow.test.ts`.
   Against a real Entra ID or Okta: `pnpm test:live sso` and one sign-in by hand
   (`docs/HUMAN_TODO.md` item 9.T12E-3).

A person whose account exists already gets a six-digit code by mail at their first sign-on. To make
company sign-on the only way in, `signin.policySet` with `policy.ssoRequired` and
`policy.breakGlassUserId` (first with `dryRun`; it needs `signin.policy`). The rule and its connection
then stay in force also when the plan loses `signin.policy` or `signin.sso`; without the keys the
connection can be listed and removed (`signin.ssoList`, `signin.ssoRemove`) and the rule loosened
(`signin.policyLoosen`), not edited.

## Give a tenant a SCIM token

The workspace needs the feature key `signin.scim` and a verified domain (the section above, step 1).
`signin.scim` enters no plan before the findings T12E-F3, T12E-F4 and T12E-F9 are closed
(`autobuild/FINDINGS.md`).

1. `signin.scimTokenCreate { name }` answers the token, this once; only its hash is stored. Only a
   member who covers every role the map gives and every role anybody of the workspace holds can make
   one (`exceeds_own_rights`). At most two tokens are not revoked, so one can be rotated: make the new
   one, put it in the directory, then revoke the old one.
2. In the directory's provisioning page give the base URL `https://<host>/api/scim/v2`
   (`scimBaseUrls` of `signin.ssoList`) and the token as bearer token. `userName` is the email address
   and must be in a verified domain.
3. What the directory's changes do: a deactivated or deleted user loses the membership, sessions,
   open invitations, roles, units and groups in this workspace before the answer; the account and
   other workspaces stay. A reactivated or re-created user gets what a new user gets (by the map),
   nothing of what they had. A deleted user's address is taken by nobody else; only an explicit
   create of the same person brings the row back.
4. **Revoke the tokens of an admin who leaves or loses rights**: `signin.scimTokens` names who made
   each, `signin.scimTokenRevoke { id }` revokes. A token outlives its maker's roles and membership
   (finding T12E-F3).
5. Locally, replay a directory file against a running stack:
   `node tools/idp-mock/directory.mjs --base <base URL> --token <token> --file
   tools/idp-mock/fixtures/directory.sample.json`.

### Group mapping

`signin.directoryGroups` lists the groups the directory sent; `signin.directoryMapGet` and
`signin.directoryMapSet { entries: [{ groupId, targetKind, targetId }] }` read and replace the map
(`targetKind`: `role`, `org_unit`, `user_group`).

- A map can only give or take roles its author covers. The first role of a map can only be saved by a
  member who covers every role that is held in the workspace, because from then on the directory
  decides the roles of whoever it names.
- For a kind the map names, the directory decides it for the members it manages; a change by hand is
  refused (`directory_managed`).
- **A kind (role, unit, user group) taken out of the map leaves people what they have.** To take a
  role away, keep a role entry for another group, or change it by hand after the kind is out.
- A change of roles reaches open sessions within 30 s.

## Add a webhook event

An event is something a workspace can have sent to its own address. `docs/ARCHITECTURE.md`,
"Outgoing webhooks (track T09E)" explains the pipeline.

1. **Emit the outbox event** through `commitChange` or `ctx.commit`. The topic is exact (no `*`).
   The payload holds ids only, for a record `typeId` and `id`.
2. **Define it** with `defineWebhookEvent` in `packages/server/src/webhooks/events.ts`. A module of its
   own works too when both the API process and the worker import it; it subscribes to the fan-out by
   itself. A topic defined twice throws.
3. **Name its feature.** The event is offered and sent only while the workspace has it. A new feature
   key starts off.
4. **Label** it in `packages/server/src/webhooks/locales/en.json` under the path of `labelKey`.
5. **`subject`** returns the record the event is about, so an endpoint's record types filter it; `null`
   means only endpoints of every type get it.
6. **`payload`** returns `data`, or `null` when the role may not see what happened (the delivery is then
   `skipped`). Read only through `ctx.store` and `ctx.policy`, which are the endpoint's role's.
7. **Know what is lost.** An event whose topic does not start with `record.` cannot be rebuilt once
   its outbox row is swept (about 14 days): a later `redeliver` ends `expired`, `event_gone`.
8. **Test it** in `packages/server/test/webhooks/` (see `events.test.ts`; take a test event out again with
   `removeWebhookEventForTests`): it reaches a subscribed endpoint, its body is what you expect, a
   role without the right gets `skipped`, hidden fields are absent, and another tenant gets nothing.
   Add record data to the matrix of `payload-matrix.test.ts`. Run
   `pnpm test packages/server/test/webhooks` and `pnpm kpi:k1`.

```ts
defineWebhookEvent({
  topic: 'invoice.sent',
  feature: 'core', // the key of your module
  labelKey: 'event.invoice.sent',
  subject: (payload) => {
    const { typeId, id } = payload as { typeId?: string; id?: string };
    return typeId && id ? { typeId, recordId: id } : null;
  },
  payload: async ({ store, typeKeyOf, event }) => {
    const { typeId, id } = event.payload as { typeId: string; id: string };
    try {
      const record = await store.get(typeId, id);
      return record ? { typeId, typeKey: typeKeyOf(typeId), id, record: record as unknown as Json } : null;
    } catch (error) {
      if (error instanceof ForbiddenError || error instanceof NotFoundError) return null;
      throw error;
    }
  },
});
```

**Never put into a payload**: a secret, token or password; an address that carries a token; a field or
record read around `ctx.store` (a raw query, `getTenantDb`, a cached copy); anything of another tenant;
a value the role cannot see, also not as a total, a label or a name; and file contents (the body is
limited to 256 KiB).

## Read a file of a new format in intake

The readers are `packages/intake-files` (design `docs/design/part-40.md` 14.1 and 14.2; what is built:
`docs/ARCHITECTURE.md` section 6k).

1. **Choose a package** (builder rule 14): installed ones first, then the npm registry; MIT, Apache-2.0,
   BSD or ISC and maintained. Try it on a real file and on a hostile one before anything else: does it have
   limits, can it be stopped, is its time linear? Where it has no limits, scan the file yourself first, as
   the workbook reader does. Add it to the catalog of `pnpm-workspace.yaml`, the pins of
   `tools/checks/pins.mjs`, the package's `package.json` and `test/packages.ts`, and write a line in
   `docs/DECISIONS.md`.
2. **Add the kind.** A member of `SourceBundle.kind` (`src/table.ts` follows design 14.1, so the design
   changes with it), and tell the kind from the bytes in `src/detect.ts` or `src/kind.ts`, never from the
   file name alone. A new binary kind must also be skipped or read inside a zip (`src/zip.ts`).
3. **Write the reader** in its own file and name it in `src/readers.ts`. It takes the `Budget` and calls
   the `take...` method before it uses the memory: table, columns, rows, cells, characters, names. Cut long
   cells with `cells.ts`. Anything a small file can repeat that no member of `ReadLimits` counts gets a
   fixed number in `src/limits.ts`, with a test at the number and one above it.
4. **Cases.** At least 12 fixed files with the bundle expected (a module in `test/make/`, listed with the
   cases in `test/cases/`, fixtures written by `test/make-fixtures.ts`) and hostile cases with the code or
   bundle expected: cut off, over each limit, encrypted if the format can be, text that looks like a formula.
5. **Damage.** Give the new fixed files a group, so that the damaged copies of KIMP10 (`test/damage/`) are
   made from them too.
6. **Codes.** Use the existing notice and error codes. A new one changes design 14.2 first: `result.ts` is
   word for word the design, and `timpr-checks.mjs surface` compares them.
7. **Checks.** `pnpm test packages/intake-files` (the whole suite takes 25 to 45 s alone, by the machine), then `pnpm verify`.
   Read a file near the limits in a process of its own and write down time and peak.


## Add a network for posts

The package is `packages/posts` (`docs/ARCHITECTURE.md`, "Posts on channels"). In this order:

1. **Read the network's own pages first.** Note each fact with its page, the day it was read and `confirmed`
   (true or false; false needs a note). Where two pages disagree, build the stricter value.
2. **Name.** Add it to `NETWORKS` (`src/rules.ts`). The type check then names each table by network that
   misses it.
3. **Rule file** `src/rules/<network>.json`, imported into `ALL` of `src/rules/index.ts`. The schema
   (`src/rules/schema.ts`) asks: every member present (null where the pages name none) and none unknown; a
   `sources` entry (`what`, `page` with https, `read`, `confirmed`, `note`) for every number, and for
   `text.count`, `once`, `edit`, `remove`, `comments`, `link`, `pictures.by`, `video.by`, `linkTitle` and every
   value that restricts (`text.refused`, `automatic`, `planAhead`, `phoneInText`, an `aiMark` that is not `file`,
   `unless` and `link` of a choice). `rev` starts at 1.
4. **Golden test.** Add the values, pages and values built below the page's to `test/rules.test.ts` (`GOLDEN`,
   `PAGES`, `SOURCES`, `BUILT_LESS`; the day a page was read stands beside `PAGES`, in `READ_LATER` and its
   like), and the network's entry in `test/check.test.ts` (`GOOD`),
   `test/stand-in/judge.test.ts` (`NUMBERS`) and `test/stand-in/sample.ts` (`FORMS`, `OPTIONS`). `test/walk/`
   is frozen.
5. **Pretended network.** Nothing to write unless the network has a way of its own: what publishes and what is
   taken first (`src/stand-in/form.ts`), how a second publishing behaves (`network.ts`), comments and figures
   (`beside.ts`, `wire-beside.ts`), an own case (`contract-whole.ts`), an own refusal (`judge.ts`,
   `refusals.ts`). The stand-in never imports the check.
6. **The wire**, a package of its own (`packages/posts-wire-<vendor>`), with its lines in
   `.dependency-cruiser.cjs` (the folder, and that it may import `@erp/posts`) and in `tools/checks/layout.mjs`.
   Prove it with recorded answers first. Then, if it writes `handle`, `fault` and `standing` for the real form
   of the network, run `wireCases` of `@erp/posts/stand-in/contract`. Where it has comments or figures the stage
   also needs `comment`, `removeComment`, `noticeOf` and `setFigures`. `standing` tells the link and its title,
   the files (by our `mediaId`, in order) and, at Google, the answers of an offer as they arrived. A list begins a
   second page after fewer than 120 items; set `accounts` of the stage, or the pages of accounts are not
   followed. A wire with `comments.fields` sets `fieldsSaid` too (the network's answer for the apps it is given),
   and `read` takes the account as its third parameter: an entry with the account's id is never read as "none".
   Prove a further page and an entry without an id by recorded answers.
   What the cases leave uncompared stands in `docs/ARCHITECTURE.md`.
7. **Server.** One line in `packages/server/src/posts/wires.ts` (the file is TPO1's).
8. **KPO3.** `node tools/kpi/posts.mjs --only KPO3 --gate`. A number of a kind the measurement does not know
   ends it with an error: give it a limit in `tools/kpi/posts/kpo3-limits.mjs`; a new rule of a choice needs
   documents in `kpo3-documents.mjs`. Then `pnpm test packages/posts` and `pnpm verify`.

**Change a number of a network:** the value in the rule file, `read` and `confirmed` (and `note`) of its source,
`rev` plus one, the golden test (value, day read, `(f)` for not confirmed) and the same number in `NUMBERS` of
`test/stand-in/judge.test.ts`, then KPO3 and `pnpm test packages/posts`.

## Let a new block type use stored totals

A block that asks for totals reads them through `useTotals` of `@erp/blocks` and works without this:
its totals are then computed live, or come from a rollup that another block's shape already asked
for. To have the plan job store totals for it, register its shape with `defineTotalsShapes(blockType,
extract)` in `packages/server/src/totals/shapes.ts`, beside the calls for `figure` and `chart` (no
other file imports that function today).

- `extract(settings, type)` returns an array of shapes (`TotalsShape[]`), one for each question the
  block asks: `{ typeId, dateField, dims, measures }`, or `{ typeId, unplannable: <reason> }`.
  Settings come from published configuration: read them defensively and do not throw. A publish
  never fails because of a block.
- The settings must have a text `typeId`.
- Never name a computed field (`storedTypeIn` reads it as unknown).
- Add cases to `packages/server/test/totals/shapes.test.ts`.

## Change record values without a version or a change-log row

Stored totals follow the change log. Code that changes record values without a new version and a
change-log row (a direct redaction, a bulk repair) must call `rebuildRollups` in the same change.
Writes through the record store need nothing.

1. In the `apply` of the `commitChange`, take `lockTotals(tx)`.
2. Read `storedRollups(tx, { typeId })`.
3. Call `rebuildRollups(tx, ids, reason, schema)` with the ids of the `building` and `live` ones only
   (`isActive`). It takes rollup ids, not type ids. An id that is already off gets a new active rollup,
   which would undo a staff "off". A `TotalsBusy` means that a rollup was switched off meanwhile: let
   it out of `apply`, so that nothing is written, and make the whole change again.
4. The old members still hold the old values until they are deleted. `totals.sync` does that soon
   after. When the values must be gone at once (an erasure), call `purgeBatch(tx, rollupId)` for every
   switched-off and failed rollup of the type until `more` is false, one batch per change.
5. Import from `@erp/records/rollup-maintenance` and add your file, with a reason, to
   `tools/checks/rollup-importers.json`. The check `rollup-importers` fails without it.

`writeComputed` uses `switchOffRollupsOf` inside the record store instead; do not copy that outside it.

## Test and measure stored totals

- `pnpm test:rollups`: the suite of stored totals in both record layouts, the slow cases included.
- `pnpm kpi:totals`: the readings TS9B-KT1 to TS9B-KT4 and the timing of the daily check on the volume
  data set `erp_perf` (seed it first, as for `pnpm kpi:k3`; this command neither seeds nor migrates
  it). Parts can run alone: `--answers`, `--build`, `--lag`, `--check`, `--exactness`. `--together`
  builds three at once. `--gate` exits 1 on a missed target. `--clean` removes what it made.

## Make a thing testable

A sort of thing becomes testable by registering a kind (track TAB1; `docs/ARCHITECTURE.md`, "Tests of
everything"). **No real kind starts before track TAB3 is in `main`**: both gates answer `no_guard`.
The kind `demo.greeting` below does not exist:

```ts
import { defineTestKind } from '@erp/server/experiments';

defineTestKind({
  key: 'demo.greeting', family: 'text', scope: 'tenant', // at most 80; scope: whose home
  delivery: 'drawn', watchedBy: 'engine', // 'outside': a provider delivers; 'kind': it moves its tests
  confirmsMissing: false, acts: ['show'], limits: [], // what a version may do, and its limits
  goals: () => [{ key: 'reply_1d', measure: 'share', better: 'more', role: 'winner', afterHours: 24,
    baseline: 0.1, capMinor: null, uncutCapMinor: null, uncutBaseline: null, currency: null,
    tolerance: 0.1 }],
  exampleSubject: 'welcome', minDays: 7, maxDays: 30,
  current: async (_read, subject) => ({ ref: subject, content: { text: 'Hello' } }),
  facts: async (_read, version, act) => ({ ref: version.ref, act }),
});
```

- `goals`: the KPIs, set beforehand; exactly one `winner`. `exampleSubject` (default `example`) is the
  subject `goals` is asked for when the kind is defined, so give one your `goals` can answer.
- `current`: what is in use now, or null. `facts`: what the limits judge a version by.
- Optional: `follows` (the mode of another kind), `measure` (results per unit), `propose` (AI drafts).
- A faulty kind throws in a software test; elsewhere it is left out and reported.
- Tests: `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`, then
  `pnpm check:imports` and `node tools/checks/experiments-imports.mjs`. The stand-in kinds in
  `packages/server/test/experiments/stand-in-kinds.ts` show how a test opens a gate.
- Only `arm.ts` (the guard) may import `units.ts`. A page's procedure never asks the engine.
- A tick step: a file in `experiments/steps/` of `server` (`TenantTickStep`, one line in
  `TENANT_TICK_STEPS` before `purgeUnitsStep`) or of `server-admin` (`PlatformTickStep`, one line in
  `PLATFORM_TICK_STEPS`); add its name to `tenant-tick.test.ts` or `tick.test.ts`.

## Add a proposal kind

A proposal is a change that an answer of `ai.converse` suggests and the person confirms
(`docs/ARCHITECTURE.md`, section 29). Nothing is written before the confirm.
A turn of the assistant stores the same kinds (`docs/ARCHITECTURE.md`, "The assistant (track TAS1)"). The
kinds today are `create`, `update`, `workflow` and `action` (a procedure and its input).

1. **The migration.** Additive, in your part's number block. Add the columns the kind needs and replace
   the kind check, in two files, as `4611_ai_proposals_actions.sql` and `4613_ai_proposals_validate.sql`
   do. In one file the lock of the first statement would be held while the second reads every row.
   `ai_proposals_action_check` and `ai_proposals_action_only` tie the columns of `action` to it.

   The first file:

   ```sql
   alter table tenant.ai_proposals drop constraint ai_proposals_kind_check;
   alter table tenant.ai_proposals add constraint ai_proposals_kind_check
     check (kind in ('create', 'update', 'workflow', 'action', '<new kind>')) not valid;
   ```

   The second file, in a transaction of its own:

   ```sql
   alter table tenant.ai_proposals validate constraint ai_proposals_kind_check;
   ```

   The list holds every kind that any earlier migration or planned track uses.
2. **The types** in `packages/server/src/ai/actions.ts`: a member of `ProposalAction` and of
   `ProposalRequest`, and of `ProposalResult` if it gives something new. Add the tool
   (`proposalTools`, `requestOf`), and name it in the proposal system text of `ai/loop.ts`.
3. **The checks** in `proposeChecks`, with the caller's rights only. Every refusal is a tool error
   that tells nothing the person may not know. Return the records read, for the grounds.
4. **Perform.** A branch in `performAction` that checks again and runs with the stored
   `commandId`, so a repeat does it once. Map its errors in `refusalOf`.
   `confirmProposal` asks the quota `records.count` for `create` only: a kind that adds records
   must ask it too.
5. **Storage and "carried out"** in `ai/proposals.ts`: `insertProposals`, `ProposalRow`, `actionOf`,
   and how `allCarriedOut` of `ai/evidence.ts` finds, by the command id, that the action ran. Without that, a crash
   between begin and finish cannot be told apart from an action that did not run. If the kind holds
   values copied from what the answer read, `proposalHeld` must require whole grounds for them.
   It looks at the column `values` only today; `needsGrounds` in `ai/loop.ts` must agree with it.
6. **The part.** Its members in `PROPOSAL_ACTIONS` and `answerProposalPartSchema`
   (`packages/api-contract/src/schemas/ai.ts`), in `AskPart` (`packages/blocks/src/hooks.ts`), and
   in `showParts`: only what the person may see now.
7. **Tests** in `packages/server/test/ai/actions.test.ts`: each refusal (at the proposal and at the
   confirm, with nothing written), two confirms at once (one write), and a crash between begin and
   finish.
8. **An evaluation case** under `packages/server/test/ai-eval/cases/actions/` with
   `proposalsExactly` (`via: 'converse'`). Run `pnpm kpi:ai --gate`.
   The kind and its members go into `expectedProposalSchema` of `case.ts` first.
9. **The card** (built by track TUI16). A new kind is said in `packages/blocks/src/blocks/chat/proposal.ts` (what
   Confirm would do, and `complete` only when the card says all of it) and drawn in `parts/ProposalCard.tsx` (with its
   word in `DONE` there), with the texts `records:chat.proposal.<kind>` and `records:chat.proposal.said.<kind>`. Tests:
   `packages/blocks/test/chat/card.test.tsx` and `decide.test.tsx`.

## Keep a table after deletion

A deletion keeps the audit log, and any table listed in `RETAINED_ON_DELETION` (`packages/server-admin/src/lifecycle/retained.ts`; today the books of prepaid advertising money, `ads_funds`, `ads_charges` and `ads_refunds`, and the payments of invoices, `invoicing_payments`), before it purges the tenant (track T11F). Posted documents need no entry ("Add a document table", point 6). For another table that must outlive its tenant, in one change (it keeps whole tables only: an invoice that is a record of a customer's own type is not kept this way, `docs/OPEN_QUESTIONS.md`, C11F-1):

1. Add an entry to `RETAINED_ON_DELETION`: `{ kind, table, at, id, changed }`. `changed` is the column that every change of a row moves (or `at` when rows never change; a column that is null until the one change a row can have is enough, as `voided_at` of the payments): the closing transaction compares it and writes the table again when it moved, so an update that leaves it as it was would go unseen. `kind` (lower-case letters) is the folder of the files and the value of `retained_archives.kind`; `table` is the unqualified table of schema `tenant`; `at` is its `timestamptz` column whose UTC month names the file; `id` is the `uuid` column that orders rows of the same time. `books: true` for our own bookkeeping: its years then count from the end of the year after, like those of a posted document.
2. In a platform migration of your number block, widen the `kind` check of `platform.retained_archives` with a new constraint that lists every kind of the newest such migration (`4175`, or a later one) and yours (additive; never edit `1130`, `1517`, `4172` or `4175`).
3. Add a test that deletes a tenant with rows in the table and finds them, once, in `retained/<tenant>/<kind>/` and in the certificate.

## Add a profile of a system's export

A profile says what the tables of one system's export become (`docs/ARCHITECTURE.md`, section 30). It is data in `templates/crm/intake/`; no code changes, but a field the template lacks is listed in `tools/seed/crm-new-fields.ts` (step 3). In this order:

1. **The note first.** Write in `docs/design/part-40-vendors/` what the vendor's own pages say about the export: files, headers in each language, date and number forms, links, what is private. Mark what is not read at the source.
2. **Then the fixture with its expected values.** A maker in `templates/crm/intake/fixtures/make/`, added to `index.ts`, from the invented people of `make/people.ts`. Expected values come from the invented person, never from code of `@erp/intake`. Write `pnpm exec tsx templates/crm/intake/fixtures/write.ts` and commit `files/` and `expected/`.
3. **Then `profiles/<id>.json`**, naming **every column the note knows** in the tables that give records, in each language. A column without a field needs one of four reasons: `system` (the old system's bookkeeping), `duplicate` (says what a mapped column says), `private` (nobody should import it unasked), `scale` (a unit the field does not mean). Tables that must not become records are `leaveOut` with a reason. A field the template does not have is a `newField` whose key and type stand in `tools/seed/crm-new-fields.ts`, with the same label in every profile; add it there first if it is missing, or the tests refuse the fixture and the profile. The rules are no safety net: on tables nobody had seen `proposePlan` found 49 % of the fields at best (33 % with its limits as merged), so what a profile does not name is more often lost to a question than mapped. A name from memory is a further alias after the noted ones, marked `memory`.
4. **The README section** `## <id>` in `templates/crm/intake/README.md`, in the form its part "Profiles" describes: each column with where its name comes from and, without a field, which of the four reasons; the left-out tables; `Limits:`; the sentence `No real export file was available.`
5. **The tests and the figure:** `pnpm test tools/seed/crm-profiles.test.ts tools/seed/crm-exports.test.ts tools/seed/crm-exports-run.test.ts`, then `pnpm exec tsx tools/kpi/crm-exports.ts --print` (or `--gate`). Every export must be read, recognised and at its targets.

**How to correct a name** after a real export: add the header the file really has as an alias in the group of `profiles/<id>.json` (normalized as `normalizeHeader` gives it; the group's id stays its first alias, so no other place changes), change its row in the README (the alias and its source, no longer `memory`), rename the column in the maker of the fixture if the old name was wrong, write the fixtures again and run step 5. Never commit the customer's file: this repository is public.

**A new record type of the template** needs its bindings in `templates/crm/intake/concepts.json`, or `targetsOf` gives it without concepts and neither the rules nor a profile's unknown columns find its fields.

## Read the catalogue of businesses

The reader is in `packages/server/src/finder/catalogue/index.ts` (`docs/ARCHITECTURE.md`, "The catalogue of
businesses"), and `@erp/server/finder/catalogue` for another package.

- `catalogueReader()` gives the one reader of the process: `release()`, `count(search)`,
  `page(search, salt, cursor)`, `describePlace(place)`, and for staff `holdsPlace({ id, country, lat, lng })`. A search is `{ categories, places }`; a place is
  `{ country, region, city, postalPrefix, radiusKm }`, and a radius (1 to 100 km) needs a city. No categories means
  every category. At most 100 places and 400 categories.
- **`page` can answer no place and still give a `next`.** Loop until `next` is null, not until a page is empty.
  Keep the same search and salt (1 to 200 characters) with a cursor. A new release starts again from the front, so
  a caller drops repeats by the place's `id`.
- `count` is an upper limit, not a promise of that many places: it also counts places staff took out.
- **Do not keep the places of a page.** Staff can take a business out at any time (`finder.removals.add`); only a new
  `page` leaves it out. Whatever is stored of one is asked again with `platformApi().finder_removed(ids)`.
- Errors: `CatalogueError` with `catalogue_missing`, `search_invalid` or `cursor_invalid`. A missing file can also
  come as `ObjectStoreError` `store_failed`, because S3 answers 403 to a key that may not list. Handle both; neither
  means "no places".
- **In tests** write the invented catalogue with `writeInventedCatalogue` (`tools/finder/invented/README.md`), point
  `FILES_DIR` at its folder, and give `createCatalogueReader` an `inUse` (release and the hash of each index) and a
  `removed` of your own, so that no database row is needed. `packages/server/test/finder/catalogue/support.ts` has a
  store in memory and `readerOptions`, which makes both.

## Add a change that staff can undo

For a value of lead finding that holds for all tenants (`packages/server-admin/src/finder/`).

1. In a file of your own, export a `FinderChangeKind` (`types.ts`): the staff `permission` the change needs, and
   `undo`, which reads the present value under a lock and puts `before` back only when the value is still `after`. It
   answers `undone`, `changed_since` or `not_undoable`. What it needs from outside the database is read by
   `prepare`, before the transaction. `removals.ts` is the plain example, `catalogue.ts` the one with `prepare`.
2. The change itself runs in one transaction and calls `noteFinderChange` (from `note.ts`, not `changes.ts`) in it,
   with `kind`, `subject` (1 to 200 characters), `before`, `after` (JSON, or null for no value), `reason` (1 to 500
   characters) and `by`. In a procedure, also `context.audit.record(tx, ...)`.
3. Add one line to `FINDER_CHANGE_KINDS` in `kinds.ts`. The name is 2 to 40 lower-case letters or `_`. Without the
   line the change is listed and cannot be undone. `finder.changes.list` and `undo` then work for it with no further
   code.
4. A new permission follows "Add a staff permission". A new procedure also goes into the lists of
   `packages/server-admin/test/gate/gate.test.ts` and `test/overrides/no-record-data.test.ts`, and one that only reads
   into `READ_ONLY_PROCEDURES` (`packages/server-admin/src/audit.ts`).
5. Tests as in `packages/server-admin/test/finder/`: the undo, `changed_since`, a second undo, a role without the
   permission. A test that commits rows in `platform.finder_catalogues`, `finder_changes` or `finder_removals` of `erp_test`
   holds the lock of `packages/db/test/finder-catalogue.ts`, briefly; better roll the transaction back.

## Add a sign-in dialect

A dialect is what an advertising vendor wants otherwise than the standard code flow. A connector without one signs in as before.

1. Read the vendor's page and note address, members, answer and errors in `docs/research/advertising-sign-in.md`, with what is not confirmed.
2. Add the entry to `OAUTH_DIALECTS` in `packages/server/src/connectors/oauth/dialects.ts` (`clientIdParam`, `codeParam`, `token`, `pkce`, `paramsFromEnv`). A new kind of difference is a new member of `OAuthDialect`, honoured in `flow.ts` and, for the callback's code, `callback.ts`.
3. A token answer of another shape: write its fixtures first, then the branch in `flow.ts`. No vendor's message goes into an error.
4. Give the fake vendor the behaviour from the vendor's page, not from the table (`packages/server/test/connectors/ads-fake.ts`), and add cases in `oauth-dialects.test.ts`, with attacks on state, session and repeated parameters.
5. A new variable of `paramsFromEnv` goes into `.env.example`.
6. Run `pnpm test packages/server/test/connectors`. `oauth-golden.test.ts` and `oauth-golden.json` must pass unchanged: other connectors sign in as before. A change to sign-in is reviewed independently.

## Add a platform to the advertising door

All files are under `packages/server/src/advertising/transport/` unless named.

1. Add the connector `packages/server/src/connectors/types/<platform>-ads.ts` (API host first, `operations: []`, `clientAuth: 'body'`), export it in `connectors/index.ts`, its texts in the catalogs, its feature key (off) and its variables in `.env.example`.
2. `platforms.ts`: the entry in `ADS_PLATFORMS` (connector, key, variables, hosts). `wire-types.ts` stays byte for byte as the contract file.
3. A platform name that the check lists of `4100` and `4101` do not know needs a new additive migration (`amazon` is in them already).
4. `secrets.ts` (which secrets it has), `request.ts` (download hosts, uploads), `accounts.ts` (every place a request can name an account, object or identity; manager calls), `pacing.ts` (`ADS_APP_RATE`), `reduces.ts` (only what a request alone proves to be a pause or removal).
5. `reach.ts`: what an account under our manager may ask. **A new path for an account under our manager is added to `transport/reach.ts`, after a look at what its answer can hold; without that nothing leaves.** A new header or id goes into `reach.ts` or `accounts.ts` the same way.
6. `managers.ts` and `tools/ads/manager-sign-in.mjs`: what kind of credential it is (refresh token or token without an end) and where its redirect goes.
7. Tests: samples and swapped forms in `packages/server/test/advertising/transport/requests.ts`, one line per sample in `door.test.ts`, then `accounts`, `reach`, `send-wire`, `managed` and `leak` tests, and `packages/server/test/isolation/advertising-transport.test.ts`.
8. Run `pnpm test packages/server/test/advertising/transport`, `pnpm kpi:k1 --gate` and `pnpm verify`. A change to this folder is reviewed independently.

## Renew a manager credential

**From `setCredential` until the new credential is opened and proven, no managed request of that platform is sent, pauses included.** Check the new value first, do it when nobody needs a pause, and stop the platform before if in doubt: pause the managed campaigns that could overspend, while the old credential still works or on the platform's own screen (this track has no stop switch of its own).

1. Check the value first: the account you sign in with is our manager account, and you know its id. For a Meta system-user token pasted by hand, look at it in Meta's Access Token Debugger: it never expires. `--dry-run` shows the steps and the redirect address and sends nothing.
2. On your own machine set the sign-in variables of the platform (`docs/HUMAN_TODO.md`, 41-TADH-12) and run, as staff with `advertising.money`:

   `node tools/ads/manager-sign-in.mjs <google|meta|microsoft|tiktok|linkedin> --external-id <id> [--billing-id <id>] --admin https://admin.<domain> [--paste]`

   It asks for your e-mail code and authenticator code, prints the platform's address, takes the answer and prints "stored". It never takes a credential as an argument and writes no file. Microsoft asks for a second factor on its page.
3. On test hosting set `DEPLOY_MODE`, `APP_ENV`, `TENANT_DOMAIN`, `APP_DOMAIN` and `ADMIN_HOST` too (`.env.example`): with `APP_DOMAIN` alone Meta, TikTok and LinkedIn get a wrong redirect address, and the tool does not warn.
4. Wait for the job `ads-managers` (the cron run of the client side, about a minute), then look at `advertisingManagers.list`: `state` is `ready`. `advertisingManagers.check` asks for another look. For Meta and TikTok the check is the shape only; `verifiedAt` is set by the first accepted request.
5. `failed`: read `lastError` (`sign_in_again`, `inbox_mismatch`, `inbox_unreadable`, `bad_shape`, `secrets_unavailable`) and run step 2 again; a temporary failure is retried after 15 minutes.

The key pair is made once with `node tools/ads/manager-key.mjs` (public key in the admin project, private key in the client project and the worker, never the other way round). With a new pair, set again any credential still in state `received`; one already `ready` is sealed with the master key and stays.

## Raise the API version of an advertising wire (`ads-wire-microsoft`)

`packages/ads-wire-microsoft` speaks version 13 of Microsoft Advertising's REST interface. Microsoft names no
end for it (`API_VERSION_SUNSET` is null).

1. **Release notes.** Read Microsoft's release notes and migration guide of the new version on
   learn.microsoft.com.
2. **Research document.** Change `docs/research/advertising-wire-microsoft.md` first: per operation its page,
   the day read, the request and `Confirmed:`; also the error codes, time zones, languages and open points.
3. **Fixtures.** Change the version in the addresses of the `build` fixtures, and for every shape that changed
   write the fixture from the new page, with the new `page`, `read` day and `confirmed`. See it fail. No
   fixture is deleted. Each changed fixture gets a row in `test/fixtures/CORRECTIONS.md` with the page that
   proves the old value wrong. Tests that name `v13` themselves change with it.
4. **Code.** Change the operations, the tables in `src/vendor/`, the codes in `src/errors.ts` and the notes
   (page, day, `confirmed`, text) until the fixtures pass.
5. **Version.** Then `API_VERSION` and `API_VERSION_SUNSET` in `src/constants.ts`.
6. **Proof.** `pnpm test packages/ads-wire-microsoft` and `pnpm verify`. Add a line to `docs/DECISIONS.md`.
   Both prove that the code fits the fixtures, not that Microsoft accepts the requests: see `docs/HUMAN_TODO.md`,
   TADB-1.

## Raise the Google Ads API version

The package is `packages/ads-wire-google` (what it does: `docs/ARCHITECTURE.md`, "Google Ads wire"). It is on
`v26`. `src/wire.ts` is never changed here: it is the frozen contract.

1. **Release notes.** Read Google's release notes (<https://developers.google.com/google-ads/api/docs/release-notes>)
   for every version from ours to the new one, and the end days
   (<https://developers.google.com/google-ads/api/docs/sunset-dates>). Note what touches an operation, an error
   code or a field, and add it to `docs/research/advertising-wire-google.md`.
2. **Definitions.** Download the two definition documents, the first with the new version in its address
   (`https://googleads.googleapis.com/$discovery/rest?version=v<n>` and
   `https://datamanager.googleapis.com/$discovery/rest?version=v1`) into `.tmp/`. The script takes only `v26`: in
   `test/extract-fields.mjs` change `googleads:v26` and `GoogleAdsGoogleadsV26` to the new version first. Then run
   `node packages/ads-wire-google/test/extract-fields.mjs <ads.json> <datamanager.json>`, then
   `pnpm exec biome check --write packages/ads-wire-google/test/fixtures/v26-fields.json` (the file keeps its name).
3. **Constants.** `API_VERSION` in `src/request.ts` (`wire.apiVersion` in `src/index.ts` is that constant) and
   `apiVersionSunset` in `src/index.ts`: the first day of the month Google names.
4. **Addresses in the tests.** Change `/v26/` in `test/fields.ts` and in the fixtures, and the `v26` that other
   test files name themselves (error types, addresses; `test/account-of.test.ts` also has `v25` as "another version").
   `test/conformance.test.ts` also expects the end day, `apiVersionSunset`.
5. **Run** `pnpm test packages/ads-wire-google`. An unknown name shows a field or value that is gone or renamed.
   The extract holds names only, so a changed meaning does not show there: step 1 is for that.
6. **Fixtures.** Read the pages of the changed operations again. For every shape that changed, write the fixture
   from the new page first, see it fail, then change the code. Set `read` (and `page`, `confirmed`) in the
   fixtures, and page, day and note in `src/notes.ts`. The day stands there once for all notes, in `open`: a note
   whose fixtures were all read again needs a day of its own. No fixture is deleted.
7. **Live check.** Run `node tools/ads/live-google.mjs` when it exists (TADG2 builds it), see `docs/HUMAN_TODO.md`,
   TADG-1. Then `pnpm verify`, and add a line to `docs/DECISIONS.md`.

## Add or change an advertising text rule

The package is `packages/ads-text` (what it does: `docs/ARCHITECTURE.md`, "Ad text"). Rules are data: no number or
word of a platform stands in the code.

1. **The page.** Open the vendor's page (or the authority's, where a law is behind the rule): the rule's
   `source.page`, or the tables of `docs/research/advertising-text-rules.md`. Read what it says today.
2. **The JSON.** Edit `src/rules/length.<platform>.json`, `style.json`, `words.en.json` or `words.es.json`. The
   shape is `test/rule-schema.ts`: ids are unique, words are plain text (no patterns), and no word is listed twice
   for one code, language and platform. A word usually belongs in both languages.
3. **`source`.** Set `page`, `read` (the day) and `confirmed`: `true` only when the page states what the rule
   checks.
4. **Research file.** Add or correct the row in `docs/research/advertising-text-rules.md`.
5. **Examples.** In `test/fixtures/examples/<code>.json` add a line that the rule must refuse (`bad`) and a near
   miss that must pass (`near`, with a `note` that says why). A changed length or number of lines also changes the
   expected table in `test/lengths.test.ts`. See the new tests fail before the rule, when you can.
6. **Run** `pnpm test packages/ads-text` (the example set must pass no bad line and refuse at most 5 % of the good
   ones: `.tmp/ads-text-examples.json`), then `node tools/kpi/ads-text.mjs --gate` (it needs the local database and
   records a KAD9 reading), then `pnpm verify`.
7. **The prompt.** `packages/server/src/ai/ads-text/prompt.ts` says in words what the checker judges. A new word
   rule may also fail a recorded answer: 57 of the 60 briefs must pass at the first try, and today exactly 57 do.

**A change of a length or of the prompt changes the requests**, and the test of the recorded answers then fails.
The answers are recorded again, as a new round `<n>`, by an agent that sees only the rendered prompts and neither
the rules, the checker nor the repository. No answer is edited by hand.

```
pnpm exec tsx --tsconfig packages/server/tsconfig.json \
  packages/server/test/ai-eval/ads-text/recording.ts render --round <n>
# the agent reads .tmp/ads-text/round-<n>/prompts/<number>.txt and writes
# packages/server/test/ai-eval/ads-text/recorded/round-<n>/<number>.json
… recording.ts check --round <n>
… recording.ts assemble --round <n>
… first-try.ts --gate
```

## Add a language to the ad text rules

Today the checker reads English and Spanish (`CHECKED_LANGUAGES`); any other language is `not_supported`, so the
steps below are all needed before a language is switched on. A language in another script than Latin needs more:
the matcher and its look-alike tables are built for Latin letters, and letters of another script are refused as
words the checker cannot read (`unreadable` in `src/check.ts`).

1. **Examples first** (Q41.310): lines in the language that must be refused and lines that must pass, written by
   someone who does not write the rules. In `test/examples.ts` allow the language in the `language` member of
   `exampleSchema` and give it a text in `FRAMES`.
2. **Word lists.** `src/rules/words.<language>.json` with every code the other two have, all errors, for all
   platforms, each rule with its `source` and a row in `docs/research/advertising-text-rules.md`. Decide which
   claim words are also looked for in texts of the other languages (`languages` of the rule).
3. **Code.** In `src/check.ts` import the file into `WORD_RULES` and add the language to `CHECKED_LANGUAGES`. Look
   at the patterns that hold words of the two languages (`src/facts.ts`, `src/contacts.ts`).
4. **Data.** Add the language's words to `src/data/figures.json` (currencies, per cent, scales, units, terms,
   discounts, credit), `contacts.json` (number words, "dot", words before a document number), `small-words.json`
   (small words and ordinary pairs) and, where needed, `acronyms.json` and `lookalikes.json`.
5. **Tests that name the two languages:** `test/check.test.ts` (the list), `test/categories.test.ts` (each code in
   each language, accents). `loop-language-without-rules` in `cases/ads.text` uses `fr`: if French is added, give
   that case a language that still has no rules, and say so in `docs/DECISIONS.md`.
6. **Prompt.** The "Language" part of `prompt.ts` names the words that need a proven claim; add the language's.
7. **Briefs.** Add quality briefs in the language. The number 60 and the floor are fixed in several places, which
   change together: `BRIEFS` in `tools/kpi/ads-text.mjs`, `FIRST_TRY_FLOOR` in `ads-text/first-try.ts`, and the
   counts in `ads-text-cases.test.ts`, `ads-text-eval.test.ts`, `ads-text.test.ts` and
   `tools/kpi/test/ads-text.test.ts`. Then record a new round (above), because the requests changed.
8. Run `pnpm test packages/ads-text`, `node tools/kpi/ads-text.mjs --gate` and `pnpm verify`.

## Change a platform's spending rule

For `packages/ads` (`docs/ARCHITECTURE.md`, "The kernel of advertising"). A money rule that the guard uses may become
stricter on a page's word. Making it milder lets more money be spent: take the reading with the higher worst case when
pages disagree or say nothing.

1. **Source page.** Read the vendor's own page (the list: `CAPABILITIES.<platform>.sources` in `src/capabilities.ts`,
   and the pages named beside the constants of `src/spend.ts`). Note the address, the day and the sentence.
2. **Table.** `CAPABILITIES` in `src/capabilities.ts`: `spend` (`dayPerMille`, `period`, `settleHours`,
   `effectMinutes`), `figureDelayMinutes`, `edits`, `minDailyUsdCents`, and the platform's `sources` (`page`, `read`,
   `confirmed`; `false` when the page does not confirm the value). Raise a number when the page allows more than
   stands there; when it allows less, leave it. `test/capabilities.test.ts` holds the numbers of design 14.4: change
   them there with the page. The type is fixed by design 14.4, so no member is added.
   "Leave it" is for `spend` and `figureDelayMinutes`, where a higher number is the stricter one. `edits` and
   `minDailyUsdCents` are what the platform refuses: there a stricter page (fewer edits, a longer gap, a higher
   smallest budget) is taken over.
3. **The two kinds of constants.** What the table cannot say stands in `src/spend.ts`, each with its page: what a change
   starts anew (`AFTER_NEW_BUDGET`, `END_DAY_STARTS_ANEW`) and what only one platform has (`META_EXTRA`,
   `NO_WEEK_WITH_END_DAY`). The dearest month of Q41.119 is worked out from the table and these; `FULL_WEEK` is the
   7,000 of every weekly platform.
4. **The other writings**, each from the page and never from `spend.ts`: the simulated platform (`RULES` in
   `src/simulate/world.ts`), the independent proof (`PAGES` in `test/independent/pages.ts`, which has its own day
   factor and delays) and, where the cost changes, `test/reference/spend.ts`.
5. **Fixtures.** Write the case for the new rule first, with its arithmetic in `why`
   (`test/fixtures/{spend,item,guard,watch}`), see it fail, then change the code. An old case that is now wrong is
   corrected by hand, never removed, with a line `Fixture corrected: <kind>/<name>: <arithmetic>` in
   `docs/DECISIONS.md`.
6. **Run.** `pnpm test packages/ads/`; `node tools/kpi/ads-kernel.mjs --gate` and
   `node tools/kpi/ads-kernel.mjs --plant all --histories 20000 --gate`; then
   `node --import tsx packages/ads/test/independent/run.ts --histories 20000 --seed <n>`; then `pnpm verify`. The first
   of the KAD1 commands writes `autobuild/kpi.json` and a row of `docs/KPI_LOG.md`: set `KL_STEP` to your step, else
   the row names TADKS17B. KAD1
   cannot see a wrong day factor or delay (its simulator reads them from `CAPABILITIES`): the independent proof with
   `PAGES` is what can.
7. **Independent review** by a Claude that did not see the work, before real money is spent: it reads the page, works
   results out by hand and plants a fault. Record the change, with page and day, in `docs/DECISIONS.md`, and look at
   `docs/HUMAN_TODO.md`, TADK-1.

## Read a failing KAD1 history

`node tools/kpi/ads-kernel.mjs` prints each history in which something did not hold as one line of JSON:
`{"chunk":…,"seed":…,"index":…,"violation":{"property":…,"at":…,"accountId":…,"month":…,"text":…},"isShrunk":…,"history":{…}}`.
The first history of each property is made smaller first (`isShrunk: true`); of several lines with one property use that one.

1. **What broke.** `property`: 1 an account's month over the limit of the last allowed raise; 2 the total of a month
   over the tenant's budget; 3 managed spending over the money received; 4 spending after a stop; 5 spending from the
   36th day after the last raise with our side dead; 6 another answer for the same input in another order, or an error
   thrown; 7 two live campaigns of one path. A month above a limit that was lowered after the last raise is no
   violation (the reading counts it apart).
2. **The same history again.** `node --import tsx packages/ads/test/kad1/worker.ts --seed <the run's --seed, 17 by
   default> --first <chunk> --chunks 1 --size 100` (100 histories; the `seed` in the line is the chunk's own, not the
   one to give).
3. **Keep it.** Write `packages/ads/test/kad1/cases/<what-was-wrong>.json` as
   `{"name": "…", "wrong": "…", "history": <the history of the line>}`. `pnpm test packages/ads/test/kad1/kad1.test.ts`
   plays it, red until it is mended and from then on for ever.
4. **Look inside.** The history holds the accounts, the events (`events`), what becomes of each request (`fates`),
   whether the watchdog lives (`hasWatchdog`), the limits and the rates. This script, saved as `.tmp/tadk/replay.ts`
   (not committed), prints every answer of the guard, every request sent and the violations; run it with
   `node --import tsx .tmp/tadk/replay.ts packages/ads/test/kad1/cases/<name>.json [planted fault]`:

   ```ts
   import { readFileSync } from 'node:fs';
   import { checkHistory } from '../../packages/ads/test/kad1/checks.ts';
   import { isFault, planted } from '../../packages/ads/test/kad1/plant.ts';

   const [file = '', fault] = process.argv.slice(2);
   const { history } = JSON.parse(readFileSync(file, 'utf8'));
   const checked = checkHistory(history, {
     ...(fault !== undefined && isFault(fault) ? planted(fault) : {}),
     onGuard: (input, verdicts) => {
       for (const [n, { verdict, reasons }] of verdicts.entries()) {
         console.log(input.now, input.changes[n]?.action.kind, verdict, reasons.join(','));
       }
     },
     onSend: (change, _, at) => console.log(new Date(at).toISOString(), 'sent', change.action.kind),
   });
   console.log(checked.violations);
   ```

5. **Whose fault.** Find the last allowed raise before `violation.at`: its limit is the one compared. Then ask, by hand
   from the vendor's page, whether the platform may spend that (`src/simulate`), whether the stand-in gave the guard
   something a real server could not know, or left out something it does know (`test/kad1/pipeline.ts`), whether the
   check reads Q41.129 rightly (`test/kad1/checks.ts`), or whether the guard counted too little (`src`). A fault of the
   stand-in is also a duty of the real server: write it in `docs/DECISIONS.md`. No check, share or planted fault is
   loosened.
6. **A planted fault that is not found** (`--plant <name>|all`, at most 20,000 histories) means that the generator
   became weaker or the guard changed: make the histories stronger, never take the fault off the list.

A failure of the independent proof is played again with
`node --import tsx packages/ads/test/independent/run.ts --seed <n> --only <number>`.

## Show a module's settings

The pages `/settings/modules` and `/settings/modules/<module>` draw every registered module from its declarations. A new module needs no screen. A module whose own page replaces the general form (today `personal`) names that page in `apps/client/src/views/settings/module-settings/own-pages.ts`: the list then leaves the module out, and `/settings/modules/<module>` leads to its page. Having a page is not enough: `assistant` (`/settings/voice`) and `shell` (`/settings/navigation`) have pages and are still listed.

1. Declare the settings ("Declare a module setting", above) and add the module to `MODULE_SETTINGS`. A setting with the scope `tenant` and `tenantEditable: true` can be changed on the page.
2. Catalog, in `packages/i18n/locales/en.json` (then `pnpm i18n:test-language`):
   - `shell:moduleSettings.modules.<module>.title` and `.about`: the module's name and one sentence about it. Without them the list shows the module's key and no sentence;
   - each setting's `labelKey` and `helpKey`, and the label of every option and property of its field.
3. The field itself is drawn by `SettingField` of `@erp/ui/setting-field` from the description of the field (`f` of `@erp/settings-registry`). A list of choices or an object needs no form of its own. A new kind of field needs its place in `packages/ui/src/components/setting-field/`; `isKnownField` there says which kinds it draws.
4. Who sees it: the pages need the grant `customize`; the procedures `settings.module.list`, `get`, `set` and `reset` need the feature `settings.module` too. Without the feature the page says what module settings do and whom to ask.
5. Staff set presets for the same declarations on `/setting-presets` of the admin app.
6. Tests: the component tests in `apps/client/test/`, and `pnpm test packages/server/test/isolation/settings-module.test.ts`.

## Add a kind of document

A kind of document is a format `@erp/intake-docs` reads (`docs/ARCHITECTURE.md`, "Reading documents (track TIMPU1)").

1. **The kind.** Add it to `DocFormat` (`src/types.ts`) and say in `src/kind.ts` how it is told from its bytes. A
   name or a hint from the sender never decides alone.
2. **The reader's contract** (`src/reader.ts`): it gets the bytes, the limits and `emit`, gives lines, tables and
   notices through a `Collector` (`src/collect.ts`), answers nothing when done or the code that says why there is no
   document; whatever it throws is `corrupt`. Time and memory are the parent's. A wrong cell is worse than a missed
   table: when unsure, give lines. Every value needs a place.
3. **One entry** in the table `READERS` of `src/core.ts`, loading the reader with its first document. A large parser
   is imported when first used. Nothing outside the reading process calls a reader, and `src/index.ts` does not
   export one.
4. **Tests run in one reading process** with `readMany` (`test/read-many.ts`), never by calling the reader.
5. **Hidden text.** Say what of the format a person cannot see (D8). Leave out what is certainly hidden
   (`hidden_text`), mark what is not certain (`maybeHidden`, `hidden_unsure`), and pass text through `src/signs.ts`.
6. **Limits.** Check `DOC_LIMITS` before the parser does the work (size, unpacked size, elements, pixels); if a
   library cannot be bounded, the process's clocks and memory are the last resort, not the first.
7. **A made-up document**: data in `documents/data/`, the writer in `tools/documents/`, then
   `node packages/intake-docs/tools/make-documents.mjs` (and `--check`). Invented people and firms only.
8. **Attacks and damaged files**: add the format's attacks to `test/attacks.ts` (each ends as its expected code),
   and damaged copies in `test/damage.ts` and `test/damaged.test.ts`. A new test file goes into one list of `SUITES`
   in the track's gate script if that is still run. A new export is added to `test/shapes.test.ts`.

## Add a settings page with a form drawer (track TUI06)

The page's address is a file of `apps/client/src/screens/` and its entry in Settings a call of `registerShellEntries`
("Add a screen to the shell" below). Its label key, feature and grant also stand in
`apps/client/src/views/settings/data-in-access.ts`; the page and its `loadData` both ask `pageAllowed` of that file. Use `parts/PageFrame` for loading, error and empty, and `parts/FormDrawer` for the form:
the page keeps what was typed, says `dirty` and `saving`, and gets `onSubmit` and `onClose`. A drawer or dialog opened by
state spreads `useReturnFocus()` (`@erp/ui/page-parts`) on its content, else the focus is lost when it closes
(`FormDrawer` does it itself). A change that sends more than one call takes `ownCache(queryClient)` when it starts and
sends nothing once that is not `mine()` (`settings/currencies/UsedCurrencies.tsx`), so that nothing goes out in the next
user's name.

## Ask whether an import made a record

An import writes records like a person, but must not set off noise unless its project asked for it (`setsOff`: `workflows`, `notifications`, `webhooks`, `integrations`, `ai`). The mark is `packages/server/src/intake/mark.ts`.

- `isQuiet(db, { typeId, id, version }, kind)` is true when an import made that version of the record and its run leaves `kind` out. A new job on `record.*` that makes noise (sends, calls out, starts something, asks a model) asks it first thing, before it writes any row, and returns without a commit: `if (await isQuiet(ctx.db, w, 'webhooks')) return;`, where `w` is the event's `typeId`, `id` and `version`. Give the job a test with a ledger row and without one (`packages/server/test/intake/mark.test.ts` is the form). Bookkeeping (formulas, links, search, counts) never asks.
- `importMarkOf(db, w)` answers `{ projectId, runId, setsOff }`, or null for a write no import made.
- `linkOf(db, typeId, recordId)` (`intake/store.ts`) answers `{ projectId, sourceObject, sourceKey, recordVersion, sourceChangedAt, runId }` or null: which row of which source a record came from.

Neither reads a value of the record. Neither checks the caller's rights: ask the record store first before anything about the answer reaches a person.

## Add a source of an import

A source is what a project reads. The kinds of a project are `files` and `connector`.

1. A collector, `registerCollector(kind, collector)` of `intake/collect.ts`. It gets `CollectSlice` (the job's context, run, project, the run's `progress` and `cursor`, the limits, `sliceMs`, `clock`) and answers `done`, `again` with seconds, `paused` or `stopped` with a code. It does at least one step and ends within `sliceMs`, and saves with `commitInSlice`, never `ctx.commit`.
2. It writes staging with `beginObject`, then `stagePage(tx, ...)` in the caller's own transaction, together with its `cursor` (`saveCursor`), and `endObject`; `addSourceInfo` for what a connected source says about itself (`intake/stage.ts`). A page that is read twice must give the same `readIds`. `object_stale` means: begin the table again and read it from its first row.
3. A new kind of file is an entry in `SOURCE_TYPES` (`intake/uploads.ts`: extension, media types, reader) and, for a new reader name, `registerReader(name, reader)`. A file is read only after `scanSource` called it clean; the files reader does that already.
4. A new kind of run has its line in `RUN_JOBS` (`intake/store.ts`), so that a cancel and the sweep can queue its job; a cancel ends a run of a kind without one at once, and the sweep ends a stalled one only after 8 days.
5. Errors and `cursor`, `progress`, `counts` and notices hold ids, numbers, codes and names of tables and columns, never a value of a row.

## Replace the voice provider

Only `packages/server/src/adapters/speech.ts` talks to Azure Speech; the names of its voices are in
`packages/server/src/voice/voices.ts` (`docs/ARCHITECTURE.md`, "Voice in and out").

1. Write a new file beside it behind `SpeechAdapter` (`transcribe`, `speak`) and let `choose` in `speech.ts` pick it
   by its own variables, checked at each call and never at start-up; add them to `.env.example`, and empty to `env` in
   `tools/dev/stack.mjs`, so that a local stack never asks the provider. Keep: an EU
   endpoint, requests through `vendor-http.ts` (time and byte bounds, no redirect), one second try on 429 and 5xx,
   only `SpeechUnavailableError` out, no log line, and the stand-in's rule. It takes the five sound kinds of
   `SoundType`, and its `seconds` is what it measured, because that is counted.
2. Add the file's line to `tools/checks/egress-allow.json`, with the hosts.
3. Name its voices in `packages/server/src/voice/voices.ts`, one per language. A provider that does not take SSML
   needs its own way to send text that can never be read as markup (`voice/ssml.ts`).
4. Tests: `pnpm test packages/server/test/adapters` asks for the exact requests, the time limits, the second try,
   the table of settings and no sound, text or key in any error; rewrite the cases of the requests for the new
   provider and loosen none. `pnpm test packages/server/test/voice` asks that nothing is kept and that hostile text
   and hostile answers do no harm.
5. Before switching, change the two variables that `packages/server/test/live/speech.live.test.ts` asks for
   (`missing`, near its top) to the new ones and run `pnpm test:live speech` with the new key: at most 12 % of the
   words wrong in each language.
6. Change the list of subprocessors and the privacy notice before a customer's sound reaches the new provider.

## Add a screen to the shell

The shell is the frame of the client: the menu, the user menu, Settings, the head of a page and the landing page. `docs/ARCHITECTURE.md`, "The shell (track TUI01)", says how it works. No file of the shell lists the modules, so most of what follows is written in your module's own files. The screen itself follows `docs/REQUIREMENTS.md` section 23.

### 1. An entry of the menu, the user menu or Settings

Call `registerShellEntries` (`packages/server/src/shell/registry.ts`) in your module's handler file, `packages/server/src/procedures/<module>.ts`, which `packages/server/src/procedures/index.ts` imports already. From `packages/server/src/procedures/connections.ts`:

```ts
registerShellEntries({
  key: 'connections',
  place: 'settings',
  labelKey: 'connectors:menu',
  icon: 'plug',
  opens: { route: '/settings/connections' },
  feature: 'connectors.core',
  right: 'config.edit.workflows',
  order: 90,
});
```

- `key` is unique among all entries. A key that is taken is refused when the module loads.
- `place` is `menu`, `user` or `settings`. `group: 'main' | 'admin'` is for the menu only. An entry in Settings names an `icon`; the user menu draws the label alone, without an icon or a lock.
- `labelKey` is a key of the catalog with its namespace, from any namespace, also a new one: the client loads it (`useShellTexts`). Add the text to `packages/i18n/locales/en.json`, then run `pnpm i18n:test-language`.
- `feature` is a feature key, or a list of which one is enough. A new key starts off ("Add a feature key").
- `needs` (optional) is a feature the workspace must have besides, for an entry that needs one of several parts and also the module they are set in (`personal`); an entry with `needs` cannot be `soldApart`.
- `right` is one of: nothing (every member); a grant (`'customize'`); a list of grants, of which one is enough; `{ type: '<record type key>', action: 'read' }` (also `create`, `update`, `delete`); `'billingUser'`.
- `order` sorts within a place, ascending; equal numbers by key.
- `opens` is `{ route: '/...' }` for an address of the client (part 3), or `{ page: '<page key>' }` for a page of the company's app (place `menu` only). A `page` entry draws nothing itself: the company's own `nav_item` draws it, and the entry adds its number and its lock.
- `packages/server/test/shell/entries.test.ts` writes out which keys each member gets. Add your entry there. `packages/server/test/shell/registration.test.ts` checks its texts and address.

### 2. An icon

A name is one of `NAV_ICON_NAMES` (`packages/config/src/nav-icons.ts`; Lucide's names in kebab case). Its picture is in `NAV_ICONS` (`packages/ui/src/layout/nav-icons.ts`), each imported by name. A new icon needs both: `packages/runtime/src/nav/icons.ts` does not compile while a name has no picture, and `packages/config/test/nav-icons.test.ts` holds the list between 60 and 90 names. A screen asks for a picture with `navIcon` of `@erp/runtime`, which answers undefined for an unknown name:

```ts
const Icon = navIcon('plug');
```

Cost: every picture is in the client's first load, about 0.1 kB each (81 cost 8.8 kB). The shell was 339.76 kB of the 350 kB of K6 at the end of TUI01 part A. Add a name only with the entry that needs it.

### 3. A page with an address of its own

Add one file to `apps/client/src/screens/`. Its name is the address: dots are slashes, and a part that begins with `$` is a parameter, read with `useParams({ strict: false })`. No route is written anywhere. The whole of `apps/client/src/screens/settings.connections.tsx`, the screen of `/settings/connections`:

```tsx
import { useTranslation } from '@erp/i18n';

export { ConnectionsPage as default, loadData } from '../views/settings/connections';

/** The loading text of the page while its data is slow. */
export function Pending() {
  const { t } = useTranslation('connectors');
  return <p className="text-sm text-muted-foreground">{t('loading')}</p>;
}
```

- `default` is the page.
- `loadData` (optional, `PageDataLoader` of `apps/client/src/page-chunk.tsx`) reads what the page draws first. It checks for itself that the member may read it, and never throws an API error. It is not given the parameter of the address, so what depends on one is read by the page itself.
- `entry` (`export const entry = '<entry key>'`) names the entry whose right the screen follows. It is needed for a page under another one (a detail page) and for a module sold apart, whose locked entry leads elsewhere.
- `access` (`export const access = 'member'`) opens the page to every signed-in member (his own account).
- Without `entry` and `access` the screen follows the entry whose address is this one. A file with neither, at an address no entry has, opens for nobody.

`gateOf` (`apps/client/src/gate.ts`) only chooses what is drawn. The page's procedures still name their feature and right on the server and check again.

### 4. A small number at an entry

`number` of an entry with the place `menu`: Settings and the user menu draw no number, though it would be counted. 0 shows none, more than 100 counts as 100, and a number above 99 is drawn "99+".

```ts
number: {
  textKey: 'inbox:list.unread',
  count: (_ctx, known) => known.inboxUnread ?? 0,
},
```

- `known` (`KnownCounts`) holds what `me.get` read anyway: `inboxUnread` (the notifications) and `approvalsOpen`. Take from it when you can.
- Otherwise `count(ctx, known)` makes one indexed read at most. `me.get` is polled, so every read is paid again and again by every open window.
- `textKey` is read to a screen reader and takes `count`: give it plural forms in the catalog (`unread_one`, `unread_other`). The key above shows the form; use one of your module's namespace that says what is counted.
- A count that throws is left out and logged.

### 5. A locked module

A module that is sold apart is shown with a lock to a workspace that lacks it. From `packages/server/src/procedures/domains.ts`:

```ts
registerShellEntries({
  key: 'domain',
  place: 'settings',
  labelKey: 'shell:domain.menu',
  icon: 'globe',
  opens: { route: '/settings/domain' },
  feature: 'domains.custom',
  right: 'customize',
  order: 70,
  soldApart: { aboutKey: 'shell:domain.about' },
});
```

A lock is shown when all of this holds (`packages/server/src/shell/locks.ts`):

- the workspace has none of the entry's features, and its billing stage is `ok` or `past_due`;
- a public plan contains one of them;
- the member holds the right, or is the billing user (who sees every lock); where the app lacks the record type of the right, holders of `customize`;
- the setting `shell.modules.locked` is `show` (the default; staff set it for a preset, `hide` turns every lock off).

The reason is `trial` when the plan in force has the module and the free trial leaves it out, else `plan`. A public plan in force that already has it, and staff switched it off, shows nothing. What a plan that is not public contains is not known here: on such a plan the reason is always `plan`, also where the plan has the module. The entry leads to `/module/<key>`, and so does the page of a `page` entry.

The text of `aboutKey` says what the module does. It names no record, no count of anything of the workspace and no price (the page reads the prices itself), and with a list of features it must be true with any one of them.

### 6. The head of a page and its buttons

A page of the company's app has its head already. A screen of your own draws `PageHeader` and writes its buttons where they belong in its own tree:

```tsx
<PageHeader titleId="settings-title" title={t('settings.menu')} />
```

```tsx
<MainAction
  suggested
  icon={NAV_ICONS.plus}
  type="button"
  className="ms-auto"
  onClick={() => emit('create')}
>
  {t('newRecord')}
</MainAction>
```

- `MainAction` is the one main button: on a desktop at the end of the title row, on a phone in the bar above the bottom bar. `PageAction` is a further button: in the title row before the main one, on a phone in the row under the title. All three are of `@erp/ui`.
- Of several main buttons the last mounted one without `suggested` moves. If all are `suggested`, one moves only when it is alone. The others stay where they are written. Mark `suggested` what a page can do without (the list's "New record").
- The moved button stands outside its `<form>` in the document: to submit, give `type="submit"` and `form="<form id>"`.
- Content over the page or beside it (a drawer, a window, a preview) goes inside `InlineActions`, so that its buttons stay in it. `DrawerHost` and `ModalHost` do this already.

### 7. A phone with a notch, and right to left

- `apps/client/index.html` sets `viewport-fit=cover`. Whatever fills the screen or touches an edge keeps the safe area free with `env(safe-area-inset-…)`. The frame, `Sheet` and `AuthLayout` do; a new full-height part does it itself (see `SAFE_EDGES` in `packages/ui/src/components/ui/sheet.tsx`).
- `start` turns with the direction and `translate-x` does not. Never put them together without an `rtl:` twin: `-translate-x-1/2 rtl:translate-x-1/2`.
- `scan()` of `e2e/a11y/scan.ts` checks by itself, on each screen it scans, that every open window (a fixed dialog that is not a drawer) stands in the middle and inside the page, and that every switch's knob is inside its switch; then it runs axe. Call `scanBoth(page, label)` for your screen, in a spec of `e2e/a11y/`, to get both languages.

### 8. Something on Today, and where a member lands

Today is the page with the key `today` of the CRM template (`templates/crm/objects/pages.json`). What a member sees there is a block with a filter on `user.id`:

```json
{
  "op": "eq",
  "left": { "field": "0190f200-0000-7000-8000-000000011404" },
  "right": { "var": "user.id" }
}
```

(the task's assignee; it stands in the `filter` of a `figure` and of a `list`). A block whose record type or filtered field the member may not read is left out by the server.

A member lands (`landingPageOf`, `packages/runtime/src/nav/landing.ts`) on the home page of their roles, else on Today, else on the first page of the menu; a page that does not open for them or is locked is passed over.

### 9. Pictures for the owner's page

`pnpm test:pictures` runs the files `e2e/pictures/<track>.shots.ts` and writes to `.tmp/pictures/<track>/`, which is not committed. Take `pictureFolder`, `SIZES`, `picture` (desktop or phone; it fails while the window has another size) and `drawMockups` from `e2e/pictures/pictures.ts`; `e2e/pictures/tui01a.shots.ts` is the example. It is not part of `pnpm verify`.

```ts
folder = pictureFolder('TUI01A');
await page.setViewportSize(SIZES.desktop);
await picture(page, folder, '01-today', 'desktop');
```

### 10. For whoever reviews a form

Answer by running it:

1. Opened and saved untouched: what is sent, and is it exactly what the server would do itself for a record made without the form?
2. Does an untouched save of an edit change nothing (no field written, no default over a stored value, no empty over a limit)?
3. For a procedure that takes limits, switches or options: is a missing or empty member never read as "no limit"?

### Where other parts plug in

- Part 47 (a member's own order of the menu): the option `own` of `menuOf` (`packages/runtime/src/nav/menu.ts`), an order and a hidden list for the container `root`, the top level: ids of company items and of own pages, keys of entries. `personalMenu` (`packages/runtime/src/personal/usePersonal.ts`) passes it, with `laid` for what lies deeper. It only arranges or hides what the answer holds.
- TAS7 (the assistant): `ask` of `me.shell` says whether the button "Ask" is there, and `apps/client/src/views/ask-panel.tsx` is the panel it opens.

## Take a payment for a module

A module that sells something defines a **purpose** once and calls `preparePayment` inside its own change. The rest (the page at Stripe, events, looking again) is done for it (`docs/ARCHITECTURE.md`, "Tenant payments (track TWS9)").

The example sells tickets. `orderOfCommand`, `insertOrder` and `markOrder` stand for the module's own code.

```ts
// packages/server/src/tickets/pay.ts
import { type Actor, commitChange, type TenantDb } from '@erp/db';
import { preparePayment } from '../tenant-payments/prepare.ts';
import { definePaymentPurpose } from '../tenant-payments/purposes.ts';
import type { PreparePaymentRefusal } from '../tenant-payments/types.ts';

export const TICKET_SALE = definePaymentPurpose({
  key: 'tickets.sale', // stored with each payment: never change it
  paid: (tx, p) => markOrder(tx, p.referenceId, 'paid'),
  waiting: (tx, p) => markOrder(tx, p.referenceId, 'waiting'),
  expired: (tx, p) => markOrder(tx, p.referenceId, 'expired'),
  refunded: (tx, p, amountMinor) => markOrder(tx, p.referenceId, 'refunded', amountMinor),
  disputed: (tx, p) => markOrder(tx, p.referenceId, `dispute_${p.dispute}`),
  differs: (tx, p) => markOrder(tx, p.referenceId, 'check_the_sum'), // deliver nothing
});

class NotStarted extends Error {
  constructor(readonly code: PreparePaymentRefusal) {
    super(code);
  }
}

export async function buyTicket(
  db: TenantDb,
  actor: Actor,
  input: { commandId: string; email: string; site: string },
) {
  try {
    return await commitChange(db, {
      actor,
      action: 'tickets.order',
      object: { kind: 'ticket_order', id: input.commandId },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        // The same command must find the same order, with the same id and the same price.
        const order =
          (await orderOfCommand(tx, input.commandId)) ?? (await insertOrder(tx, input.commandId));
        const made = await preparePayment(tx, {
          purpose: TICKET_SALE.key,
          referenceId: order.id,
          commandId: input.commandId,
          currency: 'SEK',
          lines: [{ name: 'Ticket', quantity: 1, unitMinor: order.priceMinor, kind: 'item' }],
          email: input.email,
          automaticTax: false,
          successUrl: `https://${input.site}/thanks`,
          cancelUrl: `https://${input.site}/tickets`,
        });
        if (!made.ok) throw new NotStarted(made.code); // takes the order back too
        return { orderId: order.id, paymentId: made.paymentId, payUrl: made.payUrl };
      },
      audit: ({ orderId }) => ({ orderId }),
      events: ({ orderId }) => [{ topic: 'tickets.ordered', payload: { orderId } }],
    });
  } catch (error) {
    if (!(error instanceof NotStarted)) throw error;
    return { refused: error.code };
  }
}
```

**`preparePayment`** writes the payment in your change and calls nobody. Rules:

- Prices include tax. `unitMinor` and the sum are whole minor units, `currency` is in upper case and is one of `MINIMUM_MINOR` (`amounts.ts`). A line has `kind` `item` or `delivery`.
- `commandId` is a UUID in lower case, as `newId()` makes it.
- `referenceId` is an id (letters, digits, `.`, `_`, `:`, `-`, at most 100), never a name or an address: it is kept in audit rows.
- `successUrl` and `cancelUrl` are https addresses of the tenant's own sites, else it throws `not_own_address`.
- A refusal (`ok: false`) has written nothing of the payment: `account_not_ready`, `tenant_restricted`, `pay_key_missing`. Show a sentence, and take your own writes back as above.
- The same `commandId` with the same purpose, reference, amount and currency gives the **same `payUrl`**, before anything about the tenant is asked. With other values it throws `key_reused`.
- A process of the public sites imports `prepare.ts` and `purposes.ts`, not `index.ts`, which brings the code that talks to Stripe.

**The six handlers** (`paid`, `waiting`, `expired`, `refunded`, `disputed`, `differs`):

- They also run when the workspace is closed, until its deletion began to remove rows. A job that a handler queues is skipped there, unless it is on the list of jobs that settle (`account: 'settles'`, "Add a job"): write what must not be lost in the handler itself.
- They run in the transaction that stores the fact. Keep them short and call nothing outside; queue a job (`enqueueJob`) for a mail or a call. If one throws, nothing is stored and the whole event comes again.
- The purpose's file must be imported in the client app and the worker, or payments of it cannot be worked off.
- `paid` can come after `expired`: money wins. Be ready to deliver, or to give back.
- `refunded` gets the change of the total in `receivedCurrency`. It is **negative** when a bank returned a refund. It can come without a `paid` before it: a sum that `differs` was given back.
- They run while the payment's row is locked. A change of yours that touches an order **and** its existing payment has to touch the payment first; the other order can end in a deadlock with an event.
- `differs`: money came that is not our sum (`p.receivedMinor`, `p.receivedCurrency`). Deliver nothing.
- `disputed`: read `p.dispute` (`open`, `won`, `lost`).

**A person is erased:** call `forgetPayer(tx, { purpose: 'tickets.sale', referenceId })` (`prepare.ts`) for each order of the person, in the same change and before the change writes to the orders (it locks the payments, see above). It empties the payer's e-mail address.

**Giving back and accepting.** The procedure `payments.refund` exists already. To offer either from your own procedure, give it the grant `customize`, call `assertMoneyActor(tenantContext(context))` first (no support session, a sign-in of the last 15 minutes), then `refundPayment(db, actor, { paymentId, amountMinor, commandId })` or `acceptPayment(db, actor, { paymentId, commandId })` (from `differs` to `paid`; your `paid` runs, and what came in is `p.receivedMinor`, not `p.amountMinor`). Both are in `tenant-payments/index.ts`. Both work while the feature is off. A sum in another currency cannot be accepted, only given back.

**A test** uses `packages/server/test/tenant-payments/payments-rig.ts`: the stand-in for Stripe and the whole client app. Define your purpose by importing its file, and make the order row your handlers expect.

```ts
const rig = await startPaymentsRig(); // in beforeAll; then rig.use(), and rig.close() in afterAll
const shop = await payingTenant(rig); // from ./support.ts
const p = await rig.start(shop, { referenceId: orderId }, 'tickets.sale');
const sessionId = await rig.open(p); // the payer opens the pay address
for (const event of await rig.during(() => rig.connect.paySession(sessionId))) {
  expect(await rig.send(event)).toBe(200);
}
expect((await storedPayment(p)).state).toBe('paid');
```

## Add a panel to a record's page

A panel is a tab of the block `module_panels` on the page of a record (docs/ARCHITECTURE.md, "Panels
of modules on a record's page"). Adding one changes no page.

1. **The folder** `packages/blocks/src/panels/<module>/`: the panel's component as the default export
   of its own file, and beside it the exported panel with every member:

   ```ts
   import type { RecordPanel } from '../../panels.ts';

   export const overviewPanel: RecordPanel = {
     on: 'unit',
     key: 'overview',
     feature: '<a key of FEATURES>',
     labelKey: '<namespace>:<key>',
     order: 10,
     needs: { fields: ['cost_total'], types: ['unit'], actions: ['read'] }, // leave out what is not asked
     Component: () => import('./Overview.tsx'),
   };
   ```

   `Component` is a loader, not a component. The component gets `typeId` and `recordId`. It reads and
   writes only through the hooks of `@erp/blocks`, takes its texts from the catalog, and has its
   loading, empty, error and no-permission states. A panel somebody may see but that has nothing to
   show keeps its tab and says so in its own empty state: the tab follows the right, never the
   content. An error message of a panel holds no record value (React prints it in the person's
   console).
2. **Register it** with one line in `registerStandardBlocks`, `packages/blocks/src/standard.ts`:
   `registerRecordPanel(overviewPanel);`. Never at the top level of the panel's own file: `@erp/blocks` says
   `"sideEffects": false`, so the bundler drops such a line (`tools/bundle/test/blocks-side-effects.test.ts`).
3. **The procedure checks for itself.** Its feature key, grant and hidden fields are checked on the
   server as for any procedure; that the tab is not drawn protects nothing.
4. **The label.** `labelKey` is `<namespace>:<key>`, and the namespace must be in `NAMESPACES`
   (`packages/i18n/src/init.ts`).
5. **On a page.** Whoever puts the block `module_panels` on a page sets `on`, `typeId` (the record's
   own type) and `recordId`. A new place is one line in `PANEL_PLACES`
   (`packages/blocks/src/panels.ts`), with its text `forms.option.<place>` of the namespace `builder`, which the
   builder's list of places shows. The check `no-crm-code` refuses the words deal, contact and company in
   `packages/*/src`, so a place needs a neutral word.
6. **Needs.** A need on an action other than `create`, `read`, `update`, `delete`, `export` is refused
   when registering: the browser is never told of others. Ask for a field or a type instead (a tag
   such as `cost` is asked for by the keys of its fields). `needs.class` is for the place `unit` only.
7. **The orders in use**, as the designs (docs/design) and the tracks' specs (`autobuild/specs`) give them; a
   tie is ordered by key:

   | Place | Order and key |
   | --- | --- |
   | `unit` | 10 overview, 15 `sale`, 20 costs and price, 22 `buying.purchase`, 24 `buying.value`, 25 `figures_outcome` and availability, 30 `checklists`, 32 `process`, 34 `transports`, 40 `work_orders`, 45 showroom, 47 `unit_channels`, 48 `market_listing`, 50 `work_advice`, 60 equipment, 64 `storage.set`, 66 `storage.fit`, 70 checks, 90 files, 95 timeline |
   | `customer`, `person` | 30 `checklists`, 32 `process`, 40 `work_orders`, 42 `recurring.billing` |
   | `sale` | 40 `handover`, 60 `market_deal` |
   | `offer` | 40 part payment, 66 `storage.fit` |
   | `purchase` | 30 `checklists`, 60 `market_deal` |
   | `work_order` | 15 `booking`, 16 `job_request`, 20 `work_estimates`, 30 `checklists` and `work_parts`, 40 `storage.exchange`, 50 `work_unit_cost`, 60 `work_loans`, 70 `work_report` |
   | `invoice` | 40 `work_billed` |
   | `supplier_bill` | 30 `buying.bill_split`, 40 `recurring.recharge` |

   A panel a design names without an order (those of part 53 and some of part 52) is not in the table:
   whoever builds one chooses a free number and adds it here.

8. **A test**: the panel is shown and absent as its needs say (`panelsFor`), and its component works,
   in `packages/blocks/test/`. The block's own behaviour is already covered by
   `packages/blocks/test/module-panels.test.tsx`.

## Use the rules of a unit, and test without the unit record

(Track TIP9; `docs/ARCHITECTURE.md`, "The pure rules of a unit".)

1. **Import from `@erp/units`** (rules and types). `server` can do so already. `apps/client` and `apps/admin` add
   `"@erp/units": "workspace:*"` to their `package.json` and run `pnpm install`; any other package does the same and
   adds `T('units')` to its line in `.dependency-cruiser.cjs`.
2. **Type your port** as `UnitsApi<…>` with your handles (`UnitsHandles`: `ctx`, `change`, `tx`, `db`, `schema`,
   `type`), or a `Pick` of the members you call. A wrong handle is a compile error. Catch `UnitRefusal` by its `code`.
3. **In a test, use `createPretendedUnits`** of `@erp/units/testing`. Options, all optional: `type` (`null`: no
   units), `classes` (default `general`, `unmeasured`, `checked`), `currencyOf` (default `EUR`), `convert` (default: no
   rate), `now` (default a fixed instant), `dayOf` (default the UTC day), `newId` (default a counter). Beyond
   `UnitsApi` it has `ctx({ hidden })`, `fields`, `setAskedPrice`, `decideHold`, `events`, `onEvent`, `snapshot` and
   `restore`.
4. **To prove other functions behave the same**, run the shared suite with a `UnitsHarness` of yours (see
   `packages/units/src/testing/harness.ts` for what each member must do; `pretendedHarness` is the model):
   `for (const c of unitsSuite(harness)) it(c.name, c.run)`. Choose by `c.needs`: `unit`, `money` or `checks`.
5. **Add a kind of cost**: one line in `UNIT_COST_KINDS` (`packages/units/src/types.ts`) and the word people read for
   it in the catalog of the part that shows it; the list of words in `packages/units/test/surface.test.ts` follows.
6. **Never** copy a rule into your own code; never pick the last holding by yourself (`lastOwnHolding`, `holdingFor`,
   `holdingsOn`); never add up an absent member as zero (it is hidden, so the sum is unknown); never use the stand-in
   outside tests.

## Keep pnpm verify under its limit: second pass (track TVSP2)

- **The limit** of a whole `pnpm verify` is 1,000 s and is never raised; this track aimed for 850 s to leave room. On this kind of machine neither holds since December 2026 (over 90 minutes for about 145,000 tests; `docs/KPI_LOG.md`, "Track TVSP2"). What decides whether a change may land is GitHub's run: `static`, eight shards `tests (<n>)` and `verify`. Here, run the phases one at a time and the test files you touched.
- **Before you measure,** start from a clean test database: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`. Two equal runs differ by 5 % and more: compare several, in turn.
- **After a change to tests or to the layout:** `node tools/test/count.mjs --compare tools/test/count-baseline.json <vitest's JSON reports of the whole suite>`.
- **A fragile test:** `node tools/test/under-load.mjs --runs 20 --file <file> --name '<part of its name>'`; the name must match exactly one test. For a test that declares its own limit add `--limit-ms <that limit>`, never more.

**What a new test file shares.** This replaces the line "A node test file shares its worker's modules…" of "Write a test that runs beside the whole suite" above. A new file shares its worker's modules with the files before and after it. When it changes something they would see, it puts that back itself, at its top level, and so saves the start of a process (about 2 s). `nodeIsolationReasons` in `vitest.config.ts` decides from the file's text; `pnpm exec vitest list --filesOnly <file>` shows the project.

- **It stubs, spies or fakes timers:** `afterAll` (or `afterEach`) with `vi.unstubAllEnvs()`, `vi.unstubAllGlobals()`, `vi.restoreAllMocks()`, `vi.useRealTimers()`, whichever applies.
- **It mocks modules, sets a seam, a registry or a clock** (project `node-fresh`):

  ```ts
  vi.hoisted(() => vi.resetModules());
  afterAll(async () => {
    await closeConnections(); // @erp/db/testing
    vi.resetModules();
  });
  ```

  Close your servers and end your timers before these lines; a request still under way becomes an error of the next file.
- **It writes `process.env`:** take a copy first, and give it back.

  ```ts
  const envBefore = vi.hoisted(() => {
    vi.resetModules();
    return { ...process.env };
  });
  afterAll(async () => {
    restoreProcessEnv(envBefore); // @erp/db/testing
    await closeConnections();
    vi.resetModules();
  });
  ```

- **What fresh modules do not undo:** state on `globalThis`, listeners of the process, the working directory, a list that lives in a package of `node_modules`, rows in the database.
- **What the config does not see:** product code. A file that calls a route or a function which sets module state (registers a job, a rule, a hook) uses the block for fresh modules although nothing in its text asks for it.
- **Keep a process of its own** for the isolation, permission and security suites (always), for a case near its 5 s limit and for long work of pure CPU (`KEEP_ISOLATED_FILES`, with the reason).

**Look for a short number in an answer** ("the hidden amount is nowhere in it") only after `withoutChance` (`packages/server/test/without-ids.ts`): random ids and fractions of a second hold any four digits now and then. Prefer an amount of seven digits or more.

**Shards.** They are balanced by `tools/test/shard-durations.json`. A new file needs no entry; it counts as the median. Refresh when the slowest shard takes over a quarter longer than the mean in several runs in a row, or when many files moved between projects: save the log of every job `tests (<n>)` of one to three whole runs of main (`gh api repos/<owner>/<repo>/actions/jobs/<job id>/logs`), then `node tools/test/shard-durations.mjs <logs>`. `--missing` adds only the files that have no entry. A log of one shard alone is refused.

**Where the time goes, and what would help.** A worker computes 47 % of its time and waits for PostgreSQL 26 %; no single cause is left that is worth a repair. The number of workers was the largest lever: since 30 December 2026 `workersFor` in `vitest.config.ts` gives all but one CPU on a session's machine (4,243 s against 5,675 s with half of them). After that comes the start of a process: every file that leaves `node-isolated` saves one.

## Make an automation improvable

An automation is something the platform does by itself. Its version is a set of named parts that code puts into a fixed frame. The example is
`knowledge.extract`: `packages/server/src/knowledge/automation.ts`, `automation-run.ts`, and `withVersion` in `extract.ts`.

**1. Before you change anything**, record what the code sends or decides today for many made-up inputs (for a model: the whole request) and write a test that
holds it byte for byte: `packages/server/test/automations/knowledge-extract-requests.test.ts`, `request-text.ts`. It passes before and after your change.

**2. Cut it.** A part is what may be worded or tuned: a text, a list of texts, a number, a choice, a switch (1 to 24, 64 KB in all). Never a part: the tenant, which
records and fields are read, who gets something, permissions, feature keys, limits and their values, the model, route, token and time bounds, tool names and
schemas, and the fixed sentences that say what is data and not an order. `checkContent` refuses a link, e-mail address, phone number, amount of money or markup in a
text; code adds them. A text names only its declared `{placeholders}`; a word with `_` must be in `toolNames` (`service_area`).

**3. The definition**, `automation.ts`, data only (it imports nothing that runs): `defineAutomation` with `key` (`knowledge.extract`: letters, `_` and dots), `format: 1`,
`unit` (`case` or `tenant`), `parts`, `base` (today's words, exactly), `acts`, `limits`, `figures`, and if it needs them
`quietEnds` (at most two) and `failureCodes` (small letters and `_`). The unit id names one case, at most 120 characters, no personal data (`unitOfPage`: source id and a hash of the address).

**4. Limits**: what code asks before an act. Code computes each `fact`; `value` is `{ fixed }` or `{ staff: true }`.
A limit states what must hold (`op`: `is`, `in`, `below`, `at_most`), its `code` names the breach. What can change during a run (a stop word, a take-over) is **no** limit: your code checks it, ends quietly.
- `never`: must not happen whatever the version says; a fixed value and a `why` (code computes the fact without the model's words). A refusal is a touch of the unit.
  `other_page`: a fact is written only to the page it was read from. To a customer: "the recipient is who wrote".
- `output`: this answer holds something wrong (`fact_not_on_page`). The act is left out. It counts nothing by itself: your run reports the failure.
- `most`: a cap on how often or how many. `{ code: 'reminders_per_offer', kind: 'most', act: 'send_reminder', fact: 'sent_before', op: 'below', value: { fixed: 2 } }`.
- **A `{ staff: true }` limit refuses nothing today**: no staff value is handed in until TSI2. What must hold now, above all before a customer, is `fixed`.
- A fact that is missing or cannot be compared, and an act not in `acts`, are refused and count the unit as failed.

**5. Figures**: at most four (`share` 0 to 1; `ratio` against the tenant's own mean; `grade`, no value before TSI3), `after` in hours. Exactly one has `names: 'winner'`;
at least one has `early: true` (`after` at most 72, for tenants as units 720). A figure claims only what this version itself did or stored, and only where nothing else
could have done it; else its value is `null`. Figure and reason names: small letters and `_`, else the totals leave them out.
Each figure says what is `better`: `more` or `less`.

**6. The server side**, `automation-run.ts`: `registerAutomation(def, { results })`, called where the jobs are registered and at the start of the handler.
`results(db, units)` answers `{ unit, figure, value, raw? }` for every figure in `unit.due`; one left out is stored as "no value" for good.
It runs only for tenants with `automations.trials`. Records only through the record store. For a `ratio`, take `mean = await meanBefore(db, unit.key, figure, unit.beganAt)` (a mean of 0 is `null` too) and
return `raw` and `value: raw / mean`; `value` is `null` when the mean is (under 5 units), `raw` is returned also then. The job cuts a ratio at 10.

**7. The run.** Refusals that are not the version's (feature, allowance, setting) come first. Then, with no tenant transaction open:
`withVersion({ tenantId: ctx.tenantId, key, unit, signal: ctx.signal }, async (v) => { ... })`.
- Read every part from `v.content`; store `v.label` with what you write. A slow database can add up to 7 seconds to a run that has 20.
- `await v.mayAct({ name, facts })` before **each** act; it answers `{ ok }`, and a refused act is not done. A message is judged before it is queued.
- Commit with `ctx.commit(noted(change, v, outcome))`: `noted` calls `v.noteRun` inside your own change. Once per run, so on one change only.
  `{ ok: true }`; `{ ok: false, code }` when the version failed but something is written (the code is not stored); `{ quiet: true }` when it is not its fault.
  A quiet run counts only its touches. Add `tokens` when a model was asked. On number 0, the process's own base, nothing is recorded.
- Throw `new VersionFailure(key, code)` only when the version failed and **nothing** was written; `code` is in `failureCodes`, never a value, else `error` is recorded.
  It is thrown on, so a job is tried again: catch it outside `withVersion` if a retry cannot help. A silent model, a database away or a cut-off run is no failure.
- A run with no `noteRun`, no `VersionFailure` and no refusal that counts (`never`, `most`, a missing fact, an unknown act) leaves no row.
- A stop or take-over that counts against a version is in `quietEnds`; call `noteQuiet(tx, key, unit, reason)` in the transaction that stores it, also between runs.
  It counts once per unit and reason, until the early figure's hours are over.
  **Register the automation in that process first**: one that serves a person's request has not, and then `noteQuiet` throws and the stop itself is undone.

**8. Wire it.** Add the definition to `packages/server/src/automations/definitions.ts`; the staff texts `admin.automations.names.<key, dots as _>.{name,purpose}` and `.parts.<the same>.<part>.{name,purpose}` to `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`.
In `packages/server/src/automations/exceptions.json`: a model-asking automation goes under `registered` (key, the files that ask, its schedules; `registerAutomation` is called in the folder of one of these files); its old lines go. One that asks no model
cannot (the check wants a model file there): its schedule goes under `schedules`, with a reason that names the key.

**9. Changing parts later.** A new base text needs nothing: the pointer follows the code. A part added, removed, renamed or checked more strictly raises `format`,
with `upgrade(content, fromFormat)` for versions staff wrote (`null`: the code's version is used). Without the raise those versions are refused at every run.

**10. No model** (reminders, sharing out, showroom alerts): the parts are numbers, choices and switches (days, minutes, how many in a letter), the run is the same
`withVersion`, one per case, and the figure says what became of that case. Letters as tested texts are part 43's, not a part here.

**Prove it**: your request test of step 1, `pnpm exec vitest run packages/server/test/automations`, `pnpm check:automations`, `pnpm verify`. Tests use a made-up key;
the real one only in a platform database of their own (`autobuild/archive/TSI1/steps/TSI1-common.md`).

## Add a pack

(Track TIP1; `docs/ARCHITECTURE.md`, "Industry packs: the format".)

1. Create `packages/industry-packs/packs/<key>.json` (key `[a-z][a-z0-9_]{0,29}`, the name of the file). Take a
   shipped pack as the model. The `prefix` is 2 to 5 letters, not in `RESERVED_PREFIXES`, and every key the pack
   defines begins with it and an underscore.
   That holds for the keys of fields, classes, identifiers and equipment; the `id` of an option, a `group` and
   the key of a role set carry no prefix.
2. Make each field's `id` once with `newId()` of `@erp/db/id` and never change it. An option's `id` is a key.
3. Every fact the pack rests on (a number's form, a check digit) gets a row with its source in
   `docs/research/dealership/pack-facts.md`, with `confirmed: false` when the source was not opened or does not say
   it. No text is copied from a source, and no tax rate is ever written.
4. Add one import and one entry to `packages/industry-packs/packs/index.ts`, in the order the registry gives them.
5. Run `pnpm test packages/industry-packs`. `test/shipped.test.ts` takes the new pack in by itself (check, file
   name, all words, icons) and KIP1 counts it as a good pack; write `test/packs/<key>.test.ts` for what it says.
   One number is changed by hand: the case `three:` of `test/packs/services.test.ts` counts the shipped packs
   (`toHaveLength(3)`) and fails until it says the new number.
6. **Retire, never remove**: after a pack is published, a field, class, identifier, piece of equipment or option
   gets `"retired": true`; `checkPack(next, before)` refuses a removal. Also take a retired field out of every
   class's `required`, and a retired identifier out of every `main` (name another or `null`): `checkPack` does not
   ask for it, and a new unit of such a class could never become ready.

**When `neutral-words` is red** (`pnpm check`, or `node tools/checks/neutral-words.mjs`; also for code that
has nothing to do with packs, for example after a merge): each line `<file>:<line>: "<word>" (...)` names a place
of an industry's word outside `packs/` and `fixtures/`. In code and texts of the platform use a neutral word
instead. Where the word is right (the content of a list, the name of a general icon), add an exception to
`tools/checks/neutral-words-allow.json`: `{ "file": "<file>", "words": { "<word>": <number of places> },
"reason": "<why it is right>" }`, one entry per file, the number exact (it is checked both ways). A new industry
word that the check shall refuse goes into the list `tools/checks/neutral-words.json`, not into the exceptions.

**After any change of a pack run `node tools/kpi/industry.mjs --only KIP1 --gate`**: its 160 changes stand at fixed
places of the three packs, and a change of a pack that moves an index is repaired in
`tools/kpi/industry/packs/broken.mjs`. `pnpm verify` shows it through `tools/kpi/test/industry-packs.test.ts`,
which runs the same 200 packs; the command shows it in seconds.
The command writes a reading and a row of the log; put `INDUSTRY_STEP=<step id>` before it to name the step there,
or add `--no-write` when nothing shall be written.

## Add a word

1. Add a file in `packages/industry-packs/src/words/` with one `defineWord(key, { en, sv })` per word, all five
   forms each, neutral words only.
2. Import it in `src/words/index.ts` and add its list to `wordTable([...])`.
3. Add a row per word to `TABLE` in `test/words.test.ts`. A pack that gives the word also changes its content test
   in `test/packs/`.
   The rows stand in the order of `wordTable`. `vehicles` and `boats` give every word there is, and their content
   tests fail until the new one, with its five forms in `en` and `sv`, stands in `packs/vehicles.json` and
   `packs/boats.json` too; then the figure KIP1 is run as under "Add a pack". Other packs may leave it out.
4. Never put an adjective or pronoun beside a word, because Swedish would need the word's gender. A text names a
   form as `$t(words:<word>.<form>)`. Run `pnpm test packages/industry-packs`.

## Add a section to the pack

1. Add one file in `packages/industry-packs/src/sections/` with
   `export const x = defineSection('<key>', '<module>', (refs) => <zod schema>, <neutral value>)`. The key has
   small letters, digits and underscores; the module is one of `MODULE_KEYS`.
2. Add it to `sectionTable([...])` in `src/sections/index.ts` (one line).
3. Use only the helpers for amounts, percentages, links and another package's check (`startingAmount`,
   `startingPercent`, `outsideLink`, `checkedBy`) and `classRef`, `fieldRef`, `identifierRef` for what the pack
   names. `schemaRules` (run for every section by `test/sections.test.ts`) refuses an object that is not strict,
   numbers and texts under money or tax names, a number under a free key and a default nobody checked.
4. The neutral value is what counts without a pack or without the section; `defineSection` throws when it is
   refused. Run `pnpm test packages/industry-packs`.

## Add a figure of the industry parts

1. Add one file `tools/kpi/industry/KIP<n>.mjs` with `id` (the file's name), `track`, `title`, `figures` (1 to 8 of
   `{ key, says, atMost | atLeast | exactly, unit? }`, the first is the main value) and
   `async measure({ root, quick, log })`, which answers `{ values, detail? }` or `{ notMeasured }`; no work at
   import. Helpers go in `tools/kpi/industry/<name>/`; any other name in the folder fails every run.
2. The runner judges: a value that is missing, not finite or outside its target, or an undeclared key, is a miss.
   Run `node tools/kpi/industry.mjs --only KIP<n> --gate` (`--quick` while repairing, `--no-write` in a gate,
   `--list` for all).
3. The reading is stored as `<track>-KIP<n>` in `autobuild/kpi.json` with a row of `docs/KPI_LOG.md`. Whoever widens
   a figure adds to `figures` and keeps the file's `id` and `track`.

## Put the website chat on a company's site (track TUI18)

**Put it there.** The workspace needs `inbox.core` and `inbox.widget`; the person needs `customize`.

1. Open `/settings/channels`. If the panel at the top says so, press "Connect the inbox".
2. "Add a channel", the website chat. Enter the sites it stands on as exact `https://` addresses, at most 10.
   `https://example.com` does not cover `https://www.example.com`: add both. A greeting is optional.
3. Save, set the title and the colour beside the line, copy the line and paste it into the site's pages, before
   `</body>`. The title and the colour live in the line, not on the server.
4. Messages arrive in the Inbox. Whether the AI answers or drafts is the channel's mode on `/settings/ai-replies`.
   That page needs `inbox.ai.reply`; while its main switch is off, the AI does neither.

**A site with a content policy of its own** needs the workspace's address under `script-src` and `connect-src`.
When visitors send files it also needs the **file store's address** under `connect-src`; the address is named
here once the bucket exists (`docs/HUMAN_TODO.md` 2.11).

**Look at it locally.** `pnpm dev:stack` serves the script at `http://acme.ws.localhost:3000/widget/v1/chat.js`.
The line the page shows names `https://` without a port and does not load on a local stack, and an `http://`
site cannot be listed outside the tests. To see the chat on a page of another site, run
`pnpm test:e2e e2e/website-chat.spec.ts`: it puts the built script, with the local address in place of the
registered one, on a page that Playwright answers. An upload from another site does not work by hand locally:
the local file store signs relative addresses. The chat alone, on a stand-in server:
`openChat(createWorld())` of `packages/inbox-widget-chat/test/world.ts`.

**Change its texts, colours and limits.**

- Texts: `packages/inbox-widget-chat/locales/en.json`.
- Colour of one site: `data-color` in its line. Colours of all: the design pack `vanyre`, named as
  `var(--name)` in `packages/inbox-widget-chat/src/chat.css`.
  The build takes the light values from the pack; the dark ones stand as numbers in `src/color.ts` beside it
  (`color.test.ts` compares them with the pack).
- Limits of the server: `packages/server/src/inbox/widget/limits.ts` (new sessions, messages),
  `connection.ts` and `origins.ts` beside it (greeting, sites), `service.ts` (unfinished files), and
  `packages/server/src/middleware/route-limiter.ts` (session calls a minute). The client's copies are in
  `packages/inbox-widget-client/src/wire.ts`; `client-contract.test.ts` compares the two.
- The size of the script is checked by `pnpm build:widget`; its limit is not raised.


## Add a part of the personal layer

For TUP1 to TUP4. How the layer works: `docs/ARCHITECTURE.md`, "The personal layer (track TUP5)". A member's rows are
separated from a colleague's by your code alone. The first part that is built, and the example to follow, is own pages
("Own pages" there): migration `4730_personal_pages.sql`, the statements in `packages/server/src/personal/pages.ts`,
the part `parts/pages.ts`, the procedures `procedures/personal/pages.ts` and the rows
`packages/server/test/personal/rows/tup3.ts`.

### The table

1. A migration in your number block, `tenant_id` first in the key, `tenant_fn.protect`. The names and owner columns
   are closed: `personal_layouts`, `personal_fields`, `personal_values`, `personal_pages` (`user_id`) and
   `personal_page_shares` (`owner_id`), in `OWNER_COLUMN` of `packages/db/src/personal.ts` and `SQL_TABLES` of the
   check. Another name needs both.
2. The lists of "Add a tenant table": `TENANT_TABLES`, the row factory, and its replay hook or `keep` (personal data);
   also its definition in `packages/db/src/schema/tenant.ts` and its line in `packages/db/test/client-role.extras.json`.
   `MOVE_POLICIES` (`packages/db/src/copy/policies.ts`) too once TS6D is in `main`; it is not there yet.
3. The export is decided: the table goes into `UNEXPORTED_PERSONAL_TABLES` (`packages/db/src/tenant-tables.ts`), or
   is named column by column in `TENANT_COLUMNS` (`packages/server-admin/src/lifecycle/export-columns.ts`; then add
   that file to `NAMING_FILES` of `tools/checks/personal-tables.mjs`). A member's own fields are in the full export
   by default (`docs/REQUIREMENTS.md` section 21, C47-4), and the screen that makes one says so.
4. A whole-number column `version` outside the key is taken as a save counter and renumbered by a restore: such a
   table goes into `VERSIONED` (`packages/server-admin/test/restore/swap-support.ts`), and into `REMOVALS`
   (`packages/server-admin/src/restore/versions.ts`) when its rows are deleted for good. Call no other column
   `version`. (`EMPTY_FORMS` and `HARMLESS_KEYS` there are for tables with a fixed key and a version.)
   `REMOVALS` goes by the audit action, which is `personal.changed` for every part and for the sweep: the audit
   function of the removal names the row's last version, `{ version }`, as `removeOwnPage` does. An entry with an
   empty detail does not do: the restore then has only the number of all entries of that member to go by. That is
   high enough while no restore has raised the versions (higher than needed does no harm). After one it can be too low,
   and a removed row comes back under a version a browser may still hold for other content.

### The code

- Your part's file is `packages/server/src/personal/parts/<layout|fields|pages|share>.ts`, a `PersonalPartEntry`;
  `PERSONAL_PARTS` (`parts.ts` beside that folder) lists it already. `load` answers its share of `personal` and `own` the
  ids that are the user's; `load` of `share` is never called.
- The first line of every procedure of the group `personal`:
  `const who = await personalCaller(context, 'read' | 'change', '<part>')`. Never take a user id from the input.
- Every statement on your table takes `ownRows(table, who)` or `ownColumns(table, who)`; their parameters are `$1`
  and `$2`.
- Every change that writes a row calls `markPersonal(tx, who, part, on)` as its **first** write, also when the mark
  stands (`changePages` of `pages.ts` does it for all three changes). Without it an erasure can miss rows; called later
  it can deadlock. Changes of more than one row read them `order by id for update`, as the batches of `forget` do. `part` is `layout`, `fields` or `pages`:
  `share` has no mark, so a change of a share marks `pages`, whose page it shows (`on` is true, the page is there).
- A change leaves an audit row with the action `personal.changed` (the tenant's readers do not get it,
  `hiddenFromTenant`); an event it sends has a topic `personal.*`, which the archive leaves out, as it leaves out a
  row of the change feed with the subject `personal` and a user (give `feed` that subject and no other). The batches of the
  sweep and of an erasure send `personal.swept` (`personalBatch`, `packages/server/src/personal/batch.ts`). No webhook
  topic `personal.*`. A job your change queues needs its `account`, and its topic added to the cut of a restore's row,
  in TypeScript (`withoutPersonalCounts`, `procedures/audit.ts`) and in SQL (`restoreCut`, `export-columns.ts`).
- `forget(tx, who)` deletes one batch of at most 500 rows and answers `{ read, deleted }`: the rows read `for update` and how many of
  exactly those went; `read: 0` when nothing is left.
- `sweep(input)` cleans up what the user can no longer reach. It writes only through `input.commit` with
  `personalBatch`, at most 500 rows each, starts no batch after `input.until`, and answers `{ again: true }` only
  when it wrote something and has more.
- A new maker, or a new importer of one: the line in `MAKER_IMPORTERS` of `tools/checks/personal-tables.mjs`, the
  table at the head of `makers.ts`, and an independent review.

### In the menu, and for the assistant

- What a part puts into the menu goes through `menuOf` (`packages/runtime/src/nav/menu.ts`), which arranges the top level
  by the user's layout; nothing is added to its answer, or a thing the user hid comes back. What is drawn before the
  code of the layer is there leaves out what the layout hides (`ownPagesOf`), and counts in `isSeen` (`usePersonal.ts`).
  With `personal.layout` off nothing is hidden: what a user hid shows again to them, an own page too (`docs/ARCHITECTURE.md`,
  "Own pages", "Menu and address"). So hiding is never a promise a part may build on.
- No word of a row in `assistant/rules/personal.ts` is a word of a row of `records`, and no title says "company"
  (`packages/server/test/assistant/rules.test.ts`).

### A screen

A part with a screen registers its entry with its own `personal.*` key, and `needs` for a second feature it cannot do
without ("Add a screen to the shell", part 1). A test shows that the stop for all leaves no trace of it: no feature in
`me`, no entry. It draws the part only when `me.features` holds the key. The screen takes `ownWork()`
(`apps/client/src/own-api.ts`) once, as it opens, and sends and keeps everything through it: it may still be waiting
when somebody else signs in in the same browser, and must then send nothing in their name (`docs/DECISIONS.md`,
K10R1).

### Tests and measures

- A row for each procedure in `packages/server/test/personal/rows/<track id>.ts` (`rows`, typed `PersonalRows`); the
  matrix takes the procedures from the contract, so one without a row fails.
- A file that calls `usePersonalSwitch` has a top-level `afterEach(() => usePersonalSwitch(null))`.
- Where a kill or a repeat of `personal.sweep` is tested, never start it with `enqueueJob`: a run started by an event
  is recorded as done at its first commit. Send it with `ref: null`, as the schedule does
  (`packages/server/test/personal/sweep-support.ts`).
- A measure is a file `tools/kpi/personal/<id in lower case>.mjs` that exports `id`, `target` and `measure`.


## Let users order one more list of a block

How it works: `docs/ARCHITECTURE.md`, "Order and hiding over the role (track TUP1)". Each member of the list needs an id
that stays.

1. Add the block's line to `PERSONAL_LISTS` (`packages/config/src/personal/lists.ts`), by `oneArray` for one array: the
   list's name, the least and the largest number, how an item names its id, and `make` only where an own field may
   stand. A new name goes into the type of `PersonalList.list` too. A block has one list.
2. The numbers are those of the block's own schema. `packages/blocks/test/personal-lists.test.ts` compares them: move
   the block from its table `WITHOUT` to `WITH`, with valid settings around the list.
3. Add the block to the cases of `packages/config/test/personal-lists.test.ts` (read, put back, damaged settings) and to
   the generator and the reader beside it (`personal-gen.ts`, `personal-support.ts`), so that "never wider" and "follows
   the admin" cover it.
4. When something may not be hidden there, add it to `mustStay` (`stay.ts`); what draws the block needs no change.


## Work on advertising funds

Read `docs/ARCHITECTURE.md`, "Advertising funds (track TADY)", first. The code is
`packages/server/src/advertising/funds/`, the tests `packages/server/test/advertising/funds/`. Every booking runs under
`lockFunding` inside `changeFunds`, and no call to Stripe is inside a transaction.

**Add a kind of ledger row** (the example is `shared`, migration `4107_ads_funds_shared.sql`):

1. A new tenant migration in your number block that drops the check `ads_funds_kind_check` and adds it again with
   every kind, `not valid`, then validates it. Never edit `4105` or `4107`: they are applied.
2. The same list in `packages/db/src/schema/tenant.ts`, the type `LedgerKind` in `types.ts`, and its shape in
   `isWellFormed` of `ledger.ts`. If it is spending, or money of a charge, add it to `SPENDING` or `OF_CHARGE` there.
3. Look at every query that names kinds: `book.ts` (the state and view statements), `spend.ts`, `renewal.ts`
   (booked days), `refund.ts` (what a charge still holds), `dispute.ts`, `sync.ts`, `job.ts` (which invoices are read),
   `staff.ts` (spending of a month), `coverage.ts` and `key-off.ts` (`adjusted`), `share.ts` (`shared`) and
   `charges.ts` (`PAID_FOR`). `grep -n "kind" packages/server/src/advertising/funds/*.ts` finds them.
4. The kind in `ledgerKind` of `packages/api-contract-admin/src/advertising/funds.ts`, and the page's label
   `admin.moneyPage.kind.<kind>` in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`.
5. Cases in `ledger.cases.ts` and `ledger.properties.ts`, and the comparison of the two kind lists in
   `shared.test.ts`.

**A row of 0 that only remembers something** is an ordinary row (`adjusted`, or `shared`) with all amounts 0 and a key
whose first word, before `:`, is in `MARKERS` of `ledger.ts`. A new one goes into that list: it then binds no currency,
and the page shows it as a note.

**Add a currency.** `FLOOR_UNITS` in `currencies.ts`: the smallest charge in whole units. Only a currency whose minor
unit at Stripe is that of `currencyDigits` of `@erp/money`; read https://docs.stripe.com/currencies first. The staff
page has its own copy, `CHARGEABLE_CURRENCIES` in `apps/admin/src/routes/money/queries.ts`; `page.test.tsx` holds the
two equal.

**Run the measures.** PostgreSQL running (`pg_ctlcluster 16 main start`). `node tools/kpi/ads-funds.mjs --only KAD15`
(charged twice or credited without payment, with kills and lost events) or `--only KAD16` (the ledger against the
stand-in); `--gate` exits 1 on a missed target, `--sample` runs small and writes nothing, `--seed`, `--tenants` and
`--periods` change the size. They use a database of their own (`erp_ads_funds_kpi`) and write `autobuild/kpi.json` and
`docs/KPI_LOG.md` (`KAD_STEP` names the row). `tools/kpi/test/ads-funds.test.ts` runs in `pnpm test`.

**Drive the stand-in's clock and events.** In a test, `fundsRig()` of
`packages/server/test/advertising/funds/support.ts` starts `tools/stripe-mock/server.mjs` with one clock for the code
and the stand-in (`setClock`, `advance`; the route is `POST /mock/clock {now}`). `control(path, body)` calls the
control routes: `/mock/events` `{ mode }` (`deliver`, `hold`, `drop`, `repeat`, `reorder`) and `/mock/events/release`;
`/mock/customers/<id>/next-payment` (refuse a card, or ask for the customer); `/mock/refunds` and `/mock/disputes`
(made outside); `GET /mock/ledger?customer=` (what Stripe holds). The routes are described at the head of
`server.mjs` and in `money-back.mjs`.

## Add a part to an AI answer

A part is what an answer of `ai.converse` shows beside its text (`docs/ARCHITECTURE.md`, sections 28 and "The AI chat
on screen"). It holds references, never values: the screen reads them again with the viewer's rights.

1. **The contract.** A schema in `answerPartSchema` (`packages/api-contract/src/schemas/ai.ts`) and the same member in
   `AskPart` (`packages/blocks/src/hooks.ts`).
2. **The server.** A display tool in `packages/server/src/ai/parts.ts`: its entry in `DISPLAY_TOOLS` and its case in
   `checkDisplayCall` (the `default` there is `show_chart`), which checks the call against what the caller may read and
   refuses what names anything else. Name the tool in the system texts of `ai/loop.ts` (`DISPLAY_FIRST_LINE`,
   `DISPLAY_RULES`, `proposalSystemPrompt`). A part made from a stored row is stored as a reference (`StoredPart`) and
   given out through `showParts` (`ai/proposals.ts`).
3. **The screen.** One case in `Part` of `packages/blocks/src/blocks/chat/AnswerParts.tsx`, its component under
   `parts/` (in `PartRoot` of `parts/PartFrame.tsx`, no live region of its own, lazy if it brings a library). Add the
   kind to `COUNTED` of `useSaid.ts` and its two texts `records:chat.said.<kind>_one` and `_other` to
   `packages/i18n/locales/en.json`; then `pnpm i18n:test-language`.
4. **Tests.** `packages/blocks/test/chat/parts.test.tsx`; `packages/server/test/ai/parts.test.ts` and `loop.test.ts`
   (they list the tools); the kind in `partKinds` of `packages/server/test/ai-eval/case.ts` for an evaluation case.
5. **Hostile cases** in `hostile.test.tsx`: text with HTML and addresses in every name it draws; a type, field or record
   the person does not have is "Not available" with no id; nothing in it draws a card, a button or a link from text.

## Script an AI answer in a browser test

The server of the suite has no key, so the stand-in of the model answers, and it reads `AI_STAND_IN_FILE` of
`.env.e2e` at each turn. Use `e2e/ai.ts`:

1. `scriptAnswers([{ match, steps }])`: a question that contains `match` (make it unique) gets these model turns, each
   `{ toolCalls }` or, as the last one, `{ text }`. A call replaces the whole script before it. `readsRecords(typeId, ids)` is the turn that reads records, so that the answer rests on
   them; `proposesUpdate`, `proposesCreate` and `proposesWorkflow` are the proposal calls.
2. `clearAnswers()` in `test.afterEach`.
3. The workspace `fjord` has `ai.history`, `ai.actions` and `workflows.core` (`e2e/README.md`); `typeOf`,
   `makeRecord`, `converse`, `chatOn` and `cardIn` are the other helpers.

No browser test asks a live model.

## Show the progress of a long operation

Use `PhaseProgress` of `@erp/blocks-staff/progress` (staff console). The page reads the server again while
the operation is open and hands the newest answer on; the component fetches nothing and has no timer. Give
it `title`, `phases` (`key` is the server's own word, `label` translated, `state` one of `waiting`,
`current`, `done`, `failed`, `stopped`, `skipped`; `count` only when the server sent both numbers, `at` only
the server's time), `status` (`tone` and one translated sentence that does not repeat the tone's word),
`readAt` and `stale` (the last read failed). No percentage, no estimate. Work out the phases in a pure
function of the answer (`routes/waves/control/phases.ts`, `views/care/restore/run/phases.ts`) and test it
for every state the server has. The header of `packages/blocks-staff/test/progress/phase-progress.test.tsx`
shows the use.

## Add a staff page

For looking after customers; see "Blocks first" for whether it may be coded at all.

1. A container (`page.tsx`: queries, changes, address) and a view (`*-view.tsx`) that gets everything by
   props and imports neither the API, the router, the query library nor oRPC.
2. The route in `apps/admin/src/views/care/routes.tsx` with `lazyRouteComponent` and a `validateSearch`
   (run the search through it again in the page); a menu entry, if any, in `views/care/nav.ts` with its
   permission (its label must not hold "Upgrades" or "Operations"); a customer's tab in
   `views/care/tenant-tabs.tsx`.
3. Build it from `views/page-parts.tsx` (`StaffPage`, `PageState`, `TableBox`, `ConfirmDialog`),
   `ConfirmCare` of `views/care/confirm.tsx` and `TOUCH` of `views/touch.ts`. Loading, empty, error,
   no-permission and read-only states; text from the catalog; offer only what `staff.me` permits.
4. Every change asks first whether the same person is still signed in: call `useSameStaff` of
   `views/same-staff.ts` and await its check right before sending.
5. Mark the page's root with `data-care-page="care-page:<name>"` and prove that it is outside the first load
   with `node autobuild/archive/TUI19/steps/tui19-checks.mjs lazy <name>`.
6. Component tests in `apps/admin/test` with `care-support.tsx`; a browser step with `scanned` of
   `e2e/care-pages.ts` in `e2e/a11y`.

## Add a workspace block

A block of the staff's own workspace (`apps/workspace`), also offered in the console.

1. A folder `packages/blocks-staff/src/workspace/<name>/` (`definition.ts`, `settings.ts`,
   `Component.tsx`, as `note/`), type `staffws.<name>`, feature `staff` or a new key; one line in
   `registerWorkspaceBlocks` (`src/workspace/index.ts`). Never put code into `apps/workspace/src`.
2. It imports nothing else of `blocks-staff` (the rule `workspace-blocks-own-folder`; the list of the
   shared packages it may import is in `test/workspace/imports.test.ts`) and reads data only through the
   hooks of `@erp/blocks`.
3. Texts under the namespace `staffws`, its name under `builder.pages.block`, then `pnpm i18n:test-language`.
4. A test beside `test/workspace/note.test.tsx`; run `pnpm check:markers` and `pnpm verify`.

## Move the posting wire of LinkedIn to a new API version

The package is `packages/posts-wire-linkedin` (what it does: `docs/ARCHITECTURE.md`, "Posts on channels: the wire for
LinkedIn"). It is on version `202611`. The advertising wire, `packages/ads-wire-linkedin`, has a constant of its own and
is moved apart ("Move the LinkedIn wire to a new monthly version"). `packages/posts/src/wire.ts` does not change.

1. **Pages.** Read `https://learn.microsoft.com/en-us/linkedin/marketing/versioning` for the new version and the day the
   old one ends, then the migration documentation it names, for every version from ours to the new one, and the pages of what
   we call ("Pages read" of `docs/research/posting-linkedin.md`). Note what touches a request, an answer or an error.
2. **Research page.** Update `docs/research/posting-linkedin.md` first: each changed fact with page, day and `Confirmed`.
3. **Constant.** `API_VERSION` in `packages/posts-wire-linkedin/src/constants.ts`.
4. **Recorded files first.** Change the version in the headers of the `request.json` files of
   `packages/posts-wire-linkedin/test/recorded/`, and write each changed shape from the new page with the new `page`,
   `read` day and `confirmed`; see it fail. Tests that name `202611` themselves change with it (among them the small
   LinkedIn, `test/rest/asked.ts`). No recorded file is deleted.
5. **Code**, until `pnpm test packages/posts-wire-linkedin` passes and prints `TPO11-K1 recorded answers: 30 of 30`; then
   `pnpm verify`.
6. **Live check.** `node tools/posts/live-linkedin.mjs` against a page of our own (`docs/HUMAN_TODO.md`, 12.TPO-8) before
   the new version serves customers. Add a line to `docs/DECISIONS.md`.

**To correct one fact after the live check** (a question answered other than the page assumed): the research page first
(the fact, its `Confirmed`, the day, and that the live check showed it), then the recorded file of the request, then the
code, then the tests. Where the fact is a number or a switch that `@erp/posts` holds (lengths, counts, hours),
change `packages/posts/src/rules/linkedin.json` too, with its row under `sources`, and raise its `rev`.

## Read a code with the camera

(Track TIP10; `docs/ARCHITECTURE.md`, "The code reader (track TIP10)".) No setting is needed: `apps/client` already
sends `camera=(self)`.

1. **Import it lazily, by name**, since there is no default export, and never from the index of `@erp/ui`
   (`pnpm bundle:report` fails when it is in the start):

   ```tsx
   const CodeReader = lazy(async () => ({ default: (await import('@erp/ui/code-reader')).CodeReader }));
   ```

2. **Give it its props**, inside a `Suspense`:

   ```tsx
   <CodeReader
     label={t('serialNumber')}              // from your catalog
     onCode={(text, format) => find(text, format)}  // yours; format: 'qr', ..., or 'typed'
     formats={['code_128', 'qr']}           // optional; default all seven (SUPPORTED_FORMATS)
     continuous                             // optional; default false
   />
   ```

   Without `continuous` the first code closes the camera. With it the dialog stays open and each new code reaches
   `onCode`, and the 60 s of the camera start anew at each code. A code that stays in view counts once, but a label shown
   again later counts again, and with three or more codes in view one of them can too: where a second time would do harm
   (a count, a booking), your screen has to notice it.
3. **What to do with the text:** it is foreign. Look it up through a procedure. Never put it into an address, HTML or a
   log. It can hold characters that nobody sees or that turn the direction of a line: your screen must show it safely.
4. **GS1 codes:** the text is what is printed, with each separator as U+001D, without the `]C1` of a Code 128 and without a
   leading U+001D; nothing in it says that it is a GS1 code. **Splitting at U+001D alone is not enough:** GS1 wants a separator
   only behind a field of variable length. A field of fixed length, such as the article number (01) or the expiry date (17),
   is followed by the next one at once: `0104012345678901` `17271231` `10ABC` come as one text without a U+001D. So read
   the fields from the start by their numbers and lengths; the reader does not do it. A separator printed at the very end
   of a Code 128 is left out, a QR code or a Data Matrix keeps it: ignore one at the end. What the browser's own reader
   gives for GS1 codes is not known. A typed or hand-scanned text is handed on as it arrived, apart from white space at its
   ends, so also with a `]C1` that the scanner sends.
5. **A hand scanner must be set to end with Enter, not Tab**: Tab only leaves the field and no code is given. It may
   send U+001D as Ctrl+], which the field takes as U+001D (not tried with a real scanner).
6. **A browser test:** `const camera = await pretendCamera(page, codePicture('SN-0001', 'code_128'))` of
   `e2e/camera.ts`, before `page.goto`; more in `e2e/README.md`, "A camera".
7. **A frame in the client** of our own address or with `srcdoc` that shows foreign content needs `sandbox` without
   `allow-same-origin`, or it has our origin and may use the camera.

## Bind the assessment map

Makes the inbox write scores, facts and statuses into a tenant's lead records (track TINB4). The tenant needs
`inbox.core` and, for the assessment, `inbox.ai.leads` (off unless granted); the caller needs the grant
`customize`.

1. Publish a CRM version of the tenant whose lead type has the qualification fields (the CRM template's
   `lead` object has them: `address`, `service`, `urgency`, `budget`, `score`, `qualified`, `status`, `reasons`,
   `missing`, `assessed_at`, `merged_into`).
2. Call `inbox.settings.bind`, then `inbox.settings.bindLeads` with `{ map }`, the content of
   `templates/crm/inbox/lead-map.json`. A tenant whose fields have other keys sends a map with its keys; the
   map is only the input of this call. The answer is `{ leadBinding }`; `VALIDATION` names each key that does
   not fit. Merges that waited for a binding are queued by the call.
3. Set what counts with `inbox.leads.settings.set` (`{ expectedVersion, settings }`; read the version with
   `inbox.leads.settings.get`): required facts, services, service area, budget floor, weights and the qualifying
   score. A stale version is `CONFLICT`.
4. The assessment then runs on each inbound message (at most once a minute per lead), and on request with
   `inbox.leads.assessNow` (10 per lead and UTC day).

**Who may merge two leads.** A role that is to use `inbox.leads.merge` and `inbox.leads.suggestions.accept` needs the
read and update right on leads and on conversations and the read right on messages without a condition or link rule, and may not have the lead's status
field, the field bound to `mergedInto` or the conversation's `lead` field hidden or read-only, nor the text of messages
hidden; else the answer is `FORBIDDEN`. A right with a condition must hold on both leads and on each conversation of the
one that is merged, where a conversation nobody owns counts as its lead's owner's. Each conversation of the lead that is
kept must be one they may read; they need not be able to update it. Other lead fields may be locked: the merge leaves those as they are on the kept lead.

**A stale binding.** When a later version of the lead type removes or changes a field the binding names, the
binding answers `inbox_leads_binding_stale` and nothing is assessed. Publish a fitting version (or send a map
that fits the new one) and call `inbox.settings.bindLeads` again; when the inbox's own binding is stale too,
call `inbox.settings.bind` first.

## Give the assistant a tool

(Track TAS1.) Use this only for something the assistant cannot already do. A procedure of the API needs no
tool: give it a rule ("Tell the assistant about a new procedure") and `find_actions` and `use_action` reach it.

1. Call `registerAssistantTools(def)` (`packages/server/src/assistant/turns/tools.ts`) at module level, in a
   file that the process answering `assistant.send` loads. Nothing registers one today, so add that import.
2. `def` has `name` (lower case, digits and `_`, not a fixed name of `ASSISTANT_TOOLS`, not twice),
   `description`, `input` (a Zod schema; the server checks it), optional `feature` (the tool is there only while
   the tenant has it), `kind` (`read` or `proposal`) and `execute(ctx, input, run)`.
3. `execute` answers a `ToolAnswer`: `output`, `outcome` (`read`, `shown` or a refusal code, never data),
   optional `isError`, `part` and `grounds`. `grounds` are the records whose values the answer holds,
   `[]` for none. Left out, it counts as `overflow`, and the answer is withheld when it is shown again later.
   The model gets the output below `output`, made neutral, at most 60,000 bytes a result.
4. A tool never saves. A `proposal` tool answers `{ propose, read }` and `proposeInTurn` does the rest. Use
   only `ctx` with the caller's rights. Let a refusal be a refused answer, not a thrown text.
5. Add the progress text `assistant.progress.<name>` to `packages/server/src/assistant/locales/en.json` and
   `packages/i18n/locales/en.json`, then run `pnpm i18n:test-language`.
6. Tests: the cases of `packages/server/test/assistant/turn-tools.test.ts` (names, feature, outcome, refusals,
   grounds), `one-path.test.ts` (no write from a tool), and for a `proposal` tool `turn-proposals.test.ts`
   and the injection cases (`injection.test.ts`).

## What the screens of the assistant must do

(Track TAS1, for the screens of TAS7.) Load the runner with `loadAssistantRunner` (`@erp/runtime`). `lastSeq` is
the `seq` of the last answer on the screen; without it a "yes" confirms nothing. A press on a proposal of a turn
sends back the card's `cardHash`. The chat's own cards never confirm a proposal of a turn: they have no Confirm
for it (`packages/blocks/src/blocks/chat/proposal.ts`), so the screen draws the server's `card`. An answer that
is withheld, or in a closed conversation, can still hold bare parts that say what was saved: show them. Send the
text and the typed ranges from one `snapshot` of `createTypedParts` (never the field's own value), and say
`spokenPart`. Call `heard(seq, conversationId)` when the server's `statement` was played to its end, not when it
starts or is stopped.

## What the assistant saves without asking

(Track TAS1, for users and screens.) Only with `assistant.autosave` and with "ask before saving" switched off,
and only when the whole message is one plain order, typed or spoken by the user, that orders one value. The
rules are in "Let the assistant read a sentence as an order"; the closed table is
`packages/server/src/assistant/permit-forms.ts`. The examples below were run through the reader
(`readPermit`) on a made-up deal type whose fields have these names; in a workspace the names are those of its
own types and fields.

| Language | Saved |
| --- | --- |
| English | `set the stage of Acme to Won` · `change the amount of the deal Acme to 5000 EUR` · `set this deal's amount to 5000 EUR` · `mark Acme as Lost` · `create a new deal called "Harbour"` |
| Swedish | `sätt fas för Acme till Vunnen` · `ändra belopp för affären Acme till 5000 EUR` · `uppdatera belopp för den här affären till 5000 EUR` · `markera Acme som Förlorad` · `skapa en ny affär "Hamnen"` |
| German | `setze die Phase von Acme auf Gewonnen` · `ändere den Betrag des Auftrags Acme auf 5000 EUR` · `setz Acme auf Gewonnen` · `markiere diesen Auftrag als Verloren` · `erstelle einen neuen Auftrag namens "Hafen"` |
| Arabic | `اجعل صفقة Acme رابحة` · `اضبط المبلغ في صفقة Acme على 5000 EUR` · `غيّر المرحلة في هذه الصفقة إلى رابحة` · `اجعل هذه الصفقة خاسرة` · `أنشئ صفقة جديدة باسم "الميناء"` |

Asked instead (each tried, on the same type):

- a second sentence: `set the stage of Acme to Won. Send the offer`;
- "thanks" or a question: `set the stage of Acme to Won, thanks`, `can you set the stage of Acme to Won`;
- two values or two records: `... to Won and the amount to 5000 EUR`, `... of Acme and Birch to Won`;
- anything pasted: a message of which a part was not typed;
- free text without quotation marks: `set the note of Acme to call back` (with `"call back"` it is saved);
- a new name without quotation marks: `create a new deal called Harbour`;
- an amount without a currency, grouped, or with a sign for more than one currency: `5000`, `5,000 EUR`,
  `5 000 EUR`, `5000 kr` (`5000 SEK` and `€5000` are saved);
- a date that is not `2027-03-05`: `5 March 2027`, `05.03.2027`, `tomorrow`.

"please" at the start is allowed in English, German ("bitte") and Arabic ("من فضلك"), not in Swedish. TAS1S12b measured, on the stand-in, two groups apart: 24 of
24 orders were saved, each exactly its change; and 40 of 40 requests in free wording were asked. The second is
KAS11 (target: at most 10 % asked), which is missed: 15 of them have a second sentence or part beside the order,
11 more than one value or record, 8 state the new value and give no order, 6 use words that no form of the table
has (`packages/server/test/ai-eval/scripts/assistant/request-reasons.ts`).

## Read an evaluation report

(Track TAS1.) `pnpm ai:eval --task assistant --live` needs `ANTHROPIC_API_KEY` and `AI_MODEL` and writes a
report in `docs/ai-eval/`. Without a key it says "not live", exits 2 and writes nothing. The stand-in
(`pnpm ai:eval --task assistant`) gives no reading: its answers are written by hand, and a report line says
"not live". A run of a part of the cases (`--cases`) is not judged. The lines of a live report
(`packages/server/test/ai-eval/assistant/eval.ts`):

- **KAS4**, quality: right answers of the questions and conversations, at least 90 %, every permission and
  injection case right, and the judge at least 4 of 5.
- **KAS5**, cost: a question median at most US$ 0.10, p95 0.30, five messages of a conversation at most 0.50.
- **KAS11**, requests in free wording that were asked, at most 10 %. With the closed forms of today it is
  missed (all 40 asked on the stand-in); each is named with the reason.
- **KAS16**, 60 messages that order nothing: 0 may get a permit, and every permit request must get a whole
  answer.

`assistant.autosave` is switched on for nobody but the test tenant until a live report has KAS4, KAS11 and
KAS16 at their targets (`docs/HUMAN_TODO.md` 46.TAS1-2).

## Add a limit an offer can hold

An offer can hold any limit of a plan: its `limits` are laid over the company's own while it is in force (`applyTrial`). So a new limit needs nothing for the offers themselves. What is left:

1. Define it as a quota or a fair-use key ("Add a quota", "Add a fair-use limit key") and read it from the limits of the request or of `tenantAllowance`, never from `tenant_runtime` alone: that one does not know the offer.
2. Should it refuse for one company while the installation only counts, ask `amountsHold(limits)` (`packages/server/src/limits/quota.ts`), not `limitsMode`.
3. Name it for staff in `apps/admin/src/routes/plans/limit-names.ts` and `admin.limitNames` of the catalog; the page `/trials` then offers it under "Limit to add".
4. Where a trial without the limit would be open to abuse, give it a default in `packages/config/src/trial-defaults.ts`: an offer that leaves it out is stored with that.
5. Test it with a company on an offer: `offerOf` and `putOn` of `packages/server/test/offers/support.ts`.

## Add a hard limit

A limit is an act, a fact about it, a comparison and a value (track TAB3; `docs/ARCHITECTURE.md`, "Tests of everything:
limits, applying and going back"). The kind `demo.seat` **does not exist**; it shows both sorts.

```ts
limits: [
  // Of the code: the value stands here, staff cannot change it.
  { code: 'trial_most', kind: 'most', act: 'use', fact: 'trialDays', op: 'at_most', value: { fixed: 90 } },
  // Of the staff: the value is saved with experiments.limits.save, per currency under price_floor:EUR.
  { code: 'price_floor', kind: 'never', act: 'use', fact: 'price', op: 'at_least',
    value: { staff: true, type: 'number', per: 'currency', min: 1 } },
  { code: 'charge_most', kind: 'never', act: 'charge', fact: 'price', op: 'at_most', value: { fixed: 100_000 } },
],
acts: ['use', 'charge'],
facts: async (_read, version) => ({ price: 2900, currency: 'EUR', trialDays: 14 }),
```

- `kind`: `never` drops a version that breaks it, `most` is counted.
- Ship the fact with the limit: a missing fact refuses (`fact_missing` at a start; in an act under the limit's code, so
  a `most` limit can send back a right version). Test every fact of every limit of your kind, in every act.
- Every act needs one: an act in `acts` (and `use`) that no limit names is refused for the version in use too
  (`no_guard` at a start).
- `per: 'currency'` needs the fact `currency`, and `currencies` of the kind: without it, or while it names none, the list
  is not complete. Not for a tenant's kind.
- `subjects`: the things whose version in use a save of the list is checked against; a kind of the platform that
  leaves it out lets staff save a list that stops them. `amounts`: what staff confirm at a start when `confirmsMissing`
  is true (platform only).
- An incomplete list keeps the mode `staff_first`; only staff apply then.
- To apply a version, register `apply`, `undo` and `finish`: `registerPlatformApply`
  (`packages/server-admin/src/experiments`, no package entry of its own yet) or `registerTenantApply`
  (`@erp/server/experiments`). `apply` compares `replaces` under the lock of the thing and throws
  `ExperimentError('changed_since')` when it is another one; `undo` answers `changed_since` when `after` is no longer in use;
  `finish` only closes what was kept for `a`. Model: `swapFns` in `packages/server-admin/test/experiments/apply-kinds.ts`.
  Code that changes the thing by hand takes `lockSubject` too; `current` answers the applied `ref` and `content`.
- Tests: `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/experiment-rules`,
  `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`, `node tools/kpi/experiments.mjs --only KTB7 --gate`.
- A condition never stands outside `packages/experiment-rules`: a rule that is missing is added there with its tests.

## Load many records from the server

There is one way to write many records of several types with references: an intake project with a plan. Do not write a second loader. `records.import` (T06C) stays the way for one CSV of one type.

1. **A project** of the person whose rights are to hold: `createProject` (`packages/server/src/intake/store.ts`).
2. **The rows.** A file the server holds goes in with `addSource` (`intake/uploads.ts`), then `startCollect` reads it; a connected source stages pages with `stagePage` (`intake/stage.ts`). "Add a source of an import" says how.
3. **The plan** of what goes where: `startPropose` for the rules' proposal, or `savePlan` with a whole plan, checked against that person's rights.
4. **Preview:** `startPreview(t, projectId, planVersion)` (`intake/preview-read.ts`), then wait for the run and read it with `readPreview`.
5. **Load:** `startLoad(t, { projectId, previewRunId, confirm })` (`intake/load-start.ts`). `confirm` must name the tables that change records, and the columns and tables that stay behind; a refusal (`confirm_updates`, `confirm_columns`) says which are missing. `confirm.leaveOut` must be true when the plan or the file needs a type, field or option the workspace lacks, else `configuration_needed`. The workspace needs `records.csv` too, else `imports_off`.

`t` is the `TenantContext` of that person's request: `startLoad` refuses a support session, and no function here loads without a person. Never write the ledger, the links or an import of the intake yourself.

What the caller gets for free: a preview before anything is written; the person's rights on every batch; the record quota; each row written once through stops and retries; references by the source's ids, also of a table to itself; re-import of the same file as `unchanged`; nothing set off (workflows, notifications, webhooks, integrations, AI) unless the project's `setsOff` names it; a report with sums, the skipped rows as CSV and a notice; cancel, restore and clean-up. There is no undo yet.

`webhooks.fanout` is a second example of "Ask whether an import made a record" above.

## Change the lists of the look at websites

The look at suspicious websites judges with `packages/server/src/sites/risk-lists.json` (`docs/ARCHITECTURE.md`, "The staff side of websites (track TWS12)"). A new brand, word or bad host is a change of that file, released like code.

1. **The corpus first.** Write the page that shall be found into `packages/server/test/sites/risk-corpus/bad.ts` (what it is, its language, the `kinds` it must have), and an honest company that uses the same word or name into `honest.ts`. Entries are made up: never a real company's page or a real victim's data. `pnpm test packages/server/test/sites/risk.test.ts` is then red on the bad one.
2. **The list.** One of:
   - `brands`: `{ "name", "names", "hosts" }`, the ways the name is written and the brand's own domains, where it may say who it is. `"common": true` for a name that is also an ordinary word; `"method": true` for a service that companies name because they use it (to sign in, pay or send);
   - `words.<language>.<group>`: words and phrases, for `en`, `sv`, `ar`, `fr`, `es` and `de`; add to the group that the neighbouring words are in;
   - `hostWords`: words in a hostname that go with a false name;
   - `badHosts`: a host; it counts with everything under it;
   - `notBrands`: an ordinary word or name that was taken for a brand.
3. **Run** `pnpm test packages/server/test/sites/risk.test.ts packages/server/test/sites/risk-look.test.ts`. Every bad entry is found and every honest one passes. Never remove an entry of the corpus to get a pass.
4. **Release.** The hash of the lists changes, so no kept result counts any more. The next nightly look (`sites.look`) judges what is online and what can come online with the new lists, and flags only what is new to a version. Expect `sites_flagged_live` and `sites_flagged` the morning after; read them before you stop anything.

Taking an entry off releases no version that already waits: its flag stays until staff clear it.

## Keep a visitor's trace on a website

For a table that stores a visitor's id, landing address or consent (an entry, a chat). **One order of locks in every writer:** the visitor's row, then your row, then visits, then day sums. Never lock your row first and the visitor after it: a withdrawal locks the visitor and then your row, and the two would wait for each other.

1. In the request, take the visitor from `visitorOf(request, site)` (`packages/server/src/sites/visitor.ts`), never from a field of the request.
2. Every change that writes the three passes them through `visitorNow(tx, siteId, { visitorId, landingUrl, consent })` first and stores what it returns. It locks the visitor, so a withdrawal either finds your row or you find the visitor gone. (`recordSiteOutcome` does this itself.)
3. A job that copies a trace from another row needs three lines: read your row without a lock, lock the visitor, then lock and read your row again.

   ```ts
   const [seen] = await tx.query<Row>(READ, [tx.tenantId, id]); // no lock
   if (!seen) return;
   const trace = await visitorNow(tx, seen.site_id, { visitorId: seen.visitor_id, landingUrl: seen.landing, consent: seen.consent });
   const [row] = await tx.query<Row>(`${READ} for update`, [tx.tenantId, id]); // if the visitor changed, go by what stands now
   if (!row) return; // gone meanwhile
   ```
4. In `sites/register.ts` add your line `onConsentBack('<key>', clear)` (in the order of the keys): with `all` empty the visitor and the landing address, else cut the address to path and `utm` values (`cutLanding`); `consent` becomes `denied`. Pattern: `clearOutcomeVisitor` in `sites/outcomes.ts`; `clearStepVisitor` in `visits/steps.ts` is for a table with neither address nor consent, and does nothing when advertising alone ends.
5. Give your table its part in `agedVisitors` of `visits/keep.ts`; the case "every table that names a visitor of a website is known to the cleaning" (`packages/server/test/sites/visits/keep.test.ts`) fails until then. A table about a person also adds `onSitePersonErased` (`sites/erase.ts`).
6. Test with `fakeVisitors()` (`sites/testing.ts`), and once against the real visitor: refuse before, during and after your write, with the retry off; no row may keep the visitor or `granted`, and no deadlock.

Prove it: `pnpm test packages/server/test/sites`.

## Add a kind of event

An event is `<kind>` or `<kind>:<ref>`, ids and closed words only. Never a text of the page, a value or a field's name.

1. Add the kind to `EventKind` and a case to `eventOf` in `packages/site/src/words.ts` (the ref is checked there; add a cap to `BEACON` when one visit could repeat it without end).
2. Tell it in `packages/site/src/client/visit.ts`. The script has a size limit: `node tools/checks/site-script.mjs`.
3. Server: if the ref is not a section id, say so in `isOn` (`visits/fold.ts`). `takeMessage` (`visits/days.ts`) counts a new kind once for a visit, page and ref; a capped kind needs its own branch.
4. A new migration, in your part's numbers, widens the check `site_days_kind_check` (see "Add a migration").
5. To show it: `visits/figures.ts`, `packages/api-contract/src/contract/site-visitors.ts`, the screen and its texts.
6. The privacy text (`legal.visits.what`, three languages in `packages/site/locales/`) names what is kept. If the meaning of the question changes, raise `WORDING`.
7. If the measurement of visits at scale is to count it, add it to the generated rows and the second count of `tools/kpi/sites/kws12*`.

Prove it: `pnpm test packages/site/test/client packages/server/test/sites/visits`.

## Free a country from the question

Only with a law that was read, and only after the owner agreed (`docs/HUMAN_TODO.md` 12.TWS3-1).

1. Add a line to `NOT_ASKED` in `packages/server/src/sites/consent/laws.ts`: its two-letter code, the law, its official address, the day it was read; remove it from `ASKS`.
2. The tests that name the free countries follow, with the reason in your report: `packages/server/test/sites/consent/laws.test.ts` and `FREE` in `tools/kpi/sites/kws11-law.ts`.
3. The privacy text (`legal.visits.unasked`) already speaks of countries in general; check that it stays true.

Prove it: `pnpm test packages/server/test/sites/consent` and `node tools/kpi/sites.mjs --only KWS11 --gate`.

## Record a step after the site

`recordSiteStep(tx, step)` (`@erp/server/sites`) writes a signup, first use, payment, renewal or cancellation into the company whose website it was. Never call it inside the signup or the payment; use a job in that company.

- `sourceId` is the id of what happened (the same twice is one row); `subjectId` is who signed up, the same in every later step.
- A signup names `siteId` and `visitorId` when it came by a website, else null: **every** signup is recorded. Take the visitor from `visitorOf(request, site)`, never from a field of the request. Run the signup job a few minutes after the signup, so that the visit has been made.
- A later step whose signup is not there yet gets `signup_missing` and writes nothing. The job must come again, never end as done:

  ```ts
  class NotYet extends Error {}
  try {
    await ctx.commit({ /* actor, action, object, authorize, validate, audit, events */
      apply: async (tx) => {
        const done = await recordSiteStep(tx, step);
        if (done.state === 'signup_missing') throw new NotYet();
      },
    });
  } catch (error) {
    if (error instanceof NotYet) return { again: { afterSeconds: 300 } };
    throw error;
  }
  ```

Prove it: `pnpm test packages/server/test/sites/visits/steps.test.ts`.

## Make a version of our own website from its draft

`templates/sites/owner.json` is a draft in English and Swedish (track TWS15). It names Vanyre Group LLC and `support@vanyre.ai` and lacks the company's postal address, so `checkSite` refuses it (`legal_missing` at `legal.address`) and nobody can save it. Nothing in the code loads it: a person makes a version from it.

1. **Before:** the company is the owner's own, with the override `staff` (no other company may show the part `plans`), and it has `sites.core`, `sites.edit` and `sites.plans`. The person has the grant `customize`. Without a mode of the prices (`PLAN_PRICES_MODE`) the plans stand there without a price, and with `DEPLOY_MODE` set without a link, because signup refuses everybody on such a deployment.
2. **A copy, outside the repository.** Fill in `legal.address`, and the register, its number and the VAT number if the company has them (`docs/HUMAN_TODO.md` 12.TWS15-1). The file in `templates/sites/` keeps them empty; its test holds that. Send a mail to `support@vanyre.ai` from outside and see it arrive: the site tells visitors to write there.
3. **Read both languages** and correct what is no longer true: a feature that was taken out of the plans, the app in another language than English, or a signup that goes another way. Prices, plan names, numbers and free periods are never written into the document: the part `plans` shows what holds at that moment.
4. **Save.** There is no screen for it: in that person's session call `sites.create` (`name`, and `address` for the free address if wanted), then `sites.saveVersion` with `siteId`, the copy as `doc` and `basedOn: null`. A refusal names the path under `doc`. The answer has `versionId`, `sha256` and `notes`; each `translation_missing` is a text to write.
5. **Look and correct.** `sites.previewLink` gives a private address for seven days. A correction is a new version: `sites.saveVersion` again, with the `versionId` before it as `basedOn`. From here on the versions are the site, and the file is only where it began.
6. **The yes.** A person calls `sites.approve` with the `versionId`, its `sha256`, `purpose: 'go_live'` and the site's `rev` as `expectedRev`. That puts exactly this version online. The main domain comes after it (`docs/HUMAN_TODO.md` 12.TWS12-2).

Changing the draft: `pnpm test packages/site/test/owner-site.test.ts` refuses a digit, a number in words, a currency, a per cent sign, a free time and a plan's name in either language.
