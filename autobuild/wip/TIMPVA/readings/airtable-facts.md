# Airtable facts, read on the vendor's pages (all pages read 2026-12-24)

"confirmed" = read on the vendor page named. "not documented" = not found on the pages read (not proof that no page says it).
No call to api.airtable.com or any OAuth endpoint was made. Pages were read as text; web API pages via their `.md` form.

Address keys:
- API/x = https://airtable.com/developers/web/api/x.md
- SUP/n = https://support.airtable.com/articles/n
- TERMS = https://www.airtable.com/company/developer-terms ("Last Updated: December 1, 2022")

## Contradictions with, or gaps in, docs/design/part-40-sources.md

| Fact | Value (vendor's page) | Effect | Source |
| --- | --- | --- | --- |
| Personal access tokens | "you and your Integrations may not: ... Request or make use of a User's personal access token." | contradicts S7 and section 7: entry `airtable` (personal token) is forbidden; only `airtable_signin` (OAuth) is allowed | TERMS |
| Competing products | "Use Airtable's APIs to replicate or compete with Airtable's core products or services (for clarity, you will not access or use Airtable's APIs or Integrations without prior written consent of Airtable if you are, are affiliated with, represent, or become a direct competitor to Airtable)" | confirms section 7.1 | TERMS, Commercial Conduct |
| Data load | "Send excessive data loads to Airtable's APIs (e.g., more than 15 API calls per second) without ... permission" | not in design; 5/s per base on 4 or more bases at once would pass it | TERMS |
| Deleted or missing base/table/record | 403 `INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND`, not 404, for tokens and OAuth | section 4 maps 403 to `not_allowed`, 404 to `not_found`: a deleted table reads as not_allowed | SUP/2111090641-airtable-api-common-troubleshooting |
| Monthly limit answer | 429 `PUBLIC_API_BILLING_LIMIT_EXCEEDED` | section 4 maps every 429 to `rate_limited`; the operation must read the error type and return `quota_spent` | same |
| Team over monthly limit | "API calls will slow down to 2 requests per second until the month resets". The troubleshooting page says the billing 429 can appear on Team too | vendor pages disagree; design names only the free plan | SUP/7735693959-managing-api-call-limits-in-airtable |

## Paging and reading

| Fact | Value | Verdict | Source |
| --- | --- | --- | --- |
| List bases page | "1000 bases at a time"; `offset` in the answer, sent back as query `offset` | confirmed | API/list-bases |
| permissionLevel | none, read, comment, edit, create, interfaceOnly, permissionSetOnly | confirmed | API/list-bases |
| pageSize | default 100, at most 100 | confirmed | API/list-records |
| Records offset | string; present while there are more; send it back | confirmed | API/list-records |
| Expired offset | 422 `{"error":{"type":"LIST_RECORDS_ITERATOR_NOT_AVAILABLE"}}`; "may timeout due to client inactivity or server restarts"; restart from the beginning | confirmed | API/list-records |
| Offset lifetime | - | not documented | |
| POST listRecords | `POST /v0/{baseId}/{tableIdOrName}/listRecords`, parameters in the body; support example keeps `timeZone`, `userLocale` in the address | confirmed | API/list-records; SUP/9428033215-url-length-limitations-for-web-api-requests |
| POST body limit | only 413 "exceeded the maximum allowed payload size", no number | not documented | API/errors |
| URL limit | 16,000 characters | confirmed | API/list-records |
| returnFieldsByFieldId | default false (names); true = field ids as keys | confirmed | API/list-records |
| Order without sort and view | "the order of records is arbitrary" | confirmed | API/list-records |
| view | returns the view's rows in its order; hidden fields still returned | confirmed | API/list-records |
| Empty fields | `""`, `[]`, `false` not returned | confirmed | API/list-records; API/get-record |
| Linked values | array of record id strings (objects only with `includeDateDependencyMetadata=true`) | confirmed | API/list-records |
| createdTime | ISO string, e.g. `2018-01-01T00:00:00.000Z`, on every record | confirmed | API/list-records |
| Request timeout | slow requests (complex filter, large page) can time out; reduce pageSize | confirmed | SUP/7735693959-... |

## Filtering by time

| Fact | Value | Verdict | Source |
| --- | --- | --- | --- |
| filterByFormula | a formula per record; included unless 0, false, "", NaN, [], #Error!; field ids allowed | confirmed | API/list-records; API/changelog (2023-04-05) |
| LAST_MODIFIED_TIME() without field argument | "most recent modification made by a user in a non-computed field in the table"; no last-modified field needed by the function | confirmed as formula function | SUP/7330071120-airtable-formula-field-functions-reference |
| Same inside filterByFormula | no page shows or names it | not documented (follows from "a formula"; live check) | |
| Blank values | new record with no user values, and records unchanged since before May 2019, are blank | confirmed | SUP/3423064340-last-modified-time-and-last-modified-by-fields-in-airtable |
| Linked record changes | to learn when the linked record changed, a field in the linked table is needed | confirmed (whether adding a link moves the mirrored record: not documented) | same |
| CREATED_TIME() | creation date and time of the record | confirmed | SUP/7330071120-... |
| Comparison | `IS_AFTER(d1,d2)`, `IS_BEFORE`, `IS_SAME(d1,d2,[unit])` (to the second without unit), `DATETIME_PARSE(text,[format],[locale])`, `DATETIME_DIFF` | confirmed | SUP/7330071120-... |
| Precision of the stored times in a filter | only IS_SAME's "down to the second" | not documented for IS_AFTER | |
| Time zone | "Airtable stores dates in Greenwich Mean Time (GMT)"; `SET_TIMEZONE` changes output of DATETIME_FORMAT | confirmed for storage; zone used when a filter parses a bare text: not documented (send an offset or Z and check live) | SUP/7730575816-timezones-and-locales-in-airtable |
| API date values | "dates in automations and API responses always use ISO 8601 format in UTC" | confirmed | SUP/1819632575-date-field-type |

## Limits and errors

| Fact | Value | Verdict | Source |
| --- | --- | --- | --- |
| Per base | 5 requests/s | confirmed | API/rate-limits |
| Personal tokens | 50 requests/s for all traffic of one user's or service account's tokens | confirmed | API/rate-limits |
| Per OAuth token | only for the token endpoint: below 10/s | rest not documented | API/oauth-reference |
| Wait after 429 | 30 seconds (troubleshooting page advises backoff starting at 1 s: use 30) | confirmed | API/rate-limits; SUP/2111090641-... |
| 429 body | `{"error":{"type":"RATE_LIMIT_REACHED","message":"Rate limit exceeded. Please try again later"}}`; troubleshooting page calls the error `TOO_MANY_REQUESTS` | confirmed; do not rely on the type string | API/errors; SUP/2111090641-... |
| Retry-After | named only for 503 ("may be provided") | not documented for 429 | API/errors |
| Monthly, Free | 1,000 per workspace; first excess starts a one-time 30-day grace period; after it calls over the limit are blocked; resets on the 1st | confirmed | SUP/7735693959-... |
| Monthly, Team | 100,000 per workspace, then 2/s | confirmed (see disagreement above) | same |
| Business, Enterprise | no monthly cap | confirmed | same |
| All calls count | schema calls count too | confirmed | same |
| Error body | `error` with `type` and sometimes `message`; also `{"error":"NOT_FOUND"}` as plain text | confirmed | API/errors |
| Other statuses | 400, 401, 403, 404, 413, 422, 500, 502, 503; 406 "Blocked" (security block, e.g. cloud IPs) | confirmed | API/errors; SUP/2111090641-... |

## Sign-in

| Fact | Value | Verdict | Source |
| --- | --- | --- | --- |
| Authorize | `GET https://airtable.com/oauth2/v1/authorize`: client_id, redirect_uri, response_type=code, scope (space separated, at least one), state, code_challenge, code_challenge_method=S256 | confirmed | API/oauth-reference |
| State | 16-1024 characters of a-z A-Z 0-9 . - _ | confirmed | same |
| PKCE | S256; verifier 43-128 characters of the same set; parameters listed as part of the request, no "optional" | confirmed | same |
| Redirect back | `code_challenge` no longer returned (the reference table still lists it) | confirmed | API/changelog 2025-03-13 |
| Token | `POST https://airtable.com/oauth2/v1/token`, form encoded; within 10 minutes; code single use even if the request fails | confirmed | API/oauth-reference |
| Client auth | `Authorization: Basic base64url(id:secret)` required with a secret, forbidden without; `client_id` in body optional with a secret | confirmed (the official example repo uses plain base64) | same; github.com/Airtable/oauth-example |
| Token errors | 401 `invalid_client`, else 400; `error`, `error_description` | confirmed | API/oauth-reference |
| Lifetimes | access 60 min (`expires_in`), refresh 60 days (`refresh_expires_in`), "expected value"; use the field | confirmed | same |
| Rotation | refresh invalidates the previous access and refresh tokens; 409 if recently refreshed | confirmed | same |
| Reuse of an old refresh token | "frequent invalid refresh requests may result in token revocation"; duplicates invalidate only above 10/s | confirmed; a single reuse revoking is NOT documented | same; API/changelog 2023-06-12, 2024-11-25 |
| Revoke address for an integration | none; user revokes in the account; enterprise admins have a Beta revoke endpoint | not documented for us | API/oauth-reference; API/changelog 2026-12-01; SUP/6811769763-third-party-integrations-via-oauth-overview |
| Authorizations | at most 20 per user per integration | confirmed | SUP/6811769763-... |
| Before others can authorize | Terms of Service URL, support e-mail, privacy policy URL | confirmed | API/oauth-reference |
| Scopes | basic, all users: data.records:read, schema.bases:read, data.recordComments:read, user.email:read | confirmed | API/scopes |
| whoami | `GET /v0/meta/whoami`, no scope; `email` with user.email:read; `scopes` for OAuth tokens | confirmed | API/get-user-id-scopes |
| Enterprise block | may give 200 with an empty base list | confirmed | API/errors |

## Schema and ids

| Fact | Value | Verdict | Source |
| --- | --- | --- | --- |
| Read | `GET /v0/meta/bases/{baseId}/tables`, schema.bases:read, all plans; no paging parameter | confirmed | API/get-base-schema |
| Table | id, name, primaryFieldId, description?, dateDependencySettings?, fields (id, name, type, description?, options?), views | confirmed | API/model/table-model |
| Views | id, name, type: grid, form, calendar, gallery, kanban, timeline, block (= Gantt); visibleFieldIds with `include=visibleFieldIds`, grid only | confirmed | API/model/table-model; API/get-base-schema |
| personalForUserId | - | not documented (pyairtable only) | |
| Unknown field types/properties | may be added; not a breaking change | confirmed | API/field-model |
| Id prefixes | app, tbl, rec (stated); fld, viw (shown in examples) | confirmed | SUP/4688931572-finding-airtable-ids |
| Id length | - | not documented; do not validate on it | |

## Cell values (all API/field-model unless said)

| Type | Value | Verdict |
| --- | --- | --- |
| singleLineText, multilineText, richText (markdown), email, url, phoneNumber | string | confirmed |
| number (precision 0-8), currency (symbol, precision 0-7), autoNumber, count | number | confirmed |
| percent | fraction: 12.3% is 0.123 | confirmed |
| rating | positive number, never 0; max 1-10 | confirmed |
| duration | integer seconds | confirmed |
| singleSelect / multipleSelects | name string / array of names (ids and colours only in options and webhooks) | confirmed |
| checkbox | `true`, else omitted | confirmed |
| date | `YYYY-MM-DD` ("UTC date") | confirmed |
| dateTime, createdTime, lastModifiedTime | ISO 8601 UTC string; the last two may be date only | confirmed |
| multipleRecordLinks | array of ids; options linkedTableId, inverseLinkFieldId?, prefersSingleRecordLink, isReversed, viewIdForRecordSelection? | confirmed |
| multipleLookupValues | flat array (number, string, boolean, other) | confirmed |
| formula | string, number, true, or array of string/number; options carry `formula` (field ids), isValid, result (null if invalid) | confirmed |
| rollup | string, number, true; result may be null | confirmed |
| computed error values `{"error"}` / `{"specialValue"}` | - | not documented (pyairtable `api/types.py` tests for both; strings such as #ERROR!, NaN are formula errors per SUP/4885017007) |
| collaborator, createdBy, lastModifiedBy | {id (user or group), email?, name?}; permissionLevel and profilePicUrl only in webhooks; e-mail is OPTIONAL | confirmed |
| group e-mail as comma list | - | not documented for the web API (@airtable/blocks types only) |
| multipleCollaborators | array of the same | confirmed |
| barcode | {text, type?: string or null} | confirmed |
| button | {label, url: string or null} | confirmed |
| aiText | {state: empty, loading, generated; isStale; value: string or null} or {state: error; errorType; isStale; value} | confirmed |
| externalSyncSource | name string | confirmed |
| attachments | array of {id, type, filename, size, url, width, height, thumbnails{small,large,full}}; width/height/thumbnails only for images and documents | confirmed |
| attachment link life | "URLs returned will expire 2 hours after being returned" (support page: "~2 hours"); host e.g. v5.airtableusercontent.com | confirmed | 
