# Part 60, "Blocks first": module data, module operations and settings as blocks

Design of 25 December 2026, order 935 of the board. The rule is `docs/REQUIREMENTS.md` section 4.2 and builder rule 17 of `autobuild/RULES.md`; the recipe is `docs/HOWTO.md`, "Blocks first". This part builds what the rule still lacks and converts the screens coded before it. The tracks are `TBLK1` to `TBLK12`; their specs are `autobuild/specs/TBLK<n>/SPEC.md`. Requirement ids are `Q60.<n>`.

The owner: "building everything with highly customizable building blocks so new features don't have to be coded but using a same reusable block everywhere it is needed and customize them through settings", and "make sure your plan is fully implemented and executed in the best possible way".

Words used here. A **module view** is a named read a module registers, for example `members.all`. It is not the saved view of the configuration (object kind `view`), which is a query over records. An **operation** is a named act a module registers, for example `members.remove`. A **standard page** is a configured page that ships with the app. A **screen** is one address of `apps/client` or `apps/admin`.

## 1. What the part delivers

1. Module views: a module's own data as a source for the blocks (`TBLK2`).
2. The eighth action `runOperation`: a button, a row or a form runs a module's operation (`TBLK3`).
3. The block `settings`, and a way for settings that already live in their own table to be drawn by it; standard pages (`TBLK4`).
4. `list` over a module view, with actions on a row, on the ticked rows and above the list; the block `layout` (`TBLK5`).
5. The blocks `lines` (rows edited in place) and `summary` (figures, totals, state, actions); `figure` and `chart` over a module view (`TBLK6`).
6. The check `blocks-first`, a list of what is hand-coded that can only get shorter, one figure in the progress report, and the package in which modules name their views and operations (`TBLK1`).
7. The screens of today as configured pages: client settings (`TBLK7` to `TBLK9`), inbox and meetings (`TBLK10`), staff app (`TBLK11`), and what other tracks built meanwhile (`TBLK12`).

What the audit counted in `main` on 25 December 2026: 15 general block types; 22 addresses in the client, of which one draws a configured page; about 15,100 lines of hand-coded client views with 19 tables, 16 forms and 22 dialogs; 36 screen files in the staff app with 22 tables and no block; 3 settings of one module in the settings registry, and twelve tenant tables that hold settings in their own shape; about 6,500 lines of blocks for the inbox and meetings with one or two settings each; seven actions, none of which reaches a module; 315 procedures, of which the blocks can read the 17 of the record store.

**Not in this part.** `@erp/print` (`PrintDef`) and `@erp/site` (`PartDef`) keep their own part systems. The portal's pages keep reading records only (2, D14). Part 19's console layout is not designed again: section 11 corrects it. The record store, the saved views and the data sources of part 9 stay as they are.

## 2. Decisions

Taken before this design and only cited: the ladder of order 935 is the rule and no second one is added; nothing built is dropped, renamed or moved between tables; an old view is removed in the step that proves its page does the same; staff-only code stays in the four staff packages; every new block and procedure names a feature key and new keys start off; configuration only chooses among what a module registered.

| Id | Fork | Choice and reason | Rejected |
| --- | --- | --- | --- |
| D1 | Module views as a second kind of the data source path of T09F, or their own path | **Their own.** A T09F source is a configuration object with a connection, answers at most 500 rows at once, has no paging, sorting, filter or row id, keeps a cache per process and counts a paid call (`packages/server/src/datasources/{kinds,limits,cache}.ts`). A list of 1,000,000 log lines needs the opposite of each | A kind `module` in `DataSourceKind`: every member of the contract would be optional for one of the two |
| D2 | One procedure that dispatches by name, or one procedure per view | **One per view**, of one fixed shape, made by `viewProcedure`. `authorizeProcedure` then checks feature, grant, billing stage and quota from the view's own `meta`, and the existing coverage tests force an isolation case and a matrix row for each. No second permission rule exists | `modules.read({ view })`: its `meta` would have to be looked up at run time, outside the tests that read `meta` |
| D3 | A new server door for operations, or the procedures that exist | **The procedures that exist.** An operation is a description over one procedure; the browser calls that procedure through the app's own client. Nothing on the server learns a new right | `operations.run({ name, input })`: a second entrance to 200 changes |
| D4 | Where the descriptions live | New pure package **`packages/module-registry`** (`@erp/module-registry`), browser-safe as `@erp/settings-registry` is. Staff descriptions live in `packages/api-contract-admin/src/modules/`, so no staff name reaches the client bundle | In `@erp/blocks` (blocks know no module) or in the server (the builder needs them) |
| D5 | How a name becomes a procedure | A view `members.all` is always `views.members.all`; an operation names its procedure in code. A page holds only the short name. An unknown name draws "not available" and calls nothing | A procedure path in the configuration |
| D6 | How blocks see a module's columns | As a **pseudo record type**: a view's columns use the field types of `@erp/records/model`, so `FieldValue`, the field picker, sorting and the filter editor of today serve both | A second set of cell renderers |
| D7 | Actions with a row, and references inside `settings` | The setting names the button (`name`, label, style, condition); the action itself is bound in the node's `on` under that name. `actionRefs`, `openablePages` and publishing keep seeing every action | Actions inside `settings`, which configuration.md 2.6 leaves unread |
| D8 | `datasource.table` | **Stays**, with its type, settings and key: outside rows have no id, so no row can open or be acted on. From `TBLK5` it is drawn by the shared table | Folding it into `list`, whose sorting, filters and events it could not honour |
| D9 | Settings that live in their own table | **Bound modules**: the module declares the fields in the settings registry and names its own two procedures for reading and writing. The table, its versions, its feature and its grant stay; no value moves | Copying into `tenant.module_settings` (an online step for no gain); a generic writer over twelve tables |
| D10 | Where the converted screens live | **Standard pages**: JSON in the page format of the configuration, shipped with the app (`apps/client/src/pages/<name>.json`, `apps/admin/src/pages/<name>.json`), drawn by the `PageView` that draws every page. No migration, no layer to roll out to 5,000 tenants, and a tenant can still replace one (4.7) | Writing them into every tenant's configuration; waiting for the module layers of `TIP8` |
| D11 | One runtime member per module, or one for all | One optional member `BlockRuntime.modules`. No module adds a hook or a member again | `invoicing`, `inventory`, `purchasing`, `ledger` members as parts 15 to 18 planned |
| D12 | Feature keys | One new key **`blocks.general`**, off. It covers `layout`, `lines`, `summary`, `settings`, the setting `source` and the action `runOperation` **in a tenant's own configuration**. Standard pages carry it themselves, since they are ours. A view or an operation always stands under its module's own key, checked by the server | A key per block: seven switches that nobody would set apart |
| D13 | The staff console (T19S, TUI22): one block per screen | **One staff block `screen` with one setting** (which screen). It draws the coded screen today and the standard page once that screen is converted; the stored console layout does not change. `TUI22` therefore waits for nothing of this part | 36 types `console.<screen>` with no settings |
| D14 | The portal | No module views, operations or settings in the portal at first: `BlockRuntime.modules` is absent there, and `PORTAL_BLOCK_FEATURES` stays `['core']` | A second audience in every view's checks now |
| D15 | A screen counted as hand-coded | An address whose component is not a page of the configuration or a standard page; a block type with no settings or named after a module; a coded record panel; a tenant table for settings. Coded *blocks that are general* are not counted: they are rung 3 | Counting lines of code |
| D16 | Totals | A view never counts. `nextCursor` says whether more follows. A figure a page needs is a column of a view of kind `one`, which the module computes within the rule of `CLAUDE.md` on totals | `total` in the answer |

**May stay hand-coded** (list `stays` of the check, each with its reason): the builder; signing in, invitations, signup and the picker of workspaces; `/billing` (it must open for a workspace that is locked and has no configuration); the editors of workflows, formulas, saved views, roles and their conditions, data sources, translations, document templates, script versions, posts and industry packs; the calendars that plan people and units; signing and drawing a signature; camera and scanning; filling in a checklist with photos; pages without sign-in (action links, pay pages, showroom, booking, the stop page); the assistant and its chat; the screen that shows a code at an entrance. Anything else needs a line that names the track that converts it.

## 3. Data

**No table, no online step, no stored value moved.** The block 6000 to 6099 (platform and tenant) is reserved for the part. It stays empty, except that `TBLK2` adds one index as `tenant/6000` if `audit.entries` has none for its order; `tenant.module_settings` (TSET) and the twelve tables of today are used as they are. `TENANT_TABLES` gets no line. A tenant that exists notices nothing: no stored page changes, and no format is raised.

A tenant's own version of a standard page is an ordinary `page` object of its configuration.

## 4. Server, contract and client

### 4.1 `@erp/module-registry`

New folder in `.dependency-cruiser.cjs`. It may import `@erp/settings-registry`, `@erp/records/model`, `@erp/records/expr` and `zod`; nothing of the server, of React or of a contract package.

```ts
// view.ts
interface ViewColumn {
  type: FieldTypeKey;              // 'text' | 'money' | 'dateTime' | 'choice' | …
  labelKey: string;                // '<namespace>:<path>'
  sort?: true; filter?: true;      // only where the server can serve it
  options?: readonly { value: string; labelKey: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' }[];
}
defineView({ module, name, kind: 'rows' | 'one', labelKey,
  columns: Record<string, ViewColumn>,          // names: NAME_PATTERN, at most 40
  title: string,                                // the column that names a row
  params?: Record<string, FieldDescription>,    // built with `f.*`, required ones first
  defaultSort?: { column: string; dir: 'asc' | 'desc' },
}): ModuleViewSpec
// operation.ts
defineOperation({ module, name, procedure: string, labelKey, helpKey?,
  args: Record<string, FieldDescription>,       // `optional` with `f.nullable`
  toInput?(args, { version, commandId }): unknown,   // pure; default: the args as they are
  row?: { idArg: string; version?: true },      // the arg that takes the id of a row
  batchArg?: string,                            // the arg that takes many ids at once
  commandId?: true,                             // the input has a member `commandId`
  confirm?: { titleKey, textKey, tone?: 'danger', typed?: true, preview?: string },
  refresh: readonly string[],                   // views, and `records:<type key>`
  doneKey: string, errors?: Record<string, string>,   // code or issue code → catalog key
  result?: 'none' | 'secret' | 'redirect' | 'file' | 'row',
}): ModuleOperationSpec
defineModuleParts(module, { views, operations }): ModuleParts
```

- A name is `<module>.<name>`, `/^[a-z][A-Za-z0-9_]{0,39}\.[a-z][A-Za-z0-9]{0,39}$/` (`PART_NAME_PATTERN`, also exported by `@erp/config`, where the action is checked). A name is permanent once in `main`; one no longer served is marked `retired: true` and draws "not available".
- `confirm.preview` names a view of kind `one` that is given the args and is drawn in the question: "what will happen".
- **An operation asks before it acts, in its own words.** An operation that removes, gives access, sends something outside the company or moves money declares `confirm`; the review of the step that registers it checks this. `quiet: true` marks an operation nobody could regret (mark as read, read again). On a page that is not a standard page of ours (a company's, a template's, a pack's), `run` asks first for every operation that is not `quiet`: with its `confirm` where it has one, else with its label and the row's title. A page gives a button its label, never the words of the question, so a button whose label hides what it runs still says what will happen before it does.
- `confirm.typed` asks to type the row's title. `result: 'secret'` shows a value once with *Copy*; `'redirect'` goes to an address of the answer (`url`), only `https` and only for operations marked so; `'row'` hands the answer to `then`.
- Tenant modules: `src/modules/<module>.ts`, one line each in `src/modules/index.ts`. Staff: `packages/api-contract-admin/src/modules/<area>.ts`.
- `pnpm modules:catalogue` writes `packages/module-registry/src/catalogue.json` and `packages/api-contract-admin/src/modules/catalogue.json`: per name the columns, params and args, and the feature, scope, grant and effect **read from the procedure's `meta`**. The builder and the hooks take rights from there, never from a second list. The check `module-catalogue` (in `pnpm check`) fails when a file is stale, a procedure does not exist, a view's effect is not `read`, an operation's effect is `read`, a label key is missing, or a name that `main` had is gone.

### 4.2 Module views on the server

`packages/api-contract/src/contract/views.ts` groups them: `views.<module>.<name> = viewProcedure({ feature, grant? }, spec)`; `packages/api-contract-admin` does the same with the staff `meta`. `viewProcedure` fixes scope and `effect: 'read'` and the shape:

```ts
input:  { params?: object, filter?: Expr, sort?: { column, dir }[] /* ≤ 2 */, limit?: 1..100 /* 25 */, cursor?: string }
        // kind 'one': { params? }
output: { rows: { id: string; version?: number; values: Record<string, unknown>; can?: string[] }[],
          nextCursor: string | null, hidden: string[] }
        // kind 'one': { row: Row | null, hidden }
```

- `values` holds each column as the record store returns that field type (money as minor units with its currency, times in UTC). `hidden` names the columns this person may not see; their values are absent, never `null`.
- `can` names the module's operations this person may run on this row now. The server fills it where the state of a row decides; without it the hook goes by feature and grant.
- `filter` is `Expr` JSON over columns with `filter`, at most 20 conditions and depth 3. A column that is not filterable, or that is hidden from this person, is refused like an unknown one: `VALIDATION`, code `unknown_column`. The same for `sort`, so that sorting never tells about a hidden value.
- `cursor` is opaque and carries a fingerprint of view, params, filter and sort; another query's cursor is `VALIDATION` `invalid_cursor`. Code: `encodeCursor` and `decodeCursor` of `packages/records/src/store/cursor.ts`, exported for the server.
- `params` has at most 128 kB, enough for 200 lines given to a view that calculates.
- A thing that does not exist and a thing one may not read both answer `row: null`.

`packages/server/src/module-views/` has the makers; a handler is one call:

| Maker | For | Rules |
| --- | --- | --- |
| `sqlView(spec, { from, columns, id, version?, where?, hidden?, can? })` | tables of a module | runs on `getTenantDb(tenantId)`; `columns` maps a column to a `sql` fragment written in code; every value is a parameter; keyset on the sort columns and the id; `sort: true` needs an index that the step names |
| `listView(spec, load)` | short lists that a function of today returns whole | at most 500 rows, more is an error in the log and `truncated`; filter and sort by `evaluate` of `@erp/records/expr` |
| `recordView(spec, { typeKey, fields, where?, join? })` | data that is records | ids, filter and hidden fields through the record store as the caller; what is joined from elsewhere is added only for ids the store gave back |
| `oneView(spec, load)` | figures and state of one thing | |

The staff makers live in `packages/server-admin/src/module-views/` and wrap the same three over the platform schema. A staff view of one customer opens that customer's data the way the procedure of today does.

Views registered in `TBLK2`, as proof of each maker: `members.all`, `members.invitations`, `roles.all`, `people.all` (`listView`), `audit.entries` (`sqlView`, 1,000,000 rows in the speed test), `inbox.leads` (`recordView`), `members.seats` (`oneView`), and for staff `tenants.all` and `plans.all`.

### 4.3 Operations in the browser

`RuntimeApi` (`packages/runtime/src/data/RuntimeDataProvider.tsx`) gets the optional `call(procedure: string, input: unknown): Promise<unknown>`; each app gives a function that walks its own oRPC client and refuses a path that is not in its catalogue. `packages/runtime/src/data/modules.ts` makes `BlockRuntime.modules`:

```ts
interface ModulesAccess {
  view(name): ViewInfo | null;                    // null: unknown, retired, feature or grant missing
  useRows(q: { view, params?, filter?, sort?, pageSize? } | null): RowsState;  // as RecordsState, with hidden
  useOne(q: { view, params? } | null): OneState;
  operation(name): OperationInfo | null;
  run(name, args, opts?: { row?, version? }): Promise<OperationOutcome>;
  settings(module): SettingsAccess | null;        // TBLK4
  settingsHref(module): string | null;            // the page of a module's settings, null when not allowed
}
```

Hooks in `packages/blocks/src/modules.ts`: `useModuleRows`, `useModuleRow`, `useOperation`, `useModuleSettings`, and `useRows(source)`, which reads either records or a view so that a block is written once. Without the member they answer `unavailable`; they never throw. Rows are read again as records are (every 30 seconds while visible, and after an operation that names the view in `refresh`); the key holds tenant, view, params, filter and sort.

`run` does, in this order: refuse when a run of the same button is under way (the `starting` guard of `OpenPageProvider.tsx`); refuse in a preview (`preview` of the runtime, `AnswerScreen`) with "This is a preview"; refuse without a connection ("This needs a connection"; an operation is never kept for later); ask for missing or `ask`ed args; ask `confirm`, or the plain question of 4.1 on a page that is not ours; call; refresh; say `doneKey` or the error's text; do `then`. `commandId` is made with `newId()` once per press and reused when the person presses *Try again* after a lost answer. A `CONFLICT` reads the row again and says so.

### 4.4 The action

`{ do: 'runOperation', operation: '<module>.<name>', args?: Record<string, Operand>, ask?: string[], then?: Action }`. `then` is one of `openPage`, `openDrawer`, `openModal`, `setVariable`; its operands may read the answer's row. An operand is one of today's three (`field`, `value`, `var`). A required arg that is neither bound nor asked is asked. Format stays 2, as with `runWorkflow`; an older client ignores the action. `packages/config`: `ACTION_KINDS`, `Action`, `actionSchema`, `actionRefs` (the refs of `then`). `packages/runtime/src/actions.ts`: `runAction` and `ActionEnv.runOperation`. `packages/builder/src/forms/ActionEditor.tsx`: choose the operation by module and name, bind each arg to a value, a variable, a member of the row, or "ask". `packages/server/src/config-edit-rules.ts`: `featureIssue` refuses the action, the four blocks and `source` in a draft while `blocks.general` is off, as it refuses a block whose key is off.

### 4.5 Buttons a block offers

Shared setting shape in `packages/blocks/src/actions/settings.ts`, used by `list`, `lines` and `summary`:

`BlockAction = { name, label: textMap, style: 'primary' | 'secondary' | 'danger', icon?, when?: Expr }`, `name` matching the event pattern and unique in the block. Two additive members of the block contract carry it: `BlockDefinition.eventsOf?(settings): readonly string[]` (names from settings; the builder's event list and `registry` checks read it after `events`), and `BlockProps.can?(event, row?): boolean`, given by the runtime: false when the bound operation is missing, its feature or grant is not held, or the row's `can` leaves it out. A button that cannot be used is not drawn. `ActionBar` (`packages/blocks/src/actions/ActionBar.tsx`) draws two buttons and puts the rest in a menu; on a phone all but the first go into the menu.

### 4.6 Settings

- `packages/settings-registry`: `defineBoundModule(module, { params?, read: { procedure, pick }, write: { procedure, input } }, settings)`; `pick(answer) → { values, version, canEdit }` and `input(values, version, params)` are pure. `params` names what the values belong to where they are not the company's (a legal entity): a `FieldDescription` each, bound in the block. Feature and grant come from the two procedures' `meta`, as in the catalogue. A bound setting has scope `tenant` only, no staff preset, and is written as a whole form with the version read. `docs/SETTINGS.md` lists bound modules under their own heading with their procedures. `moduleSettingsFor(ctx)` refuses a bound module: its own code reads it.
- New field builder (`TBLK5`) `f.pick({ view, multiple?, max? })`: the value is an id (or ids) of a row of that view; the server checks shape only, and the module's `write` checks the id as today. For a registry module the store checks ids through `checkPick(view, ids)` as the caller (the control is a search field over the view).
- The block `settings` (4.8) draws both sorts. Registry modules keep the rules of TUI08's page: one setting at a time, its source shown, reset, conflict shown.

Bound in `TBLK4`: `device` (`device.settingsGet`, `.settingsSet`), `email` (`emailSettings.get`, `.set`: `replyTo`, `alertEmail`), `schedule` (`schedule.settings.get`, `.set`: the eight rules and the weekly hours). Bound in `TBLK9`: `design`. Not bound, because they are no form of values: `inbox_settings` and `portal_settings` hold bindings to roles and record types and get operations; `network_policy`, `signin_policy` and `offline_settings` are drawn by tracks of part 59 and are named in section 11; `notification_defaults` and `notification_prefs` are a table of kinds by channel and become a `list` with row actions.

### 4.7 Standard pages

`packages/runtime/src/standard/`: `StandardPage({ name, params })` loads the file of that name (a lazy chunk per page), turns every text `{ "key": "<namespace>:<path>" }` into the language on screen, checks the page with `pageSchema`, and draws it with `PageView`, to which it hands the page itself instead of an id. A file is `{ "name", "pages": [ …ResolvedPage ] }`: the first is the page, the others are its drawers and dialogs, found by id. Ids are permanent. `apps/client/src/pages/index.ts` and `apps/admin/src/pages/index.ts` list the names.

- The route keeps its address, its access rule (`apps/client/src/views/settings/data-in-access.ts`) and its place in the settings menu; only its component changes to `<StandardPage name="members" />`.
- **A company's own version.** If the resolved configuration holds a page with key `x_std_<name>` (tenant) or `std_<name>` (template, pack), it is drawn instead, with the standard drawers still reachable by id. In the builder, *Make it ours* copies the standard page into the draft under that key with new ids. `?standard=1` always shows the shipped page, so nobody can lock himself out. A standard page of the staff app cannot be replaced this way before `TUI22`.
- **A replaced page says so.** Above a company's own version the route draws one line for people who may change settings: "Changed by your company. Show the original", which opens `?standard=1`. It is drawn outside the page, so no configuration removes it. Publishing such a page is a publish of the configuration like any other: draft, preview, audit row, rollback. A standard page tells the runtime that it is ours (`RuntimeShared.ours`); a company's own version does not, which is what 4.1 asks about before an operation runs.
- If a page cannot be read, the route shows the error state with *Try again*; it never shows a blank page.

### 4.8 The blocks

All are of version 1, offered in the builder under their own name, under the key `blocks.general` in a tenant's configuration, for members.

| Block | Settings | Slots and events |
| --- | --- | --- |
| `layout` | `kind` (`columns`, `section`), `columns` (`one`, `two`, `three`, `main_side`), `title`, `description`, `collapsible`, `gap` (`small`, `normal`) | slots `a`, `b`, `c` by `columns` |
| `list` (more settings) | `source { view, params }` instead of `typeId` (exactly one; the schema refuses both and neither); `headerActions[]`, `rowActions[]`, `bulkActions[]` of `BlockAction`; `rowAction` (what a click on the row does, by event name); `search` (filter columns searched by the box); `indentBy` (a number column, for a tree); `empty { text, action }`; `appearance` (`table`, `cards`) | `rowClick`, `create`, and the names of the actions |
| `summary` | `record { typeId, recordId }` or `source { view, params }`; `items[] { column or field, as: 'row', 'total', 'figure', 'badge', 'progress', when? }`; `layout` (`list`, `tiles`); `title`; `actions[]` | the names of the actions |
| `lines` | `record { typeId, parentField, parentId }` or `source { view, params, save, arg }`; `columns[] { name, width?, edit?, total? }`; `add { label, from? { view or typeId, fill } }`; `order` (the field or column that keeps the order); `check` (a view of kind `rows` that is given the lines while typing and answers them calculated); `totals` (a view of kind `one` that is given the same lines, drawn under them); `readOnly: Expr` on the parent; `min`, `max` (200); `actions[]` | `saved`, and the names of the actions |
| `settings` | `module`; `params` (operands, for a bound module that has them); `keys[]` (some of them, in this order); `title`; `sources` (show where a value comes from) | `saved` |
| `figure`, `chart` (more settings) | `source { view, params }` with `column`; for `chart` also `x` and `series`; the view answers at most 100 rows, already grouped | as today |
| `form` (one more setting) | `operation` instead of `typeId`: the form of an operation's args on a page or in a drawer | `saved` with the answer's row |

- **The table.** `packages/blocks/src/table/` is taken out of `list/Component.tsx`: head with sorting, cells by `FieldValue`, row and bulk actions, selection, "load more", states, cards on a phone. `list`, `datasource.table` and `lines` (reading) use it. It stands on the installed `@tanstack/react-table`. `@erp/blocks` exports it for coded blocks too.
- **`lines`** saves a set as one change: with records one `commitChange` per line as `useAction` does today, each with its version and shown as saved or refused per line; with a module the operation `save` gets the whole list and the parent's version, so a document's lines are one transaction. `check` and `totals` are asked 300 ms after the last key and show what the module calculated; the browser calculates no money.
- **Bulk.** With `batchArg` one call takes all ids (at most 200). Without it the operation runs once per row, one after the other, with *Stop*; at the end "18 done, 2 refused" with the reason per row.
- **A record panel from blocks.** `packages/blocks/src/panels.ts` (TIP14) gets `blockPanel(type, settings)`: a loader for `registerRecordPanel` that draws a general block, with `{ "var": "recordId" }` bound to the record of the page. A panel that lists or sums is one line and no component.
- **Assistant.** `SCREEN_REFS` marks `source`, `operation` and the three action lists as `refused`; `SCREEN_BLOCKS` is not widened. `pnpm ai:catalogue` runs after each change, so builder help knows the blocks.

### 4.9 Screens and their states

The look is `autobuild/designs/vanyre/` (`BlockList`, `BlockForm`, `BlockDetail`, `NavSettingsV2`, boards 13, 21 v2, 24, 25, 26, 28); no new token.

| Block | Loading | Empty | Error | No permission | Phone (from 360 points) | Keyboard and screen reader | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- |
| table and `list` | skeleton of the head and five rows | the text of `empty` with its action, else "Nothing here yet"; with a filter "Nothing matches" and *Clear* | text by code, *Try again*, rows already read stay | the block is absent; a hidden column is absent | cards: title, two columns, first action, the rest in a menu | `Tab` to head, rows, actions; sort buttons say `aria-sort`; a ticked row is announced with the count | `e2e/blocks-list-views.spec.ts`; gallery `list-view.json` |
| `layout` | its blocks' own | an empty slot is not drawn | none of its own | a slot whose blocks are absent closes up | one column, in the order `a`, `b`, `c` | a section with a title is a `region`; collapsing is a button with `aria-expanded` | `e2e/blocks-layout.spec.ts`; gallery `layout.json` |
| `summary` | skeleton per item | an item without a value shows a dash; `row: null` shows "Not found or not for you" | *Try again* in place | item absent | tiles two by two; actions at the bottom edge | a `dl`; a total that changes is announced once, after the last key | `e2e/blocks-summary.spec.ts`; gallery `summary.json` |
| `lines` | skeleton of three lines | "No lines yet" with *Add* | per line, at its field; the typed value stays | read only; no *Add* | one line is a card, edited in a sheet | grid pattern of WAI-ARIA: arrows move, `Enter` edits, `Escape` takes back, `Tab` next cell, `Ctrl`+`Enter` new line, `Alt`+`Up`/`Down` moves a line; also as buttons | `e2e/blocks-lines.spec.ts`; gallery `lines.json` |
| `settings` | skeleton per setting | "This module has no settings you can change" | at the setting; a conflict shows both values | read only with "Ask an admin", or absent without the right to read | one column | each field has its label, help and error tied to it | `e2e/blocks-settings.spec.ts`; gallery `settings.json` |
| form of an operation | button busy | not applicable | at the field, else above the form; typed values stay | the button is not drawn | whole screen | focus goes to the first field, back to the button at the end; `confirm` is an `alertdialog` | `e2e/blocks-operations.spec.ts` |

Texts: new namespace `modules` for what the blocks say themselves; labels of views, columns, operations and args in the module's own namespace. Every page is also scanned in `ar-XB`, light and dark (`pnpm test:a11y`).

### 4.10 The check and the figure

`tools/checks/blocks-first.mjs` with `tools/checks/blocks-first-allow.json`:

```json
{ "ceiling": { "route": 0, "block": 0, "panel": 0, "table": 0 },
  "lines": [ { "kind": "route", "name": "client /settings/members", "reason": "…", "track": "TBLK7" } ] }
```

- *route*: every `createRoute` with a `path` in `apps/client/src` and `apps/admin/src`, read with the installed `typescript` parser, whose component is not `PageView` or `StandardPage`; an address that only redirects is not counted.
- *block*: a type of `standard.ts` or of `packages/blocks-staff` whose settings schema has no member, or whose first word is a module's name (the first part of a feature key, a name of the settings or the module registry, a folder of `templates/modules/`; singular and plural) and which has a further word. `calendar` passes, `inboxLeads` and `invoicing.lines` do not.
  A list `alsoCounted` in the allow file names a type the rule cannot see (`meetings`). From `TBLK10` on, an address of a settings page written in `packages/blocks/src` is a finding too.
- *panel*: a `registerRecordPanel` whose `Component` is not `blockPanel(…)`.
- *table*: a table of `TENANT_TABLES` named `…_settings`, `…_prefs`, `…_defaults`, `…_policy` or `…_options`; `module_settings` is excepted.
- Each finding needs one line. A line has a reason of at least 20 characters and either `track` (who converts it) or `"stays": true`. A line whose screen is gone must be removed, and `ceiling` must equal, per kind, the number of lines **that name a track** (the screens to convert), so every conversion lowers it in the same change. Lines with `stays` are outside the ceiling: rung 4 of the ladder allows such a page, so a new one must be possible. Each carries its reason, the review of the step that adds it judges the reason (builder rule 17), and `--count` prints how many there are, so their number shows in the progress report. A line may carry `"expected": "<track>"` for a screen another track had already planned (section 11); it is removed when that track is in `autobuild/archive/` and the screen does not exist.
- When `origin/main` is known, a ceiling above that of `origin/main` fails. One exception, while `TBLK12` is not in `autobuild/archive/`: a new line that names `TBLK12` as its track and carries `"added": "<track id>"`, for a screen that rule R-B of section 11 lets a track build as planned and that had no `expected` line. Once `TBLK12` is archived no screen to convert can be added: a new screen is made of blocks, or it is a `stays` line. In a checkout without it the check says "not compared with main" and passes; the merge gate has a full checkout.
- `node tools/checks/blocks-first.mjs --count` prints the figures; `autobuild/coord.mjs` prints one line in `progress`: for example "Hand-coded screens: 41 to convert, 9 stay" (the real figures are the first run of the check).

### 4.11 Jobs, events, outbox

None. An operation is the module's procedure and writes its own audit row and outbox entry as today.

## 5. Isolation, sign-in and permissions

The part adds many reading procedures and no new way to write. What holds:

1. A view has the feature, the grant and the narrowing of the procedure it stands for. Where today's procedure answers less to some people, the view calls the same function.
2. The tenant comes from the request context, never from `params`. A staff view names the customer in `params` and needs the staff permission of the procedure of today.
3. Record data goes through the record store as the caller. A view that joins a module's table to records drops a row whose record the store did not give back.
4. Nothing the configuration holds is a procedure, a path, SQL or code.
5. What is hidden in the browser (`can`, an absent button) is comfort; the procedure refuses on its own.

**Attack cases** for the isolation suite (K1, `packages/server/test/isolation/part-60-*.test.ts`) and the matrix (K2, `packages/permissions/test/matrix/part-60-*.test.ts`):

| Case | Must happen |
| --- | --- |
| each view, with an id, a param and a cursor of another tenant | no row; `row: null`; `invalid_cursor` or an empty page, never another tenant's row |
| each view without its feature, without its grant, by a portal user, by a support session that may only read | the same answer as its twin procedure |
| filter and sort by a hidden column, by an unknown one, by one not marked | `unknown_column` for all three, word for word the same |
| a filter built to compare a hidden value (`eq`, `lt`, `in`, nested) | refused before any query runs |
| `recordView`: a record hidden by a role rule, by a branch, removed a moment ago; a hidden field | row absent; column in `hidden`, not in `values` |
| `params` with SQL, with 200 kB, with an unknown member | `VALIDATION`; nothing reaches the database |
| a page that names a staff view or operation in the client; a tenant page that names an unknown one | "not available", no request |
| `runOperation` bound to another record's id through `value`; with a hidden button pressed by script | the procedure's own refusal |
| `result: 'redirect'` with `javascript:` or another host than the module gave | not followed |
| a company's page whose button is labelled "Open" and runs `members.remove`, raises a role to admin or makes an API key, with the args fixed by `value` | before anything runs the question names the operation and the row in the module's own words; the page cannot change or skip it |
| a company's own version of a settings page that leaves a setting out or labels it falsely | the line "Changed by your company. Show the original" is drawn by the route, outside the page, and no configuration removes it |
| *Make it ours* on a page the author may not open; a `std_` page of a layer that leaves the refusing block out | the route's rule still decides who opens it; no data beyond the views' own answers |
| a bound setting written without the procedure's grant, with an old version | the procedure's refusal; `CONFLICT` shown with both values |

**What the independent reviewer examines** (`fable`, `high`, `TBLK2` only, `COORDINATION.md` section 13; when Fable is over its limit the step is written into `FABLE_OWED` as that section says): each view beside its twin procedure, the order of checks in `viewProcedure`, the makers against every row above, the staff makers, and that no code path turns a string of the configuration into a procedure other than through the catalogue. The operations add no right, so `TBLK3` is reviewed by `opus` at `high` with the rows above that name it. Every later track that registers a view adds the rows for it and has that step reviewed by `opus` at `high`.

## 6. Frozen contracts

| File | Clause | New wording | Why | Track |
| --- | --- | --- | --- | --- |
| `docs/contracts/configuration.md` | 2.7, first sentence | "`Action` binds an event to one of eight actions (`ACTION_KINDS`, R40; `openModal` since format 2, `runWorkflow` since part 8, `runOperation` since part 60), each with exactly these members" | the eighth action | TBLK3 |
| the same | 2.7, table | row: "`runOperation` \| `operation`: `<module>.<name>` of the module registry, `args?`: names to operands, `ask?`: arg names, `then?`: one `openPage`, `openDrawer`, `openModal` or `setVariable` action" | its members | TBLK3 |
| the same | 4.3, after the row of `runWorkflow` | "the page or variable named in the `then` of a `runOperation` action \| as for that action. The operation itself is no reference: its name is checked for form only, and an unknown one does nothing" | an operation belongs to code, not to the stack | TBLK3 |
| `packages/config/test/contract/{format,resolve}.test.ts` | the cases on the number and shape of actions | eight; good and bad cases of `runOperation` | follows the clauses | TBLK3 |
| `packages/blocks/test/contract/{define,hooks,boundary}.test.*` | the optional members of a definition, the runtime and the props | cases for `eventsOf`, `can`, `modules` and `DataNeed` with `source: 'module'`: absent means as today | additive members | TBLK1 (`modules`), TBLK2 (`DataNeed`), TBLK3 (`eventsOf`, `can`) |

Clause 2.6 stays: settings are opaque to the format. Each change follows `docs/HOWTO.md`, "How to change a frozen contract": the record line in `docs/DECISIONS.md`, `pnpm contract:record`, the reviewed list. `records.md`, `permissions.md` and `tenancy.md` are not touched.

## 7. What people notice

Until `TBLK7` nothing, except that a company whose key `blocks.general` is on finds more in the builder. Then the settings pages look alike: the same search, sorting, "load more", questions and messages everywhere, usable on a phone. Addresses, rights and the order of the settings menu stay. An admin with the builder can change a settings page for his company and go back to ours at any time. Staff notice the same in their app. `docs/BUILD_REPORT.md` says per track which pages changed.

## 8. Stand-ins and owner work

None. No outside service, no account, no key, no line for `docs/HUMAN_TODO.md`, and no question for the owner: order 935 answered them.

## 9. Tests, figures and acceptance

| KPI | Target | Command | Track |
| --- | --- | --- | --- |
| KB1 hand-coded screens | never above `main`; at the end only lines with `stays` | `node tools/checks/blocks-first.mjs --count` | all |
| KB2 a page of 25 rows of a view | p95 at most 150 ms with 1,000,000 rows in one tenant, first and 1,000th page; no `count` in any statement | `node tools/perf/module-views.mjs --gate` | TBLK2 |
| KB3 isolation, permissions | 0 leaks, 100 % of the matrix; every view has its rows | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | TBLK2, 7 to 11 |
| KB4 cost to a page without the new pieces | 0 more requests, shell at most 2 kB larger, catalogue in its own chunk | `pnpm kpi:k6 --gate`, `pnpm test packages/runtime/test/modules/cost.test.tsx` | TBLK1 to 6 |
| KB5 pressing twice, a lost answer | 1 effect in 500 random runs per operation with `commandId` or a version | `pnpm test packages/runtime/test/modules/run.test.ts` | TBLK3 |
| KB6 typing in `lines` with 200 lines and 12 columns | at most 50 ms per key at p95 in the component test | `pnpm test packages/blocks/test/lines/speed.test.tsx` | TBLK6 |
| KB7 the page does the same | the browser suite of each converted page passes before and after; its assertions are not weakened (diff read by the reviewer) | the suite named in the step | TBLK7 to 12 |
| KB8 reuse | `list`, `summary`, `settings`, `layout` each on at least 5 pages, `lines` on 1 at the end of `TBLK12` or named with the track that brings it | `node tools/checks/blocks-first.mjs --count --blocks` | TBLK12 |
| K3, K4, K7 | not worse | `pnpm kpi:k3 --gate`, `pnpm kpi:k4 --gate`, `pnpm kpi:k7` | each acceptance |

`COORDINATION.md` section 15:

- **5,000 tenants.** No per-tenant job, row, cache or roll-out; a standard page is a static file. A view costs one indexed query. KB2 also runs against the 5,000-tenant data set of `pnpm perf:fleet-seed` with 25 readers at once: p95 at most 250 ms.
- **Killed half-way, run twice.** The part has no job and no online step. An operation is one procedure with one transaction (KB5). A `bulkActions` run that is cut off has finished whole rows only and says which on the next look. A bound setting is written with its version, so the second write is a `CONFLICT`.
- **Cost to pages of today.** None: KB4.
- **Switching off without a deployment.** `blocks.general`: off for one customer by the override in the staff app, off for all by the plans; pages that use it then draw nothing for those blocks, and their stored form stays. A module's views and operations: with the module's own key, as its procedures. One standard page that turns out wrong: publish a corrected page under `x_std_<name>` for one customer, or under `std_<name>` in a template version for all, both at once live; a fault in the shared code needs the usual roll-back of a deployment (`docs/RUNBOOK.md`).
- **Switching on.** `blocks.general` goes into the plans in the staff app (all) or into one customer's overrides; a pack or a template names it in its `features`. Standard pages need neither. A module whose values are in the settings registry also needs the key `settings.module` on (TSET); `TBLK4` writes into the runbook that the plans must hold it before the first such module is switched on.

Room in the browser suite: the suite is near its cap and no cap is raised. Each converted page keeps its suite of today; of the six new block suites the four of `TBLK5` and `TBLK6` take at most 90 seconds together and those of `TBLK3` and `TBLK4` at most 25 each. A converted page's cases move to the block's component tests where they prove the block and not the page, which gives that time back.

Acceptance of each track: `pnpm verify`; `pnpm accept:run --only verify,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; the browser suites named in its spec; `pnpm test:a11y`.

## 10. What other parts rely on

| Interface | Brought by |
| --- | --- |
| `@erp/module-registry` (`defineView`, `defineOperation`, the catalogue), the key `blocks.general`, `@erp/ui/problem`, `@erp/ui/page-parts` | TBLK1 |
| `viewProcedure`, `sqlView`, `listView`, `recordView`, `oneView`; `docs/HOWTO.md` "Show a module's data in a block" | TBLK2 |
| action `runOperation`, `OperationForm`, `BlockAction`, `ActionBar`; "Let a button run a module's operation" | TBLK3 |
| `defineBoundModule`, block `settings`, `StandardPage`; "Settings that already have a table", "Add a standard page" | TBLK4 |
| `list` with `source` and actions, `layout`, the shared table, `f.pick`, `blockPanel`; "A list page without code" | TBLK5 |
| `lines`, `summary`, `figure` and `chart` with `source`; "A document page: head, lines, totals" | TBLK6 |
| staff makers and the staff catalogue; the staff block `screen` | TBLK2, TBLK11 |

**Sizes and order.** 161 steps.

| Track | Steps | Priority | Needs | Ready after (steps on the longest chain) |
| --- | --- | --- | --- | --- |
| TBLK1 check, figure, shared small parts, registry package | 10 | 1 | none | 10 |
| TBLK2 module views | 16 | 1 | TBLK1 | 26 |
| TBLK3 `runOperation` | 13 | 1 | TBLK1, TUI08 | 23 |
| TBLK4 block `settings`, standard pages | 14 | 1 | TBLK1, TUI08 | 24 |
| TBLK5 `list` on views, actions, `layout` | 16 | 1 | TBLK2, TBLK3, TIP14 | 42 |
| TBLK6 `lines`, `summary`, `figure` and `chart` on views | 14 | 1 | TBLK2, TBLK3 | 40 |
| TBLK7 settings pages: people and organisation | 13 | 2 | TBLK4, TBLK5, TBLK6, TUI01 | 55 |
| TBLK8 settings pages: e-mail, domains, connections, imports | 14 | 2 | the same | 56 |
| TBLK9 settings pages: values, money, meeting hours | 12 | 2 | the same | 54 |
| TBLK10 inbox and meetings blocks | 9 | 2 | TBLK4, TBLK5 | 51 |
| TBLK11 staff app | 16 | 2 | TBLK4, TBLK5, TBLK6 | 58 |
| TBLK12 what was built meanwhile; closing | 14 | 2 | TBLK7 to TBLK11, TUI02, TUI03, TUI07, TUI18, TUI23, TUI24 | last |

Two sizes differ from the first plan. The package of names and its check moved into `TBLK1`, because `TBLK2` and `TBLK3` would each have made it; both now wait ten steps and then run side by side with `TBLK4`. The first `TBLK5` and `TBLK6` were one track of 20 steps and are two of 16 and 14 that share no file but the builder's lists.

**Assumptions.** `TUI08` brings `@erp/ui/setting-field` and `/settings/modules`; read on its branch at 428cd4eac, not in `main` yet. `TIP14` brings `registerRecordPanel`; read at 7ed194362. `TUI01` owns the shell and the settings menu; pages are converted after it so that two tracks do not edit the same views. `@erp/print` and `@erp/site` have part systems of their own and are not touched.

## 11. Corrections to other parts

How to read it. "Steps left" is the number of steps on the longest chain of needs not yet built, on 25 December 2026. `TBLK5` is ready after 42 such steps, `TBLK6` after 40 and `TBLK4` after 24. **A need is added where the track has at least 42 steps before it, so it costs no waiting**; where another need already brings it, nothing is added ("through"). Where a track is nearer than that, one of these rules applies, and nobody has to decide again:

- **R-A, registers only.** The track has no screen. Its hook step registers views and operations instead of a `BlockRuntime` member. It needs `TBLK2` and `TBLK3` in `main` at that step; if they are not when all its other steps are done, the step moves to the track that places the screens, and the track closes without it.
- **R-B, as planned, converted later.** For a step that starts before `TBLK5` and `TBLK6` are in `main`; one that starts later builds what the third column says at once. Built as its spec says; the report carries `NOT FROM BLOCKS`; its address gets a line in `blocks-first-allow.json` naming the track in the last column.
- **R-C, settings now.** Values the settings registry can hold are declared there today (TSET is in `main`) and are shown by TUI08's page `/settings/modules/<module>`; no page of its own, no table, no form. This needs nothing of part 60.

A step that a correction makes smaller keeps its place; the chain may join it with its neighbour.

**The margin is small, so no place waits.** The 42 steps count TUI08 as met, because it is in the lane; counted with the steps TUI08 still has, `TBLK5` is ready after 52. Ten tracks behind TIP2 (TIP3, TIP7, TIP12, TSAL1, TSAL3, TSAL7, TWRK1, TPREP2, TRNT2, TFIN1) have 43 steps before them, and TFIG6 has 35. Where a chain has a free place for a track of this table before its needs of part 60 are in `main` or in the lane, it claims the track with `--early` (`autobuild/COORDINATION.md`, section 2) and builds first every step that needs none of them. The server steps then come first and the screens last, which is the order this part wants anyway.

**A track that is running on 25 December 2026** (the board shows it as claimed: T15I, T15D, T12H, T20D, T06D, TINB4, TS9C, TUI02, TUI04, TUI05, TUI09, TUI10, TUI16, TUI18, TUI19 and the others) has a reviewed plan. It follows its row only where that costs the plan no more than a note. A step on which a requirement or a KPI of its spec hangs is built as planned, with its `NOT FROM BLOCKS` line, and the track named in the last column replaces what it built. Order 935, point 1: nothing running is stopped.

| Track | Planned today | Builds instead | Needs, and who converts |
| --- | --- | --- | --- |
| **Parts 15 to 18, server tracks** | | | |
| T15I | hook member `invoicing` (S13); settings in `settings.ts` (S11) | S13: views `invoicing.lines`, `.linesCheck`, `.totals` (kind `one`), `.payments`, `.creditable`; operations `invoicing.saveLines`, `.post`, `.credit`, `.recordPayment`, `.voidPayment`. S11: module `invoicing` in the settings registry for what holds for the company. What differs per legal entity the registry cannot hold: that part keeps its own table, with a line in the allow file, and is the bound module `invoicing_entity` with the entity as its param. T16I and T18L do the same | R-A, to TUI12; R-C |
| T15S | hook members for files, deliveries, sending (S09) | views `invoicing.files`, `.deliveries`; operations `.send`, `.sendAgain`, `.renderAgain` | R-A, to TUI12 |
| T15W, T15Q | workflow step; quote to invoice | T15Q: operation `invoicing.fromQuote` with `result: 'row'`; T15W nothing | R-A, to TUI12 |
| T15D, T15U, T15N, T15R | procedures for periods and tax | views `periods.all`, `tax.registrations`, `tax.states`, `tax.salesTaxDue`; operations `periods.lock`, `.reopen`, `tax.checkNumber` | R-A, to TUI11 |
| T16C | hook member `inventory` (S14) | views `inventory.lines`, `.totals`, `.stock`, `.warehouses`; operations `.saveLines`, `.check`, `.post`, `.reverse`, `.fillCount` | R-A, to TUI13 |
| T16I | settings procedures (S02) | bound module `inventory_invoicing` (values per legal entity) | R-A, to TUI13 |
| T16W, T17W, T18W | workflow steps | nothing changes: a step of a workflow is no screen | none |
| T17O, T17E, T17I, T17S, T17N | hook member `purchasing` (T17OS12, T17IS15, T17SS06, T17ES04) | views `purchasing.lines`, `.totals`, `.receiptLines`, `.payments`, `.suggestions`, `.toPay`, `.suppliers1099`; operations `.place`, `.close`, `.saveLines`, `.post`, `.credit`, `.release`, `.pay`, `.voidPayment`, `.order` (from suggestions, with `batchArg`), `.send` | R-A, to TUI14 |
| T18L, T18A, T18R, T18V, T18S | hook member `ledger`, functions of each | views `ledger.lines`, `.totals`, `.accountRoles`, `.postingState`, `.unposted`, `.trialBalance`, `.balanceSheet`, `.incomeStatement`, `.account`, `.vatReport`, `.ecSales`, `.sieImports`; operations `.saveLines`, `.check`, `.post`, `.reverse`, `.postAgain`, `.installChart`, `.setRole`, `.sieExport` (`file`), `.sieImport` with a preview | R-A, to TUI15 |
| **Part 59, screens of parts 15 to 18** | | | |
| TUI11 | 10 steps of pages for tax, numbers, periods | standard pages: `list` on the views above with row operations; `settings` for defaults; the number pattern field and the legal-entity field are field controls and stay code; the report is `list` with totals from `tax.salesTaxDue` | add TBLK4, TBLK5, TBLK6 |
| TUI12 | blocks `invoicing.lines`, `.summary`, `.payments`, `.delivery`, a settings page | the page *Invoice* in the module's pages: `layout main_side` with `detail`, `lines` on `invoicing.lines` (`save` `invoicing.saveLines`, `check` `invoicing.linesCheck`, `totals` `invoicing.totals`), `summary` with *Post* and *Credit*, `list` on payments and on deliveries, `module_panels`; settings by `settings`. No block of its own | add TBLK4, TBLK5, TBLK6 |
| TUI13 | blocks `inventory.lines`, `.summary`, settings page | the same with `inventory.*`; warehouses are a `list` with operations | add TBLK4, TBLK5, TBLK6 |
| TUI14 | blocks `purchasing.lines`, `.summary`, `.payments`, `.suggestions`, settings page | the same with `purchasing.*`; suggestions are a `list` with `bulkActions` | add TBLK4, TBLK5, TBLK6 |
| TUI15 | ten blocks `ledger.*`, pages for reports, ledger and SIE settings | entries as TUI12; statements are `list` on views with `indentBy` and a period bar of page variables; posting state is a `blockPanel('summary')`; SIE is two operations | through TUI12 |
| **Part 59, other screens** | | | |
| TUI01 | shell, sign-in, settings menu | as planned; its pages are on the list of what stays. The menu entry of a module's settings goes to `/settings/modules/<module>` | none |
| TUI02 | allowed networks, audit log, "check access", editors | editors stay code. Network and audit log as planned; the log's data comes from the view `audit.entries` if TBLK2 is in `main` | R-B, TBLK12 |
| TUI03 | company sign-on, privacy, retention pages | sign-on as planned (stays: it changes how one signs in); privacy requests and retention as planned | R-B, TBLK12 |
| TUI05, TUI09, TUI16, TUI17 | builder, crm pages, chat, inbox | as planned: they work in blocks or are the builder. A new setting goes to the block (rung 2) | none |
| TUI07 | keys, webhooks, scripts pages | client: `list` on `apiKeys.all`, `webhooks.all`, `.deliveries`, `scripts.installed`, `.runs`; operations with `result: 'secret'`; staff: lists as standard pages of `apps/admin`; the version editor and its review stay code. | none (40 steps before it); R-B, TBLK12 |
| TUI08 | settings field, `/settings/modules`, usage, staff presets | as planned. TBLK4 moves its form into the block `settings` | none; TBLK4 needs it |
| TUI18 | channels, templates, AI replies, knowledge | as planned; AI replies: module `inbox_ai` in the registry shown at `/settings/modules/inbox_ai` for plain values, topics and hours included | R-C; rest R-B, TBLK12 |
| TUI19, TUI20 | staff pages: alerts, health, waves, restore, lifecycle, databases | as planned | R-B, TBLK11 for what is in `main` when it starts, else TBLK12 |
| TUI22 and T19S (one work; T19S is folded into TUI22) | `useHostQuery`, 36 blocks `console.<screen>`, five conversion steps | **One** staff block `screen` in `packages/blocks-staff/src/screen/` with the setting `screen` (a name of `CONSOLE_SCREENS { screen, title, reads, writes, component or standard page }`). Kept: the stored layout (`platform/1940`), its validation, `consoleVisibleBlocks` (now by the screen's `reads`), default layout, editor, profiles, the check on routes, redirects. Dropped: `BlockRuntime.host` and the hooks `useHost*`; the types `console.*`; Q19.67 reads "every screen is an entry of `CONSOLE_SCREENS`". The five steps S07 to S11 become two: move the screens under names, then the scripts | none, waits for nothing; TBLK11 changes only what stands behind a name |
| TUI23, TUI24 | portal, offline | portal as planned (records only). Settings of the portal and of offline: `portalUsers.all` and `offline.devices` as lists, values as bound modules, when built after TBLK5; else as planned | R-B, TBLK12 |
| TUI21, TF14 | languages and translation editors | editors stay code; the company's languages: module `languages` in the registry | R-C |
| TUI25 | one walk through all screens | also reads the figure of KB1 | none |
| T06D, T12I, T19B, T19C, T20D, T21C, TINB4 | server work; pages listed under "Screens for later" | nothing to change in the server; each may register its views in its last step under R-A | R-A, to the TUI track that has the page |
| TS9C, TUI10 | blocks `report.*` | as planned: general blocks with settings; `report` is what they do | none |
| **Part 41, advertising** | | | |
| TADU1 | block `advertising`, three pages, `automation-card` | the card is a **general** block `automation` (settings: which automation, which figures), since every automation has one. Results: `list` and `chart` on `advertising.results`; needs: `list` on `advertising.needs` with operations; start, change and stop: operations with `confirm.preview` `advertising.quote`. The texts, cases, order of calls and all money rules of the spec stay | add TBLK5, TBLK6 |
| TADU2 | staff section with its own pages, `parts/` | standard pages of `apps/admin`: overview, tenant, plans, changes, tasks, accounts, invoices, money as `list` and `summary` on staff views, stops as operations with `typed`; the progress of a stop is a `summary` read again every 5 seconds | add TBLK11 |
| TADU3 | `forms.tsx`, `profile.tsx`, block `advertisingLeadOrigin` | lists on `advertising.forms` and `.profileCandidates` with operations; the origin of a lead is a `summary` on `advertising.leadOrigin`; no block of its own | through TADU1 |
| TADU4 | rules, planner, brief, launch | rules read as `list`; one rule changed by an operation with `preview`; the comparison before and after and the launch stay a coded block `compare` (settings: two views, the columns) | through TADU2 |
| TADU5 | leads, results, text tests | lists with row and bulk operations on staff views; "a or b" is an operation with an arg | through TADU2 |
| **Part 48, unit** | | | |
| TIP14 | block `module_panels`, registry of panels | as planned. TBLK5 adds `blockPanel` beside it | none; TBLK5 needs it |
| TIP8, TIP13 | module layers; pack editor | TIP8: the pages of a layer may use the new blocks and views; `blocks.general` stands in `features` of `module.json` where they do. TIP13: the pack editor stays code | none |
| TIP3, TIP7 | panels `money`, `checks` | `blockPanel('summary')` and `blockPanel('list')` on `units.costs`, `units.checks`; entering a cost is an operation | add TBLK5, TBLK6 |
| TIP12, TIP6 | blocks `unit_head`, `unit_intake`, panel `overview`, `unit_papers` | head: `summary` on the record; overview: `summary` on `units.overview`; papers: `list`; the step by step intake with camera stays a block | add TBLK5, TBLK6 to TIP12; TIP6 through |
| **Part 49, buying** | | | |
| TBUY1 | `buying.calculation`, `.case_actions`, `.matches`, panel `buying.purchase` | calculation stays a coded block, named `calculation` (settings: view, operation, columns), used by TFIG7 too; next steps are `summary` with actions on `buying.case`; matches are a `list` with row actions; purchase is a `blockPanel('summary')` | through TIP3 |
| TBUY2 | `buying.value`, `buying.demand` | `summary`, `chart` and `list` on `buying.value`, `.comparables`, `.demand`; "leave one out" is a row operation | through TBUY1 |
| TBUY3, TBUY4, TBUY5 | `buying.settlement`, `.payees`, `.consignment`, panel `buying.bill_split` | settlement and split: `lines` with `summary`; payees: `list`; consignment: `detail` with `summary` | through TBUY1 |
| TBUY6 | staff page `/operations/stops` | as planned (5 steps, no needs) | R-B, TBLK11 |
| **Part 50, preparing** | | | |
| TPREP1 | panel `checklist_list`, `/settings/checklists` | filling in stays code. Plain values by R-C; panel and template editor as planned | R-C; R-B, TBLK12 |
| TPREP2 | `process_board`, `process_card`, `/settings/processes` | board as planned (its moves are not a field's value), named `process_board` with a line that it stays; card: `summary` and `list` of steps with row operations; settings page: `list`, and `lines` for stages and steps | add TBLK5, TBLK6 |
| TPREP3, TPREP5, TPREP7 | `process_planning`, `transport_list`, `/settings/transports`, partners | planning: three `list`s and `summary`; transports: `list` on `transports.orders`, panel by `blockPanel`; places and partners: `list` | through TPREP2 |
| TPREP4, TPREP6 | `/a`, `/settings/links`; offline checklists | public page stays; links page as planned | R-B, TBLK12 |
| **Part 55, renting and storing** | | | |
| TRNT2 | `recurring.billing`, `recurring.overview` | panel: `summary` and `list` on `recurring.periods` with row operations; overview: `tabs` of three `list`s with `bulkActions` | add TBLK5, TBLK6 |
| TRNT1, TRNT3, TRNT5, TRNT6, TRNT7 | `rental.agreement`, `.final_bill`, `.condition`, `storage.*`, `recurring.recharge` | agreement and final bill: `detail`, `lines`, `summary`; recharge, places, sets, fits: `list` (places with `indentBy`); scanning, counting and pictures side by side stay code as blocks `scan`, `count`, `compare_pictures`, named for what they do | through TRNT2; TRNT7 through what it needs |
| **Part 52, sales** | | | |
| TSAL1 | panel "availability", a line of time | stays code, as a general block `timeline_of_use` (settings: view, columns for start, end, kind) | add TBLK5 |
| TSAL2, TSAL16, TSAL9, TSAL10, TSAL17 | offer editor, extras, part payment, invoice card, follow-up | the offer: `lines` on `sales.offerLines` with `totals` `sales.offerTotals`, `summary` with actions; extras: the `add.from` of `lines`; calling off: an operation with `preview`; the rest `list` and `summary` | through TSAL8 |
| TSAL8 | page and settings of sales, panel `sale` | `list`, `board`, `summary`; settings: module `sales` (R-C), each later track adds its keys, no page `/settings/sales` | through TSAL1, TIP3 |
| TSAL3, TSAL11, TSAL12 | template and form editors, signing, planning of trials | stay code; lists around them are `list` | add TBLK5 to TSAL3; TSAL12 through; TSAL11 (34 steps before it) none: what is a list there is R-B, TBLK12 |
| TSAL4, TSAL5, TSAL13, TSAL14 | papers, handover, checks, register as panels | `blockPanel('list')` or `('summary')` with operations; ticking off on the phone uses the checklist of TPREP1 | through |
| TSAL6 | merge side by side | stays code (choose per field) as block `merge_records` | none |
| TSAL7 | campaigns | `list` on `campaigns.all`, results by `summary` and `chart`; the letter's editor is that of the e-mail document block | add TBLK5, TBLK6 |
| TSAL15, TSAL18, TSAL19, TSAL20 | `/settings/contacts`, enquiries, calls, marketplaces; `contact_permissions` | plain values by R-C (modules `contacts`, `enquiries`, `calls`, `marketplaces`); lists of purposes, rules, numbers as planned; TSAL20 has 88 steps before it: `list` with operations | R-C; R-B, TBLK12; TSAL20 add TBLK5 |
| **Part 53, money of a sale** | | | |
| TFIN1 | `financing.plan`, `.calculator` | plan with nested tiers stays code, named `tiers`; calculator uses `calculation` of TBUY1: whichever comes first builds it | add TBLK5, TBLK6 |
| TFIN2, TFIN3, TFIN4, TFIN8 | `financing.application`, `.income`, `cover.*`, `configurator.*`, `incoming.actions` | `summary` with actions, `list`, `lines` for tiers and price lists; choosing options stays code as `choose_options`; products' forms are operations | through TFIN1 |
| TFIN5, TFIN12 | `invoicing.margin`, `unit_stock.compare` | `blockPanel('summary')` with the reasons as a `list`; comparison: two `list`s and `summary` | through TBUY1 |
| TFIN6, TFIN10, TFIN11, TFIN14 | `advances.*`, `payments.link`, `bank.*`, `payments.payouts` | `list` and `summary` on views with row operations; matching a bank line is an operation whose arg is a `pick`; the pay page stays | add TBLK5, TBLK6 to TFIN6; others through |
| TFIN7 | `accounting.link`, `.postings`, `/settings/accounting-links` | standard page with `tabs`: `summary` with actions, `lines` for the account map, `list` of vouchers; hook `accountingLinks` dropped | add TBLK4, TBLK5, TBLK6 |
| TFIN9 | `billing.combine`, `billing.runs` | two `list`s with `bulkActions`; the run's state is a `summary` | add TBLK5, TBLK6 |
| **Part 54, work** | | | |
| TWRK1 | `work_board`, `work_order_head`, `work_lines`, `/settings/work` | board as planned if a move is more than a field's value, named for that; head: `summary` with actions on `work.order`; lines: `lines`; settings: module `work` (R-C), later tracks add keys | add TBLK5, TBLK6 |
| TWRK2, TWRK4, TWRK5, TWRK7, TWRK9, TWRK10, TWRK11 | panels `work_estimates`, `_billed`, `_parts`, `_unit_cost`, `_loans`, `_report`, `_advice`, lists, supplier search | `blockPanel` of `list` or `summary` with operations; supplier search is the `add.from` of `lines`; the drawer "what will be billed" is an operation with `preview` | through TWRK1 |
| TWRK3, TWRK8 | `work_plan`, `/settings/work/people`, `work_day`, entrance | plan, day and entrance stay code; people, days off, leave, time to approve, stations: `list` with operations | through TWRK1 |
| TWRK6 | messages, `/settings/messages` | messages stay a block; settings by R-C (module `messages`) | R-C |
| **Part 56, showroom and market** | | | |
| TSHO1 | `showroom_units`, `/settings/showroom` | `list` on `showroom.units` with row operations; settings: module `showroom` (R-C), later tracks add keys | through TIP3 |
| TSHO2, TSHO3, TSHO5, TSHO8, TSHO9, TSHO10, TSHO11 | campaigns, signs, orders, embeds, figures, services | `list`, `summary`, `chart`; signs: `list` with a bulk operation that answers a file; embeds: `list` with `result: 'secret'` for the line to copy; public pages stay | through TSHO1 or TWRK2 |
| TSHO4, TSHO12 | portal pages | portal: `list`, `detail` on records, else as planned | none |
| TSHO7, TSHO13, TSHO14, TSHO15, TSHO16, TSHO17 | `/settings/market`, market pages, `unit_channels`, `market_auction`, `market_deal` | listings, offers, wanted: `list` with `appearance: 'cards'`; channels: `blockPanel('list')`; deal: `summary` with actions; the switch that joins the market is an operation with `typed`, never a registry value, so that no preset can turn it on; the auction's clock stays code | add TBLK6 to TSHO13 (TBLK5 through TSAL1); others through |
| **Part 57, figures** | | | |
| TFIG1, TFIG2, TFIG3 | block `report.figures`, `/settings/report-schedules` | the block is general and stays; schedules as planned, outcome panel of TFIG2 by `blockPanel('report.figures')` | TFIG1 R-B, TBLK12 |
| TFIG4, TFIG5 | `figures.advice`, `help.first_steps` | advice: `list` with `appearance: 'cards'` and three row operations; first steps: general block `steps` (settings: a view of steps with state) | TFIG4 through; TFIG5 add TBLK5 |
| TFIG6, TFIG7 | `figures.plan`, `.scenario`, `.calculator`, `/settings/figures` | plan: `lines` on `figures.plan` with twelve columns, paste is a setting `paste` of `lines` (rung 2, built there); calculator: `calculation`; scenario stays; settings: module `figures` (R-C) | add TBLK6 to TFIG6 |
| **Part 58, posting** | | | |
| TPO1, TPO2 | `/settings/post-channels`, `postList`, `postEditor`, table `post_settings` | the editor stays; channels and the list of posts as planned; of `post_settings` only what a person sets as plain values goes to the registry (`time_zone`, `link_base`), bindings and stops stay in the table with a line in the allow file | R-C; R-B, TBLK12 |
| TPO4, TPO5, TPO6, TPO7 | `postCalendar`, `postPlans`, `postComments`, `postResults` | calendar: block `calendar` with `source` (rung 2, built there); comments: `list` with operations; results: `list` and `chart`; plans: `list`, its editor stays | add TBLK5, TBLK6 to TPO4, TPO6, TPO7; TPO5 through |
| **Parts 39, 48, 51, designed or cut later** | | | |
| TLFE, TLFL, TLFZ | server work; "Screens for later" | nothing in the server; the last step registers views (letters, call list, staff overview). Their screens are pages of `list` and `summary` | R-A, to the track that is given their screens |
| TIP5 | staff page of signup links, start page | links: standard page of `apps/admin`, a `list` with operations; the start page stays (before sign-in) | add TBLK11 |
| TLST1 to TLST7 (no design yet) | pictures, listings, channels | their designer starts from section 4.2 of the requirements and this section; camera and picture editing stay code, everything that lists, sums or sets is a page of blocks | add TBLK5, TBLK6 when the part is planned |
| **Parts 46, 47** | | | |
| TAS*, TUP* | assistant and personal layouts | nothing changes. An own page may not hold the new blocks before they are added to `SCREEN_BLOCKS`; `PERSONAL_LISTS` covers `list` columns of a view by name as it covers a field by id | none |

Rule documents: `docs/HOWTO.md` "Blocks first" already points here; each track adds the recipe named in section 10. `docs/design/part-15.md` (906 to 923), `part-16.md` (728 to 741) and the rows 121, 128, 134, 137 and 145 of `autobuild/UI_DEFERRED.md` are overruled by the table; the planning conversation notes that there.
