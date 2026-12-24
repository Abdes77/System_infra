# TIMPVNS03 · The connector `notion`, its feature key and labels

## Gate note

`pg_ctlcluster 16 main start`, then `node tools/db/ensure.mjs`. The gate runs your tests, a type check of your test, the count of lines in the two shared tests, the words of the head, and the phases as
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)` and `node tools/verify.mjs --only check`.
When all of that passes, the full verify **once, last, in the background, to its end** (20 to 70 minutes; wait at most ten minutes on one command), with nothing beside it:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/notion.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/notion-verify-TIMPVNS03.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
cp .tmp/verify/vitest.json .tmp/notion-verify-TIMPVNS03.json
```

Write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: at least 63,000 tests, none failed, your test in it, the shared files unchanged since. If only tests outside the track fail by time, run them alone, repeat the run once,
name both runs. A second failure is reported (`STATUS: BLOCKED`), never repaired by a raised limit. Steps TIMPVNS02 and TIMPVNS04 may run at the same time: touch none of their files.

**Reviewer.** You did not see the work. Try to make an operation send anything but the requests below: every input, hostile property ids, cursors and times. Read the head against the terms. No full run unless you change a file of the first command above; then the run again.

## Outcome

A connection with a pasted token can read Notion through eight fixed operations and can do nothing else. The key `intake.notion` exists and is off.

## Read

- autobuild/SPEC.md Q40.275, Q40.276, Q40.280; autobuild/reports/TIMPVNS01.md; docs/design/part-40-sources.md section 4 "In the connector file"
- packages/server/src/connectors/types/pipedrive.ts (the pattern: `only`, `whole`, `textLike`, `POLICY`, `readAnswer`), registry.ts; packages/server/test/intake/sources/pipedrive-connector.test.ts
- docs/HOWTO.md "Add a connector", "Add a feature key", "Add a source to read from"

## Owns

- packages/server/src/connectors/types/notion.ts (new) and one line `import './notion.ts';` in types/index.ts
- packages/server/test/intake/sources/notion-connector.test.ts (new; it answers itself, not with the fake of TIMPVNS02)
- added lines: `intake.notion` in packages/config/src/features.ts after `intake.pipedrive` ("off unless granted"); `connectors.notion` in packages/i18n/locales/en.json, then `pnpm i18n:test-language`; `'notion',` in `KEYS` of packages/server/test/connectors/registry.test.ts; in
  packages/api-contract/test/contract.test.ts the key in the list **and** in the long title (2 lines added, 1 removed)
- `- TIMPVNS03:` lines in docs/DECISIONS.md, one for the contract test with its reason

## Do not change

`call.ts`, `registry.ts`, packages/egress, the files of intake/sources, other connectors. If a merge brought other vendors' lines, keep them.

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
- **Checks before a request:** ids `^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`, the whole text; `size` 1 to 100; times `YYYY-MM-DDTHH:MM:00.000Z`; cursors `^[A-Za-z0-9+/=_.~-]{1,2048}$` without `..` and `//`; unknown members refused (`only`).
- **Property ids** `^(?:[A-Za-z0-9_~.-]|%[0-9A-Fa-f]{2}){1,200}$`, decoded: valid UTF-8, no control character, and split at `/` and `\` no part that is `.` or `..`. `%2F` and `%5C` themselves are good (the vendor's own example is `f%5C%5C%3Ap`). They go into path and query **as they arrived**, never through an encoder again: build the query as text.
  Test that the address that leaves holds `%3AUP%3C` and not `%253AUP…`. Export the test for a good id (`isPropertyId`). TIMPVNS04 has its own copy of the rule; TIMPVNS05 tests that both agree.
- **Our own limit for one address** (the vendor states none): 100 ids and 6,000 characters of query; more is refused (`too_many_properties`). `PROPERTIES_PER_CALL` and `QUERY_CHARS` are exported.
- `policy: { timeoutMs: 3_000, maxResponseBytes: 4_194_304 }` on every operation: four calls a page within the runner's 12,000 ms. `output: []`.

**Answers**, through `readAnswer`; anything else is `bad_answer`:
- lists (search, page, users, values) give `{ rows, next, capped }`: `results` a list of objects; `has_more` a boolean. `has_more: true` needs a good `next_cursor`; false gives `next: null`, but a `next_cursor` that is there is checked all the same (null or a good cursor). A foreign address there is `bad_answer`
- `capped` is true when `request_status` has the type `incomplete` or any `incomplete_reason`; missing or null means complete; an unknown type is `bad_answer`. A capped search or list of users is `bad_answer`
- `import_values` gives in addition `item`: a list as `rows`, or the one `property_item`; `property_item.next_url` is never read. A property id in the answer other than the one asked for is `bad_answer`
- `import_database` and `import_data_source` give the object, `object` checked and its id equal to the one asked for (compared without hyphens); `import_account` `{ id, label }` from `bot.workspace_id` and `workspace_name`, null where missing
- an empty 204 or 304: lists give `{ rows: [], next: null, capped: false, empty: true }`, the others `bad_answer`
- refusals: 401 `signed_out`, 403 `not_allowed`, 404 `not_found`, 429 `rate_limited`, 5xx with 529 and timeouts `unavailable`, other 4xx `refused`, always with the status, as the house does it. The vendor's `code` and `message` go nowhere. `Retry-After` is not visible here: say so in the head

**The head of the file** (its first 60 lines): what was confirmed and from which pages, "Not stated" of TIMPVNS01 with what the code does if it is wrong; that nothing was tried against Notion; and **the terms**: Developer Terms, April 2, 2026, clause 3.1(l) forbids receiving end users' tokens, which a pasted token is,
and 3.1(c) and 3.1(h) bar competing use; so the key stays off, nothing is run live, until the owner's line TIMPVN-1 in docs/HUMAN_TODO.md is ticked. The code check `no-crm-code` refuses the words deal, contact, company and companies in `packages/*/src`: write around them, never build them from parts.

## Done when

- describes `registered`, `import_search`, `import_database`, `import_data_source`, `import_page`, `import_values`, `import_users`, `import_account`, `current_user`, `refuses`, `errors`, `secrets`, `only reading`, each outermost: the name, or the name, a space and more
- per operation the exact address, headers and body through the real gate, the output, an empty 204; every refused input makes no request; every status of "Notion facts" has its code; feature off gives `connector_off`
- the table of ends: `has_more` missing, true with null, false with a cursor, false with a foreign address, `incomplete` with and without reason, a reason beside `complete`, unknown type, status missing
- a planted token in a refusal, in names and in `next_cursor` is in no output
- shared lists as above; three phases pass; last the full run

## Out of scope

A sign-in (TIMPVO), the source, any call to Notion.
