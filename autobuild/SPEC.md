# Spec of track TUI06: setting up the company and bringing data in

Part 59, priority 1, chain C, branch `claude/final-build-tui06`. Written 23 December 2026 from
`docs/design/part-59-screens-first-cut.md` (section TUI06), `docs/REQUIREMENTS.md` section 23, the rows of
`autobuild/UI_DEFERRED.md` in section 6 and the code of main 507155d4f. It wins over the first cut where they
differ (section 7). Step ids `TUI06S01` onwards. No migration, no online step, no new feature key, no new API
procedure, no change to a permission rule.

For whom: the company's admin. They enter their companies, apply the country's rules, switch on currencies and
type a rate, bring a file in and see how far it is, connect an outside account, show an outside table on a page
and fetch records from outside on a schedule. Every user sees converted amounts. Staff set two limits.

## 1. What stands in main and is used as it is

- Procedures: `money.context`, `money.entities.*`, `money.currencies.*`, `money.rates.*`, `money.packs.*`
  (`packages/api-contract/src/contract/money.ts`); `records.exportCsv`, `importCsv`, `importStart`, `importStatus`,
  `importCancel` (`contract/records.ts`); `dataSources.rows`; `importSchedules.*`; `connections.*` with
  `connections.oauth.start` and `status`; `people.list`; admin `overrides.*`, `usage.daily`.
- Hooks: `useMoney`, `useTotals` with `convert`, `useCsv`, `useDataSource`, `useDataSourceRows`
  (`packages/blocks/src/hooks.ts`); `convertAmount`, `CURRENCY_CODES` of `@erp/money`; the country list of
  `packages/tax/src/countries.ts` (one list: export or reuse it, write no second one).
- Settings pages: `pageChunk`, `loadData`, `chunkPending` in `apps/client/src/router.tsx`; the exemplar of a list with
  forms is `views/settings/connections.tsx`. Builder: `defaultSections` (`packages/builder/src/sections.ts`), the draft store,
  the preview client (`PreviewApi`). Blocks: the recipe `docs/BLOCKS.md`.
- Parts of `@erp/ui`: `Sheet`, `Dialog`, `Table`, `Card`, `Badge`, `Alert`, `Switch`, `Skeleton`, `Button`, `Input`.

## 2. Facts of the API every screen here must respect

1. A feature that is off answers `NOT_FOUND`, a missing grant `FORBIDDEN`. `money.entities.*`, `rates.list`, every change
   of money: grant `customize`. `importSchedules.*`, `connections.*`: `config.edit.workflows`. The page check, its
   `loadData` check and the menu condition are the same rule in three places: keep them identical.
2. A mutation whose key starts with `money` refreshes the money context, rates and converted totals by itself
   (`packages/runtime/src/data/money.ts`): every money mutation of a settings page is named that way.
3. A legal entity has `currencyLockedAt` (base currency fixed), `isDefault`, `archivedAt`, `version`. The default one cannot be
   archived (`is_default`), an archived one cannot be the default (`archived`), a restore may answer `too_many`.
   `CONFLICT` has the reason `version` or `code_taken`.
4. Whether a pack is applied is in `packs.status` (one call per entity), not in the entity. An applied pack fixes the
   country (`locked`) and allows only its start months (`not_in_pack`; `packs.defaults` gives `allowedStartMonths`).
   **No applier exists yet**: `apply` records the pack and its version, `parts` stays empty until T15K and T18L add theirs.
5. `currencies.set` replaces the whole ordered list. `rates.table` is for a member, `rates.list` for `customize`. A rate is a
   decimal **string**; no arithmetic on it in a page. A rate older than 7 days is `stale`.
6. A total asked with `convert` may still hold several currencies: those without a rate follow unconverted and are named in
   `conversion.missing`. The base is the default entity's currency.
7. `importCsv`: 5,000 rows, 5 MB, a dry run; a real run over 200 rows answers `use_import_start`. `importStart`: as many rows as the
   limit `import.rows`, no dry run. `importStatus` answers only the person who started the import. Rows written before a cancel stay.
   No procedure lists one's imports. A file's columns are matched by field key; there is no mapping.
8. `dataSources.rows` gives at most 500 rows in one answer, no paging. A **draft** source answers only a holder of both
   `config.edit.workflows` and `config.publish`. `connections.types` marks an operation that can give rows with
   `output: 'declared'`; whether its input may be used is judged by the server (`operation_not_allowed`).
9. A schedule's `lastCode` says why no import **started**, as a free string; a started import can still fail (`runs[].status`).
   `update` and `resume` make the caller the owner; the firings run with the owner's rights. `preview` makes one outside call and
   counts against `datasources.calls_month`. The list gives ids: names come from `people.list` and `connections.list`
   (feature `connectors.core`, which `imports.scheduled` does not imply).
10. `oauth.*` needs the feature `connectors.oauth`. `status.expiresAt` is the end of the access token, which is renewed by itself.
    Only `refreshFailedAt` or `connected: false` asks the person to act. The vendor's answer returns to
    `/settings/connections?oauth=ok` or `?oauth=failed&code=<code>`, without naming the connection. **No connector in main has
    OAuth yet**: the state is built and tested against a stand-in and appears when a connector declares it.

## 3. Requirements

Every screen: loading, empty, error with "Try again", and no-permission state (`NotFound`, as the pages beside it); phone width;
keyboard and screen reader; `start/end`; tokens; texts from the catalog in `en` with the generated `ar-XB`; a refusal shown as a
text of ours by its code, an unknown code as a general text, never the server's English `message`. What was typed survives a refusal.
Look: page and head of board 21 v2 and 28, form in a drawer of board 25 (`Sheet` at the end side, `min(480px, 100%)`, footer with
Cancel and Save), table of board 13. No control is disabled in a way that loses the focus.

### Shared parts

- **QU06.1** One form drawer for the settings pages of this track (`views/settings/parts/`), over `Sheet`, with unsaved text asked about before closing.
  One progress bar in `@erp/ui` (`role="progressbar"`, value and text), from tokens. Nothing else is added to `@erp/ui`.

### Company (`/settings/company`; feature `money.entities`, grant `customize`)

- **QU06.2 Legal entities.** A table: name, code, country, base currency, "Default" and "Archived" badges. Add and edit in the
  drawer: name, code, legal name, country, registration number, VAT number, address, base currency, first month of the fiscal year,
  time zone. Country, currency and time zone are selects with names from `Intl` in the reader's language. Edits send
  `expectedVersion`; a `version` conflict says someone else changed it, loads the new values and keeps the typed ones to compare. "Make default",
  "Archive" (asks first), "Restore". The base currency is read-only once locked, with the reason. No entity yet: one sentence and "Add your company".
  The limit's refusal (`too_many`) says how many are allowed.
- **QU06.3 Country pack** (feature `money.packs`; without it nothing of it shows). Each entity shows the state of its pack: applied (name, version, day), "Update to
  <version>", not applied, "There are no rules for this country yet", or "Choose a country first". "Apply" opens a dialog that says what the pack
  gives, from what the API answers: name and version, currency, time zone, first month of the fiscal year, tax regime; and that the
  country is fixed afterwards. It does **not** claim that tax codes or accounts were installed; `applied.parts` is listed when it is not empty. Choosing a
  country in a **new** entity fills currency, time zone and first month from `packs.defaults`, only where the person typed nothing.
  An applied pack makes the country read-only with the reason, and offers only `allowedStartMonths`.

### Currencies (`/settings/currencies`; feature `money.currencies`, grant `customize`)

- **QU06.4** Three sections. *Currencies in use*: enabled ones in their order, add from a select, move up and down by buttons, remove; the base currencies of
  the entities are shown as always usable. *Today's rates*: currency, rate, day, source ("Entered by hand" or "European Central Bank"), a
  badge when old, and the ones without a rate. *Rates entered by hand*: filter by currency, "Load more", add (base, quote, day, rate, note) and remove (asks first).
  A rate is typed with the reader's decimal sign and sent as the API's string, never through a float. A sentence shows how the typed rate reads: "1 EUR = 11.25 SEK".

### Amounts everywhere

- **QU06.5 Amount field.** With more than one usable currency in `money.context` the currency is a select (its base currency first chosen for a
  new value; a stored code that is not usable stays selectable); with one it stays today's text. Changing the currency keeps the typed amount and rounds nothing silently: a
  value with too many decimals for the new currency gives the field's issue. The field of a form and the `detail` block show "≈ 1,234.00 SEK" (`money:converted`) beside a value in
  another currency than the base, "rate from <day>" when old, nothing without a rate. `MoneyState.rates[code]` gains `day` (additive). While the context loads or fails the
  field works as today. The value is drawn where a money value is rendered: the money branch of `FieldValue` hands over to a `MoneyValue` in a file of its own, so `detail` shows it without a
  change to that block (order 100: `form` and `detail` are TUI09's). Cells of `list` and `board` switch it off by a prop of `FieldValue`.
- **QU06.6 No cost without use.** A page without a money value, and a workspace without `money.currencies`, sends no more requests than before for reading; the money
  input alone may ask `money.context`. Proven by a test that counts calls.
- **QU06.7 Converted totals.** `figure`, `chart`, `board` and `list` get the optional setting `convertMoney` (off when absent; no version raise, stored pages
  keep their meaning). On, the block sends `convert: {}`, shows one amount in the base currency, the currencies without a rate beside it as they are, the day of an old rate, and
  says that it is converted. In a chart the unconverted currencies are not drawn into the same bar: they are named under it. Without the feature
  the setting does nothing. `docs/BLOCKS.md` and the block catalogue (`pnpm ai:catalogue`) follow.

### Importing and exporting a file (feature `records.csv`)

- **QU06.8 Import.** In a dialog (board 12) from the list's "Import": file, mode, the check (`importCsv` dry run) with its counts and row errors in words, the
  columns that were left out (`notices`), then "Import". Up to 200 rows run at once as today; above that as a job: a progress bar with "412 of 1,000 rows", created, updated,
  failed, read every 2 seconds (every 10 after two minutes, not in a hidden tab), "Cancel import" with "Rows already written stay", and at the end the
  result and the first 100 errors. A file over the check's 5,000 rows says that it cannot be checked first and may be started without. Every refusal has its text (`too_large`, `too_many_rows`,
  `duplicate_column`, `unknown_column`, quota), not one general sentence.
- **QU06.9** Closing the dialog does not stop the import; the list's button then shows that it runs and opens it again. The running import is kept in memory for
  this tenant and user, not in the browser's storage; after a reload it runs on, and the dialog said so before closing. When it ends, the lists of that type refresh.
  `CsvTransfer` gains the optional member `jobs` and the result type `notices` and `asOf`; without `jobs` the dialog works as today.
- **QU06.10 Export.** After a download the toolbar says how many rows it holds and "Data as of <time>" from `asOf`, beside the note that more exist.

### Data from outside

- **QU06.11 Block `datasource.table`** (feature `datasources.core`; design `docs/design/part-09.md` 4.6). Settings `{ dataSourceId, params, columns?, pageSize: 10 | 25 | 50, title? }`. An accessible table with
  typed cells, pages over the rows already here, "Refresh", the time it was fetched, and a note when `truncated`. States: loading, no rows, not available to you, the outside
  service does not answer, not set up, the month's calls used up. It never repeats a call by itself. In the builder the source is picked from a list and its
  parameters are fields made from the source.
- **QU06.12 Editor for data sources**: a section of the builder (`dataSources`; feature `datasources.core`, grant `config.edit.workflows`): list, add, edit, delete, restore as the other sections
  do. Fields: name, connection (from `connections.list`; by key), operation (only `output: 'declared'`), the operation's inputs as fields with "Insert parameter", parameters, answer format with the place of the
  rows, columns (key, name, type, where from), how long an answer is kept, roles. Publish issues (`param_unknown`, `pointer_invalid`, `duplicate_column`) stand at their field.
  Without `connections` in the client (a staff template) or `connectors.core` the connection's key is typed.
- **QU06.13 "Try it"** saves the draft and reads the source through the preview client, with values for the parameters, and shows the rows or the reason in words. It is
  offered only to a holder of `config.publish`; to others one sentence says that somebody who may publish can try it. **No contract change** (row 69; D1).
- **QU06.14 Imports** (`/settings/imports`; feature `imports.scheduled`, grant `config.edit.workflows`). A table of schedules: name, from (connection), into (record type), when in words with its time zone,
  next run, state, last result. Opening one shows its last five runs with counts; "Show errors" (`importStatus`) only to the one who owns the run, others read who that is. Actions: edit, "Run
  now" (`rate_limited` in words), pause, resume, delete (asks first).
- **QU06.15 Why it stopped.** `lastCode` in words with what to do next, for every code the server can write (a test takes the codes from the server's sources and fails for one without a text), a general text for an unknown one.
  "Take over" (`resume`) is offered when the schedule belongs to someone else, and says that it then runs with your rights; the edit form says the same.
- **QU06.16 Editor of a schedule** in the drawer: name; connection, operation and inputs (the same component as QU06.12); answer format; record type; mapping "from" to field, with the currency part of an amount; match field (only indexed ones, else the reason);
  hour, day, week or month with time and time zone. "Preview" shows the first 20 rows as fields and says that it makes one call. Issues of the server stand at their field.
- **QU06.17** `limits:quota.datasources.calls_month` exists. A refused **read** raises no message about a refused change: the block says it itself.

### Connected accounts (`/settings/connections`, existing page)

- **QU06.18** With `connectors.oauth`, a connection whose status says `oauth` shows: not connected and "Connect with <vendor>" (`start`, then the browser goes to its `url`); connected since, by itself renewed, "Access until"
  only when no renewal is possible or it failed; "The connection to <vendor> was lost" with the reason and "Connect again"; a `client_credentials` one has no button. Status is
  read per connection, side by side, one failure does not hide the list. Refusals of `start` in words (`oauth_not_configured`: "<Product> has not set this up yet").
- **QU06.19** Coming back, the page says that it worked or why not, for every code of the callback, and takes `oauth` and `code` out of the address (a reload says nothing twice). The code is looked up
  in the catalog and never printed: anybody can write that address.

### Staff

- **QU06.20** The plan tab lists `datasources.calls_month` and `imports.schedules` with their defaults (`FAIR_USE` of `@erp/config`), a name and unit in words beside the key, and offers the known keys while typing one. The usage
  tab names `datasource_calls`. Nothing else of that page changes (TUI08 rebuilds it).

## 4. KPIs and acceptance

| KPI | Target |
| --- | --- |
| K1, K2 | 0 leaks, full coverage; 100 % (run at closing; nothing of the track should move them) |
| K6 shell | at most 350 kB gzip; the track adds at most 1 kB to the first load |
| `pnpm test:a11y` | 0 serious or critical on every new page, drawer and state named in the plan, `en` and `ar-XB`, 1280 and 390 px |
| Browser suite | inside 2,400 s; the track adds at most 120 s in all, accessibility included |
| Import | the first progress shows within 3 s of "Import" with 1,000 rows; the list shows them within 5 s of the end |
| QU06.6 | 0 more requests on a page without a money value |

Browser tests, one flow per file: `e2e/money-settings.spec.ts` (company, pack, currency, rate, a converted figure and field), `e2e/data-sources.spec.ts` (source, try, publish, block), `e2e/import-schedules.spec.ts` (preview,
save, run now, take over), `e2e/extras/csv.spec.ts` (1,000 rows with progress; cancel), one test in `e2e/connections.spec.ts` (the return address), one in `e2e/admin/overrides.spec.ts`; accessibility in one
file. States belong to component tests. Outside answers come from the file fake of the e2e server (`responses.json`, a path of its own per test). Features are switched on once per file.

## 5. Files

**Owned:** `apps/client/src/views/settings/{company,currencies,imports}.tsx` and their folders, `views/settings/parts/`, `views/settings/connections.tsx` (and a file beside it for OAuth); `packages/blocks/src/blocks/datasource-table/`,
`packages/blocks/src/blocks/list/CsvTools.tsx` and new files beside it for the import; `packages/blocks/src/fields/` for the amount control in a file of its own; `packages/builder/src/datasource-editor/`; `packages/runtime/src/data/money.ts` and a new file for import jobs;
`packages/ui/src/components/progress.tsx`; catalog namespaces `money`, `datasources`, `imports`; the browser tests of section 4.

**One small entry, nothing else** (other screen tracks touch them): `router.tsx` (three routes), `packages/builder/src/sections.ts`, `packages/blocks/src/standard.ts`, `hooks.ts` (additive members), `RuntimeDataProvider.tsx`, `fields/FieldInput.tsx` and `fields/FieldValue.tsx` (one branch each),
`settings.ts` and the total of `figure`, `chart`, `board`, `list` (TUI05 changes them), `apps/client/src/api.ts` and `limits:*`, `apps/admin/src/views/tenants/plan.tsx` (TUI08), `en.json`, `ar-XB.json`, `init.ts`, the namespace test, `docs/BLOCKS.md`.

**Never touched:** `packages/blocks/src/blocks/form/` and `blocks/detail/` (TUI09, order 100), `views/shell.tsx`, `packages/ui/src/layout/`, `styles.css`, the design packs. The three menu entries are asked of TUI01: `/settings/company` (`money:company.menu`, `money.entities`, `customize`), `/settings/currencies` (`money:currencies.menu`, `money.currencies`, `customize`),
`/settings/imports` (`imports:menu`, `imports.scheduled`, `config.edit.workflows`); they are on the board (order 101). The planned interface (order 97) is `registerShellEntries` in a file of the module under `packages/server/src/procedures/`, and a page with an address as one file
in `apps/client/src/screens/`. When it is in main at our closing, the track registers its three entries and moves its three routes there; if not, the routes stay in `router.tsx` and the "ready" message says that the pages open by address only.

## 6. Rows of `UI_DEFERRED.md`

| Line | Row | Built by |
| --- | --- | --- |
| 37 | Import dialog, progress, cancel | QU06.8, QU06.9 |
| 64 | Data source table block | QU06.11 |
| 65 | Data source editor, "Try it" | QU06.12, QU06.13 |
| 66 | Import schedules page; staff usage shows `datasource_calls`; browser tests | QU06.14 to QU06.16, QU06.20 |
| 67 | Staff limits | QU06.20 |
| 68 | Why it stopped, "take over", quota text | QU06.15, QU06.17 |
| 69 | Who may try a draft | decided: D1; the sentence of QU06.13 |
| 104 | Amount field | QU06.5; "currency rule" is not built: no field has such a rule in main |
| 105 | Converted totals | QU06.7 |
| 106 | Legal entities page | QU06.2 |
| 107 | Currencies page | QU06.4 |
| 206 | Country pack | QU06.3; "with what it installs" shows what the API knows, since nothing is installed yet |
| 273 | Connect an outside account | QU06.18, QU06.19; not verified with a real vendor |
| 331 | "Data as of" | QU06.10 |

## 7. Where the first cut was wrong

- There is no export dialog: "Data as of" stands beside the export button. Import has a panel that never used the job.
- "The locked country" comes from the pack's state, not from the entity. Applying a pack installs nothing in main.
- A field has no currency rule. `datasource_calls` already appears in the usage table, without a name.
- "End date" of an outside account is the end of a token that renews itself: shown as a warning only when it matters.
- Menu entries belong to TUI01 (orders 80 and 88).

## 8. Decided by default (copied to `docs/DECISIONS.md`)

- **D1** Trying a draft's data source needs the right to publish, as today (first cut, question 11). Listed in `docs/OPEN_QUESTIONS.md`.
- **D2** Conversion is always to the default company's base currency; choosing another belongs to T14F.
- **D3** The editors of data sources and schedules are shown to whoever holds the right, as first cut question 1 says.
- **D4** Imports up to 200 rows stay immediate: a small file should not wait for a worker.
- **D5** The state of a running import is lost on reload, since no procedure lists one's imports: a finding for the API, not a new procedure.

## 9. Out of scope

Mapping the columns of a file, undoing an import, other systems as source (part 40); the raw answer of a source to pick columns from (finding); disconnecting without deleting a connection (no procedure); numbering, tax and
periods (TUI11); the `legalEntity` field (T14F); API keys and scripts (TUI07); the shell; the plan page of staff (TUI08).
