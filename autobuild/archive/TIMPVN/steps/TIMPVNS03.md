# TIMPVNS03 · The connector `notion`, its feature key and labels

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate runs your tests, a type check of your test, the count of lines in the two shared tests, the words of the head, and the phases as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`.
When all of that passes, the full verify **once, last, in the background, with nothing beside it**: `node autobuild/steps/gate.mjs full TIMPVNS03 > .tmp/full.txt 2>&1`, 20 to 70 minutes; wait at most ten minutes on one command. It cleans the test database, runs `pnpm verify` to its end, keeps the results and prints `Verify: exit <n> in <s> s`.
Put that line at the start of a line of your report. The gate (`gate.mjs proof`) wants exit 0, at least 63,000 tests, your test in it, and the shared files it lists unchanged since. If only tests outside the track fail by time, run them alone, repeat the run once, name both runs; a second failure is
reported (`STATUS: BLOCKED`), never repaired by a raised limit.

**Reviewer.** You did not see the work. Try to make an operation send anything but the requests below: every input, hostile property ids, cursors and times. Read the head against the terms. A change of yours to a file that gate.mjs lists as shared asks for the full run again; any other needs only the step's tests and the phases.

## Outcome

A connection with a pasted token can read Notion through eight fixed operations and can do nothing else. The key `intake.notion` exists and is off.

## Read

- autobuild/SPEC.md Q40.275, Q40.276, Q40.280; autobuild/reports/TIMPVNS01.md, headings "Notion facts", "Not stated", "Terms"; docs/design/part-40-sources.md section 4 "In the connector file"
- packages/server/src/connectors/types/pipedrive.ts (the pattern: `only`, `whole`, `textLike`, `POLICY`, `readAnswer`), registry.ts; packages/server/test/intake/sources/pipedrive-connector.test.ts
- docs/HOWTO.md "Add a connector", "Add a feature key", "Add a source to read from"

## Owns

- packages/server/src/connectors/types/notion.ts (new) and one line `import './notion.ts';` in types/index.ts
- packages/server/src/intake/sources/notion-ids.ts (new, below)
- packages/server/test/intake/sources/notion-connector.test.ts (new; it answers itself, not with the fake of TIMPVNS02)
- added lines: `intake.notion` in packages/config/src/features.ts after `intake.pipedrive` ("off unless granted"); `connectors.notion` in packages/i18n/locales/en.json, then `pnpm i18n:test-language`; `'notion',` in `KEYS` of packages/server/test/connectors/registry.test.ts; in
  packages/api-contract/test/contract.test.ts the key in the list **and** in the long title (2 lines added, 1 removed)
- `- TIMPVNS03:` lines in docs/DECISIONS.md, one for the contract test with its reason

## Do not change

`call.ts`, `registry.ts`, packages/egress, the other files of intake/sources, other connectors. If a merge brought other vendors' lines, keep them.

## Interfaces

Entry `notion`: `hosts: { fixed: ['api.notion.com'] }`, secret `token` (label "Internal integration token"), headers `Authorization: Bearer {{secret:token}}` and `Notion-Version: 2026-12-01`, a constant. Feature `intake.notion`. `test` is `current_user`, a separate operation beside
`import_account`. All come from `notionOperations({ host, header })`, exported, so that TIMPVO can add an entry with a sign-in. If TIMPVH is in main when you build (`sources` on an operation in registry.ts), every `import_*` has `sources: ['import']`; else nothing.

| Operation | Input | Request |
| --- | --- | --- |
| `import_search` | `what` `data_source`\|`page`, `size`, `cursor?` | `POST /v1/search`, body `filter {property:'object', value}`, `sort {timestamp:'last_edited_time', direction:'ascending'}`, `page_size`, `start_cursor?` |
| `import_database` | `database` | `GET /v1/databases/{id}` |
| `import_data_source` | `data_source` | `GET /v1/data_sources/{id}` |
| `import_page` | `data_source`, `properties` (ids joined by `,`), `size`, `cursor?`, `created_from?`, `edited_from?` | `POST /v1/data_sources/{id}/query?filter_properties=…`, once per id |
| `import_values` | `page`, `property`, `cursor?` | `GET /v1/pages/{id}/properties/{property}?page_size=100` |
| `import_users` | `cursor?` | `GET /v1/users?page_size=100` |
| `import_account`, `current_user` | none | `GET /v1/users/me` |

- The body of `import_page` is always `{ sorts: [{timestamp:'created_time', direction:'ascending'}], archive_status: 'all', result_type: 'page', page_size }`, plus `start_cursor`, plus `filter: { and: [edited, created] }` with the one or two `on_or_after` bounds that were given. No other body exists.
- **Checks before a request:** ids `^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`, the whole text; `size` 1 to 100; times `YYYY-MM-DDTHH:MM:00.000Z`; cursors 1 to 2,048 characters of printable ASCII without space, quotes, backslash and `{}[]`, and without `://` (in a query they are encoded); unknown members refused (`only`).
- **`notion-ids.ts`**, pure and without imports from the connectors, used by the connector, the cells and the source (as pipedrive.ts here imports answer.ts there). `isPropertyId`: `^(?:[A-Za-z0-9_~.!'()*-]|%[0-9A-Fa-f]{2}){1,200}$`; decoded: valid UTF-8, no control character, and split at `/` and `\` no part that is `.` or `..`. `%2F` and `%5C` themselves are
  good (the vendor's own example is `f%5C%5C%3Ap`). A `:` can never stand bare in one. `uuidOf(text)`: lower case with hyphens, or null. `groupsOf(ids)`: at most three groups of at most `PROPERTIES_PER_CALL` 100 ids and `QUERY_CHARS` 6,000 characters of `filter_properties=…&`, and `left`, the ids that fit into none
- Property ids go into path and query **as they arrived**, never through an encoder again: build the query as text. Test that the address that leaves holds `%3AUP%3C` and not `%253AUP…`. More than one group's worth is refused (`too_many_properties`): the vendor states no limit, this is ours.
- `policy: { timeoutMs: 3_000, maxResponseBytes: 4_194_304 }` on every operation: four calls a page within the runner's 12,000 ms. `output: []`.

**Answers**, through `readAnswer`; anything else is `bad_answer`:
- lists (search, page, users, values) give `{ rows, next, capped }`: `results` a list of objects; `has_more` a boolean. `has_more: true` needs a good `next_cursor`; false gives `next: null`, but a `next_cursor` that is there is checked all the same (null or a good cursor). A foreign address there is `bad_answer`
- `capped` is true when `request_status` has the type `incomplete` or any `incomplete_reason`; missing or null means complete; an unknown type is `bad_answer`. A capped search or list of users is `bad_answer`
- `import_values` gives in addition `item`: a list as `rows`, or the one `property_item`; `property_item.next_url` is never read; and `rollup`: null, or for a rollup the text of `property_item.rollup.type` (`array`, `number`, `date`, `incomplete`, `unsupported`; any other text is handed on, no text is `bad_answer`), since the items alone do not say what they are.
  A `property_item.id` other than the one asked for is `bad_answer`, and so is one of an item, **except for the items of a rollup**: they are the related column's values or links, and no page says whose id they carry
- `import_database` and `import_data_source` give the object, `object` checked and its id equal to the one asked for (compared without hyphens); `import_account` `{ id, label }` from `bot.workspace_id` and `workspace_name`, null where missing
- **members nobody asked about are ignored**, never `bad_answer`: the vendor adds some without notice
- an empty 204 or 304: lists give `{ rows: [], next: null, capped: false, empty: true }`, the others `bad_answer`
- refusals: 401 `signed_out`, 403 `not_allowed`, 404 `not_found`, 429 `rate_limited`, 5xx with 529 and timeouts `unavailable`, other 4xx (406 `row_limit_exceeded` among them) `refused`, by the status alone and with it, as the house does it. The vendor's `code` and `message` go nowhere. `Retry-After` and the reason of a 429 could be read here by an operation's `readError`, but the runner drops that detail (`callVendor` in run.ts passes on code and status only): say so in the head, build no `readError`, and name the missing line of run.ts, a file of TIMPV1, as a finding for the orchestrator in your report

**The head of the file** (its first 60 lines): what was confirmed and from which pages, "Not stated" of TIMPVNS01 with what the code does if it is wrong, the characters allowed in ids and cursors among them, and that **our cursor pattern goes against the vendor's advice** ("do not parse, modify, or validate"; length and format may change at any time): it is a guard, and if cursors grow or change, reads end `bad_answer` and this is the line to look at; that nothing was tried against Notion; and **the terms**: Developer Terms, last updated April 2, 2026, read in a browser on 24 December 2026: clause 3.1(l) forbids to "solicit or receive End User tokens, credentials, or Bot tokens from End User", which a pasted token is,
and 3.1(c) and 3.1(h) bar competing use (words in the brief of TIMPVNS10); so the key stays off, nothing is run live, until the owner's line TIMPVN-1 in docs/HUMAN_TODO.md is ticked. The code check `no-crm-code` refuses the words deal, contact, company and companies in `packages/*/src`: write around them, never build them from parts.

## Done when

- describes `registered`, `import_search`, `import_database`, `import_data_source`, `import_page`, `import_values`, `import_users`, `import_account`, `current_user`, `refuses`, `errors`, `secrets`, `only reading`, each outermost: the name, or the name, a space and more
- `ids` is part of `refuses`: `isPropertyId`, `uuidOf` and `groupsOf` with 100, 101, 300 and 301 ids and with ids of 60 and 200 characters
- per operation the exact address, headers and body through the real gate, the output, an empty 204; every refused input makes no request; every status of "Notion facts" has its code; feature off gives `connector_off`
- the table of ends: `has_more` missing, true with null, false with a cursor, false with a foreign address, `incomplete` with and without reason, a reason beside `complete`, unknown type, status missing; for `import_values` each `rollup` type, items of a rollup with another id, and an unknown member in every answer
- a planted token in a refusal, in names and in `next_cursor` is in no output
- shared lists as above; three phases pass; last the full run

## Out of scope

A sign-in (TIMPVO), the source, any call to Notion.
