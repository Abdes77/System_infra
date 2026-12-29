# TIMPVNS01 · What exists; the vendor facts, page by page

## Gate note

No code and no full `pnpm verify` in this step. The gate looks for the headings of "Done when", counts the facts that carry a page and a date, and runs
`node tools/verify.mjs --only check`.

**Reviewer.** Open the vendor's pages yourself (they are public, also as `.md`) and compare at least ten rows, first those marked "decides code" below. A fact without its page, or a "not stated" that a page does state, is a
finding. Then read "Plan changes needed" against the briefs TIMPVNS02 to TIMPVNS10.

## Outcome

Every later step can write a request or read an answer from one table in your report, `autobuild/reports/TIMPVNS01.md`, and knows which points no page states.

## Read

- autobuild/SPEC.md; docs/design/part-40-sources.md sections 2, 4, 5 and 7; docs/design/part-40-vendors/notion.md
- the vendor's documentation: index `https://developers.notion.com/llms.txt`; every page is also there as `.md`. Reading only: **no call to `api.notion.com`, no account, no key, no Notion connector or tool of any kind** (a
  connected workspace is private)
- packages/server/src/intake/sources/ (define.ts, run.ts), packages/server/test/intake/sources/kit.ts lines 60 to 195, packages/server/src/connectors/types/pipedrive.ts

- RULES.md names only the npm registry and GitHub as reachable. Since 24 December 2026 `developers.notion.com` and the page of the terms answer too, for reading. If a page does not open, write the value below with "not confirmed", as Q40.275 allows

## Owns

`- TIMPVNS01:` lines in docs/DECISIONS.md (a new section `## Final build, track TIMPVN` at its end); your report.

## Do not change

Any code, any other document. A brief of a later step that a fact contradicts is named under "Plan changes needed", not edited.

## Interfaces

The planner read the pages on 24 December 2026 and found the following. Read each page again, correct what differs, and give every row its page address and the date you read it. `D/` stands here for `https://developers.notion.com/`; **in your report write each address in full**, or the gate does not count the row.

**Requests** (decides code)
- Newest version `2026-12-01` (D/page/changelog, D/reference/changes-by-version). From it on, search and query give only the title of a page unless the properties are named. A person's `name` can be null.
- `filter_properties` stands in the **query string**, once per property, on `POST /v1/data_sources/{id}/query` and `POST /v1/search`; names or ids. Search skips an id it does not know; what a query does with one is not said outright.
- Property ids arrive URL-encoded (`f%5C%5C%3Ap`) and are passed on as they are, never encoded again (D/reference/property-object). The name property has the id `title`; other ids are short texts or UUIDs.
- Query body: `filter, sorts, start_cursor, page_size, archive_status, result_type`; no other member. `archive_status` `active` (default), `archived`, `all`; pages in the trash never come from a query. `result_type` `page` leaves
  out the data sources a wiki holds. Search body: `query, sort, filter {property:'object', value:'page'|'data_source', in_trash?}, start_cursor, page_size`.
- `page_size` 1 to 100, default 100; a page may hold fewer rows although more follow; cursors are opaque; filter and sort stay the same between pages (D/reference/pagination).
- `sorts: [{timestamp:'created_time', direction:'ascending'}]`; filter `{timestamp:'created_time', created_time:{on_or_after:…}}`, one operator each, joined by `and`, at most two levels; compared to the millisecond.
- Times are cut to the minute (historical changelog, 28 June 2021: "rounded down"); one example shows an offset and seconds, so read any ISO time.

**Ends and cuts** (decides code)
- A query ends at 10,000 results: `has_more` false and, **on every page of the capped result**, `request_status {type:'incomplete', incomplete_reason:'query_result_limit_reached'}`; the member is optional otherwise. The vendor's way on:
  a new query from the last `created_time`, sorted by it; more than that in one minute cannot be split by time (D/guides/data-apis/query-large-data-sources).
- In a row: a relation holds up to 25 links, `has_more: true` says there are more; people beyond 25 "may be omitted" without a sign; title and text hold up to 25 mentions; a formula over more than 25 links counts 25. The rest comes from
  `GET /v1/pages/{page}/properties/{property}`: a list for title, rich_text, people, relation and rollup, else one `property_item` (D/reference/page-property-values, property-item-object).
- A column that is a relation to a table that is not shared **is left out** of the data source's answer; in rows such a relation can also stand there empty, and formulas and rollups over it be incomplete (D/reference/retrieve-a-data-source, page-property-values).
- Search is no complete inventory, lags, and shifts while it is paged (D/reference/search-optimizations-and-limitations).

**Limits and refusals** (decides code)
- Per connection 180 requests in 60 s (600 on Business and Enterprise), a second budget per workspace without a figure, and **about 3 data source queries a second on every plan**. 429 `rate_limited` with `Retry-After` in seconds (may be over 60 for
  the workspace) and `additional_data.rate_limit_reason`; `public_api_request_blocked` never ends by waiting (D/reference/request-limits).
- Codes: 400 `invalid_json, invalid_request_url, invalid_request, invalid_grant, validation_error, missing_version, invalid_beta`; 401 `unauthorized`; 403 `restricted_resource`; 404 `object_not_found` (also: not shared); 409 `conflict_error`; 429; 500
  `internal_server_error`; 502 `bad_gateway`; 503 `service_unavailable`, `database_connection_unavailable`; 504 `gateway_timeout`; 529 `service_overload` (D/reference/status-codes). A 503 of a query advises a smaller `page_size`.

**Shapes**
- `GET /v1/databases/{id}`: `title`, `data_sources [{id,name}]`. `GET /v1/data_sources/{id}`: `title`, `parent {type:'database_id', database_id}`, `properties` by **name**, each `{id,name,type,<type>:{…}}`. The schema also knows `button`, `place`, `verification` with `{}`.
- `GET /v1/users`: no guests, groups or agents; 403 without the user capability; e-mail only with the e-mail capability. A people value can hold `{object:'group', id, name}`. `GET /v1/users/me`: `bot.workspace_id`, `workspace_name`; needs a content
  capability. A personal access token cannot list users.
- Values of formula, rollup, files, unique_id, place, date: from D/reference/page-property-values; copy one example of each into the report. A file's address is valid for one hour.

**Not stated on the pages read** (heading `## Not stated`; look once more, then keep the safe choice beside it): how many properties or characters one address may hold (our own limit: 100 ids and 6,000 characters); how an encoded id is
written in the query string (as it arrived); which characters a property id or a cursor can hold (ids: what `encodeURIComponent` leaves or makes; cursors, "opaque strings": printable ASCII without braces, brackets, quotes, backslash and `://`, at most 2,048 characters, anything else ends the read); how long a cursor lives (400 with a cursor means read again); the order of rows with the same time (two things rest on it: one chain of cursors gives each row once; and for tables with more than 100 columns, that queries that differ only in their properties give ties in the same order, else the read ends `refused`); whether
`request_status` is always there (missing means complete); whether a public connection has one budget per workspace; whether `time_zone` is ever filled in an answer.

**Terms** (heading `## Terms`). Developer Terms, "Last Updated: April 2, 2026", `https://www.notion.so/Developer-Terms-ba4131408d0844e08330da2cbb225c20`, linked from D/page/changelog. 3.1 "You may not": (c) use the API to replicate or compete with the
Services; (h) develop an Integration that competes with them; (l) "solicit or receive End User tokens, credentials, or Bot tokens from End User". A pasted token is what (l) names. If the page opens, compare the words; if not, say that they were read
on 24 December 2026 by the planner's helper. Nothing changes in what is built: fake only, key off, no app, no live run.

The page of a row names its parent: `{type:'data_source_id', data_source_id, database_id}` (D/reference/parent-object). Number formats are names (D/reference/property-object); no page says which currency `dollar` is.

**What exists** (heading `## What exists`): the one-line places a source and a connector need, with file and line: types/index.ts, sources/index.ts, features.ts, contract.test.ts (list and title), both `registry.test.ts`, the
catalogs, `.env.example`; whether TIMPVH is in the code (`sources: ['import']` in registry.ts); what `git log` says of other vendor tracks in the same files.

**Size.** The report stays under about 15 KB, one line per fact: seven later steps read it.

## Done when

- the report has the headings `## What exists`, `## Notion facts`, `## Not stated`, `## Terms`, `## Plan changes needed` (with "none" where nothing is)
- `## Notion facts` is one or more tables with at least 25 rows, each `| fact | page address | date read |`, and covers everything above; quotes are short
- `## Terms` names 3.1(c), 3.1(h), 3.1(l), April 2, 2026 and the address
- `node tools/verify.mjs --only check` exits 0

## Out of scope

The fake, the connector, any call to the vendor's API.
