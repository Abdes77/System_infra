# Writing a block

The list block (`packages/blocks/src/blocks/list/`) is the exemplar; copy its shape. The contract
is `packages/blocks/src/contract.ts` (ARCHITECTURE section 9); it is frozen and changes only
additively (an optional member or parameter, such as the `recordTypes` of `data`).

## Folder layout

```
packages/blocks/src/blocks/<type>/
  settings.ts     Zod schema of the settings, with form labels
  definition.ts   defineBlock({ type, version, feature, settings, migrate, data, events, component })
  Component.tsx   default export: the React component, loaded lazily
  *.ts            pure helpers (queries, conversions): no React, tested on their own
packages/blocks/test/<type>/   unit tests
```

Register it with one line in `packages/blocks/src/standard.ts`. Staff-only blocks live in
`packages/blocks-staff` instead (so far `staffws.note`, in `src/workspace/`).
The standard set is `board`, `button`, `calendar`, `chart`,
`chat`, `datasource.table`, `detail`, `email.document`, `figure`, `form`, `inboxConversation`, `inboxLeads`, `list`,
`meetings`, `module_panels`, `print.button`, `print.document`, `report.chart`, `report.compare`, `report.export`,
`report.list`, `report.params`, `report.pivot`, `report.table`, `settings`, `tabs`, `text` and `timeline`; `packages/blocks/test/standard.test.ts` holds
every folder to this pattern (registered, labelled settings, lazy component, allowed imports,
no literal text), so a new block passes it before anything else.

## Definition

- `type` matches `BLOCK_TYPE_PATTERN`; `version` starts at 1. `feature` is a key of `FEATURES`
  written as a string literal (`pnpm check` reads it); a new key starts off.
- `component: () => import('./Component.tsx')`, always a literal path.
- `migrate(settings, fromVersion)` upgrades stored settings when `version` goes up; with
  version 1 it is `(s) => settings.parse(s)`. Never change what a stored version means.
- `events`: the names a page may bind to one of the seven actions of `ACTION_KINDS` (`@erp/config`: `openPage`,
  `openDrawer`, `createRecord`, `updateRecord`, `setVariable`, `openModal`, and `runWorkflow`, shown as
  "Run a workflow" and offered only where a button workflow fits the block) (`on` of the node). The
  component calls `emit(name, payload)`; the payload holds plain values (`id`, `version`,
  field values by field id) that actions read with `{ "field": "<name>" }`.
- A control whose event leads nowhere is not drawn: no greyed button, no hint. `leads?(event)` of the
  props says whether an action is bound to the event of this node; `BlockTree` gives it from the
  node's `on`, which has already lost the actions to pages the person does not get. **Absent means
  yes** (the builder's canvas), so ask `leads?.('<event>') !== false`, beside a right the block asks
  anyway. Not drawn is also not reachable: no tab stop, key or address does what the control did. The
  block never asks for the pages or the features; the server has decided and still refuses. So do
  `list` (`create`, `rowClick`), `detail` (`edit`), `board` (`cardClick`), `calendar` (`open`,
  `create`) and `timeline` (`add`, `openRelated`). A region that scrolls stays a tab stop when nothing in it is one any more.
- `slots`: `'children'` when the component renders `children` (`text`, `figure`: there is no
  separate layout block, so a page of several blocks has a `text` root). A block whose slot
  names come from its settings (`tabs`: one slot per tab id) lists none and reads `slots`.
- `print`: optional; `text` has one. A block without it is left out of a printed page.
- `shown(settings, view)`: optional; `module_panels` has one. False means this person has nothing to
  see here: nothing is drawn, no placeholder either, and the block's own code is not loaded. Its limits:
  - it is asked with the migrated settings and `{ features, recordTypes }` of the person, nothing else;
  - the answer is true when the settings cannot be migrated or `shown` throws, so that the block
    shows its placeholder instead of vanishing;
  - it decides only what is drawn and gives no right: the server refuses on its own;
  - printing does not ask it, so a block with both `print` and `shown` must judge again in `print`;
  - blocks nested inside an absent block are never drawn. The page prefetch (`prefetch.ts`) loads neither
    their code nor their data. The start from the device's copy (`preloadStartScreen` in
    `apps/client/src/device.ts`) judges each block alone: it still loads the code of a nested block that is
    itself shown and whose feature is on; it reads no data.

## Settings with labels

Every property gets `.meta()` for the generated settings form: `title` (English), `x-label`
(the catalog key the form shows, `records:list.settings.<key>`), and `x-widget` where the type
alone is not enough: `recordType`, `field`, `expression`, `operand` (a value or a page
variable, as the record id of `form` and `detail`), `markdown` (on a language map a text per language,
on a plain text one field of several lines), `dataSource` (on a text the source
itself, on an object the values of its parameters, on a list its columns; the form reads the source
from the setting `dataSourceId`), and on the items of a list `recordPanel` (a panel of the place that
the setting `on` names). A list of numbers (`z.literal([10, 25, 50])`) is a select. A union of
objects that share one member with a `z.literal` or a `z.enum` of texts (`z.discriminatedUnion`, as the
items of `report.params`) is a select of those kinds and the fields of the chosen one; a kind's name is
the text `builder:forms.union.<kind>`. Label the inner properties of
an object or a union too (the operand's `value` and `var`): the form shows every one. Add the texts to
`packages/i18n/locales/en.json` and run `pnpm i18n:test-language`. Record types and fields
are named by id, never by key. Filters are expressions of `@erp/records/expr`, checked with
`parseExpr`. Give defaults with `.default()`; refuse what the block cannot show.

Block `form` lays its fields out in two columns from 480 px of its own width (long text and
multiple choice over both) and alone draws its buttons, in `data-slot="form-footer"`.

Block `form` has the optional setting `defaults`, a list of `{ field, from }` (at most 60, a field
once): a create form starts with these values, shown in the inputs and saved with the record,
unless the person changed the field. `from` is `{ value }`, `{ var }` (`page.<name>`, `vars.<name>`,
`user.id`, `today`, `now`) or `{ field }` (a member of the payload that opened the page; the
runtime passes none today, so it gives no value). Example:
`"defaults": [{ "field": "<x_due field id>", "from": { "var": "page.date" } }]`. A value that does
not fit the field's type, a read-only or hidden field, `money` and `multiChoice` give no default.
A date-time reaches a drawer as a page parameter of type `text` (page parameters have no
date-time type) holding an ISO instant with `Z` or an offset.

Block `form` has the optional setting `copyFrom` (at most 3), for mode `create` only: a list of
`{ typeId, recordId, fields: [{ from, to }] }`. The form reads that record and starts field `to`
with the value of its field `from` (at most 30 pairs, a `to` once per source). Of a field's
starting value the highest wins: what the person typed, a copied value, a value of `defaults`,
the field's own default formula (`startingValues` in `form/copy.ts`, the one place that says so).
A value the target field does not take, an empty or hidden source field, a hidden or read-only
target and a missing or failed record give nothing; `money` and `multiChoice` are copied between
fields of that type. While a record is being read, Save is off and says "Loading…". Example:
`"copyFrom": [{ "typeId": "<deal type id>", "recordId": { "var": "page.deal" },
"fields": [{ "from": "<x_company of the deal>", "to": "<x_company of the quote>" }] }]`.

Block `form` never saves an amount in a currency nobody chose (`form/money.tsx`). An amount typed
into an empty money field before `money.context` has answered is remembered as guessed and read
again in the base currency by its major units; one that has more decimals than that currency is
asked for again, never rounded. A save that needs the answer waits for it ("Waiting for the
currency…") and goes on by itself; when the context fails it is refused in an alert, nothing is
sent and the input stays. The currency of a stored or copied value and a chosen one never change.
The context is asked only when the form shows a money field the person can edit. Every reason a
save may wait for stands in one list in `form/Component.tsx` (`holds`, of `SaveHold`).

Block `list` has the optional setting `createLabel` (a language map): the text of its button that
makes a record; without it "New record".

## Data needs

- `data(settings, scope, recordTypes?, views?, env?)` returns the `DataNeed`s the block reads before the user
  acts, each with `source: 'records'`. Keep it a pure function in a helper file and test it.
  `recordTypes` (the record types the user sees) is optional: callers that have them pass them
  (print does); a block that must type a value by its field (`calendar`) declares nothing
  without them. `views` are the saved views the user is given (the prefetch passes them): a block
  that names a view declares that view's queries, and nothing without the view. `env` is given by
  the prefetch alone: `{ timeZone }`, the zone of the browser.
- `lazyData: () => import('./Component.tsx')` is `data` in a module of its own, for a block whose needs
  take code that may not be in the first load (the report blocks). The module exports `data` with the
  same five parameters; the prefetch of a page loads it, asks its needs and waits for them, and asks
  nothing when somebody else signed in meanwhile. The needs stand in `query.ts`, by which the component
  asks too, so the keys are equal; the component exports its `data`, so one chunk serves both.
- `ahead(settings)` is optional: the names of the first reads that are no records (the inbox, the
  meetings), offered by the data layer (HOWTO.md, "Add a block"); nothing is read for a
  name nobody offers.
- The component reads data only through the hooks of `@erp/blocks`: `useRecords` (pages,
  `hasMore`, `loadMore`), `useRecord`, `useTotals`, `useLabels`, `useAction`, `usePageScope`.
  No API client, no fetch, no TanStack Query.
- `useRecords` and `useTotals` also take a view by id (`{ viewId, filter?, limit? }`, `{ viewId, filter? }`); `useView(viewId)` gives its columns, grouping and measures; a view that is not given answers `view_unavailable` (HOWTO.md, "Use a view in a block"). Block `list` (version 2) has the optional setting `viewId`, last in its settings: the view's filter joins the list's own, its sort and columns take the place of the list's, and what the view leaves open stays the list's. `board`, `chart` and `figure` (version 2) have it too: the board takes the view's filter and sort, the chart its filter, grouping and first measure, the figure its filter and first measure (`figure/ViewGate.tsx`). `blocks/view.ts` turns a view into ordinary settings (`listWithView`, `boardWithView`, `chartWithView`, `figureWithView`); the block calls `useView` and its helper, so totals, export and prefetch follow the view by themselves. Without the view the block shows "This view is not available to you" and asks for nothing. Join two filters with `joinFilters`, never `andExpr`: it answers `too_complex` for what the store would refuse. A setting a view supplies carries `x-from-view` with the name of the view's member.
- Filtering, sorting, paging and totals happen on the server. The store only knows the user
  and the time: bind `page.<name>` and `vars.<name>` values first (`bindScope` in
  `list/query.ts`).
- `usePageScope().recordTypes` holds only what the user may see: a field missing there is
  hidden, so leave it out; a missing type shows a short notice, not an error.
- Show values with `FieldValue` and edit them with `FieldInput` (`packages/blocks/src/fields`).
  `choiceAs="badge"` shows a `choice` as a badge; only `detail` and `list` pass it.
  To choose a record where no page is open (the settings), use `RecordPicker` with the record
  types passed in; inside a page, `FieldInput` of a `reference` field is the same control.
- Built-in text comes from the catalog (`useTranslation('records')`), labels from the language
  maps of the configuration (`text(map, lang)`). Use `start/end` classes, never `left/right`.
- Keep only UI state in the component (sort chosen, filter open, a form's unsaved edits);
  record data lives in the runtime cache, so a change by another user arrives with the next
  refetch (30 s) and a block shows it without a reload.
- Every action has a keyboard path and every picture a text alternative: rows and cards are
  focusable and open with Enter, a board card moves with Space and the arrow keys (announced
  in a live region), tabs follow the arrow keys in the reading direction and Home/End, and a
  chart carries a visually hidden table of its numbers.

## Print button

`print.button` (feature `print.templates`) makes the PDF of a print template for one record and
downloads it. Settings `{ typeId, recordId: operand, templatePageId?, label? }`; no events, left out
of a printed page. It shows nothing without printing in the runtime, without a record, while the
templates load, and when the person has no template (or not the named one); a failed poll keeps the
templates known before. One template is a button
(`label`, else "Download PDF"), several are a menu of their titles. A long text wraps inside the
button or menu entry and never makes the page scroll sideways.

`ProgressDialog.tsx` follows one file and serves every "Download PDF": props
`{ outputId, refusal?, onRetry, onClose }` (`outputId` null while the file is asked for, `refusal`
the code of a refused `render`). It downloads once when the file is ready, takes the text of an error
from `print:error.<code>` and leaves focus to its caller: return it to the pressed button after
`onClose`.
It closes with "Close" or Escape, not by a press beside it (the second press of a
double press lands there). Keep it mounted until `onClose`: drawn anew it downloads the file again.

`usePrintJob` (`packages/blocks/src/document/usePrintJob.ts`) holds the press, the one file at a time
and the way back of the focus, for this button and for the document's "Download PDF".

## Document

`print.document` (feature `print.templates`) is the root of a print template. On its page it shows the
document of the record `page.id`, or of one chosen in a search when the page has no such parameter,
and downloads its PDF. Its settings are those the server prints with (`@erp/print/blocks/settings`).
What stands in its slots is printed by the server; only the builder's canvas, which has no print
runtime, draws the slots, under the names Header, Body and Footer.

The parts stand in `packages/blocks/src/document/`, for screens that are no block the entry
`@erp/blocks/document` (from a lazily loaded file only, so that they stay out of the first load):

- `DocumentPreview({ pageId, typeId, recordId?, actions })` asks through `usePrint` alone. The sheet has
  the size of the paper; "Fit" makes it as wide as the room, never larger than the paper, "100 %"
  scrolls in a region of its own. A record or a template that is not the person's reads "This document
  is not available."; another failure has its catalog text and "Try again".
- `DocumentActions({ pageId, recordId })` is "Download PDF"; in the builder's preview, where no file is
  made (`print_preview`), a text stands in its place.
- `RecordSearch({ typeId, recordTypes, value, onChange, label })` finds a record by its label field: a
  combobox over `useRecords`, 20 rows, with the arrows, Enter and Escape. In a dialog the first Escape closes
  the list, the next one the dialog. A record without a readable
  name is "Record without a name", never its id.
- `DocumentFrame({ html, title, widthPx, heightPx, scrolls? })` is the only place that draws HTML the
  server made: a frame with every restriction of `sandbox` and a content policy of its own put first.
  `allow.ts` reads exactly the text that is then drawn and refuses anything the builders of
  `@erp/print` do not write. **A builder that writes a new element, attribute, CSS function or at-rule
  needs it added there**, else the document reads "This document cannot be shown here.";
  `packages/blocks/test/document/allow.test.ts` fails first, when the samples of `packages/print/test/fixtures`
  hold it. `e2e/print/document-frame.spec.ts` reads the same corpus in Chromium.
- A longer document scrolls in its frame. Chromium's Tab key passes over a frame with nothing to stop
  at, so with `scrolls` the drawn body has `tabindex="0"` and its own focus ring.

## E-mail

`email.document` (feature `print.emails`) is the root of an e-mail template. On its page it shows
subject, HTML and text for the record `page.id`, or for one chosen in a search; a template without a
record type shows its e-mail at once. Without an e-mail runtime (the builder's canvas) its `body`
slot shows. The view is `EmailPreview({ pageId, recordId, withoutRecord? })` of `@erp/blocks/document`,
over `useEmailTemplates`; the HTML stands in `DocumentFrame`, the text in `<pre>`. On the screen the
e-mail's 600 px card is made as narrow as the room.

## Report blocks

A report block draws the model that writes the PDF and the spreadsheet (`@erp/print/report/screen`),
so its settings are those of `@erp/print/report/settings` and its cells are the paper's.
`packages/blocks/src/report/` holds what they share; no definition may import it (first load).

- `useReportPage()` gives language, scope, record types and time zone. `Load({ asks, got?, children })`
  reads each ask (`totals`, `labels`, `people`, `entities`) with a component of its own and hands on
  `ReportAnswers`. `totalsQueryOf(need, scope)` is the query of a need, for `Load` and for `lazyData`.
- `reportContext(page, answers)` is the `PrintCtx` for the models; its `t` reads `reports:*` of the
  screen catalog, which has the words of the paper catalog. A record or person without a name reads
  "Not available" by `valueText`, never through `FieldValue`, which shows the id. `nameAsks(values)`
  says which names to load, `answers.naming` that some are on their way: draw `ReportLoading` the first
  time; a table that stands already stays (scroll and focus), and such a name reads "Loading…".
- `ReportFrame({ title, state, onRetry, computedAt, children })` draws the heading, the state and "As
  of". `totalsState(answers)` gives the state and `askAgain(answers)` the retry. While the last read
  failed no figure shows, also when the hooks still give rows. Error texts: `errors.ts`, by code; the
  field of a `QUERY_LIMIT` is named only while `building`.
- `ReportTable({ caption, node, problems? })` draws a printed `table` node: caption, headings by
  `headerColumns`, foot, a head that stays, in a scroll region named by the caption. With `rows` the
  caller draws the rows itself; with `seen={false}` the table is for readers only and no stop of Tab.
- `Svg({ node })` draws an `SvgNode` as React elements by the two lists of `svgToString`; `ChartDrawing`
  is `chartSvg` with `ink` (the tokens) and `marks`, for the width it has. Both are hidden from readers.
- `allVisible` and `filterFields` are the second lock: a type or field the person does not see draws
  nothing at all.

`report.table` (feature `reports.pages`) is totals of one record type by one or two fields. It asks the
groups and, with `totalRow`, the foot. The formula parser is loaded only when the settings have
`calculated`; a column with a problem is left out, or stands with the problem under its heading while
`building` (on a phone the problems stand above the table). A foot whose count stopped at the store's cap reads "10,000+", and a column calculated from
that count is empty there. Money is never converted: each currency stands for itself, as in the file.
When there are more groups than rows (`limit`, "Most rows", or 1,000 with a total row), page, PDF and
spreadsheet say "First n rows"; the total row still counts every group.

`report.compare` (feature `reports.pages`) is one figure over the period of two page variables beside the
period before, or a year before (29 February becomes 28). The change is one sentence, "Up 12 (8%) from
150", with its direction in words; the arrow and the colour come on top. No earlier value: "—" and no per
cent. Without both dates it asks to choose a period and reads nothing.

`report.pivot` (feature `reports.pages`) is one measure by the values of two fields, with row and column
totals and "Other" past `maxColumns`; an average has no "Other" and no sum. The head and the first column
stay while it is scrolled (`ReportTable` with `stickFirst`), also right to left. A printed table holds 1,000
rows with its foot: of 1,000 rows with a foot page and PDF show 999 and say so, the spreadsheet has them all.

`report.chart` (feature `reports.pages`) is one measure by one field, in series by a second, as bars,
stacked bars, lines or a pie. It reads without its colours: each series has a letter in the legend and on
its bar, segment, slice or line end where it fits, and each line a dash of its own; one series needs
neither. The table of its figures stands beside it for readers, and for everyone after "Show figures".
A pie by a second field draws its first series alone and names it (`pieSeriesText`), on the page and in the
PDF. Without `ink` and `marks` `chartSvg` draws as on paper. Money is drawn in one currency, as in the file.

`report.list` (feature `reports.pages`) is the records of one type with the columns of the report, `limit`
at a time (at most 200, what the store gives at once) with "Load more". Values go through `FieldValue`,
names of records, people and companies through `valueText`; while a name loads its cell is a skeleton.

`report.params` (feature `reports.pages`) is the bar of one to eight items, each over one page variable
(a period: two). It sets nothing when it opens: the page starts with its variables and the initial
periods (`withInitialPeriods`), and "Reset" puts those back, also in a bar that is drawn again later
(`start.ts`). An item is left out when the page does not declare its variable, or the person does not see
its type or field. A period sets both variables in one go; `report/period.ts` says which choice two dates
are today. A date that is half typed or a start after the end sets nothing, and the error names the period
that still applies. A text and a number are set 400 ms after the last key, or when the field is left. On
the phone the fields fold behind "Filters" with the number that is set.

An empty variable is null, and a filter compares with null: `eq` then finds the records without a value.
For "nothing chosen: all" write `or` of `empty` over the variable and `eq`, as `e2e/fixtures/gallery/report.json`.

`report.export` (feature `reports.export`) sends every variable of the page as it is, empty ones too
(`useReports`), and follows the file with `useOutputs`; it needs no `print.templates`. A ready file is
downloaded once by itself. Texts of refusals and failures: `reports:error.*` by code (`texts.ts`), an unknown
one reads as `renderer_failed`. A job belongs to the person who pressed: it is dropped when another signs in.

## Inner print blocks

The thirteen blocks inside a template (`print.text` to `print.pageNumber`, without `print.document`
and `email.document`) are printed by the server. For the builder and the AI's block catalogue they
are registered by `registerTemplateParts(registry)` of `@erp/blocks/template-parts`
(`packages/blocks/src/template-parts/`), never in an app's first load. Each draws one line,
`summary(type, settings, recordTypes, lang)`: "Field: Amount". A field or a record type that is not
among `recordTypes` leaves the block's name alone, also when the template gave it a label; a formula
is never quoted. `print.columns` draws its columns under the line.
## Detail: delete, files, and tabs that need a feature

`detail` has the setting `showDelete`: a button "Delete" for a user whose resolved type allows
deleting. The dialog names the record (its label field where that reads as a name, else the type)
and calls `removeRecord` with the version shown. The runtime takes the row out of its cache before
the server answers, so the row, the dialog and the state live in the outer block (`useDelete.ts`).
A refusal stays in the open dialog; `CONFLICT` with the reason `referenced` and any other
`CONFLICT` have their own texts, and the second re-reads the record. When the connection goes while
the delete runs, the dialog says that the delete waits: the runtime sends it again. The event `deleted` carries
the last plain values; the block then says "Deleted." and reads the record no more.

An `attachment` field shows its files, in the order of the field, over the full width (`fields/Files.tsx`):
each by name and size, with "Download" for a file that was checked, and a sentence for one that is being checked, was
blocked as harmful, could not be checked (`uncheckable`), could not be stored, or is in the field and not there anymore.
There is no setting for it. An empty field shows the dash and asks nothing. The data comes from `useRecordFiles()`, which a
runtime offers with the feature `files.attachments` and a client that has `files` (`packages/runtime/src/data/files.ts`,
loaded when the first field with a file is drawn); without it the field says "2 files", never an id. The list is asked
for once and again only when the ids change, at "Try again", or when a record with an unchecked or a missing file is opened again;
`NOT_FOUND` says "Files are not available here" and offers no other try. "Download" opens the tab in the press and asks for
the address then: it is kept nowhere, and a refusal closes the tab and says why. Lists, forms and print show no files.

A tab of `tabs` may name a `feature`: without that key the tab is not offered and its blocks are not
printed (a report export still reads them: a known fault), the first shown tab
opens in its place, and with no tab left the block shows nothing. The row of tabs scrolls inside
itself. The blocks of a tab stand 16 px apart (`gap-4` on the panel): put them side by side into the
slot, without a block around them, and give no block a margin of its own.

## Converted totals (`convertMoney`)

`figure`, `chart`, `board` and `list` have the optional setting `convertMoney` (a switch, off when
absent; no version raise: a stored version 1 or 2 may hold it). On, in a workspace with `money.currencies` and a default company, the
block asks its totals with `convert: {}`; otherwise the setting does nothing, and a block without
it asks nothing about money.

- `figure`: the amount in the base currency, then the amounts of currencies without a rate.
- `chart`: currencies without a rate are not drawn; they are named under the chart, and the hidden
  table holds what is drawn.
- `board`: the sums of the column heads; one note above the columns.
- `list`: the totals row; one note in a row under it.

The note says "converted" (the rates used in a tooltip and in text for screen readers) and the day
of an old rate; a total without a foreign currency has none. When the server refuses the conversion
(`out_of_range` at `convert`) the block asks once more without it and says so. With the setting on
`data()` declares no totals need: the query depends on the money context. A block uses
`ConvertGate`, `useConvertedTotals` and `ConvertedNote` of `src/fields/`.

With a saved view (`viewId`) the setting stays the block's: the measure, the filter and the grouping come from the view, and the
block asks that query with `convert`. The server converts every money measure of the query it gets and knows nothing of the view;
a measure that is no money (a count, a number) stays as it is, without a note. Without the view the block asks nothing, not the
money context either.

`hasMoneyRates()` of `src/hooks.ts` says whether the workspace has `money.currencies`. Ask it before anything that converts
mounts `useMoney`, which always calls the server: `ConvertGate` and `MoneyValue` do, so a workspace without rates is asked
for no rate table. Only the money input (`MoneyControl`) calls `useMoney` without it, for the currencies one can choose.

## Calendar

Block `calendar` (feature `calendar.view`, off unless granted; version 1) shows the records of up
to three record types by a date or date-time field in a month, week or agenda view.

- Settings: `sources` (1 to 3) of `{ typeId, startFieldId, endFieldId?, titleFieldId?,
  colorFieldId?, filter? }`: start and end are custom `date` or `dateTime` fields (an end of
  another type than the start, or hidden, counts as no end), the title a field reference (the
  type's label field when empty), the colour a single-choice field (its options take the chart
  palette in order), the filter an expression. `view` (`month` default, `week`, `agenda`),
  `weekStart` (`locale` default, `monday`, `sunday`), `allowMove` (default true), `label?`
  (language map).
- Data: each visible source is read with `useRecords` over the visible range, sorted by start,
  200 rows a page, up to five pages (then a notice says not all entries are shown). The range
  filter is `start < to and start >= from`, with an end field `start < to and (start >= from or
  end >= from)`; a `date` field compares with days, a `dateTime` field with the instants of
  local midnight in the browser's zone. `data()` declares the same lists over the month of
  `scope.today` (bounds in UTC) when it gets `recordTypes`, and nothing without them.
- Events: `open` with `{ id, typeId }` (a click on an entry, or Enter on it); `create` with
  `{ date: 'YYYY-MM-DD', start }` (a click on the empty part of a day, or Enter on a focused day;
  `start` is the instant of that day's local midnight, in the week view of the hour clicked).
  With `open` not bound, an entry that cannot be moved is no button (same words and look), and the
  menu of one that can has "Move to…" alone and also opens by a click. With `create` not bound, a
  click or Enter on a day does nothing; the days keep their focus and keys.
- Look (mock-up 23, TUI09S05): toolbar Previous, Today, Next and the range at the start; views as one segmented control and the PDF button at the end; month and week grids in a `Card` that scrolls by itself (`relative`, so hidden cell texts stay inside), grid at least 640 px wide; an entry reads time then title and shows the title first.
- Phone (TUI09S05a, `phone.ts`; the window below 640 px, Tailwind's `sm`): the page never scrolls sideways, the week scrolls inside its card, and the month fits the screen in a short form. A day with entries shows a dot and the number of its entries in place of the titles (a 36 px button, `data-slot="calendar-more"`, `aria-expanded`, read out as `common:items`); a press lists that day's entries under its week (`data-slot="calendar-day"`, a region named by the full date), one day at a time, and there they open, move by Enter or drag as in a cell. The weekday heads show one letter. Every day keeps its hidden full date, the long weekday names stay for the screen reader, and Enter or a press on the empty part of a day still emits `create`. Where the week is wider than its card, the day in focus (today, when it is in the week) is scrolled into view when the week opens or changes and on "Today", not on every focus.
- Rights: a source shows only when its type may be read (`access.read.allow`) and its type and start field are among those the user sees; it is not asked for otherwise, nor declared, nor printed. With no such source the block says `calendar.unavailable`. A source that names a hidden start, end or filter field is taken out before, by `resolveConfig` (docs/contracts/configuration.md §5.9).
- Markup: `data-slot="calendar-block"`; the month and week grids are `role="grid"` with weekday
  `columnheader`s and `gridcell`s carrying `data-day` (week hour cells also `data-hour`), one
  cell focusable; entries carry `data-entry-key` (`<source index>:<record id>`) and are buttons unless there is nothing to do on them.
  Texts are in the catalog namespace `calendar`.
- Moving is offered for a source when `allowMove` is true, its type allows update, the start field is not read-only and a named end field is visible, of the start's type and not read-only; otherwise there is no drag, no "Move to…", and Enter on an entry emits `open`.
- Moving: drag an entry onto a month day or the week's all-day row (a date-time keeps its time of day) or onto a week hour row (sets that hour; a date entry takes the day only); the agenda has no drag. Enter or Space on a movable entry opens a menu with "Open" and "Move to…" (`MoveDialog.tsx`, a date or `datetime-local` input in the browser's zone).
- The move saves `moveEntry`/`movePatch` (the length stays, the end only when the record has one) with `updateRecord(typeId, id, version)`; the entry is busy meanwhile. `CONFLICT` shows the catalog text in `data-slot="calendar-message"` (`role="alert"`) and refetches the source; another refusal shows the store's message there; a move announces the new date politely. A refusal without words of its own (a lost connection, offline) says "… could not be moved."
- Focus after "Move to…": it goes with the entry to its new place (else to its old day, in the agenda to "Today"), and back with it when the move is refused; never when the person has gone elsewhere meanwhile.
- Keyboard (T10CS05, `focusAfterKey` in `model.ts`; the month and week grids): one day cell is in the tab order (`tabindex` 0; the week view's all-day cell) and takes the focus on each move, `aria-selected` marks the focused day, and the entries of the cell follow it in the tab order. ArrowRight and ArrowLeft step a day with the reading direction (the nearest `[dir]` of the target, as the tabs block: in `rtl` ArrowRight goes back in time), ArrowDown and ArrowUp a week, Home and End go to the first and last day of the focused week, Page Down and Page Up a month (clamped to its last day) or, in the week view, a week; Enter on a day emits `create`. A day outside the range moves the anchor so it shows; Page Up and Page Down in the month view always show the new day's month, also when that day is a leading or trailing cell of the current grid. The grid is named by the block label and the range shown, every day cell by its full date (`Intl`). The agenda is a list of entry buttons in reading order.
- Print (T10CS09, feature `records.pdf`): `print` gives the block label (a `text` node, when set) and a `table` of the entries `ctx.list()` returns for each source's need (the month of `scope.today`; the page print loads those needs through `api.records.list`, a need that fails gives `[]`), ordered by local day, all-day first, then start. Columns date, time ("All day" for a date entry), title and record type; headings are the `records.calendar.print.{date,time,allDay,title,type}` texts. A date-time shows in the zone the print runs in (the browser's). A context without `list`, or a month without entries, prints the label only. The header has a PDF button (`data-slot="calendar-pdf"`, text `pdf` of the `calendar` namespace) when `useAction().printPage` exists.
- Catalog keys (namespace `calendar` in `packages/i18n/locales/en.json`): `unavailable`, `truncated`, `loadFailed`, `untitled`, `navigation`, `previous`, `today`, `next`, `views.{label,month,week,agenda}`, `allDay`, `pdf`, `more`, `less`, `empty`, `hour`, `instructions`, `instructionsMove` (in its place where `open` is not bound), `menu.{label,open,moveTo}`, `dialog.{title,description,date,dateTime,move,cancel}`, `conflict`, `moveFailed`, `moved`, `movedTime`, `drag.{start,over,overTime,cancel}`, and `settings.*` for the builder. Dates, weekday and month names come from `Intl` in the user's language; every class is logical (`ms-`/`me-`, `border-s-4`, `text-start`).

## Timeline

Block `timeline` (feature `records.comments`, off unless granted; version 2) shows what happened to one record: comments with their replies, events, field changes and related records in one list, newest first. People write comments, answer them, mention colleagues, and change and delete their own.

- Settings: `typeId`, `recordId` (an operand, as in `detail`), `title?` (language map; without it "Latest activity"), `comments`, `changes`, `events` and `compose` (all default true), `pageSize` (5 to 50, default 25), and since version 2 `related?` and `add?` (below). It has no `data` and no `print`; its events are `openRelated` and `add`. The settings of a version 1 node are valid as they are.
- Data: `useTimeline` (comments and events, pages of `pageSize`) and `useRecordHistory` (field changes, pages of 25; absent without the feature `records.history`, then the block shows the rest and says nothing of it). `useRecordHistory` is called in a component keyed by whether the runtime offers it, because the tenant may gain or lose that key while the block shows.
- Writing: the composer (`Composer.tsx`, label "Write a comment") stands above the list when `compose` and `comments` are on and the runtime has a timeline; a refused or unreadable record takes it away with the rest. What is typed is held in `RecordTimeline`, so it outlives a change of `records.history`; a refused post keeps it and says why. Ctrl or Cmd with Enter sends.
- Mentions: `@` at the start or after white space asks `usePeople` for the word typed; arrows, Enter or Tab and the pointer choose, Escape closes. The text shows `@Name`, the body sent holds `@[<user id>]`; a mention that is edited becomes plain text. `mentions.ts` (no React) holds the draft and both conversions. At most 10,000 code points and 20 people. Without the people lookup the field is a plain text area.
- Reply (`CommentActions.tsx`): every comment of the top level that is not deleted or pending has "Reply" when `compose` is on; the editor stands under the replies and posts `parentId`. Own comments that are not pending have a menu "Actions for the comment of <name>" with "Edit" and "Delete", with `compose` off too; there is no button for anybody else's.
- One editor is open in the block at most. It replaces the body it edits, starts from `fromBody` with the names of `usePeopleNames` (for a member the lookup has not named yet, the name of the comment's `mentions`; a token of somebody who left stays a token), and an unchanged edit calls nothing. Escape closes an unchanged editor only (and never reaches the drawer around); "Cancel" always. What was typed into an editor that another one replaced comes back when it is opened again, also a text on its way that the server then refuses; a refusal that no open editor can say is said above the list.
- A comment under an open editor stays in the list, also when somebody else deleted it (it shows as deleted); saving then says why it cannot be done. Nothing typed is taken away; an editor without a text goes when the person deletes its comment.
- Delete (`DeleteDialog.tsx`): a dialog with the first 80 characters; both buttons off while it runs; a refusal is said in it. `NOT_FOUND` on a reply, edit or delete says "This comment no longer exists" and reads the list again.
- Focus: a closed editor or a given-up delete returns it to the button that opened it; after a delete it goes to the next entry, else to the composer, else to the heading.
- `entries.ts` (no React) turns each source into a feed of one entry shape (`kind`, `id`, `at`, and the kind's part), merges the feeds with `mergeTimeline` and decides what shows. A new source is one more `Feed` and one more `kind`.
- How much shows: the newest `pageSize` entries, replies under their comment not counted. "Load more" shows `pageSize` more and, only when the loaded entries do not fill that, loads the one feed that `mergeTimeline` names in `next`. The button is gone when nothing is hidden and `next` is null.
- Replies stand under their comment, oldest first. While the comment does not show (older than the last entry shown, or not loaded) the reply is an entry of its own with "in reply to a comment".
- A comment's body (`body.ts`) is plain text with line breaks. Only `@[<user id>]` (a mention, `@Name` in bold) and `https://` addresses (a link in a new tab) are more than text; HTML, Markdown and other schemes stay text.
- A change names the person ("Support" for staff, "The system") and the fields, with old and new value through `FieldValue` (an amount as it was stored, never converted at today's rate); a long text is only named; a field the type does not have for this user is left out, and with none left it says "changed the record". A new record is one line without its first values. A field type the block does not know shows as plain text.
- States: skeleton lines (`role="status"`) for a feed that loads, beside what is there; one line with "Try again" for each feed that failed, which hides nothing else; `NOT_FOUND` or `FORBIDDEN` of either feed takes everything away and says `detail.notFound` until a read succeeds; no type or no record as `detail`.
- Names: one `usePeopleNames` call for everybody shown, at most 100 ids.
- Room: that of the slot it stands in (in a tab 16 px, see `tabs` above); the block has no margin of its own.
- Markup: `data-slot="timeline-block"`; one `<ol>`; each entry and reply `data-slot="timeline-entry"` with `data-kind` (`comment`, `event`, `change`) and `data-entry-id`; `timeline-loading`, `timeline-failed` (with `data-feed`) and `timeline-more`. Texts are `records:timeline.*`.
- Related records: `related` (at most 5) `{ typeId, fieldId, dateFieldId, titleFieldId? }` (custom fields), records of another type whose reference field `fieldId` holds the id of the shown record, at their `dateFieldId` (date or date-time; a day counts from its start in the browser's zone; a record without a date is left out, by the query too). A source whose type may not be read, or with a hidden or unsuitable field, is left out (`related.ts`). `RelatedChain.tsx` reads them, one component per visible source with one `useRecords` of `pageSize` rows, newest first; each is one more feed `related:<index>` of the merge. An entry (`data-kind="related"`) shows the title field (else the type's name), the record's label as a button that emits `openRelated { id, typeId }` (plain text where that event leads nowhere), and the date. A failed source says so in one line with "Try again" and hides nothing else; one that is refused (`NOT_FOUND`, `FORBIDDEN`) also takes its own loaded entries away until a read succeeds. While a computed date field is still being calculated, the block says so once (`Filling`, as the list) and asks again every five seconds; a source whose date is computed on read (mode `read`) is left out, since the server cannot sort by it.
- While the label of a related record is missing (the labels of a record still being saved can come back empty), its button shows the name from the record's own label field (`nameInRow` of `form/model.ts`), else "Open". Its entry has `data-kind="related"`.
- Names for a screen reader: each "Reply" button is named by itself, the author and the time of the comment, and each comment menu (the button and the open menu) by "Actions for the comment of <name>" and the time. Times are shown to the minute, so two comments of one person within a minute share their names.
- Adding: `add` (at most 5) `{ label, typeId, value? }`, buttons in the head of the card (`AddButtons.tsx`, `data-slot="timeline-add"`), shown when the user may create records of `typeId` and the event `add` leads somewhere; a press emits `add { typeId, value }` (`value` null when the setting has none). The page's action opens the form.

## Inbox and meetings (track TUI17)

Their data comes from `useInbox()` and `useMeetings()`; `docs/ARCHITECTURE.md`, "Inbox, conversation and
meetings screens", says what is read when.

### `inboxLeads`

- Settings: `label` (optional heading).
- Slots: none. Events: `open` with `{ id }` of the lead; the page decides what opens.
- Feature: `inbox.core`.

### `inboxConversation`

- Settings: `leadId` (a value or a page variable, as the record id of `detail`).
- Slot: `subject`, above the messages. Event: `conversation` with `{ id, channelKind }`, at the first choice
  in "Answer on" and at each change.
- Feature: `inbox.core`. Parts of it need `inbox.ai.reply` (AI state and drafts), `files.attachments` (files),
  `inbox.whatsapp` (templates) and `schedule.core` ("Book a meeting").

### `meetings`

- Settings: `label` (optional heading), `bookingId` (optional: the block then shows that one booking).
- Slots: none. Events: none.
- Feature: `schedule.core`.

## Panels of a record

Block `module_panels` (feature `core`: each panel names its own; version 1) shows one tab per panel that the
modules registered for a place (`registerRecordPanel`, `packages/blocks/src/panels.ts`) and this person is given.
Without a panel, or without a record, there is no block at all. It is for members, and does not print.

- Settings: `on` (one of `PANEL_PLACES`), `typeId` and `recordId` (the record, as in `detail`), `order?` and `hidden?` (at most 60 panel keys each): the keys of `order` come first, the others follow as registered, `hidden` wins, and a key no module has today is ignored and kept.
- Loading: only the open panel is mounted; its loader is called when its tab is first opened, never on hover, and its component is kept. A failed load and an error while drawing stay in the tab, with "Try again" (the focus then goes to the tab panel). Our own log line names place and key and leaves the message of an error while drawing out, but React prints that error with its message in the console of the person who has the page open (nothing is sent to a server). So a panel's author puts no value of the record into an error message.
- Which tab: the address parameter `panel.<on>` (`panel.customer`) is read once and written when a person chooses a tab; without it the first panel opens. The open tab stays when another panel is given later and when the page goes to another record. With `ShowOnlyContext` the address is neither read nor written.
- Class of a unit: a panel with `needs.class` gets its tab once the reader (`setPanelClassReader`, set before the first render) says the class fits. When the address names such a panel, nothing else is loaded until the reader answers, for at most 3 seconds (`CLASS_WAIT_MS`) per record; then the first panel opens.
- Markup: `data-slot="module-panels-block"`, `data-tab-id` on the tabs, `data-panel` on the open tab panel. The strip scrolls in its own row. It is a second strip beside the one of `tabs`; the two are to be made one after track TUI09.

## The settings of a module

Block `settings` (feature `blocks.general`, version 1, members only) draws the settings of any module from `useModuleSettings` and knows no module by name.

- Settings: `module` (`{ value }` or `{ var }`), `params?` (name to operand, for a module whose settings belong to something, such as a legal entity), `keys?` (at most 50: only these, in this order; an unknown one is left out), `title?` (else the module's own), `sources` (show where a value comes from). While the module or a param has no value, nothing is asked and nothing drawn.
- A module of the settings registry has a card per setting, each saved and reset on its own; a module that keeps its settings itself has one form with *Save* and *Undo* and sends only what was typed. Both keep what is typed, with the version it was begun on, whatever is read again meanwhile.
- Event `saved`: `{ module, key }` after a save or a reset of one setting, `{ module }` after a save of the whole form.
- A link to an address of the app goes through `useAddressOpener()` (the runtime's own navigation; null where the browser follows the link), with `inAppHref` deciding which clicks are the browser's.

## Tests

- Pure helpers: plain Vitest (`list/definition.test.ts`, `list/filter.test.ts`).
- The component: render it through `BlockBoundary` with a fake `BlockRuntime` in
  `BlockRuntimeContext` that records every query (`test/list/helpers.tsx`), then assert the
  queries sent and the markup. Wait for the lazy chunk before asserting.
- Run `pnpm test packages/blocks/test/<type>`.

## Gallery page and browser test

1. Add `e2e/fixtures/gallery/<type>.json`: `title`, `params`, `vars`, `root`. Make node ids
   with `newId()` (`npx tsx -e 'import {newId} from "./packages/db/src/id.ts"; console.log(newId())'`).
2. Name seeded objects by key with `"$id:<key>"`: `"$id:x_item"`, `"$id:x_title"`, a page
   `"$id:x_<file name>"`. The seed puts in the ids; the item fields are `ITEM_FIELDS` in
   `tools/seed/gallery.mjs`.
3. Write `e2e/blocks-<type>.spec.ts` on `gallery.localhost:3000` (e2e/README.md): sign in with
   `signIn`, find the page id by key in `config.resolved`, open `/p/<id>`. Read expected values
   from the API (`call`), since other tests may add items; use `unique()` for what you create.
4. Run `pnpm test:e2e e2e/blocks-<type>.spec.ts`.

## Roles and modal windows (part 4)

- A block needs no change for block roles. A page node may carry `roles` (format 2); the server
  (`resolveConfig`) removes a node whose `roles` name no role the user holds, with everything
  under it, before the page reaches the browser, and never sends `roles`. A block therefore only
  ever sees the nodes it may draw. Block roles are layout, not access control: record access is
  still the record store's.
- An event can be bound to the action `openModal` (`{ do: 'openModal', pageId, params? }`, the
  members of `openDrawer`): the page opens in a modal window (`modal=<pageId>` in the address,
  drawn by `packages/runtime/src/render/ModalHost.tsx`). The block emits its event as before;
  nothing in the block decides between a page, a drawer and a modal.

## Outside rows

A block reads rows of an outside system through a data source of the configuration, never through a connection:

- `useDataSource(dataSourceId)` gives `{ id, key, name, params, columns }`, or null when the user is not given it.
- `useDataSourceRows(dataSourceId, params)` gives `status`, `columns`, `rows` (one list of cells per row, in the order of `columns`), `truncated`, `fetchedAt`, `error` and `refetch`. It does not poll. A block that calls it names the feature `datasources.core`.

### The block `datasource.table`

Feature `datasources.core`, version 1: the rows of one data source in a table. It prints nothing, emits nothing and has no `data()`, because a need would ask the outside system ahead of the block.

- Settings: `dataSourceId` (an empty text until a source is picked), `params` (by name `{ value }` or `{ var }`: `page.<name>`, `vars.<name>`, `user.id`, `today`, `now`), `columns?` (keys, in the order to show; none means all), `pageSize` (10, 25 or 50; 25 when absent), `title?` (else the source's name names the table).
- Values are brought to the parameter's type (`"2026"` for a number, `"true"` for a yes or no); an empty text is no value; a parameter the source no longer has is not sent. `now` is the moment the block was drawn first, so that a changed variable of the page does not ask again.
- Calls: one when it is drawn first, one per changed source or value, one per "Refresh" or "Try again"; none by itself. None at all while no source is picked, a required parameter has no value, a value does not fit its type, or no chosen column is left.
- Pages go over the rows already here: `dataSources.rows` gives at most 500 and has no paging. `truncated` and `fetchedAt` are shown.
- A refusal is a text of the catalog by its code and path (`problemOf` in `model.ts`). A failed refresh keeps the rows with the reason above them, but not after `NOT_FOUND` or `FORBIDDEN`: the person is not given the source any more.
- A cell whose value does not fit its column's type shows its own text; null is a dash.
- Markup: `data-slot="datasource-table-block"`, inside it `datasource-table-{notice,loading,empty,truncated,range,status,footer}`; cells and heads carry `data-column`. Texts are in `datasources:table.*`.
- In the builder the source is picked from the draft's data sources, each parameter has a row, and the columns are checkboxes (`packages/builder/src/forms/data-source.tsx`). A parameter or column the source no longer has is shown as "no longer used" until it is removed.

## Blocks in the portal (track T20B)

A block definition may name `audiences`: a list of `members` and `portal`. Without it a block is for members only
(`blockAudiences`, `packages/blocks/src/contract.ts`), and `defineBlock` refuses an empty list or another name.
Nine blocks name both: `text`, `list`, `detail`, `form`, `board`, `tabs`, `figure`, `chart` and `button`. The
features of those blocks are `PORTAL_BLOCK_FEATURES` (`packages/config/src/portal.ts`, now `core`): the portal
reads no other block feature, so a page that needs one is not a page of the portal.
`packages/blocks/test/audiences.test.ts` compares the two.

The portal has a registry of its own: `registerPortalBlocks` (`packages/blocks/src/portal.ts`) registers exactly these
nine, `packages/blocks/test/portal-registry.test.ts` compares the list with the audiences, and the portal's build refuses
the code of every other block (`docs/ARCHITECTURE.md`, "The portal's screens (track TUI23)").

## What a screen may hold

A screen (`ScreenDoc`, `docs/ARCHITECTURE.md`, "Screens made of blocks") holds only these eight blocks, each only while its feature is on. Which settings it takes is the block's own schema; `SCREEN_REFS` adds what each refers to.

| Block | May be set | Never |
| --- | --- | --- |
| `figure` | record type, filter, measure (count, or sum or average of a field), label, number format, `convertMoney`; holds children | a sum or average without a field; no measure; a saved view (`viewId`) |
| `chart` | record type, filter, grouping (field, period), measure, kind (bar, line, pie), label, `convertMoney` | a sum or average without a field; no grouping or measure; a saved view (`viewId`) |
| `list` | record type, 1 to 30 columns with totals, filter, up to 3 sort keys, page size, user filter, text of the create button, `convertMoney` | a field in two columns; a saved view (`viewId`) |
| `board` | record type, column field (single choice), title field, up to 3 card fields, filter, sum field (money), page size, `convertMoney` | a field twice among the card fields; a saved view (`viewId`) |
| `calendar` | 1 to 3 sources (record type, start, end, title, colour, filter), view, first day of week, `allowMove` (accepted, nothing moves), label | a start or end that is no date or date-time |
| `detail` | record type, `recordId`, 1 to 20 sections of fields with titles, `showPdf` (accepted, no button) | `recordId` as a page variable; a field twice |
| `text` | Markdown per language; holds children | a link, picture or HTML that works |
| `tabs` | 1 to 20 tabs with labels and the blocks behind each | a tab id or variable of the writer's own that stays (the server makes them) |

- A node has no event, condition or role, and there is no `form`, `button` or `chat` block.
- `recordId` is `{ "value": <a record's id> }` and nothing else. A filter may name only the variables `user.id`, `now` and `today`.
- At most 12 blocks in all, depth 4 (the root is depth 1), 32 kB of JSON (32,768 bytes), a title of at most 120 characters.

Inside `AnswerScreen` a block behaves as for a person who may read and change nothing: it offers no new record, import, edit, move or print, and nothing it emits runs. Reading stays: loading more rows, sorting, the filter and, with the feature `records.csv`, the export. A text shows links, italic and code as plain words. Tabs neither read nor write the browser's address, and an empty tab label shows as "Part 1", "Part 2".

## Computed values in blocks (track TUI05)

`form`, `detail`, `list` and `board` show computed fields read-only; a value that is partial, being
calculated again or in error carries a mark (`ComputedValue`, `ComputedNotes`, `Filling` in
`fields/ComputedValue.tsx`). They read the values of the rows shown with `useRowComputed`
(`fields/computed.ts`); `fields/modes.ts` says which fields may be sorted, filtered, grouped or
totalled (`queryable`: not those calculated when read). `form` also shows live values, fields hidden
by "show when", formula defaults and rule messages (`blocks/form/live.tsx` and `formula.ts`, whose
evaluation is loaded only when the record type has formulas). The blocks `list`, `board`, `chart` and
`figure` are at version 2 (the setting `viewId`, "Data needs" above).

## The chat block (track TUI16)

Block `chat` (feature `ai.chat`): questions about the records the person may read, the kept conversations (with
`ai.history`), records, tables and charts in an answer, and the card of a proposed change (`ai.actions`). Settings:
`title` and `placeholder` (language maps, both optional). It works on a page, in the "Ask" panel and on `/chat`, where
no page is open. How it is built: `docs/ARCHITECTURE.md`, "The AI chat on screen (track TUI16)".

Two hooks of `@erp/blocks` for a block that may stand outside an open page, where `usePageScope` throws:

- `useRecordTypes()`: the record types and fields the person sees; an empty list when the runtime has none.
- `useRecordOpener()`: `hrefOf(typeId, id)` (the address of the page that shows the record, or null) and
  `open(typeId, id)` (in the drawer; from inside the drawer in the modal window). Null when the runtime opens none.
