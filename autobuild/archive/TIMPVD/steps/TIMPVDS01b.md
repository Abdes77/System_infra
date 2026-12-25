# TIMPVDS01b · The made-up monday.com

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.

**No full `pnpm verify` in this step:** the run of TIMPVDS02 covers it (board order 159, line in docs/DECISIONS.md). Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: the fake answers `subitems` cut short without the error it belongs to) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. Compare each behaviour of the fake with its row in autobuild/VENDOR_FACTS.md: a fake that is kinder than the vendor is a MUST. Write one document of your own that the vendor's pages would refuse and see it refused. After a change of yours: the step's tests and the three phases.

## Outcome

A fake of monday.com for the kit, written before the connector and the source, with what a complete read must give written out by hand. **No request to `api.monday.com`** (its schema file included), no account, no key: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its public documentation may be read.

## Read

- autobuild/reports/TIMPVDS01a.md; autobuild/VENDOR_FACTS.md; docs/design/part-40-vendors/monday-com.md section 5 (every column type)
- autobuild/steps/TIMPVDS02.md "Interfaces" (the operations) and TIMPVDS03a.md to 03d.md "Interfaces" (what must come out); **the notices: the table in TIMPVDS03a.md**, codes, object, column and count as it says
- packages/server/test/intake/sources/kit.ts lines 78 to 185 (`SourceFake`), 355 to 520 (faults), and the cases `same-columns`, `changes`, `row-deleted`, `too-large`, `empty-body`, `repeated-cursor`, `expired-cursor`,
  `never-ending`, `foreign-next`, `too-many-rows`, `row-without-id`; fakes/sample.ts as example
- autobuild/HARDENING_LIST.md: the lines "Input" of rows 1 to 9, 12 to 16, 24, 27 and 28, what the fake must be able to show

## Owns

- packages/server/test/intake/sources/fakes/monday.ts, packages/server/test/intake/sources/monday-fake.test.ts (both new); `- TIMPVDS01b:` lines in docs/DECISIONS.md
- **for the package `graphql` 17.1.0 (MIT, no dependencies) and nothing else**, added lines only: `"graphql": "catalog:"` in `devDependencies` of packages/server/package.json, after `fflate` (`1 0`); in the catalog of pnpm-workspace.yaml a comment (what for, step, licence, development only) and `graphql: 17.1.0` (`2 0`);
  in tools/checks/pins.mjs a comment and `graphql: '17'` at the end of `allowedMajor`, since the check `pins` refuses a catalog entry that is not in that list (`2 0`); pnpm-lock.yaml by `pnpm install` (`12 0`). The checks `pins`, `licences` and `imports` look at it. No file under `src` may import it

## Do not change

Files of track TIMPV1 (kit, cases, runner, Pipedrive), anything under a `src` folder, the lists other vendor tracks add to, any other package or version.

## Interfaces

**`mondayFake: SourceFake`**, with `MONDAY_TOKEN` and a function that answers one request, both exported for the tests. Made-up data, addresses at example.com.

- `POST /v2` on `api.monday.com` only. 401 without the bare token in `authorization`; 400 `API_VERSION_REQUIRED` without the version header; anything else is 404
- `DOCUMENTS`, exported: the closed set of query texts below, taken as they stand. They were parsed and validated with `graphql` 17.1.0 against the schema below, at planning. The body must be exactly `{ query, variables }`, the query one of them character for character, the
  variables those it declares, of the right kinds; `cursor` may be left out. `posts[].allows` is that same check, so a changed document, a third member and a mutation are refused. `paths` is empty
- It does what the vendor does where a reader goes wrong, judging by the text of the document: multi-level boards are hidden unless `hierarchy_types` names them, their lower levels without `allItems`; inactive users are hidden unless asked for; `text` and `value` are null for `board_relation`,
  `dependency`, `subtasks` and `mirror`; a status with rollup is a `BatteryValue` for leaf and parent, and every column with rollup is absent without `CALCULATED`; `items(ids:)` gives 25 unless `limit` is asked, and refuses 101 ids; `items_page` of a sub-item board is `InvalidArgumentException`
- Subitems, by switches of the world: a nested list cut at a number the test sets, **without a word**, while `subitems_ids` stays whole; `subitems` null for some parents beside `FIELD_LIMIT_EXCEEDED` when more parents than a test sets are asked
- A cursor belongs to one board or one group and dies 60 minutes after its first request (a test can move the fake's clock). `groups(ids:)` of a group that is gone is an empty list. `complexity` and the two `RateLimit` headers are given; a test can set the cost of a row and the budget
- **Errors.** Application errors come inside a 200, with `extensions.code`; concurrency, minute rate, complexity budget and address limits come with HTTP 429, as the error page gives them. The field limit comes inside a 200 (assumed). A test can ask for each of them in the other form too
- **Headers.** `t` stands on `minuteRate` and `concurrency` only when that limit is exceeded, on `complexityMinute` unless a test leaves it out (the page: "when available"); `RateLimit-Policy` has `w=60` on `minuteRate` and `complexityMinute`, and `q`
- **The list is live**, since no page says that a cursor freezes it: a cursor stands for a place (by a switch: for the row it stopped at), so a row moved to the front shifts all others by one. Create, move and edit set `updated_at` to the fake's clock; a switch leaves it alone on a move.
  `items_count` counts top rows only or every level, by a switch, and can be null or a number the test sets. All made-up rows are older than 1 December 2026
- **Boards.** One large classic board of at least 1,601 items: the source asks 100 first and then 500, so that is a first page, **three full pages of 500** and a rest (Q40.291). About ten real boards in all, since the kit runs nearly every case over every object: a multi-level one with three levels,
  a private one, one whose subitems stand on a hidden board, one with three groups. Boards of type `document` and `custom_object` and archived ones fill the list to more than one page of 100; they are no objects. Users: more than one page of 500
- Every column type of section 5 of the note is on a small board, with empty values, a long text, odd letters, `|` in a label, options whose `id` and `index` differ, links to one and to two boards and to a sub-item board, a team and a person of the same id, rows with one time stamp
- **Keep the rows of the largest board lean**, about 200 characters of JSON: the kit's `too-many-rows` repeats the first list of an answer (`boards`) 3,001 times, and a text past 536 million characters cannot be made
- `changes: 'full'` everywhere, `paging: 'cursor'`; `raw`: `id`, `name`, column `name`. `offsetLists: ['users']`: the kit finds paging by number only in the query of an address. `asked(req)` reads `variables.limit` of the documents that give rows. `edit` writes in the form of the document asked, subitems too
- World: `addField`, `deleteRow`, `expireCursors` of the kit; and for later steps a board that goes, is archived, or is added at the front; a column of a board **or of its sub-item board** removed, archived or of another type; a renamed label; a row moved within the list and between groups, a subitem moved to another board; a group added, removed

**The documents.** A field asked twice in one selection with other arguments has an alias (`one`, `subtasks`, `before`, `child`; `links` only for clearness); so has a name that stands in two fragments with another type (`country_value`), or whose type is in doubt (`dependency_ids`: page and package differ). TIMPVDS02 copies this block.

```ts
const LISTED = 'state: active, order_by: created_at, hierarchy_types: [classic, multi_level]'; const PEOPLE = 'status: [ACTIVE, INACTIVE, PENDING]'; const COLUMNS = 'columns { id type archived }';
const SUBTASKS = 'subtasks: columns(types: [subtasks]) { id settings }'; const CHILD = `child: boards(ids: [$child]) { id state ${COLUMNS} }`;
const GUARD = 'id state type hierarchy_type items_count groups { id }'; const FIELDS = 'boards(ids: [$board]) { id name state type hierarchy_type items_count groups { id title } columns { id title type archived settings capabilities { calculated { function } } } }';
const VALUE = `fragment Value on ColumnValue { id type text
  ... on StatusValue { index label } ... on DropdownValue { values { id label } } ... on TagsValue { tags { id name } }
  ... on PeopleValue { persons_and_teams { id kind } } ... on BoardRelationValue { linked_item_ids } ... on DependencyValue { dependency_ids: linked_item_ids }
  ... on DateValue { date time value } ... on TimelineValue { from to } ... on WeekValue { start_date end_date } ... on HourValue { hour minute }
  ... on NumbersValue { symbol } ... on RatingValue { rating } ... on VoteValue { vote_count } ... on TimeTrackingValue { duration } ... on CheckboxValue { checked }
  ... on EmailValue { email } ... on PhoneValue { phone country_short_name } ... on LinkValue { url url_text }
  ... on LocationValue { address } ... on CountryValue { country_value: country { code name } } }`;
const ITEM = 'id name created_at updated_at board { id } group { id title } parent_item { id }';
const ROW = `fragment Row on Item { ${ITEM} column_values(ids: $columns) { ...Value } }`;
const LEVEL = `fragment Level on Item { ${ITEM} column_values(ids: $columns, capabilities: [CALCULATED]) { ...Value is_leaf ... on BatteryValue { battery_value { key count } } } }`;
const PARENT = 'fragment Parent on Item { id created_at updated_at board { id } links: column_values(types: [subtasks]) { id ... on SubtasksValue { subitems_ids } } subitems { ...Row } }';
const items = (row: string, more = '') => `items_page(limit: $limit, cursor: $cursor${more}) { cursor items { ...${row} } }`;
const inGroup = (page: string) => `one: groups(ids: [$group]) { id ${page} }`;
const page = (vars: string, body: string, ...parts: string[]) => [`query ($board: ID!, ${vars}$limit: Int!, $cursor: String, $columns: [String!]) { me { id } complexity { query } ${body} }`, ...parts, VALUE].join('\n');
const boards = (vars: string, more: string) => `query ($limit: Int!, $page: Int!${vars}) { me { id } boards(limit: $limit, page: $page, ${LISTED}) { id name type hierarchy_type items_count columns(types: [subtasks]) { id title settings } }${more} }`;
const users = (vars: string, more: string) => `query ($limit: Int!, $page: Int!${vars}) { me { id } users(limit: $limit, page: $page, ${PEOPLE}) { id name email kind status }${more} }`;
export const DOCUMENTS = {
  objects: boards('', ''), objects_next: boards(', $before: Int!', ` before: boards(limit: $limit, page: $before, ${LISTED}) { id }`),
  fields: `query ($board: ID!) { me { id } ${FIELDS} }`,
  fields_child: `query ($board: ID!, $parent: ID!) { me { id } ${FIELDS} parent: boards(ids: [$parent]) { id state ${SUBTASKS} } }`,
  page: page('', `boards(ids: [$board]) { ${GUARD} ${COLUMNS} ${items('Row')} }`, ROW),
  page_levels: page('', `boards(ids: [$board]) { ${GUARD} ${COLUMNS} ${items('Level', ', hierarchy_scope_config: "allItems"')} }`, LEVEL),
  page_group: page('$group: String!, ', `boards(ids: [$board]) { ${GUARD} ${COLUMNS} ${inGroup(items('Row'))} }`, ROW),
  children: page('$child: ID!, ', `boards(ids: [$board]) { ${GUARD} ${SUBTASKS} ${items('Parent')} } ${CHILD}`, PARENT, ROW),
  children_group: page('$child: ID!, $group: String!, ', `boards(ids: [$board]) { ${GUARD} ${SUBTASKS} ${inGroup(items('Parent'))} } ${CHILD}`, PARENT, ROW),
  items: [`query ($ids: [ID!]!, $child: ID!, $columns: [String!]) { me { id } items(ids: $ids, limit: 100, exclude_nonactive: true) { ...Row } ${CHILD} }`, ROW, VALUE].join('\n'),
  users: users('', ''), users_next: users(', $before: Int!', ` before: users(limit: $limit, page: $before, ${PEOPLE}) { id }`),
  account: 'query { me { id name account { id name slug tier } } }',
} as const;
```

**The test schema**, in monday-fake.test.ts: only what is asked for, from the vendor's pages (reference pages of boards, groups, items-page, items, column-values-v2, users, account and one for each column type; all read on 24 and 25 December 2026).

```ts
const VALUES: Record<string, string> = {
  StatusValue: 'index: Int label: String', BatteryValue: 'battery_value: [BatteryValueItem!]!', DropdownValue: 'values: [DropdownValueOption!]!', TagsValue: 'tags: [Tag!]!',
  PeopleValue: 'persons_and_teams: [PeopleEntity!]', BoardRelationValue: 'linked_item_ids: [ID!]!', DependencyValue: 'linked_item_ids: [ID!]!', SubtasksValue: 'subitems_ids: [ID!]!',
  DateValue: 'date: String time: String', TimelineValue: 'from: Date to: Date', WeekValue: 'start_date: Date end_date: Date', HourValue: 'hour: Int minute: Int',
  NumbersValue: 'number: Float symbol: String', RatingValue: 'rating: Int', VoteValue: 'vote_count: Int!', TimeTrackingValue: 'duration: Int', CheckboxValue: 'checked: Boolean',
  EmailValue: 'email: String label: String', PhoneValue: 'phone: String country_short_name: String', LinkValue: 'url: String url_text: String',
  LocationValue: 'address: String country: String', CountryValue: 'country: Country',
};
const BASE = 'id: ID! type: ColumnType! text: String value: JSON is_leaf: Boolean!'; const PAGED = 'items_page(limit: Int!, cursor: String, hierarchy_scope_config: String): ItemsResponse!';
const SCHEMA = `scalar JSON scalar Date enum State { active all archived deleted } enum BoardsOrderBy { created_at used_at } enum BoardHierarchy { classic multi_level }
enum BoardObjectType { board custom_object document sub_items_board } enum UserStatus { ACTIVE INACTIVE PENDING } enum ColumnCapability { CALCULATED VISIBILITY }
enum ColumnType { subtasks status name text unsupported } enum Kind { person team agent } enum CalculatedFunction { COUNT_KEYS MAX MIN MIN_MAX NONE SUM UNIQUE_VALUES }
type Query { me: User complexity: Complexity items(ids: [ID!], limit: Int, exclude_nonactive: Boolean): [Item] users(limit: Int, page: Int, status: [UserStatus!]): [User]
  boards(ids: [ID!], limit: Int, page: Int, state: State, order_by: BoardsOrderBy, hierarchy_types: [BoardHierarchy!]): [Board] }
type Complexity { query: Int! } type Account { id: ID! name: String! slug: String! tier: String } type User { id: ID! name: String! email: String! kind: String status: UserStatus! account: Account! }
type Board { id: ID! name: String! state: State! type: BoardObjectType hierarchy_type: BoardHierarchy items_count: Int groups(ids: [String]): [Group] columns(ids: [String], types: [ColumnType!]): [Column] ${PAGED} }
type Group { id: ID! title: String! ${PAGED} } type ItemsResponse { cursor: String items: [Item!]! }
type Column { id: ID! title: String! type: ColumnType! archived: Boolean! settings: JSON capabilities: ColumnCapabilities! } type ColumnCapabilities { calculated: CalculatedCapability } type CalculatedCapability { function: CalculatedFunction! }
type Item { id: ID! name: String! created_at: Date updated_at: Date board: Board group: Group parent_item: Item subitems: [Item]
  column_values(ids: [String!], types: [ColumnType!], capabilities: [ColumnCapability!]): [ColumnValue!]! }
interface ColumnValue { ${BASE} } type BatteryValueItem { key: ID! count: Int! } type DropdownValueOption { id: ID! label: String! }
type PeopleEntity { id: ID! kind: Kind } type Country { code: String! name: String! } type Tag { id: ID! name: String! }
${Object.entries(VALUES).map(([name, own]) => `type ${name} implements ColumnValue { ${BASE} ${own} }`).join('\n')}`;
```

## Done when

- describe `documents`: the three refusals of `allows`; **every document gives no error in `validate(buildSchema(SCHEMA), parse(text))`** of `graphql`, all its rules on; refused are, planted: `groups { id } groups(ids: [$group]) { id }`, `country` in two fragments without the alias, a variable not used, one not declared, a missing bracket, `hierarchy_type:` for `hierarchy_types:`, `$limit: Int`
- describes `sign-in`, `boards`, `items`, `groups`, `links` (the four nulls), `subitems` (refused board, null list, cut list), `levels` (leaf and parent of every kind with rollup), `users`, `changes` (each item has its `updated_at`), `limits`, `world`, `edit`
  in monday-fake.test.ts pass
- the report has a table: each behaviour above, its row in VENDOR_FACTS.md, or "assumed" where no page says it
- the test type check and the three phases pass
- docs/DECISIONS.md has two lines `- TIMPVDS01b: `: why `graphql` (nobody may ask the vendor, and a fake that compares texts would accept a query the vendor refuses; a parser of our own would be code the package already has); and that the plan was changed after TIMPVDS01a: long boards and rows that move are TIMPVDS03c now, subitems, levels and the kit's cases TIMPVDS03d, and the run of TIMPVDS04 covers 03a to 03d

## Out of scope

The connector, the source. No failing test is committed: the kit's cases wait for the source.
