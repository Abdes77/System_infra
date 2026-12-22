# Notion: databases, and page bodies as far as an import needs them

Facts for part 40, collected on 21 December 2026. No live call was made and no export file was opened.

**Marks.** Every fact, table row or bounded list carries one.

- **[S]** read at source: it is in an official Notion package that was opened as text. The file is named: *SDK* = `@notionhq/client` 5.35.2, *OpenAPI* = the file inside `@notionhq/notion-mcp-server` 2.7.0, *Blocks* = the docs inside `@notionhq/custom-blocks` 0.10.3.
- **[E]** search extract: only a search result's extract or summary of Notion's own page was seen. The page was not opened. The wording may be the search tool's, not Notion's.
- **[E3]** search extract, not the vendor: somebody else's page.
- **[M]** from memory, not checked.
- **[A]** advice from the writer of this file, not a fact about Notion.

**What matters most**

1. **The terms may forbid this use.** Notion's Developer Terms, section 3.1, bar using the API to compete with Notion, and bar an integration that competes with or substantially replicates its services **[E]**. Get this read by a lawyer before the connection is built. The hand export (section 2) does not use the API, so it is the fallback **[A]**.
2. **A database is only a container.** The columns and rows belong to its *data sources*, and one database can hold several. Treat each data source as one table **[S: SDK types; A for the last sentence]**.
3. **Three things go missing without an error.** A query stops at 10,000 rows with `has_more: false` **[S: SDK]**. A relation to a table the customer did not share is left out of the columns **[E]**. Long relation and people values are cut at 25 on a page **[E]**.
4. **Name the columns you want.** From API version `2026-12-01`, search and query return only the title column unless `filter_properties` is sent **[S: SDK README]**.
5. **The customer picks the pages.** The connection sees only what was picked, plus everything below it. Search is not a complete inventory **[E]**.

## 1. Who uses it, and what a small company keeps in it

Notion is a notes and database tool. Small companies use it as a home-made CRM, a project board, a task list and a wiki **[M]**. There are no fixed objects such as "Contact" or "Deal": the customer names every table and column **[M]**.

| Notion's word | What it is | Mark |
| --- | --- | --- |
| Workspace | One customer account. The token answer carries `workspace_id` and `workspace_name` | [S: SDK] |
| Page | A document. A row of a database is also a page, with property values and a body | [S: SDK for the values; M for the rest] |
| Database | Container with title, description, icon, `is_inline`, `is_locked` and a list `data_sources` (id, name) | [S: SDK] |
| Data source | The table: title, description, `properties` (columns), parent database | [S: SDK] |
| View | Table, board, list, calendar, timeline, gallery, form, chart, map or dashboard over a data source | [S: SDK] |
| Block | One piece of a page body: paragraph, heading, to-do, table, image and so on | [S: SDK] |
| Comment | On a page or a block, grouped by `discussion_id` | [S: SDK] |
| User, group | Person or bot; a people column can also hold a group | [S: SDK] |

A database or data source may carry a `database_type`: `tasks`, `projects`, `sprints`, `docs`, `wiki`, `meetings`, `meeting_notes`, `skills`, `github_prs`, or null **[S: SDK]**. It is a good hint when proposing a record type; there is no value for contacts or deals **[A]**.

A data source can be a synced copy of Jira, Salesforce or GitHub data; it then has `sync_metadata` **[S: SDK]**. Warn the customer: the real source is elsewhere **[A]**.

## 2. Export by hand

### Where to click

| What | Path | Mark |
| --- | --- | --- |
| One page or database | `•••` at the top right, then Export; choose the format | [E] |
| Whole workspace | Settings, General (under Workspace), Export all workspace content | [E] |

- Formats: Markdown & CSV, HTML, PDF **[E]**. PDF for a whole workspace was being withdrawn step by step until 31 August 2026; single pages can still be exported as PDF **[E]**.
- For the import ask for **Markdown & CSV**, with subpages included. PDF is of no use. HTML is only worth it for comments **[A]**.
- A workspace export arrives as an email with a link. The link expires after 7 days. It can take up to 30 hours. Very large workspaces may fail; Notion suggests smaller batches **[E]**.
- An owner's workspace export covers every teamspace, also private ones they have not joined. Other people's private pages are not included by default **[E]**.
- On the Enterprise plan an owner can switch export off **[E]**.
- For a database the person chooses the **current view** or the **default view**, never all views **[E]**. A filter or a hidden column in that view can remove rows or columns from the file **[E3]**. Tell the customer to export from a view with no filter and no hidden columns **[A]**.

### Files in the zip

| Point | What to expect | Mark |
| --- | --- | --- |
| Zip in zip | The outer zip can hold a second one, named like `Export-<id>-Part-1.zip`. Open zips to at least two levels, and expect several parts | nested zip and name [E3]; several parts [M] |
| Database | One CSV per full-page database, and one Markdown file per row | [E] |
| Two CSV files | `<name> <id>.csv` follows the view; `<name> <id>_all.csv` holds all rows without filter or sort. Notion's help does not mention `_all` | existence of `_all` and its meaning [E3]; exact names [M] |
| Which to read | Prefer `_all`. If only one exists, read that. Never import both | [A] |
| Id in names | 32 hexadecimal characters after the name: the page or database id without hyphens | 32 characters as suffix [E3]; that it is the id [M] |
| Folders | Subpages sit in folders of their own, with images and files beside them. "Create folders for subpages" can be switched off, then all is in one folder | [E] |
| Long paths | Windows may fail to open the zip when folder and file names are long | [E] |
| Title cut off | Long titles are shortened in file names. Take the title from the content | [M] |
| Index | An `index.html` site map may be present. Skip it | [E3] |
| A database with several data sources | How they are named in the export: **not found**. Export one and look | |

### How the CSV looks

Notion publishes no description of the CSV format that could be found. **Everything in this table is [M]** unless marked. Confirm each line on a real export before writing a profile.

| Point | Form |
| --- | --- |
| Encoding, separator | UTF-8 with a byte-order mark; comma; quotes round values with commas or line breaks |
| Header row | The property names exactly as the customer wrote them. No types, no ids |
| First column | The title column |
| title, text | Plain text; formatting is lost |
| number | As shown on screen, so a currency sign, thousands commas or `%` can appear |
| select, status | Option name |
| multi_select | Option names joined by comma and space. Notion does not allow commas in option names **[E]**, so splitting is safe |
| date | Written out in English: `March 5, 2026`; with a time `March 5, 2026 2:30 PM`, sometimes with a zone in brackets; a range has ` → ` between start and end |
| people | Display names joined by comma. No email, no id |
| files | Relative path in the zip, or the web address of an external file; joined by comma; percent-encoded |
| checkbox | `Yes` / `No`. A third-party page says `true` / `false` **[E3]**. Accept both |
| url, email, phone_number | Text |
| relation | See below |
| formula, rollup | The result as text |
| unique_id | `PREFIX-12`, or the number alone |
| created_time, last_edited_time | Same form as date |
| created_by, last_edited_by | Display name |
| button | Column missing or empty: **not found**, check |
| place, verification | **not found**, check |

**Relation in the CSV: the sources disagree.** Notion's help says relations export as plain text URLs, but the extract is years old **[E]**. Third parties say page titles joined by comma, or raw ids **[E3]**. From memory, recent files hold `Title (address)`, with the address on notion.so or a relative path to the Markdown file **[M]**. Read all forms: look first for a 32-character id anywhere in the cell and link by that; only then link by title, and only if the title occurs once **[A]**.

**The id of a row** is not in the CSV **[M]**. It can be recovered from the name of the row's Markdown file, matched by title. Two rows with the same title cannot be told apart that way; report them **[A]**.

**Row bodies.** The Markdown file starts with the title as a heading, then `Name: value` lines for the properties, then the body **[M]**.

**Language.** The headers are the customer's own words, so they do not change **[M]**. Whether dates and Yes/No follow the account's language: **not found**. Export the same table from an English and a non-English account and compare **[A]**.

### What is left out

- Column types, the full option list, option colours, status groups, formulas as formulas, and the views **[M]**. Guess types from values, and collect options from the values in use **[A]**.
- Comments: not in Markdown & CSV **[M]**. The HTML export can include them, resolved and open, if asked for **[E]**.
- Page history, permissions, user emails, automations **[M]**.
- Whether a database is a relation of another: only visible through the cells **[M]**.

## 3. API for reading

### Host, version, headers

- Host `https://api.notion.com`, paths under `/v1/`; one host for every customer **[S: SDK, OpenAPI]**.
- Headers: `Authorization: Bearer <token>` and `Notion-Version: <date>` **[S: SDK]**.
- `Notion-Beta` turns on beta features. The two known flags are not needed for reading an import **[S: SDK for the header and flags; A]**.

| Version | What changed for a reader | Mark |
| --- | --- | --- |
| `2022-06-28` | Old model: columns on the database. It answers `validation_error` for a database with several data sources | error [E]; rest [M] |
| `2025-09-03` | Databases split from data sources. Still the default in the SDK and the OpenAPI file | [S: SDK, OpenAPI] |
| `2026-03-11` | `in_trash` replaces `archived`; block type `meeting_notes` replaces `transcription` | [S: SDK README] |
| `2026-12-01` | **Newest one found.** Only the title column unless `filter_properties` is sent; a status `equals` filter matches options only, not groups; page Markdown defaults to `v2` and refuses `v1`; a person's `name` can be null | [S: SDK README] |

Recommendation: send `2026-12-01` on every call and always send `filter_properties` **[A]**. Before building, check the changelog for a newer version **[A]**.

### Kinds of access

| Kind | How it works | Use here | Mark |
| --- | --- | --- | --- |
| Public connection | OAuth 2. Installation scope "Any workspace", or named workspaces. The scope cannot be changed later | The product. Choose "Any workspace" | [E]; use [A] |
| Internal connection | A fixed token (`ntn_…`, older ones `secret_…`) for one workspace. The customer creates it and shares pages with it. Default is no expiry; owners can set one | First tests, and a customer who cannot use OAuth | [E]; use [A] |
| Personal access token | Acts as the member who made it, sees what they see, expires after at most 1 year. Not for guests | Do not ask customers for one: it can see too much | [E]; use [A] |

"Integration" is the older word for "connection" **[M]**.

### OAuth of a public connection

| Step | Fact | Mark |
| --- | --- | --- |
| Authorize | `https://api.notion.com/v1/oauth/authorize`. The full address is shown in the Developer portal | [E] |
| Parameters | `owner=user` | [E] |
| | `client_id`, `redirect_uri`, `response_type=code`, `state` | [M] |
| Token | `POST https://api.notion.com/v1/oauth/token` | [S: SDK] |
| Sign-in of that call | HTTP Basic with `client_id:client_secret`, base64 | [S: SDK] |
| Body | `grant_type: authorization_code`, `code`, optional `redirect_uri` | [S: SDK] |
| Answer | `access_token`, `token_type: bearer`, `refresh_token` (may be null), `bot_id`, `workspace_id`, `workspace_name`, `workspace_icon`, `owner`, `duplicated_template_id` | [S: SDK] |
| Refresh | Same address, `grant_type: refresh_token`, `refresh_token`. Gives a new access token **and** a new refresh token | body [S: SDK]; both new [E] |
| Lifetime | **Not found for a public connection.** The type of this answer has no `expires_in`; that field exists only on the token exchange for internal connections | [S: SDK] |
| Others | `POST /v1/oauth/introspect` and `/v1/oauth/revoke`, each with `token`. Revoke at cut-over | [S: SDK]; last sentence [A] |
| PKCE | **Not found** for the public API. It is required for Notion's hosted MCP server, which is a different service | [E] |

- Figures such as "8 hours" and "180 days" are about the hosted MCP server, not this API **[E]**. Do not build on them **[A]**.
- Refresh on a 401, one refresh at a time per customer, and store the new pair before using it **[A]**. A repeat sign-in can give a new pair; keep the newest **[E]**.
- If `refresh_token` is null, keep the access token and ask for a new sign-in when it stops working **[A]**.

### Capabilities instead of scopes

There is no scope in the authorize address; the capabilities are set on the connection in the portal **[M]**. Take only these:

| Capability | Why | Mark |
| --- | --- | --- |
| Read content | Pages, databases, data sources, views. Notion says a connection that only takes data out needs just this | [E] |
| Read comments | Only if comments are brought over | [E] |
| User information including email addresses | Matching people by email. The alternatives are "without email addresses" and "no user information" | [E] |

Leave out insert and update content and insert comments **[A]**. Without user information the users endpoint answers 403 **[E]**.

### What the connection sees

- During sign-in the person picks pages. A picked page brings all its children, including databases **[E]**.
- The picker shows only pages the person has full access to **[E]**.
- A linked view of a database is not enough: the **original** database must be shared **[E]**.
- If a relation points to a data source that is not shared, the relation column and columns that depend on it are **left out of the answer** **[E]**. Values of relations, rollups and formulas can also be empty or incomplete for that reason **[E]**.
- So say it before sign-in: "pick the top page of every area you want to bring, including tables your tables link to". After reading, show the list of tables found and offer "sign in again to add more" **[A]**.
- Whether a workspace owner must approve a new connection: **not found**. Check in a workspace with that restriction **[A]**.

### Finding all tables

1. `POST /v1/search` with `filter: {property: "object", value: "data_source"}`, `page_size` 100, following `next_cursor` **[S: SDK, OpenAPI]**. Results are data sources with their columns and parent database **[S: SDK]**.
2. Search is by title only, lags behind recent sharing, can shift while paging, leaves out linked copies, and is not a complete inventory **[E]**. So also:
   - for each parent database call `GET /v1/databases/{id}` and take every entry of `data_sources` **[S: SDK for the call; A]**;
   - search for `value: "page"` and walk `GET /v1/blocks/{id}/children` for `child_database` blocks when a table seems to be missing **[S: SDK for the names; A]**;
   - follow each relation's `data_source_id` and try to read it **[A]**.
3. A wiki is also a database; search and query can then return both pages and data sources. `result_type: "page"` on a query limits it to pages **[S: SDK for the parameter; M for wikis]**.

### Reading the columns

`GET /v1/data_sources/{data_source_id}` **[S: SDK]**. `properties` is an object with the **column name as key**. Each entry has `id`, `name`, `description`, `type`, and a part named after the type **[S: SDK]**. Store the `id`: the name can change **[A]**. Column order is not given; take it from a view **[M]**.

| Type | What the column definition holds (all rows [S: SDK] unless marked) |
| --- | --- |
| `title` | Nothing more. Exactly one per table [M] |
| `rich_text`, `url`, `email`, `phone_number`, `date`, `checkbox`, `people`, `files` | Nothing more |
| `number` | `format`, a text: see section 5 |
| `select`, `multi_select` | `options`: `id`, `name`, `color`, `description` |
| `status` | `options` as above, `default_option`, and `groups`: `id`, `name`, `color`, `option_ids`. The write types know three groups: `To-do`, `In progress`, `Complete` |
| `relation` | `database_id`, `data_source_id`, `limit` (largest number of links, or null), and `single_property` or `dual_property`. The dual form has `synced_property_id` and `synced_property_name`: the column on the other side |
| `rollup` | `function`, and name and id of the relation and of the column it reads |
| `formula` | `expression` |
| `unique_id` | `prefix` or null |
| `created_time`, `created_by`, `last_edited_time`, `last_edited_by` | Nothing more |
| `button`, `place`, `verification` | The SDK's answer type for columns does **not** list them, though page values and the write types do. An extract of Notion's reference lists them as column types **[E]** |
| `location`, `last_visited_time` | Named only in the write types; no value shape anywhere |

Accept an unknown `type` without failing: keep the column, mark it "no home", and report it **[A]**. A two-way relation shows up twice, once in each table. Create it once **[A]**. A one-entry limit on a people or files column exists **[S: SDK README]**, but the column answer has no field for it **[S: SDK]**; judge from the data **[A]**.

### Reading the rows

`POST /v1/data_sources/{data_source_id}/query` **[S: SDK]**.

| Point | Fact | Mark |
| --- | --- | --- |
| Body | `filter`, `sorts`, `start_cursor`, `page_size`, `archive_status`, `result_type` | [S: SDK] |
| Query string | `filter_properties`, repeated once per column | [S: SDK]; repeated [S: OpenAPI, on pages] |
| Its values | Column ids or names | [E] |
| How many columns fit | **Not found.** With wide tables watch for a refused address length; if so, read the table in column groups and join by page id | [A] |
| Page size | At most 100 (default 100) | [E] |
| Cursor | `next_cursor` and `has_more`. Keep filter and sort the same. A page may hold fewer rows than asked. Lifetime: **not found** | [E] |
| Row | `id`, `created_time`, `last_edited_time`, `created_by`, `last_edited_by`, `in_trash`, `is_archived`, `is_locked`, `url`, `parent`, `icon`, `cover`, `properties` (by column name, each with `id` and `type`) | [S: SDK] |

**The 10,000-row stop.** One query (one filter and sort) gives at most 10,000 rows by default. Then `has_more` is `false` and `request_status` is `{type: "incomplete", incomplete_reason: "query_result_limit_reached"}` **[S: SDK]**. Notion's own helper does this **[S: SDK]**:

1. sort by `created_time`, ascending;
2. on "incomplete", start a new query with `created_time` `on_or_after` the last row's time;
3. drop rows already seen, by id;
4. fail if one single time holds more rows than the limit. An old bulk import can cause that; split further by another column **[E]**.

Do not use `last_edited_time` for this: rows move while people work **[S: SDK]**. Check `request_status` on **every** answer **[E]**.

**Values cut at 25.**

| Column | On the row | Mark |
| --- | --- | --- |
| `relation` | First 25, with `has_more: true` beside it. The SDK type does not show that field | [E]; last sentence [S: SDK] |
| `people` | More than 25 may be left out | [E] |
| `title`, `rich_text` | The limit is 25 mentions of pages or people, not text length | [E] |
| `rollup`, `formula` | Can be wrong when they rest on more than 25 links or on several layers of relations | [E] |

For the rest: `GET /v1/pages/{page_id}/properties/{property_id}` with `start_cursor` and `page_size` **[S: SDK, OpenAPI]**. For title, rich_text, relation, people and rollup it gives a list of single items; other types give one object **[S: SDK]**. It costs one call per cell. Call it only when `has_more` is true, or a people, title or text value has 25 or more entries **[A]**. For two-way relations the other side often gives the links for free **[A]**.

### Changes and deletions

- Filter: `{timestamp: "last_edited_time", last_edited_time: {on_or_after: "<ISO time>"}}` **[S: SDK]**.
- `created_time` and `last_edited_time` are cut to the minute **[E]** (the title of that notice says "rounded to the nearest minute", its text "truncated"). So go back a few minutes from the last run, and compare rows by content **[A]**.
- A row's edit time may not move when only a rollup, a formula or the other side of a relation changed **[M]**. Read those tables in full at cut-over **[A]**.
- Column changes do not touch the rows' time **[M]**. Read the columns again on each run **[A]**.
- **Archived is not trashed.** `archive_status` is `active` (default), `archived` or `all` **[S: SDK for the values; E for the default]**. Ask for `all`, and let the customer decide on archived rows **[A]**.
- **Trashed rows never come back from a query**, whatever is asked **[E]**.
- To find deletions, compare the full list of ids with the last run (query with only the title). For a missing id, `GET /v1/pages/{id}` shows `in_trash`; a 404 means gone or no longer shared, so do not delete on a 404 alone **[A]**. Search with `filter.in_trash: true` lists trashed content **[S: SDK]**, but lags **[E]**.

### People

- `GET /v1/users`, pages of up to 100 **[S: OpenAPI]**. A person has `id`, `name` (can be null), `avatar_url`, `type: "person"`, `person.email` (only with the capability) and `email_verified`; a bot has `type: "bot"` **[S: SDK; capability E]**.
- **Guests are not in the list** **[E]**. If a guest's id turns up in a row, `GET /v1/users/{id}` can still return them **[E]**.
- Values in people columns can be bare ids, so load the users first **[S: SDK for the shape; A]**. Groups have `object: "group"`, `id`, `name` **[S: SDK]**.
- `GET /v1/users/me` tells which workspace the token belongs to **[S: SDK]**.

### Files

| `type` in a files value | Address | Lifetime | Mark |
| --- | --- | --- | --- |
| `file` (kept by Notion) | `file.url`, with `file.expiry_time` | 1 hour | shape [S: SDK]; 1 hour [E] |
| `external` (a link elsewhere) | `external.url` | Notion sets no end, but the other site decides | shape [S: SDK]; rest [E] |

Each entry has a `name`; there is no size and no media type **[S: SDK]**. Download at once, or read the page again just before the download. Never store the address **[A]**. Send no Notion token to these addresses; an external one can point anywhere, so it goes through the same outgoing-address checks as any customer-given link **[A]**.

### Page bodies

- **Markdown:** `GET /v1/pages/{page_id}/markdown?markdown_version=v2` gives `markdown`, `truncated`, `unknown_block_ids` **[S: SDK]**. It needs version `2026-03-11` or later **[S: OpenAPI]**. It stops at about 20,000 blocks; pass the unknown ids back to the same address to read on **[E]**. Bookmarks, embeds and link previews are not supported there **[E]**.
- **Blocks:** `GET /v1/blocks/{id}/children`, 100 at a time, one more call for each block with `has_children` **[S: SDK, OpenAPI]**.
- Use Markdown for bodies: one call per row instead of many. Use blocks only for files and unknown parts **[A]**. Ask first whether bodies are wanted: it is one call per row, by far the slowest part **[A]**.
- **Comments:** `GET /v1/comments?block_id=…` gives **open** comments only **[S: OpenAPI]**, so resolved ones cannot be brought over by API **[A]**.

### Limits

| Limit | Value | Mark |
| --- | --- | --- |
| Per connection, Business and Enterprise | 600 requests a minute (average 10 a second) | [E] |
| Per connection, other plans | 180 requests a minute (average 3 a second) | [E] |
| Query of a data source | About 3 a second. One extract said so, another search did not find it. Assume it holds | [E] |
| Whole workspace | A further limit shared by all connections, by plan. Figure **not found** | [E] |
| Answer when hit | 429, code `rate_limited`, header `Retry-After` | [S: SDK] |
| `Retry-After` | Whole seconds; at most 60 for the connection limit, can be longer for the workspace limit | [E] |
| Overload | 529, code `service_overload`; treat like 429 | [S: SDK] |

Are the limits counted per connection and workspace, or per connection over all customers? **Not found**; the plan-based figures suggest per workspace. Check it: it decides how many customers can import at once **[A]**.

Rough time at 3 calls a second: 10,000 rows without bodies is about 100 calls, under a minute; with bodies about 10,000 calls, close to an hour **[A]**.

Other codes to handle: `unauthorized`, `restricted_resource`, `object_not_found`, `validation_error`, `conflict_error`, `internal_server_error`, `service_unavailable`, `gateway_timeout` **[S: SDK]**.

### Webhooks in one line

They exist (`page.created`, `page.properties_updated`, `page.deleted`, `page.undeleted`, `data_source.schema_updated` and more), signed in `X-Notion-Signature` with HMAC-SHA256 **[S: SDK]**; they carry ids, not values, and delivery is not guaranteed **[E]**, so polling stays the base **[A]**.

## 4. Settings worth bringing over

| Setting | How to read it | Worth it? | Mark for the facts |
| --- | --- | --- | --- |
| Tables, columns, types, descriptions | Data source | Yes, the core | [S: SDK] |
| Options with colour and order | Column definition. Colours: `default`, `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red`. The list order as display order is assumed | Yes | [S: SDK]; order [M] |
| Status groups | `groups` with `option_ids` | Yes: open, in progress, done. A status column on a deal table is a candidate for sales stages | [S: SDK]; use [A] |
| Views | `GET /v1/views?data_source_id=…` or `database_id=…`, then `GET /v1/views/{id}` for each. A view has `name`, `type`, `filter`, `sorts`, `quick_filters`, `configuration` (visible columns with width, `group_by`, date column of a calendar) | Yes, for table, board and calendar | [S: SDK] |
| Linked views | With `data_source_id` the list also gives linked views on other pages. The list holds only ids | Offer them, unticked | [E]; use [A] |
| Row templates | `GET /v1/data_sources/{id}/templates`: `id`, `name`, `is_default` | List names only | [S: SDK]; use [A] |
| Users | `/v1/users` | Yes, as people to invite. No role is given | [S: SDK] |
| Currency | Only through number formats | As a hint | [S: SDK]; use [A] |
| Workspace name, icon | Token answer | Yes | [S: SDK] |
| Time zone, language of the workspace | No field in the SDK's answers | Ask the person | [S: SDK, by absence] |
| Permissions, automations, button actions | No endpoint in the SDK that reads them for a database | List nothing; tell the customer | [S: SDK, by absence] |

`POST /v1/views/{id}/queries` runs a saved view and gives page ids, a `total_count` and `expires_at` **[S: SDK]**. It has the same 10,000 cap **[E]**. It is useful for "bring only what this view shows" **[A]**.

## 5. Mapping of every column type

JSON shapes: **[S: SDK]** for every row. Target types and notes: **[A]**. In a row each value sits under the column's name as `{id, type, <type>: value}`.

| Notion type | Value in words | Platform type | Notes |
| --- | --- | --- | --- |
| `title` | List of text pieces, each with `plain_text`, `href`, `annotations` | text | Join all `plain_text`. This is the record's name. It can be empty |
| `rich_text` | Same list | longText; text when all values are short | Joining loses bold and links. A mention is only its shown text |
| `number` | Number or null | number, or money when `format` is a currency | See below |
| `select` | One option (`id`, `name`, `color`) or null | choice | Match by option id |
| `status` | One option or null | choice | Keep the group as an extra property of the option if the platform has one; else tell the customer |
| `multi_select` | List of options | multiChoice | |
| `date` | Null, or `start`, `end`, `time_zone` | date, or dateTime if `start` has a time | A range needs a second field "<name> (end)". See below |
| `people` | List of users or groups | user when never more than one, else no direct home | Several people: ask for a main person, or keep the names as text. Match by email; unmatched ones are listed |
| `files` | List: `name`, and `file` or `external` | attachment | An external link may be a web page and not a file: then url or text |
| `checkbox` | true or false | boolean | |
| `url` | Text or null | url | Not always a valid address |
| `email` | Text or null | email | Validate |
| `phone_number` | Text or null | phone | Free text |
| `relation` | List of `{id}` (page ids) | reference when `limit` is 1, else multiReference | Second pass, after all tables are in. Links to rows not imported go in the report |
| `rollup` | `function`, and one of `number`, `date`, `array`, `unsupported` (the property endpoint adds `incomplete`) | No home as a live value | Offer a fixed copy as number, date or text. Off by default |
| `formula` | One of `string`, `number`, `boolean`, `date`, `unsupported` | No home as a live value | Offer a fixed copy. Put the `expression` in the report |
| `unique_id` | `prefix` (or null) and `number` | text, `PREFIX-number` | Useful as a visible old number. For matching use the page id |
| `created_time` | ISO time | dateTime | Set the record's created time if the loader can, else a field |
| `last_edited_time` | ISO time | dateTime | Usually not brought over |
| `created_by`, `last_edited_by` | One user | user | Usually not brought over |
| `place` | Null, or `lat`, `lon`, `name`, `address`, `aws_place_id`, `google_place_id` | text from `address`, else `name` | Coordinates have no home |
| `verification` | Null, or `state` (`verified`, `expired`, `unverified`), `date`, `verified_by` | No home | Offer choice for the state |
| `button` | Empty object | No home | Nothing to bring |
| `location`, `last_visited_time` | No value shape in the SDK | No home | Report if seen |
| any other type | unknown | No home | Keep the raw value in staging; report |
| Page body | Markdown text | longText, or a note on the record | Ask first |
| Page icon and cover | Emoji, file or link | No home | |
| Comments | Text pieces, author, time | Note on the record | Open ones only |

**Number formats.** `format` is a free text in the current SDK **[S: SDK]**; version 5.0.0 of the same package had this fixed list **[S: `@notionhq/client` 5.0.0]**:

- plain: `number`, `number_with_commas`, `percent`;
- currency: `dollar`, `australian_dollar`, `canadian_dollar`, `singapore_dollar`, `euro`, `pound`, `yen`, `ruble`, `rupee`, `won`, `yuan`, `real`, `lira`, `rupiah`, `franc`, `hong_kong_dollar`, `new_zealand_dollar`, `krona`, `norwegian_krone`, `mexican_peso`, `rand`, `new_taiwan_dollar`, `danish_krone`, `zloty`, `baht`, `forint`, `koruna`, `shekel`, `chilean_peso`, `philippine_peso`, `dirham`, `colombian_peso`, `riyal`, `ringgit`, `leu`, `argentine_peso`, `uruguayan_peso`, `peruvian_sol`.

These are names, not currency codes, so a table to ISO codes is needed, with a person's confirmation for `krona` (Swedish or Icelandic), `franc`, `dirham`, `riyal` and `dollar` **[A]**. Amounts are in main units and must be turned into minor units; the yen and others have none **[A]**. A percent is stored as a fraction: 0.25 shows as 25% **[M]**. An unknown format becomes number **[A]**.

**Dates.** Date only: `2026-03-05`. With time: ISO 8601 with an offset **[E]**. Notion's notes say `time_zone` is always null in answers and the zone shows as the offset, while the current reference speaks of a returned zone name **[E]**. Read both **[A]**. One column can mix rows with and without a time **[M]**: choose dateTime if any row has one, and treat the others as whole days **[A]**.

**Key for a second import:** the page `id`, stored with hyphens. In file names and web addresses it appears without them **[M]**; compare after removing hyphens **[A]**.

## 6. What the platform's owner must do before a live test

1. **Read the terms first.** The Developer Terms (address in section 8) say in section 3.1, clauses (c) and (h) as the extract numbers them, that the API may not be used to replicate or compete with Notion's services, or to build an integration that competes with or substantially replicates them **[E]**. They also bar scraping, reverse engineering, and training general AI models with the data **[E]**. The section was revised later **[E]**; the current wording was **not seen**. A CRM platform that moves a customer away from Notion is plausibly covered, so this needs a lawyer's reading or a written answer from Notion **[A]**.
2. Notion's customer agreement bars customers from using the service to build a competing product, but lets them export their data with the built-in export **[E3]** (a copy of version 4 on a file host, not Notion's own page). That supports the hand export as the safe way **[A]**.
3. Until point 1 is settled, build and offer only the file way, and keep the connected way behind its feature key **[A]**.
4. Create a Notion workspace for development. The workspace that is open when the connection is created becomes its development workspace for good **[E]**.
5. Create a **public connection** with installation scope "Any workspace"; set the redirect address, the capabilities of section 3, and keep the client id and secret **[E for scope; M for the rest]**. Which company details and links the form asks for: **not found**.
6. **Review:** a public connection can be used without being listed. A listing on the Marketplace needs a security review **[E]**. Whether unlisted connections have a cap on workspaces, or show a warning at sign-in: **not found**. Check with a second workspace **[A]**.
7. **Cost:** no fee for the API was found, and the limits table shows it works on all plans **[E]**. Free workspaces have a cap on blocks when several members share them **[M]**.
8. **Test workspace** with made-up data: every column type; a database with two data sources; a two-way relation; a relation to a table that is not shared; a row with 30 links; a table over 10,000 rows; archived and trashed rows; a guest in a people column; a Notion-hosted and an external file **[A]**.
9. **Export the same workspace by hand**, in English and in one other language, and correct section 2 **[A]**.

## 7. Official SDK and OpenAPI description

| Package | Version read | Licence | Use | Mark |
| --- | --- | --- | --- | --- |
| `@notionhq/client` (npm) | 5.35.2, published 14 December 2026 | MIT | Best source. Types per topic in `build/src/api-endpoints/*.d.ts`, version notes in `README.md`. It talks only through its own client, and our calls go through the gate, so read it for shapes | [S]; use [A] |
| `@notionhq/client` | 5.0.0 | MIT | Only for the number format list | [S] |
| `@notionhq/notion-mcp-server` (npm) | 2.7.0 | MIT | OpenAPI 3.1 in `scripts/notion-openapi.json`, on version `2025-09-03`: only part of the endpoints, no views. The package says it is no longer actively maintained | [S] |
| `@notionhq/custom-blocks` (npm) | 0.10.3 | MIT | Its docs list all 24 column types with value and filter support. For code inside Notion, not for the API | [S] |

A full official OpenAPI file for `2026-12-01`: **not found**.

## 8. Sources

All read on 21 December 2026.

**Opened (official packages, from registry.npmjs.org):**

- https://www.npmjs.com/package/@notionhq/client (5.35.2 and 5.0.0)
- https://www.npmjs.com/package/@notionhq/notion-mcp-server (2.7.0)
- https://www.npmjs.com/package/@notionhq/custom-blocks (0.10.3)
- https://www.npmjs.com/package/@notionhq/workers (0.9.15; looked through, nothing taken)

**Seen only as search extracts, Notion's own pages:**

- https://developers.notion.com/guides/get-started/upgrade-guide-2026-12-01, `…/upgrade-guide-2026-03-11`, `…/upgrade-guide-2025-09-03`
- https://developers.notion.com/reference/versioning, https://developers.notion.com/page/changelog, https://developers.notion.com/guides/resources/historical-changelog
- https://developers.notion.com/changelog/last-edited-time-is-now-rounded-to-the-nearest-minute
- https://developers.notion.com/guides/get-started/authorization, `…/public-connections`, `…/marketplace-listing`, `…/personal-access-tokens`
- https://developers.notion.com/guides/connections-and-tokens/internal-connections, `…/token-rotation`
- https://developers.notion.com/guides/mcp/build-mcp-client (hosted MCP only)
- https://developers.notion.com/reference/capabilities, `…/request-limits`, `…/pagination`, `…/status-codes`
- https://developers.notion.com/reference/post-search, `…/search-optimizations-and-limitations`
- https://developers.notion.com/reference/retrieve-a-database, `…/retrieve-a-data-source`, `…/query-a-data-source`, `…/property-object`, `…/page-property-values`, `…/property-item-object`
- https://developers.notion.com/guides/data-apis/query-large-data-sources, `…/working-with-databases`, `…/working-with-views`, `…/working-with-markdown-content`, `…/read-page-property-values`
- https://developers.notion.com/reference/list-views, `…/get-users`, `…/get-user`, `…/file-object`, `…/webhooks`, `…/webhooks-events-delivery`, `…/retrieve-page-markdown`
- https://www.notion.com/help/export-your-content, https://www.notion.com/help/back-up-your-data, https://www.notion.com/help/workspace-settings, https://www.notion.com/help/relations-and-rollups, https://www.notion.com/help/database-properties
- https://notion.notion.site/Developer-Terms-ba4131408d0844e08330da2cbb225c20

**Seen only as search extracts, not the vendor (export format, and the agreement):**

- Notion Master Subscription Agreement v.4, a copy at d7umqicpi7263.cloudfront.net
- https://help.obsidian.md/import/notion, https://forum.obsidian.md (two threads on Notion import)
- https://www.breeze.pm/articles/export-from-notion, https://jotura.io/guides/migrate-from-notion-to-markdown/, https://clonepartner.com/blog/export-data-from-notion
- https://backupnotion.to/guides/export-notion-database-to-excel, https://sync2sheets.com/blog/export-notion-database-to-excel/

**Not reached.** The vendor's sites are blocked by this machine's network settings, as tested before this work, and were not tried again: `developers.notion.com`, `www.notion.com`, `www.notion.so`, `notion.notion.site`, `api.notion.com`. Open these first when they can be reached: the Developer Terms, `request-limits`, `authorization`, and the export help page.
