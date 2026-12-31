STATUS: DONE

Step TIMPVNS01. Vendor pages read 2026-12-24 as `.md`; no call to `api.notion.com`, no account, key or connector. Only `docs/DECISIONS.md` (new section at the end) and this report changed. No code, no full verify (gate note).

## Done when

- Headings `## What exists`, `## Notion facts`, `## Not stated`, `## Terms`, `## Plan changes needed`: below.
- `## Notion facts`: 51 rows, each with full address and date.
- `## Terms`: names 3.1(c), 3.1(h), 3.1(l), April 2, 2026 and the address.
- `node tools/verify.mjs --only check`: run before this report was written, exit 0 (all checks passed).

Deviations: the report is about 19 KB, over the "about 15 KB" of the brief, of which 3 KB are the full addresses the gate wants; no fact was dropped for size. Rule 14: nothing generic implemented, no search for code.
Skipped: none (the live check belongs to TIMPVNS09 and TIMPVNS10).

## What exists

- Connector registration: `packages/server/src/connectors/types/index.ts:11` (`import './pipedrive.ts';`); no Notion connector.
- Source registration: `packages/server/src/intake/sources/index.ts:6` (below the comment "a track adds its own below this line").
- Feature key: `packages/config/src/features.ts:408` (`intake.pipedrive`, entry 407 to 411); add `intake.notion` after it.
- Contract test: `packages/api-contract/test/contract.test.ts:205` (long title) and `:291` (list).
- Lists: `packages/server/test/connectors/registry.test.ts:25` (`KEYS`, `'pipedrive'` at 34). Source list: `packages/server/test/intake/sources/registry.test.ts:7` (`KEYS`, `'pipedrive'` at 10).
- Catalogs: `packages/i18n/locales/en.json:2367` namespace `connectors`, `pipedrive` at 2597; `ar-XB.json` is generated (`pnpm i18n:test-language`).
- `.env.example:297-298`: the Pipedrive live token; Notion's goes after it.
- `docs/HUMAN_TODO.md`: 12.TIMP-1 (line 1390) covers Notion's terms; **TIMPVN-1 does not exist yet** (TIMPVNS10 writes it).
- TIMPV1 (runner, kit, Pipedrive) is in `origin/main`. **TIMPVH is not in the code**: `connectors/registry.ts` has no `sources` member on operations (claimed by chain f only).
- Call gate: `connectors/call.ts` has `readError` (line 121, 253); the runner's `callVendor` (`intake/sources/run.ts:326-350`) passes on code and status only.
- Other vendor tracks in these files: none merged besides TIMPV1. `origin/claude/final-build-timpvg` (Google) and `-timpvm` (Microsoft) add lines to `types/index.ts`, `sources/index.ts`, `features.ts`, `contract.test.ts`, both `registry.test.ts`, `en.json`, `.env.example`: a later merge keeps both sides. timpvg also changes how `call.ts` cleans outputs.

## Notion facts

### Requests (decides code)

| fact | page address | date read |
|---|---|---|
| Newest version `2026-12-01` | https://developers.notion.com/page/changelog | 2026-12-24 |
| From it on, search and query give only the title unless `filter_properties` names the properties | https://developers.notion.com/reference/changes-by-version | 2026-12-24 |
| From it on, a person's `name` is `null` when they have none | https://developers.notion.com/guides/get-started/upgrade-guide-2026-12-01 | 2026-12-24 |
| `Notion-Version` header is required; missing is 400 `missing_version` | https://developers.notion.com/reference/status-codes | 2026-12-24 |
| `POST /v1/data_sources/{id}/query?filter_properties=a&filter_properties=b`: once per property, names or ids | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |
| Query answers `validation_error` for a name or id that is not in the schema (the plan said unstated) | https://developers.notion.com/guides/get-started/upgrade-guide-2026-12-01 | 2026-12-24 |
| `POST /v1/search` takes `filter_properties` the same way; it skips a name or id a page lacks; data source results always carry the full schema | https://developers.notion.com/reference/post-search | 2026-12-24 |
| Property ids are URL-encoded (`f%5C%5C%3Ap`): "Pass the returned ID as-is"; "Don't encode it a second time" (said for SDK and API path). Short strings or UUIDs. The Name property "always has the ID `title`" | https://developers.notion.com/reference/property-object | 2026-12-24 |
| But: "Synced data sources use a different ID" for the title; read it from the data source. Synced pages also return `_external_object_url`, not in the schema, kept when `filter_properties` is sent | https://developers.notion.com/guides/get-started/upgrade-guide-2026-12-01 | 2026-12-24 |
| Query body: `sorts, filter, start_cursor, page_size, archive_status, result_type`, plus deprecated `is_archived`; `additionalProperties: false`. `archive_status`: `active` (default), `archived`, `all`; trashed pages never come back ("Trashed pages remain excluded") | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |
| `result_type`: `page` or `data_source`; only wikis hold data sources as results. A result may be partial (`{object:"page", id}` only) | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |
| Search body: `query`, `sort` (`{timestamp:"last_edited_time",direction}` or `{property:"relevance"}`), `start_cursor`, `page_size`, `filter` (`{property:"object", value:"page"\|"data_source", in_trash?}` or `{in_trash}`); nothing else | https://developers.notion.com/reference/post-search | 2026-12-24 |
| `page_size` 1 to 100, default 100 ("most list endpoints"); a page may hold fewer although more remain; pass `next_cursor` unchanged; same filters and sort between requests | https://developers.notion.com/reference/pagination | 2026-12-24 |
| Cursors are opaque strings: "do not parse, modify, or validate"; they "may change in length, format, or structure at any time" and are not to be stored beyond passing them back | https://developers.notion.com/reference/versioning | 2026-12-24 |
| A query's cursor is a string, not only a UUID, since April 22, 2026 (the schema on reference/post-search still says `format: uuid`) | https://developers.notion.com/page/changelog | 2026-12-24 |
| Without a sort no order is promised; the same `archive_status` on every page of a query | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |
| `sorts:[{timestamp:"created_time"\|"last_edited_time", direction:"ascending"}]` | https://developers.notion.com/reference/sort-data-source-entries | 2026-12-24 |
| Filter `{timestamp:"created_time", created_time:{on_or_after:…}}`; one operator per condition, else `validation_error`; compared to the millisecond; no zone means UTC. Compound `and`/`or`: "Nesting is supported up to two levels deep" | https://developers.notion.com/reference/filter-data-source-entries | 2026-12-24 |
| `last_edited_time`, `created_time` are "rounded down to the closest minute" (June 28, 2021) | https://developers.notion.com/guides/resources/historical-changelog | 2026-12-24 |
| `created_time` is stored to the minute | https://developers.notion.com/guides/data-apis/query-large-data-sources | 2026-12-24 |
| Times may carry an offset and seconds (example `2021-10-07T14:42:00.000+00:00`): read any ISO time | https://developers.notion.com/guides/resources/historical-changelog | 2026-12-24 |

### Ends and cuts (decides code)

| fact | page address | date read |
|---|---|---|
| A query ends at 10,000 results: `has_more` false, and "every response page served from the capped result" has `request_status {type:"incomplete", incomplete_reason:"query_result_limit_reached"}`. `request_status` is optional in the schema; `type` is `complete` or `incomplete` | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |
| Way on: new query `created_time` on_or_after the last row, sorted ascending, drop repeats; over 10,000 rows in one minute cannot be split by time | https://developers.notion.com/guides/data-apis/query-large-data-sources | 2026-12-24 |
| In a row a relation holds up to 25 links, `has_more: true` says more; people beyond 25 "may be omitted"; title and rich_text up to 25 mentions (not a length limit) | https://developers.notion.com/reference/page-property-values | 2026-12-24 |
| A formula over a relation with more than 25 links evaluates only 25; layered rollups may be wrong | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |
| `GET /v1/pages/{page}/properties/{property}` (`start_cursor`, `page_size`): a `list` for title, rich_text, people, relation, rollup, else one `property_item`; `next_url` is nested in `property_item` | https://developers.notion.com/reference/property-item-object | 2026-12-24 |
| There a missing page or property, or no access to the page, is a 404; missing capabilities are a 403 | https://developers.notion.com/reference/retrieve-a-page-property | 2026-12-24 |
| A rollup there is `incomplete` until the last page; a calculated one (e.g. sum) returns relation items; `show_original` has `type:"array", array:[]`, its values stand in `results`; `show_unique, unique, median, count_per_group, percent_per_group` give `unsupported` | https://developers.notion.com/reference/property-item-object | 2026-12-24 |
| A formula or rollup can be `{type:"unsupported", unsupported:{}}`; asking again does not help | https://developers.notion.com/reference/page-property-values | 2026-12-24 |
| Properties based on relations to a data source that is not shared "will not be included" in the data source answer | https://developers.notion.com/reference/retrieve-a-data-source | 2026-12-24 |
| Such access gaps can also leave relation values empty and formulas and rollups incomplete in rows | https://developers.notion.com/reference/page-property-values | 2026-12-24 |
| Search is no complete inventory, lags (new shares, trash) and "can change as you paginate"; matches titles only | https://developers.notion.com/reference/search-optimizations-and-limitations | 2026-12-24 |

### Limits and refusals (decides code)

| fact | page address | date read |
|---|---|---|
| Per connection 180 requests per 60 s; 600 on Business and Enterprise; then `Retry-After` is at most 60. Data source query: "about 3 requests per second per connection". A second budget per workspace, shared by all its connections, no figure; `Retry-After` can exceed a minute | https://developers.notion.com/reference/request-limits | 2026-12-24 |
| 429 `rate_limited`, `Retry-After` whole seconds, repeated as string `additional_data.retry_after`; 529 `service_overload` retried the same way | https://developers.notion.com/reference/request-limits | 2026-12-24 |
| `additional_data.rate_limit_reason`: `public_api_request_rate_limit, public_api_space_request_rate_limit, public_api_endpoint_rate_limit, mcp_tool_rate_limit, collection_router_too_many_requests, collection_router_upstream_429, public_api_request_blocked` (never ends by waiting); others possible | https://developers.notion.com/reference/request-limits | 2026-12-24 |
| 400 `invalid_json, invalid_request_url, invalid_request, invalid_grant, validation_error, missing_version, invalid_beta`; 401 `unauthorized`; 403 `restricted_resource`; 404 `object_not_found` (also: not shared); 409 `conflict_error`; 429; 500 `internal_server_error`; 502 `bad_gateway`; 503 `service_unavailable, database_connection_unavailable`; 504 `gateway_timeout`; 529 | https://developers.notion.com/reference/status-codes | 2026-12-24 |
| A query's 503 (`additional_data.retry_guidance`) advises backoff and a smaller `page_size`; its schema also lists 406 `row_limit_exceeded` and more codes for 403, 404 and 409 than the row above: go by the status | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |

### Shapes

| fact | page address | date read |
|---|---|---|
| `GET /v1/databases/{id}`: `title` (rich text), `parent` (page, block, workspace, or database in wikis), `data_sources [{id,name}]` (at most 100) | https://developers.notion.com/reference/retrieve-database | 2026-12-24 |
| `GET /v1/data_sources/{id}`: `title` (rich text), `properties` keyed by **name**, each `{id,name,type,<type>:{…}}`, plus `database_parent`, `in_trash`. A data source's `parent` is `{type:"database_id", database_id}`; externally synced ones may be `{type:"data_source_id", data_source_id, database_id}` | https://developers.notion.com/reference/data-source | 2026-12-24 |
| A row: `object, id, created_time, last_edited_time, in_trash, is_archived, is_locked, url, public_url, parent, properties, icon, cover, created_by, last_edited_by`; no `archived` | https://developers.notion.com/reference/query-a-data-source | 2026-12-24 |
| A row's `parent`: `{type:"data_source_id", data_source_id, database_id}` | https://developers.notion.com/reference/parent-object | 2026-12-24 |
| Schema of `button` is `{}` (response only), `place` `{}`; `verification` `{}` (response only). Number `format` is a name (`number`, `dollar`, `euro`, `krona`, `franc`, `dirham`, `riyal`, `bitcoin`, …); no page says which currency `dollar` is | https://developers.notion.com/reference/property-object | 2026-12-24 |
| New members of an answer come on every version without notice: "Ignore unknown response fields" | https://developers.notion.com/reference/versioning | 2026-12-24 |
| Relation schema: `data_source_id, database_id, limit, type single_property\|dual_property` | https://developers.notion.com/reference/property-object | 2026-12-24 |
| `GET /v1/users`: no guests, Custom Agents or permission groups; 403 without the user information capability; a personal access token cannot list users | https://developers.notion.com/reference/get-users | 2026-12-24 |
| E-mail (`person.email`) only with the "with email addresses" capability | https://developers.notion.com/reference/capabilities | 2026-12-24 |
| `GET /v1/users/me` needs a content, property or comment capability; `bot.workspace_id` (text), `bot.workspace_name` (text or null) | https://developers.notion.com/reference/get-self | 2026-12-24 |
| A people value can hold `{object:"group", id, name}` (`name` can be null) beside `{object:"user", id}`; `number` and `prefix` of a `unique_id` can each be null | https://developers.notion.com/reference/page-property-values | 2026-12-24 |
| Date value `{start,end,time_zone}`: `time_zone` is "An IANA time zone" or null; left out in a write it returns as `null` | https://developers.notion.com/reference/page-property-values | 2026-12-24 |
| Older and not repeated there: "The public API will always return the `time_zone` field as `null`", with offsets in `start`/`end` (December 14, 2021) | https://developers.notion.com/guides/resources/historical-changelog | 2026-12-24 |
| A Notion-hosted file has `type:"file"`, a URL and `expiry_time`; the URL is valid one hour; external files never expire | https://developers.notion.com/reference/file-object | 2026-12-24 |

Value examples (https://developers.notion.com/reference/page-property-values, read 2026-12-24):

```json
{"type":"formula","formula":{"type":"number","number":16}}
{"type":"rollup","rollup":{"type":"number","number":8,"function":"sum"}}
{"type":"files","files":[{"name":"Project brief.pdf","type":"external","external":{"url":"https://example.com/project-brief.pdf"}}]}
{"type":"unique_id","unique_id":{"number":42,"prefix":"TASK"}}
{"type":"place","place":{"lat":37.7749,"lon":-122.4194,"name":"San Francisco","address":null,"aws_place_id":null,"google_place_id":null}}
{"type":"date","date":{"start":"2026-09-15","end":null,"time_zone":null}}
```
Formula result types: `string, number, boolean, date, unsupported`. A verification value: `{"state":"verified","date":{…},"verified_by":{…}}` (`verified|unverified|expired`).

## Not stated

Looked again (pages and the site's search). The safe choice stands beside each.

- Longest address, or how many `filter_properties` a query may hold: our limit 100 ids and 6,000 characters. The same parameter of `GET /v1/pages/{id}` has `maxItems: 100` (https://developers.notion.com/reference/retrieve-a-page); the schemas of query and search name none.
- How an encoded id is written in a query string: "as-is, don't encode again" is said for SDK and API path only. Send as it arrived; the live check proves it.
- Which characters a property id or cursor can hold: ids what `encodeURIComponent` leaves or makes; cursors printable ASCII without space, quotes, backslash, braces, brackets and `://`, at most 2,048, else the read ends. This is our guard against the vendor's advice (row on cursors): should cursors grow, reads end `bad_answer`.
- Cursor lifetime: a 400 on a request with a cursor means read again (the changelog of April 22, 2026 names `400 validation_error` "The start_cursor provided is invalid"), also after a stop in which our state kept the cursor.
- Order of rows with the same time, also between queries that name different properties: assume one chain of cursors gives each row once; disagreeing column groups end `refused`. Order that is not promised may change without a version (page on versioning).
- Whether an ordinary answer always carries `request_status`: missing means complete.
- Whether a public connection's per-connection budget is per installed workspace: pace for one budget.
- Largest `page_size` of search (schema has no maximum; pagination says 100 for "most" lists): use 100.
- Whether `time_zone` is ever filled in an answer today: the statement of 2021 and today's reference do not say the same (rows above); keep converting it if it comes.
- A 414 for a long address: no page names it.

## Terms

Developer Terms, "Last Updated: April 2, 2026", https://www.notion.so/Developer-Terms-ba4131408d0844e08330da2cbb225c20 (linked from https://developers.notion.com/page/changelog, whose entry of April 2, 2026 says they were updated; read 2026-12-24).

The address answers 200 but with a script shell without the text, so **the clause words were not compared here**; they were read on 24 December 2026 by the planner's helper. 3.1 "You may not": **3.1(c)** use the API to replicate or compete with the Services; **3.1(h)** develop an Integration that competes with them; **3.1(l)** "solicit or receive End User tokens, credentials, or Bot tokens from End User". A pasted token is what 3.1(l) names. Nothing changes in what is built: fake only, key off, no app, no live run.

## Plan changes needed

The briefs hold. These are corrections of detail; none changes a "Done when".

- TIMPVNS02: an unknown property id in a query as 400 `validation_error` is confirmed vendor behaviour. The vendor also knows the body member `is_archived` (deprecated); refusing it, as the brief's rule does, stays right because we never send it.
- TIMPVNS04: the title's id is not always `title` (synced data sources); assume it nowhere (the brief does not). Whether `time_zone` comes back filled stays open; keep the rule for a zone. A group's `name` can be null. A partial result (`object` and `id` only) has no `created_time`, so by the brief it throws (`bad_answer`): keep, the connector requires content reading.
- TIMPVNS06: add a synced table whose title id is not `title`, rows carrying an extra `_external_object_url` property that is not in the schema (ignored), and on the property endpoint a calculated rollup that returns relation items, and one with `unsupported`.
- TIMPVNS07: `objects` phase 1 takes `parent.database_id` for both parent types (`database_id` and `data_source_id`). When filling a rollup gap from `import_values`, items are only the rollup's values for an array rollup; `property_item.rollup` of type `incomplete` or `unsupported` leaves the gap.
- TIMPVNS03: the head names our cursor pattern as a guard the vendor advises against; the code maps refusals by status, so the codes only the schemas list need nothing.
- TIMPVNS09: "what a query answers for an unknown property id" is now documented and stays as a check; "whether `time_zone` is ever filled" stays open; add the longest cursor seen.
- TIMPVNS10: the terms line must say the clause words come from the planner's helper; only date and address are confirmed by the changelog.
- TIMPVNS05, TIMPVNS08: none.
