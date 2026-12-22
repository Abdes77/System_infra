# monday.com (with monday CRM): notes for the importer

Written 21 December 2026 for part 40. Every fact carries a mark:

- **[read at source: api / toolkit / mcp / sdk]**: read in an official npm package (section 7).
  `api` = `@mondaydotcomorg/api`, `toolkit` = `@mondaydotcomorg/agent-toolkit`,
  `mcp` = `@mondaydotcomorg/monday-api-mcp`, `sdk` = `monday-sdk-js`.
- **[search extract]**: only a search result about a monday.com page was seen (the search tool's own
  summary with short quotes). The page was not opened. **[search extract, not the vendor]**: somebody
  else's page.
- **[from memory, not checked]**: everything else. **[own reasoning]**: a conclusion drawn here.

A mark at the end of a paragraph, bullet or table caption covers all of it unless a cell says otherwise.

## What matters most

1. **The address is the same for every customer.** The API is `https://api.monday.com/v2`
   [read at source: api, sdk, toolkit, mcp]; sign-in is on `auth.monday.com` [read at source: sdk].
   No regional API host was found [search extract]. The plan's sentence that monday's address differs
   per customer (part 40, sections 3 and 6, M9) looks wrong: for the API, no M9 rule is needed
   [own reasoning]. Only the host of file downloads is still open (3.8).
2. **A daily call limit is shared with the customer.** Free 200, Basic and Standard 1,000, Pro 10,000,
   Enterprise 25,000 calls a day; calls of private and public apps count, marketplace apps are exempt
   [search extract]. Read in big pages and save progress over midnight UTC [own reasoning].
3. **Links are null in the plain text.** Connect-boards, dependency, subitems and mirror columns return
   null in `text` and `value`. Ask for `linked_item_ids`, `linked_items`, `subitems_ids`,
   `mirrored_items` and `display_value` by type [search extract; the fields exist: read at source: api].
4. **New apps must use OAuth 2.1**: PKCE, tokens that expire after about 24 hours, a refresh token that
   works once. API version 2027-04 refuses the old non-expiring tokens [search extract].
5. **The hand exports lose the most.** The account zip leaves out archived boards, workdocs and the
   emails and activities timeline. The Excel file has title and group rows and holds names, not ids
   [search extract; layout: not the vendor]. The API is the better door [own reasoning].
6. **Vendor terms are a legal question.** Copies of the general terms forbid use "for competitive
   purposes" and limit the API to the customer's internal use [search extract]. See section 6.

## 1. Who uses it and what a small company keeps in it

A work platform made of tables. Small companies use it for projects, sales, orders, requests and
marketing plans [from memory, not checked].

| Vendor's word | What it is | Mark |
| --- | --- | --- |
| Account | The customer. Has `slug`, `plan` (`tier`, `max_users`), `country_code`, `first_day_of_the_week`, `products` | read at source: api |
| Product (kind) | `core`, `marketing`, `crm`, `software`, `project_management`, `service`, `forms`, `whiteboard` | read at source: api |
| Workspace, folder | Containers. `workspace` is null for a board in the main workspace. Kind `open` or `closed` | read at source: api |
| Board | One table. Kind `public`, `private`, `share`. Type `board`, `sub_items_board`, `document`, `custom_object` | read at source: api |
| Group | A coloured section of rows in one board: `id`, `title`, `color`, `position`, `archived` | read at source: api |
| Item | A row. Has a `name` outside the columns; every item is in one group | read at source: api |
| Subitem | A row under an item (section 3.6) | read at source: api |
| Column | A field, with a type and settings | read at source: api |
| Update, reply | Comments on an item, with files and likes | read at source: api |
| Doc (workdoc) | A document made of blocks, alone or in a column | read at source: api |
| Timeline item | An entry of "Emails & Activities": email, call, meeting, note, own kinds | read at source: api, toolkit |
| Tag, team, user | Tags belong to the account or a board | read at source: api |

Groups often carry meaning (a stage, a month, "Won"). Bring the group's title over as a choice field and
ask the person which groups matter [own reasoning].

**monday CRM.** The ready boards are ordinary boards, so all of section 3 applies [own reasoning].
Customers can rename them and their columns; never match by title alone [own reasoning].

| Ready board | Known columns and links | Mark |
| --- | --- | --- |
| Leads | Owner, Status, Indications, Company Name, Lead score, Email, Title, Specific role, Region; a "Move to contacts" button | search extract |
| Contacts | A connect-boards column to Accounts; the rest of the columns: not found | search extract |
| Accounts | Columns: not found; check a fresh trial account | |
| Deals | Stage, Owner, Deal Value, Contacts, Expected Close Date, Close Probability, Forecast Value; groups Active Deals and Closed Won. One help page calls the board "Opportunities" | search extract |
| Activities | Created with the first logged activity. Holds phone calls, call summaries and meetings; emails and plain notes are NOT on it | search extract |

A company may have several deals boards (one per pipeline). Two boards of the same kind become one
record type plus a pipeline choice, as M10 says [own reasoning].

## 2. Export by hand

### 2.1 One board to Excel

| Point | What is known | Mark |
| --- | --- | --- |
| Click path | Board, three-dot menu, "More actions", "Export board to Excel" | search extract |
| Choice | Table only, or with updates and/or subitems | search extract |
| File | One Excel workbook. With updates: the table on one tab, updates and replies on another | search extract |
| Size | Up to 100,000 items at a time (another site says 10,000: search extract, not the vendor) | search extract |
| Filter | An active filter is respected, so the file may be incomplete. Sort, group-by and conditional colours are not carried | search extract |
| Which views | Only table views | search extract |
| Left out | Updates on subitems | search extract |
| Extra row | A "Powered by monday.com" line that cannot be switched off; where it stands: not found | search extract |
| Who may | Enterprise admins can forbid it to non-admins | search extract |

**Layout.** The board's name is at the top. Then each group is a block with its own title row and its own
header row. Values are display text (a status is its label, a person a name)
[search extract, not the vendor]. Subitems follow their parent, with their own header row
[from memory, not checked]. Exact positions, the subitem marker, empty rows and summary rows: **not
found**. Make a sample with two groups, an empty group and subitems before writing the parser.

Rules for the parser until then [own reasoning]:

- Do not take the first row as the header. Find a header row by its repetition or its many filled cells.
- A row with only the first cell filled is a candidate for a board or group title.
- Keep the group title as a column of every row below it.
- A second, different header row inside a group means subitems. Keep the parent row's name or id.
- Tell the person to clear board filters and to choose "with subitems and updates".
- Ask them to add an "Item ID" column first, otherwise rows can only be matched by name.

### 2.2 How each column type appears in the Excel file

No vendor description was found. The whole table is **[from memory, not checked]**; check with a sample.

| Column type | Expected in Excel |
| --- | --- |
| Name, text, long text | Text |
| Numbers | A number; the unit may be only cell format |
| Status, dropdown, tags | Labels; several joined by a comma (a label may itself hold a comma) |
| People | Names, not e-mails; several joined by a comma |
| Date | An Excel date or a date text; with a time where one is set |
| Timeline | Two columns, start and end |
| Week, hour, world clock, country, rating, vote | Text or number |
| Checkbox | A mark such as "v", or empty |
| Email, phone, link | The text shown, perhaps the address beside it |
| Location | The address text |
| File | Links that need a monday sign-in |
| Connect boards, mirror, dependency | Names joined by commas, no ids |
| Formula | The result. A user reports that Excel does not see a formula's date as a date (search extract) |
| Creation log, last updated | Name and time as text |
| Item ID | The id |
| Button, progress | Empty or a number |

Language and number format: headers are the customer's own titles. Whether the fixed words, dates or
numbers follow the account's language: **not found**; export once from an account not in English.

### 2.3 The whole account

[search extract, all of this list]

- Only an admin can do it, in the Administration area. The result is a zip with Excel sheets of
  the boards plus the uploaded files, private and shareable boards included. Files can be excluded.
- It can take up to 24 hours. The link comes by e-mail and works for 24 hours. Once per 24 hours. All
  admins are notified.
- **Not included:** archived boards, workdocs, the Emails & Activities timeline.

File and folder names inside the zip: **not found**; check with a sample.

### 2.4 Other exports

- Workdocs one at a time: Word (.docx), PDF or Markdown (.md) [search extract].
- The user list: "Download CSV" in user management [search extract].
- **Board export through the API** (`create_board_export`, poll `export_job_status`): CSV, from version
  2026-10, **Enterprise plan only** (others get `FORBIDDEN_EXCEPTION`), scope `boards:read`. Options:
  `include_subitems`, `columns_order`, `header_row` (titles or ids, ids by default), `time_zone`, optional
  `item_id` and `parent_item_id`. The answer is either a file with an expiring address or a job to poll
  [search extract]. Not useful for small companies [own reasoning].

## 3. API for reading

GraphQL, `POST` with JSON. One address for all reads.

### 3.1 Host, version, headers

| Point | Fact | Mark |
| --- | --- | --- |
| Address | `https://api.monday.com/v2` | read at source: api, sdk, toolkit, mcp |
| Per region or account | One address in all packages; no EU or AU API host found. Data centres are US, EU, AU, IL; the token answer has a `region` field (e.g. `use1`, `euc1`) for information. That an EU account answers on the same address: check live | search extract |
| Headers | `Authorization`, `Content-Type: application/json`, `API-Version` | read at source: api |
| Token form | The official clients send the bare token in `Authorization`; the toolkit also accepts a `Bearer ` prefix from its caller and strips it before reading the token | read at source: api, toolkit |
| Schema file | `https://api.monday.com/v2/get_schema?version=<version>&format=sdl` | read at source: mcp |
| Versions in use | The query `versions` lists `value`, `kind`, `display_name` | read at source: api |

**Versions** (a new one each quarter, named year-month) [search extract, all of this table]:

| Version | State on 21 December 2026 |
| --- | --- |
| 2026-07 | Maintenance |
| 2026-10 | Current since 26 October 2026 |
| 2027-01 | Release candidate; becomes current on 15 January 2027 |
| 2027-04 | Already in the release notes; accepts only OAuth 2.1 tokens |

- Life: three months candidate, three months current, then maintenance. Deprecation needs at least six
  months' notice. No dates were listed yet for 2026-01, 2026-10 and 2027-01 [search extract].
- `API-Version` is formally required since 27 November 2026. A call without it still works today and gets
  the default version; later it will fail with `API_VERSION_REQUIRED` (HTTP 400) [search extract].
- Always send a fixed version. Suggested: 2027-01 once it is current; it has `subitem_columns` and larger
  pages. Read `versions` in a scheduled check so a retirement is seen early [own reasoning].

### 3.2 Sign-in

**OAuth 2.1** (all new apps; cannot be switched off for them) [search extract, except the first address]:

| Point | Fact |
| --- | --- |
| Authorize | `https://auth.monday.com/oauth2/authorize` [read at source: sdk; search extract] |
| Token | `https://auth.monday.com/oauth_ms/oauth/token` |
| Revoke | `https://auth.monday.com/oauth_ms/oauth/revoke` |
| Description file | `https://auth.monday.com/.well-known/oauth-authorization-server`; its `scopes_supported` is the full scope list |
| PKCE | Required, `code_challenge_method=S256` |
| Code | Works once, 10 minutes |
| Access token | A JWT; the example shows `expires_in` 86400 (24 hours). Do not hard-code it |
| Refresh token | Works once; each refresh gives a new one. Reuse answers `invalid_grant`: sign in again. Lifetime: **not found** |
| Token answer | `access_token`, `refresh_token`, `token_type`, `expires_in`, `scope` (space-separated), `region` |
| Optional parameters | `state`; `force_install_if_needed` (sends the user to install the app first, which an admin does). `subdomain` (forces one account) is on the legacy page; check it on the new flow |

Save the new refresh token in the same step as the new access token, and let only one worker refresh at a
time; otherwise the connection is lost [own reasoning].

**Legacy OAuth 2.0:** token address `https://auth.monday.com/oauth2/token` [read at source: sdk]. Its
tokens do not expire and have no refresh token; from API version 2027-04 they get 401
`OAUTH21_TOKEN_REQUIRED` [search extract]. A new app cannot use it, so old guides that say "monday tokens
never expire" are wrong for us [own reasoning].

**Personal token:** each user can copy one from their profile; it carries that person's rights
[from memory, not checked]. Good for our own test account only [own reasoning].

**Scopes for reading.** Ask for these and no `:write`:

| Scope | For | Mark |
| --- | --- | --- |
| `me:read` | who connected | search extract |
| `boards:read` | boards, columns, groups, items; also search of timeline items | search extract; the name also read at source: toolkit |
| `workspaces:read` | workspaces | search extract |
| `users:read` | users | search extract; the name also read at source: toolkit |
| `teams:read` | teams | search extract |
| `updates:read` | comments | search extract |
| `assets:read` | files | search extract |
| `docs:read` | docs | search extract |
| `automations:read` | list of automations (2026-10 on); leave out unless used | search extract |
| `account:read`, `tags:read` | account data, tags | from memory, not checked |

Check names against `scopes_supported`. Scope demands added in November 2026 apply to every newly created
app on any version, so a new app must test each query it uses [search extract]. The API returns only what
the connected person may see; ask an admin to connect, and say that private boards they are not on will be
missing [from memory, not checked].

### 3.3 Boards and columns

1. `workspaces(limit, page)`, then `boards(limit, page, state, workspace_ids, order_by)`
   [read at source: api]. Default 25 a page; the maximum was not found [search extract].
2. **Multi-level boards can be missing.** One extract says the plain `boards` query returned only classic
   boards until version 2026-04; another says it still does so without the `hierarchy_type` filter. The
   filter's name is also given in two forms (`hierarchy_type`, `hierarchy_types`). Check in the schema
   file, and compare the count with the account [search extract].
3. For each board ask `type`, `hierarchy_type`, `item_terminology`, `items_count`, `state`, `board_kind`,
   `groups`, `columns`, `views`, `tags`, `owners` [read at source: api; `hierarchy_type`: toolkit].
4. Skip or treat apart `type` = `sub_items_board` (child rows), `document` and `custom_object`
   [own reasoning].

A column has `id`, `title`, `type`, `description`, `archived`, `width` [read at source: api]. Its settings
come in two forms:

- `settings`: a JSON object; used by the current toolkit, together with `revision`
  [read at source: toolkit]. Use this one.
- `settings_str`: the older JSON text [read at source: api]; deprecated since 2025-10 [search extract].
- `get_column_type_schema(type)` returns the shape of `settings` for one type [read at source: toolkit].

| Type | What `settings` holds | Mark |
| --- | --- | --- |
| `status` | `labels`: a list with `id`, `label`, `color`, `index`, `is_done`; at most 40 | search extract; `id`, `label`, `color`, `index` also read at source: toolkit |
| `dropdown` | `labels`: a list with `id`, `label`; `limit_select`, `label_limit_count` (how many may be chosen) | search extract |
| `numbers` | `unit`: `symbol` (or `custom` with `custom_unit`), `direction`, `precision` (-1 automatic, 0 to 5) | search extract |
| `board_relation` | `boardIds`, `allowMultipleItems`, `allowCreateReflectionColumn` (two-way) | search extract |
| `mirror` | `relation_column` (which connect-boards column), `displayed_linked_columns` (`board_id`, `column_ids`) | search extract |
| `dependency` | `boardIds`, `allowMultipleItems`, `dependency_mode` | search extract |
| `subtasks` | `boardIds`: the subitem board | read at source: toolkit (its code reads it) |
| `formula` | The formula text; key name to check | from memory, not checked |

Traps:

- In the old text form the status labels are a map from index to label, not a list
  [from memory, not checked]. Do not mix the two forms.
- Match an option by `id` or `index`, never by its position. Labels can be renamed and coloured. An
  unlabelled grey status (index 5) exists [from memory, not checked].
- Dropdown labels no longer in use may be marked as switched off; the key was not found.
- Managed columns (shared settings across boards) exist [search extract]; whether `settings` is then
  filled in the normal way is not found. Check.

### 3.4 Items and paging

| Way in | Page size | Paging | Mark |
| --- | --- | --- | --- |
| `boards { items_page(limit, query_params) }` | default 25, max 500 | `cursor`, then the root query `next_items_page(cursor, limit)`, max 500 | search extract; fields read at source: api |
| Root `items_page` (2027-01) | max 2,000 | its own `cursor` argument | search extract |
| `items(ids, limit, page)` | max 100 ids | pages | search extract |
| `items_page_by_column_values` | search by values | `cursor` | read at source: api |

- `cursor` null means the end [read at source: api].
- **A cursor lives 60 minutes from the FIRST request**, not from the last one [search extract]. A large
  board can outlive it. Do not rely on a cursor saved across a pause; restart the board and skip ids
  already staged [own reasoning].
- `query_params` and `cursor` cannot be sent together: filters only in the first request [search extract].
- `items_page` returns active items only [search extract].
- Ask for `id name created_at updated_at group { id title } parent_item { id } column_values { id type text value }`
  plus one inline fragment per type of section 5 [read at source: api, toolkit].
- `column_values(ids:, types:)` narrows the columns [read at source: api]. Columns without a value may be
  absent or null; accept both [own reasoning].
- The toolkit asks `column_values` with `capabilities: [CALCULATED]`, which also brings calculated values
  (such as a parent's roll-up of subitems) [read at source: toolkit]. Leave it out; they are not data
  [own reasoning].
- An item can also have a `description` made of doc blocks [read at source: toolkit].

### 3.5 Links between tables

[Fields: read at source: api. That `text` and `value` are null: search extract.]

| Column | `text` / `value` | Where the link is |
| --- | --- | --- |
| `board_relation` (connect boards) | null / null | `linked_item_ids` (list of ids), `linked_items`, `display_value` (names joined by commas) |
| `dependency` | null / null | the same three fields. In the `api` types `linked_item_ids` is a single id, not a list: accept both |
| `subtasks` (subitems) | value null | `subitems_ids`, `subitems`, `display_value` |
| `mirror` | null / null | `display_value`; `mirrored_items` with `linked_item`, `linked_board_id`, `mirrored_value` |

- Null started with version 2025-04 for connect boards, dependency and subitems [search extract]. A reader
  that only takes `text` sees "no link" and reports no error. Make this a test [own reasoning].
- Never split `display_value` at commas to find records; names hold commas [own reasoning].
- One column can point to several boards (`boardIds` is a list). Ask `linked_items { id board { id } }` to
  know which type each link goes to [read at source: toolkit asks the same].
- Two-way links appear on both boards. Import one side as the reference, else it doubles [own reasoning].
- A mirror is a copy of the other board's value. Make a plain field only if the person asks
  [own reasoning].
- A linked item can be on a board the person cannot see or did not choose. Report it, do not guess
  [own reasoning].
- A limit on links per cell: not found.

### 3.6 Subitems

| Board kind | How it works | Mark |
| --- | --- | --- |
| `classic` | Subitems live on a second, hidden board with its own id and its own columns | search extract |
| `multi_level` | Parents and subitems share one board and its columns, up to five levels | search extract |

- Find the child board through the `subtasks` column: `settings.boardIds[0]`. If it is the board's own id,
  the board is multi-level [read at source: toolkit].
- `subitem_columns` gives the child columns directly, from 2027-01 [search extract; field also read at
  source: toolkit].
- Read children by `items_page` on the child board with `parent_item { id }`: normal paging, no deep
  nesting. This works for classic boards [own reasoning]. For multi-level boards check whether
  `items_page` returns every level or only the top one.
- A child becomes a record of its own type with a reference to the parent [own reasoning].

### 3.7 People, updates, docs, timeline

- **Users:** `users(limit, page)`; `id`, `name`, `email`, `title`, `phone`, `teams`, `time_zone_identifier`,
  `current_language` [read at source: api]. From 2026-07 the maximum is 1,000 and the default 200. **2026-10
  removed** `is_admin`, `is_guest`, `is_view_only`, `is_pending`, `enabled`, `join_date` and the `photo_*`
  fields; use `kind`, `status`, `became_active_at`, `photo_url` [search extract]. The `api` package still
  shows the old fields: do not copy a query from it.
- A people cell holds `persons_and_teams`: `id` with `kind` `person` or `team` [read at source: api], also
  `agent` for an AI agent [read at source: toolkit].
- **Updates (comments):** `updates` on the root, a board or an item; `body` (HTML), `text_body`, `creator_id`,
  `created_at`, `edited_at`, `item_id`, `replies`, `assets` [read at source: api]. Default 25, max 100 a page
  [search extract]. Reading by board saves calls [own reasoning]. `from_date` and `to_date` go together;
  one extract says only on the root query, but the toolkit uses them inside `boards { updates }`
  [search extract; read at source: toolkit].
- **Docs:** `docs(object_ids, workspace_ids, limit, page)` with `blocks(limit, page)`; a block has `type`,
  `content` (JSON), `position`, `parent_block_id` [read at source: api]. Both default to 25 [search extract].
  `export_markdown_from_doc(docId)` returns Markdown: the short way to a longText [read at source: toolkit].
- **Emails & Activities:** root query `timeline(id: <item id>)` with `timeline_items_page(cursor, limit)`,
  default 25; it cannot be nested, so it costs at least **one call per item** [search extract]. One
  entry: `timeline_item(id)` with `title`, `type`, `item`, `board`, `user`, `custom_activity_id`
  [read at source: api], and `content`, `created_at` [search extract].
  Kinds: `email`, `note`, `meeting`, `phoneCall`, `videoMeeting`, `zoom`, `googleCalendar`,
  `outlookCalendar`, `sequencesEmail`, `campaigns`, `form`, `activity`, `custom` and a few more
  [read at source: toolkit]. The docs say `type` always answers "activity" [search extract], so the real
  kind may not be readable. Own kinds: `custom_activity` (`id`, `name`, `color`, `icon_id`)
  [read at source: api]. Whether the e-mail's sender, recipients, full body and files come back: **not
  found**; test before promising it.
- With 1,000 calls a day, 5,000 contacts need five days for the timeline alone [own reasoning]. Read it
  last, only for contacts, deals and accounts, and tell the person how long it takes.

### 3.8 Files

- `Asset`: `id`, `name`, `file_extension`, `file_size`, `created_at`, `uploaded_by`, `url`, `public_url`,
  `url_thumbnail`. **`public_url` is valid for 1 hour**; `url` is only for viewing [read at source: api]
  and needs a monday sign-in [search extract].
- Ask `assets(ids: [...])` [read at source: api] just before the download, not while reading rows; store
  the asset id, never the address [own reasoning].
- A file cell is a list of three kinds: `FileAssetValue` (a real file), `FileDocValue` (a workdoc),
  `FileLinkValue` with `kind` `google_drive`, `dropbox`, `box`, `onedrive` or `link` [read at source: api].
  The last kind holds only an address: bring it as a url [own reasoning].
- `item.assets(assets_source: all | columns | gallery)` also finds files outside columns
  [read at source: api].
- **Host of `public_url`: not settled.** One sample shows `files.monday.com` [search extract]; an Amazon
  storage address with a signature is remembered, perhaps one per region [from memory, not checked].
  Look at real addresses from a US and an EU account before the gate's host list is written.

### 3.9 What changed, and what was deleted

| Way | How | Limits | Mark |
| --- | --- | --- | --- |
| Filter on "last updated" | `query_params.rules` with column id `__last_updated__` (works without such a column), `compare_attribute` `UPDATED_AT`, operator `within_the_last` with `[unit, amount]` (e.g. days), or `between` with two dates | Whole days, no clock time | read at source: toolkit |
| Order by it | `order_by` column `__last_updated__`, `desc`; stop at the first item older than the last run | Rows can move while paging | read at source: toolkit; stop rule: own reasoning |
| Same for new rows | `__creation_log__` with `CREATED_AT` | Whole days | read at source: toolkit |
| Activity log | `boards { activity_logs(from, to, item_ids, column_ids, limit, page) }`; each has `event`, `entity`, `data` (JSON text), `created_at`, `user_id` | Up to 10,000 per query before 2027-01 (search extract). For 2027-01 the sources disagree: a new form with cursor and 90 days was announced, a change-log title of 19 November says page-based paging returns, another note says there is no 90-day limit | read at source: api; limits: search extract |
| Comments | `from_date`, `to_date` on `updates` | | read at source: toolkit |

- The vendor's docs also name presets (today, this week) and a "past datetime" value for this filter
  [search extract]; the toolkit warns that `PAST_DATETIME` is not a unit for `within_the_last`
  [read at source: toolkit]. Whether it allows a clock time: check. Until then use `within_the_last`, one day wider than
  needed, then compare `updated_at` [own reasoning].
- Whether `updated_at` moves when only a linked item, a comment or a subitem changed: not found; check.
- **Deletions:** no list of deleted items by board was found. `items(ids:, state: deleted | archived | all)`
  answers for known ids, 100 at a time [search extract]. So: read all ids of the board, take the missing
  ones, ask their state [own reasoning]. Board-level `state` has `active`, `archived`, `deleted`, `all`
  [read at source: api].
- Trash keeps things for 30 days; archives are kept without limit [search extract].

### 3.10 Limits and the answer when hit

[search extract, all of this table; the numbers "can change" according to the vendor]

| Limit | Free | Basic / Standard | Pro | Enterprise |
| --- | --- | --- | --- | --- |
| Calls per day, whole account, reset at midnight UTC | 200 (another vendor page says 1,000) | 1,000 | 10,000 (trial too) | 25,000 |
| Calls per minute | 1,000 | 1,000 | 2,500 | 5,000 |
| At the same time | 40 | 40 | 100 | 250 |

| Other limit | Value |
| --- | --- |
| Complexity of one query | 5,000,000 points |
| Complexity per minute, app token | 5,000,000 for reads and 5,000,000 for writes |
| Complexity per minute, personal token | 10,000,000 together; 1,000,000 on trial, free and NGO accounts |
| Per network address | 5,000 requests in 10 seconds |
| Formula results | 10,000 values a minute, 5 formula columns a request |

- What counts for the day: personal tokens, private apps **and public apps**; not marketplace apps. Failed
  calls count; calls refused by a limit count 0.1. Customers can buy more calls [search extract].
- The query field `complexity { before query after reset_in_x_seconds }` shows the cost
  [read at source: api].

| Error code | Meaning |
| --- | --- |
| `COMPLEXITY_BUDGET_EXHAUSTED` | Minute budget used up; HTTP 429 |
| `REQUEST_MAX_COMPLEXITY_EXCEEDED` | One query too big: use smaller pages (`maxComplexityExceeded` up to 2025-07) |
| `DAILY_LIMIT_EXCEEDED` | Day used up: wait for midnight UTC |
| "Minute limit rate exceeded" (message) | Too many calls this minute |
| `FIELD_LIMIT_EXCEEDED` | Too many of one field at once |
| `IP_RATE_LIMIT_EXCEEDED` | Per network address; shared by all our customers behind one address (own reasoning) |

[search extract] The error is a GraphQL `errors` entry with `extensions.code`, `extensions.status_code` and
`extensions.retry_in_seconds`; a `Retry-After` header is also named. Every answer carries `RateLimit` and
`RateLimit-Policy` style headers with what is left. The exact code for too many calls at the same time:
not found. Also expect errors with HTTP 200 and partly filled `data`; check `errors` always
[from memory, not checked].

Cost example [own reasoning]: 20,000 items at 500 a page are 40 calls, if the complexity allows it. Files
in batches, comments by board: a normal small account fits in one day on Standard. The timeline does not.

### 3.11 Webhooks

`create_webhook` per board, with events for created, changed, moved, archived, deleted and restored items,
subitems and updates [read at source: api]. It needs an endpoint that echoes a `challenge` [search extract],
and it is a write. Not needed for a move; the re-read of 3.9 is enough [own reasoning].

## 4. Settings worth bringing over

| Setting | Can it be read | Bring it as | Mark |
| --- | --- | --- | --- |
| Columns, types, options, colours | Yes (3.3) | Fields and choices | read at source: api, toolkit |
| Status "done" labels | `is_done` | Won/closed hint for stages | read at source: api |
| Groups | Yes | A choice field | read at source: api |
| Board links | `boardIds` | References | search extract |
| Views | `views { id name type settings filter sort }` (`settings_str` in the older form) | Table views with filter and sort where every column was mapped; other kinds as a list for the person | read at source: toolkit, api |
| Users and teams | Yes | Invitations the person confirms (M10) | read at source: api |
| Time zone, language | On the user | Suggestion | read at source: api |
| Country, first day of the week | On the account | Suggestion | read at source: api |
| Currency | No account setting found; it is the `unit.symbol` of each numbers column | Per money field, confirmed by the person | search extract |
| Own activity kinds | `custom_activity` | Activity type choices | read at source: api |
| Automations | `board_automations` (title, description, active) | A to-do list only, never rebuilt by itself | read at source: toolkit |
| E-mail templates, sequences, quotes and invoices, dashboards, form designs | Template texts through the API: not found | Leave out in the first version | |
| Board templates | Only a way to create from one | Nothing | read at source: api |

## 5. Mapping of every column type

Type names and the fields in "Shape" are **[read at source: api]** (enum `ColumnType` and the value types)
unless noted; `direct_doc` is **[read at source: toolkit]**. "Platform type" and "Note" are
**[own reasoning]** unless noted. All value types also have `id`, `type`, `text`, `value`. Use the typed
fields, not `value`: the form of `value` is an inner format that can change.

| Column type | Shape of the value | Platform type | Note |
| --- | --- | --- | --- |
| `name` | The item's `name`, text | text | The record's title |
| `text` | `text` | text | |
| `long_text` | `text` | longText | |
| `numbers` | `number` (decimal), `symbol`, `direction` | number, or money when the symbol is a currency | `$` and `kr` are not one currency: ask. Money goes to minor units from the decimal text, not the float |
| `status` | `label`, `index`, `is_done`, `label_style` (`color`) | choice | Options from `settings`; keep the order of `index` |
| `dropdown` | `values`: list of `id`, `label` | multiChoice; choice if limited to one | |
| `tags` | `tag_ids`, `tags` (`id`, `name`, `color`) | multiChoice | Options come from the tags, not the column |
| `date` | `date` (YYYY-MM-DD), `time`, `icon` | date; dateTime if any row has a time | `time` and `text` are in the CALLER's time zone; the date and time inside `value` are UTC [search extract]. Take the UTC pair for dateTime |
| `timeline` | `from`, `to` | two date fields | |
| `week` | `start_date`, `end_date` | two date fields | |
| `hour` | `hour`, `minute` | text (HH:MM) | No time-only type |
| `checkbox` | `checked` true, false or null | boolean | null is false |
| `people` | `persons_and_teams`: list of `id`, `kind` | user | More than one person: first as owner, rest as text; no multi-user type. A team has no home: text |
| `person` (old) | `person_id` | user | |
| `team` (old) | `team_id` | text | |
| `item_assignees` | No typed value found | leave out | |
| `email` | `email`, `label` | email | Label dropped when equal, otherwise kept as text |
| `phone` | `phone` (digits), `country_short_name` | phone | Use the country for the +code |
| `link` | `url`, `url_text` | url | Text kept in a text field if it differs |
| `location` | `lat`, `lng`, `address`, `street`, `street_number`, `city`, `country`, `country_short`, `place_id` | text (address) or several text fields | Coordinates: two number fields if wanted |
| `country` | `country` (`code`, `name`) | choice or text | Keep the code |
| `rating` | `rating`, whole number | number | |
| `vote` | `vote_count`, `voter_ids`, `voters` | number | Who voted has no home |
| `color_picker` | `color` (hex) | text | |
| `world_clock` | `timezone` | text | |
| `file` | `files`: list of the three kinds in 3.8 | attachment | Link kinds: url |
| `doc` | `file` (`doc`, `url`, `object_id`) | longText through Markdown | Layout and images are lost |
| `direct_doc` | Value shape not found | longText | Check |
| `board_relation` | `linked_item_ids`, `linked_items`, `display_value` | reference, or multiReference by `allowMultipleItems` | Several target boards: one field per target type |
| `dependency` | the same | multiReference to the same type | Order rules and mode have no home |
| `subtasks` | `subitems_ids`, `subitems` | A child record type with a reference | Not a field |
| `mirror` | `mirrored_items`, `display_value` | leave out; it comes through the reference | On request a read-only text |
| `formula` | `text` empty; result in `display_value` [toolkit; search extract] | text, number or date as a frozen value | The formula itself is not converted. No result when it uses mirror or connected columns [search extract] |
| `progress` | `text` only | leave out | Calculated from statuses |
| `auto_number` | No value type; not readable through `column_values` [search extract] | leave out | If used as an order number: Excel export only |
| `item_id` | `item_id` | text (source id) | Always stored as the source id anyway |
| `creation_log` | `created_at`, `creator_id`, `creator` | created date and person of the source | |
| `last_updated` | `updated_at`, `updater_id`, `updater` | leave out; used for "changed since" | |
| `time_tracking` | `duration` (whole number; seconds from memory), `running`, `started_at`, `history` (sessions with `started_at`, `ended_at`, `started_user_id`) | number (minutes) | Sessions have no home |
| `button` | `label`, `color` | leave out | |
| `integration` | `entity_id`, `issue_id`, `issue_api_url` | text or url | |
| `group` | `group_id`, `group` | choice (the group's title) | Also on `item.group` |
| `unsupported` | `text`, `value` | text if there is any, and report it | Any type unknown to us: the same |

Outside columns [own reasoning]:

| monday object | Goes to |
| --- | --- |
| Update and reply | Note on the record; HTML cleaned; replies after their update; author and time kept as text when the user has not joined |
| Timeline item | Activity (call, meeting, e-mail) or note |
| Item description (doc blocks) | longText |
| Workdoc | Note or file (Markdown) |
| Activity log | Not imported; used only to find changes |
| Subscribers, likes, votes, pins, widths, colours of groups | No home |

## 6. What the platform's owner must do before a live test

| Step | Fact | Mark |
| --- | --- | --- |
| Developer account | Free, without end date; up to 10 seats and 1,000 items per product; for development and tests only | search extract |
| App | Make a new app in the Developer Center, set scopes and redirect address, take client id and secret | search extract; details from memory, not checked |
| Sharing | A private app works only inside its own account. For customers it must be **public**: publish it and share the install link. Marketplace listing is optional | search extract |
| Without review | Unlisted apps show a banner that monday has not checked them. A limit on installs: not found | search extract |
| With review | A marketplace app is not counted against the customer's daily calls, but review may refuse apps that repeat existing ones | search extract |
| Installing | An admin of the customer's account installs the app; then people sign in. Whether a non-admin can sign in alone: not found | search extract |
| Cost | No fee found for a public app; check marketplace terms | |
| Test data | A CRM trial account with the ready boards; two boards that link, a mirror, classic and multi-level subitems, files, updates, a logged e-mail, call and meeting; a second account in the EU | own reasoning |

**Terms.** The live pages could not be opened. What was seen:

- Several copies of the general Terms of Service (one from 2017, one in a public tender from April 2024, one
  on the AWS marketplace) forbid using the service "for competitive purposes, including to develop or
  enhance a competing service or product" [search extract; the later copies are hosted by others].
- The same terms limit the API to the customer's internal business purposes, for linking monday with other
  systems the customer uses, and allow monday to change or stop API access. They point to separate
  Developer Terms, whose text was **not found** [search extract].
- They say customers keep the rights to their data and must export it themselves before the contract ends.
  After closing, the data is deleted within 90 days [search extract].
- Reading [own reasoning, not legal advice]: a customer moving their own data out is what the terms tell
  them to do. The weak spot is OUR app: a competitor holding a developer account and an app for the move.
  The owner (or a lawyer) should read the current Terms of Service and Developer Terms before the app is
  registered. If the answer is no, the door stays open through the customer's own exports.

## 7. Official packages (for reading shapes only)

All read as text from the npm registry on 21 December 2026, not installed or run. Licence, version and
date: npm registry data.

| Package | Version | Licence | What it gives |
| --- | --- | --- | --- |
| `@mondaydotcomorg/api` | 14.3.1 (23 October 2026) | MIT | TypeScript types of the schema with comments. Default version 2026-01; it lacks `settings`, `hierarchy_type` and other newer fields, so it is older than the live schema |
| `@mondaydotcomorg/agent-toolkit` | 5.80.10 (14 December 2026) | MIT | Newer queries (versions 2026-10, 2027-01, 2027-04) and the filter rules, inside a minified bundle |
| `@mondaydotcomorg/monday-api-mcp` | 3.3.1 (23 October 2026) | MIT | The address of the schema file; default version 2025-10 |
| `monday-sdk-js` | 1.0.0-beta (10 August 2026) | MIT | API and sign-in addresses (legacy token address) |

No OpenAPI file, because it is GraphQL. The best source is the schema file of 3.1 (could not be fetched
here). Fetch it for the chosen version at build time and compare every field named in this document. A small
own GraphQL call over the gate is enough; no package is needed [own reasoning].

## 8. Sources (all on 21 December 2026)

**Read at source:** the four npm packages of section 7, from `registry.npmjs.org`.

**Seen only as search extracts** (pages not opened). On `developer.monday.com/api-reference`:

- `docs/`: `api-versioning`, `release-notes`, `rate-limits`, `error-handling`, `migrating-to-version-2025-04`,
  `querying-board-items`, `working-with-multi-level-boards`, `working-with-dependency-column`,
  `searching-across-your-account`, `build-on-monday-with-ai`, `developer-sandbox`, `getting-started`,
  `get-assets`, `get-updates`, `read-docs`
- `reference/`: `boards`, `items`, `items-page`, `next-items-page`, `subitems`, `connect`, `mirror`,
  `dependency`, `status`, `dropdown`, `number`, `date`, `formula`, `last-updated`, `files-1`, `assets-1`,
  `updates`, `docs`, `blocks`, `users`, `activity-logs`, `activity-logs-new`, `timeline-ea`,
  `timeline-item-ea`, `search`, `search-other-types`, `board-export`, `board-export-api-reference`,
  `board-views`, `column-types-reference`, `managed-columns`, `webhooks`
- `changelog/`: `2026-10-is-now-the-current-api-version`, `the-api-version-header-is-now-required`,
  `larger-page-size-for-items-page`, `board-activity-logs-cursor-pagination-and-90-day-limit`,
  `api-updates-scope-requirements-and-breaking-changes-november-2026`, `2026-w45-api-updates`,
  `2026-w49-api-updates`, `major-user-entity-update`

On `developer.monday.com/apps/docs`: `oauth-2-1`, `oauth-2-0`, `migrating-to-the-new-oauth-flow`, `oauth`,
`install-and-share-your-apps`, `submit-your-app`, `intro`, `multi-region-feature`, `limits`.

On `support.monday.com/hc/en-us/articles`: 26989749858578 (export to Excel), 360002543719 (account export),
8563692121746 (workdocs), 4409766475666 and 360019213180 (Emails & Activities), 115005311909, 360008648359
and 360013348719 (CRM boards), 26471164460690 (API limits), 115005312729 (trash), 360002426980 (users),
360000219209 (Excel import).

Others: `monday.com/w/faqs`; copies of the Terms of Service on `l.monday.com` (2017),
`assets.applytosupply.digitalmarketplace.service.gov.uk` (2024) and
`monday-aws-marketplace-eula.s3.amazonaws.com`. Not the vendor (Excel layout): `coefficient.io`,
`clonepartner.com`, `simpledaysolutions.com`, `blackbadger.biz`.

**Could not be reached** (blocked by this machine's network settings; not tried again, as instructed):
`developer.monday.com`, `support.monday.com`, `monday.com` with its legal pages, `api.monday.com` (schema
file), `auth.monday.com` (scope list), `community.monday.com`.

**To check first with a live account:** the scope list; the schema file of the chosen version; the host of
`public_url` (US and EU); an EU account on `api.monday.com`; what a timeline e-mail returns; rows of
multi-level boards; one real Excel file with groups and subitems; one account zip; the current Terms of
Service and Developer Terms.
