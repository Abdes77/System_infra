STATUS: DONE

# TIMPV1S01: the facts and what exists; one list in registry.test.ts

Attempt 2. The test file is unchanged since attempt 1. New: the vendor's documentation was read, and the facts, the marks and five lines of `docs/DECISIONS.md` follow it.

No full verify: this step changes one test file and `docs/DECISIONS.md`, and no product code, so the brief asks for that test file and the three `--only` phases only. No full `pnpm verify` was run.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| The test file passes | `pnpm test packages/server/test/connectors/registry.test.ts` | `Test Files 1 passed (1)`, `Tests 9 passed (9)` (8 on `main`, plus the new V10 test) |
| Comparison with `main` | `git diff origin/main -- packages/server/test/connectors/registry.test.ts` | all 8 old titles unchanged; lines with `expect(` 42 on `main`, 47 now; `KEYS` in the four places (now lines 59, 79, 137, 218) |
| V10 places split | same diff | table below |
| Report sections | this file | `Design section 2`, `What exists already`, `Pipedrive facts`, `Differences:`, `Not confirmed:`, `Rule 14:` |
| `docs/DECISIONS.md` | last section `## Final build, track TIMPV1` | nine `- TIMPV1S01:` lines |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each, run after the last change (0.5 s from turbo's cache, 3.9 s, 80.4 s) |

| V line | Where it is, and the test that proves it |
| --- | --- |
| V10 | `registry.test.ts`. The list: `KEYS`. The `oauth` place: "the built-in connectors have no oauth and keep clear of the platform OAuth secret names" now holds every key outside `KEYS_WITH_OAUTH` (empty) to no `oauth`, and all connectors to the `OAUTH_SECRET_NAMES` check; "a connector with oauth is usable only with connectors.oauth and its own feature" covers the listed ones and a definition made in the test. The `policyFor` place: `SAMPLE_SETTINGS`, in "hostOf and policyFor: the fixed host or the host of baseUrl, port 443 only" |

For S05: `pipedrive` needs one line in `KEYS` (registration order) and none in the other two lists.

## Design section 2

Paths are under `packages/server/src/` unless they start with `packages/`, `docs/` or `tools/`.

| Row of the design | Verdict | File and line |
| --- | --- | --- |
| `read` returns `Record<string, Json>`, unchecked against `output`; `calendly.event_types` returns a list with `output: []` | confirmed | `connectors/registry.ts:59`; `connectors/call.ts:510`; `connectors/types/calendly.ts:141-145` |
| `build` may return `policy`; its `timeoutMs` and `maxResponseBytes` are kept, hosts and ports always replaced | confirmed | `connectors/call.ts:427`, `:449`; at most 15,000 ms: `packages/egress/src/check.ts:10`, `:110`; no upper bound for bytes: `check.ts:113-116`; defaults 10,000 ms and 1,048,576: `packages/egress/src/request.ts:26-27` |
| A failure gives only code, status, transient | confirmed; also `ms` | `connectors/call.ts:74`, `:506` |
| `ConnectorCallSource` has three words; the database allows `import` | confirmed | `connectors/call.ts:50`; `packages/db/migrations/tenant/3723_schedule_connector_calls_source.sql:10`; `tools/checks/connector-call-sources.mjs` `SOURCES` |
| Every call writes a call row, an audit row and an event | corrected: every call that got as far as a built request. The refusals before that (`connection_missing`, `connection_disabled`, `connector_off`, `invalid_input`, `secrets_unavailable`, a failed refresh) write no call row | `connectors/call.ts:257` `writeCallRecord`; refusals through `refused(...)` |
| OAuth: fixed hosts, the platform's client from the environment, form post | confirmed | `connectors/registry.ts:232` (`checkOAuth`), `:77`; `connectors/oauth/flow.ts:56`, `:69`, `:164` |
| A connector with `oauth` cannot be used without a sign-in | confirmed for the code flow (`oauth_not_connected`); `client_credentials` gets its token without a person | `connectors/call.ts:395`; `connectors/oauth/refresh.ts:177`, `:205` |
| No vendor account chosen by a setting with the platform's client | confirmed | `docs/DECISIONS.md:3303` (TOAUS09) |
| A job ends within 20 s and continues with `{ again }` | confirmed; the exact form is `{ again: { afterSeconds } }` | `docs/HOWTO.md:588-589` |
| `no-crm-code` words | confirmed for `apps/*/src` and `packages/*/src`: identifiers that are the word, strings that hold it as a whole word; `deals`, `deal_id`, `company_id` pass; comments and JSON are not read | `tools/checks/no-crm-code.mjs:12-13` |
| Labels in `packages/i18n/locales/en.json` and `ar-XB.json`; HOWTO names another file | confirmed | both catalogs line 2292; `docs/HOWTO.md:407` |
| `registry.test.ts` repeats the list four times | confirmed (lines 42, 62, 97, 179 of `main`), repaired here | `packages/server/test/connectors/registry.test.ts:22` |

Differences:

- **No static timeout.** An operation has no timeout member; only the answer of `build` has `policy.timeoutMs` (`registry.ts:55-58`). `defineIntakeSource` cannot read it, so S02 adds `pace.timeoutMs`. Confirmed.
- **`docs/HOWTO.md`, "Add a connector".** Point 4 (line 407) names `connectors/locales/en.json`, which holds one server text, the Slack test message. Point 5 (line 409) names `@erp/server/testing`, which does not have `startTestServer`; it is in `@erp/egress/testing`. S10 repairs both. Confirmed.
- **A cut transfer.** One small try, body of 9 bytes, `content-length: 500`, policy timeout 1,000 ms: with `connection: close` the gate gave `connect_failed` after 19 ms; without it `timeout` after 1,002 ms. Confirmed, so S03's `cut-off` works.
- **Test files are not type-checked.** `packages/server/tsconfig.json` includes `src` only; `tsc --listFilesOnly` names 0 files of `packages/server/test`. A type mistake in the kit is not caught by `--only typecheck`. This step's test file was checked by hand with `tsc` and has no error.
- **The refresh is outside the operation's timeout.** `call.ts:395` runs before the request is built. It can cost the token request's own 10 s (`oauth/flow.ts:53`) or up to 5 s of waiting for another caller (`oauth/refresh.ts:49`). V4 answers this.
- **`read` can throw.** `call.ts:510` has no catch: an error in an operation's `read` leaves `callConnector` after the call was recorded. V2's helper and `readPage`'s catch are both needed.
- **No header after a refusal.** `callConnector` gives a source no header of a failed call, so after a 429 neither `x-ratelimit-*` nor `retry-after` can be used.
- **An OAuth call also needs `connectors.core`** (`call.ts:326`, `oauthFlowUsable`). `oauthUsable`, which `registry.test.ts` checks, does not ask for it.
- **Design section 7, row Pipedrive.** It puts users and activity fields under `start`, `limit`; the vendor documents no parameter for either. Its list of what has no `updated_since` also lacks `/deals/products`.
- **Design section 7, "Shared daily limits".** "A read ends for the day at half" cannot be built for Pipedrive: no documented header shows the daily budget.
- **A field type named `deal`.** The package's field types include it, and `no-crm-code` refuses it as a string in `packages/*/src`. S06 lets a type it does not name fall to `other`, and never spells it or builds it from parts.

## What exists already

| need | existing code or package | where |
| --- | --- | --- |
| Calling the vendor | `callConnector`, `defineConnector`, `ConnectorInputError` | `packages/server/src/connectors/call.ts`, `registry.ts` |
| Hosts and size limits | `policyFor` (hosts, port 443), `policy` returned by `build`, the gate | `connectors/registry.ts`; `packages/egress/src/check.ts`, `request.ts` |
| Secrets and their cleaning | `sealSecrets`, `openSecrets`, `boxOwner`; `{{secret:token}}` filled by the gate, which cleans it from the answer; `cleanSecrets` and `clean` for other forms | `connectors/secret-box.ts`, `store.ts`, `call.ts` |
| OAuth refresh | `refreshConnection` | `connectors/oauth/refresh.ts` |
| Call records and audit | `writeCallRecord` inside `callConnector`, through `commitChange`; read with `listCalls` | `connectors/call.ts:257`, `store.ts` |
| A fake vendor server | `startTestServer`, `createTestEgress` (`resolve`, `allowAddresses`, `connect`); `setEgressForTests`. `startHarness` runs one operation without a database | `packages/egress/src/testing.ts`; `packages/server/src/adapters/egress.ts:243`; `packages/server/test/connectors/support.ts` |
| A fake vendor with sign-in | the fake of `/token`, `/revoke`, `/api/me` | `packages/server/test/connectors/oauth-fake.ts` |
| Looking for planted secrets | `formsOf`, `foundIn`, `rootsOf`, `base64Inside` | `packages/server/test/connectors/needles.ts` |
| Seeding a tenant | `seedTenant` | `packages/server/src/testing.ts:182` (`@erp/server/testing`) |
| Seeding a connection | `createConnection`; `call.test.ts` has a local helper around line 215 that writes any row, not exported. The kit uses `createConnection` or its own copy of that helper | `connectors/store.ts`; `packages/server/test/connectors/call.test.ts` |
| Time | nothing shared: `toISOString().slice(0, 10)` appears inside single files. JavaScript's `Date` is enough for `isoTime` | for example `packages/server/src/limits/mode.ts:54` |
| JSON | `readPointer` reads one value by pointer. `parse`, `text` and `resourceOf` of `calendly.ts` are private, are not strict about UTF-8 and answer `{}` for a broken body, so they do not fit V2 | `connectors/types/http.ts:152`, `types/calendly.ts` |
| Labels and the test language | namespace `connectors`; `ar-XB.json` is generated with `pnpm i18n:test-language` | `packages/i18n/locales/en.json`, `packages/i18n/scripts/test-language.ts` |
| CSV or cell helpers | `parseCsv`, `neutralise`: **do not fit**. `parseCsv` reads the text of a file, and here the answers are JSON. `neutralise` puts a quote before `=`, `+`, `-` or `@`, which would change a phone number `+46…` or a negative amount; it belongs to writing a file | `packages/server/src/procedures/csv-import.ts`, exported again by `csv.ts` |
| A package for shortest decimals | none needed: `String(n)` is the shortest decimal that reads back the same. It has an exponent only from 1e21 up and below 1e-6; for those, `new Intl.NumberFormat('en-US', { useGrouping: false, maximumFractionDigits: 100 }).format(n)` gives plain digits (tried here with 1e21, 1e-7 and 1.5e-30) | JavaScript, Node 22 |

To be written, because nothing exists: the source types and `defineIntakeSource`; the cell, column and time rules; the waiting rule; the runner; the strict JSON reader of V2 with its depth limit; the cleaning of U+0000 and broken surrogate halves (no use of `toWellFormed` in `packages/*/src`); the kit; the Pipedrive fake, connector and source. `packages/server/src/intake` does not exist.

## Pipedrive facts

Sources:

- **Notes**: `docs/design/part-40-vendors/pipedrive.md` on `claude/part-40-vendors-crm-a`. Its marks: S read in the package, X search extract, M memory.
- **Package**: `pipedrive` 43.0.2, unpacked outside the repository, `dist/versions`.
- **Documentation**, read on 22 December 2026 without an account or key, eight page requests: `developers.pipedrive.com/docs/api/v1/openapi.yaml` ("spec v1") and `openapi-v2.yaml` ("spec v2"); under `pipedrive.readme.io/docs/`: `core-api-concepts-rate-limiting` ("limits page"), `core-api-concepts-custom-fields` ("custom fields page"), `core-api-concepts-pagination` ("paging page"), `pipedrive-api-v2-migration-guide` ("move page"), `core-api-concepts-requests` and the tutorial on updating a custom field (nothing used from these two).

The package is generated from the spec files, so package and spec count as one source; the pages are a second one. Nothing was seen in a live answer.

| fact | notes | npm package | documentation | verdict |
| --- | --- | --- | --- | --- |
| Host for a personal token | `api.pipedrive.com` (S); both hosts work (X) | `https://api.pipedrive.com` is the default host | specs: server `api.pipedrive.com`; the pages' examples use the account's own host | confirmed; the live check shows it in use |
| Base path v2 | `/api/v2` (S) | `/api/v2` | spec v2 the same; move page: only this prefix | confirmed |
| Base path v1 | `/api/v1` (S) | `/v1` in `base.js`, `/api/v1` in `configuration.js` | spec v1: `/v1`; move page: both could be used; paging page's examples: `/api/v1` | confirmed: use `/api/v1` |
| Header `x-api-token` | a personal token exists (S) | on every list below | specs: `api_key` accepted on every list below; custom fields page sends `x-api-token` | confirmed |
| `/organizations` | v2, cursor, 500, `updated_since` (S) | the same; `sort_by` id, update_time, add_time | the same | confirmed |
| `/persons` | the same (S) | the same; `job_title`, `birthday`, `postal_address`, `notes`, `ims` only with contact sync | the same | confirmed |
| `/deals` | the same, without archived (S) | "all not archived deals"; without `status`, all not deleted ones | the same | confirmed |
| `/deals/archived` | v2, `updated_since` (S) | v2, cursor, 500, `updated_since`; no `include_labels`, no `include_option_labels` | the same | confirmed |
| `/leads` | v1, `updated_since`; at most 500 (X) | v1, `start`, `limit`, `updated_since`, `sort`; converted leads only with `converted=true` | the same; paging page: 500 at most for lists by offset | confirmed |
| `/leads/archived` | v1, no `updated_since` (S) | v1, `start`, `limit`, `sort`; no `updated_since` | the same; 500 as above | confirmed |
| `/activities` | v2, 500, `updated_since` (S) | v2, cursor, 500, `updated_since` | the same | confirmed |
| `/notes` | v1, `updated_since` (S); 500 (X) | v1, `start`, `limit`, `updated_since`, `sort` | the same; 500 as above | confirmed |
| `/products` | v2, `updated_since` (S) | v2, cursor, 500, `updated_since` | the same | confirmed |
| `/deals/products` with `deal_ids` | v2, at most 100 ids, no `updated_since` (S) | the same; cursor, 500; `sort_by` id, deal_id, add_time, update_time, order_nr | the same; order is id when nothing is sent | confirmed |
| `/files` | v1, at most 100, no `updated_since` (S) | v1, `start`, `limit` at most 100, `sort` | the same | confirmed |
| `/users` | v1, no paging (S) | v1, no parameter; `id`, `name`, `email`, `active_flag`, `is_deleted`, `role_id` | the same; no paging values in the answer | confirmed |
| `/users/me` | v1 (S) | v1; `company_id` (number), `company_name`, `company_domain`; serves `test` and V6 | the same | confirmed |
| `/pipelines`, `/stages` | v2 (S) | v2, cursor, 500; stage: `pipeline_id`, `order_nr`, `deal_probability`; no `updated_since` | the same | confirmed |
| Field lists of deals, persons, organizations, products, lines | v2 (S) | v2 `/dealFields`, `/personFields`, `/organizationFields`, `/productFields`, `/dealProductFields`; cursor, 500 | `/dealFields` looked at: the same | confirmed |
| `/activityFields` | v1, because v2 asks for `admin` (S) | v2 scope `admin` only; v1 `activities:read` | the same; the scopes are those of the sign-in, a token is accepted on both. v1 has no parameter, yet its answer shows paging values (`limit` 100) | confirmed: v1, so that the sign-in of TIMPVO needs no admin |
| `/leadFields` | v1 (S) | v1 only, `start`, `limit` | the same; answer with `additional_data.pagination` | confirmed |
| `/leadLabels` | v1, text ids (S) | v1, no paging, "all labels are always returned"; `id`, `name`, `color` | the same | confirmed |
| A field definition | v2 `field_name`, `field_code`, `is_custom_field`, `options`, `subfields` (S); v1 `key`, `edit_flag` (X) | v2 the same, with `field_type`; v1 `key`, `name`, `field_type`, `edit_flag`, `options` | the same; custom fields page: `edit_flag` true is a custom field | confirmed |
| Custom field values, v2 | in `custom_fields` by code (S) | the same, untyped; a code is 40 characters | move page shows each type, table below | confirmed |
| Custom field values, v1 | at the top level (X) | leads "in the same format as with the `Deals` endpoints"; unset ones left out | move page: flat keys with suffixes in v1. No example of a lead with one | form of v1 confirmed; that leads use it is not |
| Options | ids (S) | `options[]` with `id`, `label` | v2: number, or a list of numbers; v1: text `"123"`, `"123,456"` | confirmed |
| Money | custom: amount and currency together (X) | deals: `value`, `currency`; leads: `value` `{ amount, currency }`; products: `prices[]`; lines: `item_price`, `sum`, `currency` | custom v2 `{ value, currency }`; v1 key and key`_currency` | confirmed |
| Addresses | object with `value` and parts (S) | `value`, `country`, `admin_area_level_1`, `admin_area_level_2`, `locality`, `sublocality`, `route`, `street_number`, `subpremise`, `postal_code` | custom v2 the same plus `formatted_address`; v1 key and suffixes | confirmed |
| E-mails, phones | `value`, `primary`, `label` (S) | the same, in `emails[]`, `phones[]` | spec v2, the same source | confirmed |
| Paging v2 | `additional_data.next_cursor`, null at the end (S) | the same | paging page: the same | confirmed |
| Paging v1, both forms | nested; for leads direct (S) | notes, files: `additional_data.pagination` with `start`, `limit`, `more_items_in_collection`, `next_start`; leads: directly in `additional_data`, without `next_start` | spec v1 the same; paging page describes only the nested form, with `next_start` while more can be read | two forms are documented; which one leads send is not confirmed |
| `x-ratelimit-limit`, `-remaining`, `-reset` | named (X) | not named | limits page: the most requests per 2 seconds, those left in the window, "the remaining window before the rate limit resets" | confirmed; the unit of `-reset` is not said |
| No header shows what is left of the daily budget | none found (X) | none | limits page lists four headers: the three above and `x-daily-requests-left`, writes only and personal tokens only | confirmed, as far as the vendor documents |
| 429 and 403 for overuse | said (X) | neither | limits page: 429 for a burst and also for a spent daily budget (until midnight of the server's zone); 403 with an HTML page for token traffic that goes on despite 429 | confirmed |
| A changed line moves the deal's update time | silent | silent; the line has its own `update_time` | silent on the pages read | unknown |
| Forms of time | v2 RFC 3339 (X); v1 files with a space (S) | leads `YYYY-MM-DDTHH:MM:SSZ`; files `YYYY-MM-DD HH:MM:SS` | move page: v2 with `Z`, with or without parts of a second; spec v1 examples: leads with milliseconds, notes and files with a space and no zone | forms confirmed; the zone of the form with a space is not |

Custom field values by type, from the move page ("key" is the 40-character code):

| type | version 2, inside `custom_fields` | version 1, top level |
| --- | --- | --- |
| text, large text, autocomplete, number, date | the plain value; date `YYYY-MM-DD` | the same |
| single option | `123` | `"123"` |
| several options | `[123, 456]` | `"123,456"` |
| user, person, organization | the id | the id |
| monetary | `{ value, currency }` | key, key`_currency` |
| address | `{ value, route, … , formatted_address }` | key, key`_route`, … , key`_formatted_address` |
| date range | `{ value, until }` | key, key`_until` |
| time | `{ value: "09:00:00", timezone_id, timezone_name }` | key |
| time range | `{ value, until, timezone_id, timezone_name }` | key, key`_until` |

Pace, from the limits page and the specs, for S05 and S06:

- A personal token may make 20, 40, 100 or 120 requests in 2 seconds by plan (Lite, Growth, Premium, Ultimate). One request each 100 ms is the most the smallest plan allows; the customer's other uses of the same token share it, so `minIntervalMs` should be larger.
- Daily budget: 30,000 tokens times the plan (1, 2, 5, 7) times the seats, for the whole account. Cost of a page in the specs: v2 lists of organizations, persons, deals, activities and products 10; `/deals/archived` 50; `/deals/products`, leads, notes, files, users and the field lists looked at 20; pipelines and stages 5; `/users/me` 2; `/leads/archived` 2.

`sort` of the lists read by offset. A changed row keeps its place in each, because neither the time of creation nor the id changes.

| list | fields named (package and spec v1) | constant order | what the order alone does not cover |
| --- | --- | --- | --- |
| `/leads` | id, title, owner_id, creator_id, label_ids, value, source_name, was_seen, expected_close_date, next_activity_id, add_time, update_time, visible_to, custom fields | `add_time ASC, id ASC` | the id is a UUID, so it only settles equal times. A lead that is converted, archived or deleted leaves and moves the rest; one taken back from the archive enters in the middle |
| `/leads/archived` | id, title, owner_id, creator_id, was_seen, expected_close_date, next_activity_id, add_time, update_time | `add_time ASC, id ASC` | archiving an old lead puts it in the middle, so "new rows come last" holds for new leads, not for newly archived ones |
| `/notes` | id, user_id, deal_id, person_id, org_id, content, add_time, update_time | `id ASC` | a deleted note moves the rest |
| `/files` | id, update_time | `id ASC` | a deleted file moves the rest |

V9's check (each page starts one row early and compares that row's id) is what catches these moves; the kit's case covers all four lists. Without `sort`, both lead lists are documented to come "from oldest to newest" by creation.

Not confirmed:

- **Which paging form leads send, and `next_start` there** (the spec shows the direct form without it, the paging page the nested form with it). Safe: read both; when more rows are announced without `next_start`, take the start used plus the rows received; with zero rows that is `bad_answer`.
- **`/activityFields` with more than one page** (no parameter documented, yet the answer has paging values). Safe: one request; if the answer says there is more, `bad_answer`, not a silent cut.
- **`sort` with two names on `/leads/archived`** (the text allows several names, the listed values are single names) **and a direction on `/files`** (only the fields are named). Safe: the constants above; a 400 shows as `refused`, and V9's check guards the order. First thing to look at in the live check.
- **Ids of notes and files grow with time** (numbers, said by nobody). Safe: V9's check.
- **Custom fields of leads use the flat form of version 1** (follows from two texts, no example). Safe: accept the flat keys with suffixes and also an object under the key or in `custom_fields`; anything else is JSON text through `cellOf`.
- **The unit of `x-ratelimit-reset`.** Safe: do not read it. When `x-ratelimit-remaining` is 0, `waitMs` is the whole window, 2,000. The headers are optional; without them `minIntervalMs` alone sets the pace.
- **429 for a burst or for the spent day look the same** to the source. Safe: `rate_limited`, and the waiting rule S6 turns an hour of refusals into `quota_spent`.
- **403 can be a missing right or the vendor's protection.** Safe: it stays `not_allowed`; the source does not guess. The waits of S6 after a 429 keep us from causing it.
- **A changed line moves the deal's update time** (nobody). Safe: `deal_products` is `full`: every line is read again, never only those of changed deals.
- **The zone of `YYYY-MM-DD HH:MM:SS`** in notes and files (UTC: notes only, X). Safe: `isoTime` reads it as UTC.
- **Form of a custom phone field** (the move page has no section for it). Safe: text as it is; an object becomes its JSON text.

Rule 14: searched the installed packages (none for Pipedrive) and npm: `pipedrive` 43.0.2, MIT, is Pipedrive's own client. It was read for shapes, unpacked outside the repository and not installed. It cannot make the calls, because every call goes through `callConnector` and the gate, and it brings its own HTTP client (axios). Nothing is copied from it or from the documentation's code, so `THIRD_PARTY.md` has no new row.

Deviations:

- The brief allows one documentation request. In attempt 1 it answered 200, but my command kept only the status and lost the text. The coordinator then allowed about ten page requests for attempt 2; eight were made.
- `KEYS_WITH_OAUTH` and `SAMPLE_SETTINGS` begin with the same comment line as `KEYS`, so that they too stay one key per line.
- The package and the pages are in the session's scratch folder, not in the repository. `autobuild/state.json` shows as changed in the working tree; that is not this step's change.

Skipped: no live check belongs to this step; no `docs/HUMAN_TODO.md` entry was needed.
