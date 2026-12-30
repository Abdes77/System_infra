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
`packages/blocks-staff` instead. The standard set is `board`, `button`, `calendar`, `chart`,
`chat`, `datasource.table`, `detail`, `email.document`, `figure`, `form`, `inboxConversation`, `inboxLeads`, `list`,
`meetings`, `module_panels`, `print.button`, `print.document`, `report.chart`, `report.compare`, `report.export`,
`report.list`, `report.params`, `report.pivot`, `report.table`, `tabs` and `text`; `packages/blocks/test/standard.test.ts` holds
every folder to this pattern (registered, labelled settings, lazy component, allowed imports,
no literal text), so a new block passes it before anything else.

## Definition

- `type` matches `BLOCK_TYPE_PATTERN`; `version` starts at 1. `feature` is a key of `FEATURES`
  written as a string literal (`pnpm check` reads it); a new key starts off.
- `component: () => import('./Component.tsx')`, always a literal path.
- `migrate(settings, fromVersion)` upgrades stored settings when `version` goes up; with
  version 1 it is `(s) => settings.parse(s)`. Never change what a stored version means.
- `events`: the names a page may bind to one of the five actions (`on` of the node). The
  component calls `emit(name, payload)`; the payload holds plain values (`id`, `version`,
  field values by field id) that actions read with `{ "field": "<name>" }`.
- A control whose event leads nowhere is not drawn: no greyed button, no hint. `leads?(event)` of the
  props says whether an action is bound to the event of this node; `BlockTree` gives it from the
  node's `on`, which has already lost the actions to pages the person does not get. **Absent means
  yes** (the builder's canvas), so ask `leads?.('<event>') !== false`, beside a right the block asks
  anyway. Not drawn is also not reachable: no tab stop, key or address does what the control did. The
  block never asks for the pages or the features; the server has decided and still refuses. So do
  `list` (`create`, `rowClick`), `detail` (`edit`), `board` (`cardClick`) and `calendar` (`open`,
  `create`). A region that scrolls stays a tab stop when nothing in it is one any more.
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
variable, as the record id of `form` and `detail`), `markdown`, `dataSource` (on a text the source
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

Block `form` has the optional setting `defaults`, a list of `{ field, from }` (at most 60, a field
once): a create form starts with these values, shown in the inputs and saved with the record,
unless the person changed the field. `from` is `{ value }`, `{ var }` (`page.<name>`, `vars.<name>`,
`user.id`, `today`, `now`) or `{ field }` (a member of the payload that opened the page; the
runtime passes none today, so it gives no value). Example:
`"defaults": [{ "field": "<x_due field id>", "from": { "var": "page.date" } }]`. A value that does
not fit the field's type, a read-only or hidden field, `money` and `multiChoice` give no default.
A date-time reaches a drawer as a page parameter of type `text` (page parameters have no
date-time type) holding an ISO instant with `Z` or an offset.

## Data needs

- `data(settings, scope, recordTypes?)` returns the `DataNeed`s the block reads before the user
  acts, each with `source: 'records'`. Keep it a pure function in a helper file and test it.
  `recordTypes` (the record types the user sees) is optional: callers that have them pass them
  (print does); a block that must type a value by its field (`calendar`) declares nothing
  without them.
- `lazyData: () => import('./Component.tsx')` is `data` in a module of its own, for a block whose needs
  take code that may not be in the first load (the report blocks). The module exports `data` with the
  same four parameters; the prefetch of a page loads it, asks its needs and waits for them, and asks
  nothing when somebody else signed in meanwhile. The needs stand in `query.ts`, by which the component
  asks too, so the keys are equal; the component exports its `data`, so one chunk serves both.
- `ahead(settings)` is optional: the names of the first reads that are no records (the inbox, the
  meetings), offered by the data layer (HOWTO.md, "Add a block"); nothing is read for a
  name nobody offers.
- The component reads data only through the hooks of `@erp/blocks`: `useRecords` (pages,
  `hasMore`, `loadMore`), `useRecord`, `useTotals`, `useLabels`, `useAction`, `usePageScope`.
  No API client, no fetch, no TanStack Query.
- `useRecords` and `useTotals` also take a view by id (`{ viewId, filter?, limit? }`, `{ viewId, filter? }`); `useView(viewId)` gives its columns, grouping and measures; a view that is not given answers `view_unavailable` (HOWTO.md, "Use a view in a block"). The `viewId` setting of `list`, `board`, `chart` and `figure` (with their version raise and the text "This view is not available to you") is deferred to the owner's mockups (`autobuild/UI_DEFERRED.md`, track T09B).
- Filtering, sorting, paging and totals happen on the server. The store only knows the user
  and the time: bind `page.<name>` and `vars.<name>` values first (`bindScope` in
  `list/query.ts`).
- `usePageScope().recordTypes` holds only what the user may see: a field missing there is
  hidden, so leave it out; a missing type shows a short notice, not an error.
- Show values with `FieldValue` and edit them with `FieldInput` (`packages/blocks/src/fields`).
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
(`label`, else "Download PDF"), several are a menu of their titles.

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

## Converted totals (`convertMoney`)

`figure`, `chart`, `board` and `list` have the optional setting `convertMoney` (a switch, off when
absent; no version raise). On, in a workspace with `money.currencies` and a default company, the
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
- Markup: `data-slot="calendar-block"`; the month and week grids are `role="grid"` with weekday
  `columnheader`s and `gridcell`s carrying `data-day` (week hour cells also `data-hour`), one
  cell focusable; entries carry `data-entry-key` (`<source index>:<record id>`) and are buttons unless there is nothing to do on them.
  Texts are in the catalog namespace `calendar`.
- Moving is offered for a source when `allowMove` is true, its type allows update, the start field is not read-only and a named end field is visible, of the start's type and not read-only; otherwise there is no drag, no "Move to…", and Enter on an entry emits `open`.
- Moving: drag an entry onto a month day or the week's all-day row (a date-time keeps its time of day) or onto a week hour row (sets that hour; a date entry takes the day only); the agenda has no drag. Enter or Space on a movable entry opens a menu with "Open" and "Move to…" (`MoveDialog.tsx`, a date or `datetime-local` input in the browser's zone).
- The move saves `moveEntry`/`movePatch` (the length stays, the end only when the record has one) with `updateRecord(typeId, id, version)`; the entry is busy meanwhile. `CONFLICT` shows the catalog text in `data-slot="calendar-message"` (`role="alert"`) and refetches the source; another refusal shows the store's message there; a move announces the new date politely.
- Keyboard (T10CS05, `focusAfterKey` in `model.ts`; the month and week grids): one day cell is in the tab order (`tabindex` 0; the week view's all-day cell) and takes the focus on each move, `aria-selected` marks the focused day, and the entries of the cell follow it in the tab order. ArrowRight and ArrowLeft step a day with the reading direction (the nearest `[dir]` of the target, as the tabs block: in `rtl` ArrowRight goes back in time), ArrowDown and ArrowUp a week, Home and End go to the first and last day of the focused week, Page Down and Page Up a month (clamped to its last day) or, in the week view, a week; Enter on a day emits `create`. A day outside the range moves the anchor so it shows; Page Up and Page Down in the month view always show the new day's month, also when that day is a leading or trailing cell of the current grid. The grid is named by the block label and the range shown, every day cell by its full date (`Intl`). The agenda is a list of entry buttons in reading order.
- Print (T10CS09, feature `records.pdf`): `print` gives the block label (a `text` node, when set) and a `table` of the entries `ctx.list()` returns for each source's need (the month of `scope.today`; the page print loads those needs through `api.records.list`, a need that fails gives `[]`), ordered by local day, all-day first, then start. Columns date, time ("All day" for a date entry), title and record type; headings are the `records.calendar.print.{date,time,allDay,title,type}` texts. A date-time shows in the zone the print runs in (the browser's). A context without `list`, or a month without entries, prints the label only. The header has a PDF button (`data-slot="calendar-pdf"`, text `pdf` of the `calendar` namespace) when `useAction().printPage` exists.
- Catalog keys (namespace `calendar` in `packages/i18n/locales/en.json`): `unavailable`, `truncated`, `loadFailed`, `untitled`, `navigation`, `previous`, `today`, `next`, `views.{label,month,week,agenda}`, `allDay`, `pdf`, `more`, `less`, `empty`, `hour`, `instructions`, `instructionsMove` (in its place where `open` is not bound), `menu.{label,open,moveTo}`, `dialog.{title,description,date,dateTime,move,cancel}`, `conflict`, `moveFailed`, `moved`, `movedTime`, `drag.{start,over,overTime,cancel}`, and `settings.*` for the builder. Dates, weekday and month names come from `Intl` in the user's language; every class is logical (`ms-`/`me-`, `border-s-4`, `text-start`).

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

The portal has no registry yet: which blocks it draws is built with its screens (`autobuild/UI_DEFERRED.md`).

## What a screen may hold

A screen (`ScreenDoc`, `docs/ARCHITECTURE.md`, "Screens made of blocks") holds only these eight blocks, each only while its feature is on. Which settings it takes is the block's own schema; `SCREEN_REFS` adds what each refers to.

| Block | May be set | Never |
| --- | --- | --- |
| `figure` | record type, filter, measure (count, or sum or average of a field), label, number format; holds children | a sum or average without a field |
| `chart` | record type, filter, grouping (field, period), measure, kind (bar, line, pie), label | a sum or average without a field |
| `list` | record type, 1 to 30 columns with totals, filter, up to 3 sort keys, page size, user filter | a field in two columns |
| `board` | record type, column field (single choice), title field, up to 3 card fields, filter, sum field (money), page size | a field twice among the card fields |
| `calendar` | 1 to 3 sources (record type, start, end, title, colour, filter), view, first day of week, `allowMove` (accepted, nothing moves), label | a start or end that is no date or date-time |
| `detail` | record type, `recordId`, 1 to 20 sections of fields with titles, `showPdf` (accepted, no button) | `recordId` as a page variable; a field twice |
| `text` | Markdown per language; holds children | a link, picture or HTML that works |
| `tabs` | 1 to 20 tabs with labels and the blocks behind each | a tab id or variable of the writer's own that stays (the server makes them) |

- A node has no event, condition or role, and there is no `form`, `button` or `chat` block.
- `recordId` is `{ "value": <a record's id> }` and nothing else. A filter may name only the variables `user.id`, `now` and `today`.
- At most 12 blocks in all, depth 4 (the root is depth 1), 32 kB of JSON (32,768 bytes), a title of at most 120 characters.

Inside `AnswerScreen` a block behaves as for a person who may read and change nothing: it offers no new record, import, edit, move or print, and nothing it emits runs. Reading stays: loading more rows, sorting, the filter and, with the feature `records.csv`, the export. A text shows links, italic and code as plain words. Tabs neither read nor write the browser's address, and an empty tab label shows as "Part 1", "Part 2".
