STATUS: DONE

# TIMPVAS01 · The vendor facts, one member of the kit, the made-up Airtable

## What exists

- `packages/server/src/intake/sources/`: interface, runner, cells, and `pipedrive.ts` as the only vendor. No Airtable connector, source, feature key or label exists.
- `packages/server/test/intake/sources/`: the kit (40 cases, 65 breakers), the fakes `sample.ts` and `pipedrive.ts`.
- New here: `SourceFake.cursorNames` in `kit.ts`, six tests in `kit.test.ts`, `fakes/airtable.ts`, `airtable-fake.test.ts` (46 tests), four lines in `docs/DECISIONS.md`.
- The fake: three bases (two readable, one `none`), tables of 340, 130, 12 and 3 records, 6 files. Besides what the brief names it exports the ids (`AIRTABLE`, `FIELD`, `boat()`, `visit()`, `oddity()`, `member()`), `addRow` on the world, and `clockOfWaits`.

## Airtable facts

Pages opened with `curl` on 25 December 2026 (UTC). No call went to `api.airtable.com` or to an OAuth address. "not documented" means that the page named does not say it.

| Fact | Value | Address | Read | State |
| --- | --- | --- | --- | --- |
| List of bases | `GET /v0/meta/bases`; "1000 bases at a time"; `{ bases: [{ id, name, permissionLevel }], offset? }`; levels `none`, `read`, `comment`, `edit`, `create`, `interfaceOnly`, `permissionSetOnly`; example offset `itr23sEjsdfEr3282/appSW9R5uCNmRmfl6` | https://airtable.com/developers/web/api/list-bases.md | 2026-12-25 | confirmed |
| Empty list of bases | 200 with an empty list when an Enterprise setting blocks the integration | https://airtable.com/developers/web/api/errors.md | 2026-12-25 | confirmed |
| Schema of a base | `GET /v0/meta/bases/{baseId}/tables`; all tables with their fields; only `include` as a query name; no paging named | https://airtable.com/developers/web/api/get-base-schema.md | 2026-12-25 | confirmed |
| Table and field | table `{ id, primaryFieldId, name, description?, fields, views }`, field `{ id, type?, name, description?, options? }` | https://airtable.com/developers/web/api/model/table-model.md | 2026-12-25 | confirmed |
| New field types | "We may add more field types in the future and this will not be considered a breaking change" | https://airtable.com/developers/web/api/field-model.md | 2026-12-25 | confirmed |
| Records | `GET /v0/{baseId}/{tableIdOrName}`; `pageSize` 100 by default and at most; `{ records: [{ id, createdTime, fields }], offset? }`; `returnFieldsByFieldId=true` gives ids as keys; `""`, `[]`, `false` left out; without `sort` and `view` "the order of records is arbitrary"; address shorter than 16,000 characters | https://airtable.com/developers/web/api/list-records.md | 2026-12-25 | confirmed |
| Offset no longer taken | 422 `{"error":{"type":"LIST_RECORDS_ITERATOR_NOT_AVAILABLE"}}`, after "client inactivity or server restarts"; start from the beginning | https://airtable.com/developers/web/api/list-records.md | 2026-12-25 | confirmed |
| Lifetime of an offset | none given | https://airtable.com/developers/web/api/list-records.md | 2026-12-25 | not documented |
| Rate | 5 a second per base; 50 a second for all personal tokens of one user or service account; then 429 and 30 seconds | https://airtable.com/developers/web/api/rate-limits.md | 2026-12-25 | confirmed |
| Rate, again | 5 a second per base, 429, 30 seconds | https://airtable.com/developers/web/api/errors.md | 2026-12-25 | confirmed |
| Header that says what is left, `retry-after` of a 429 | neither is named | https://airtable.com/developers/web/api/rate-limits.md | 2026-12-25 | not documented |
| `Retry-After` | named for 503 only ("may be provided"), not for 429 | https://airtable.com/developers/web/api/errors.md | 2026-12-25 | confirmed |
| Body of a 429 | `{"error":{"type":"RATE_LIMIT_REACHED","message":"Rate limit exceeded. Please try again later"}}` | https://airtable.com/developers/web/api/errors.md | 2026-12-25 | confirmed |
| Body of a 429, other word | `TOO_MANY_REQUESTS`; one request right after a burst can get it | https://support.airtable.com/articles/2111090641 | 2026-12-25 | confirmed |
| Body of a 429, form `{"errors":[{"error":"RATE_LIMIT_REACHED"}]}` | not on the page; the plan has it from a third party | https://support.airtable.com/articles/2111090641 | 2026-12-25 | not documented |
| Calls a month | Free 1,000, one grace period of 30 days, then blocked (429) until the month ends; Team 100,000, then slowed to 2 a second; schema calls count too; checked against the plan once a day | https://support.airtable.com/articles/7735693959 | 2026-12-25 | confirmed |
| Calls a month, the 429 | `PUBLIC_API_BILLING_LIMIT_EXCEEDED`, for Free **and** Team: the two pages disagree about Team | https://support.airtable.com/articles/2111090641 | 2026-12-25 | confirmed |
| Deleted or missing base, table or record | 403 `INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND`, "not 404", on purpose | https://support.airtable.com/articles/2111090641 | 2026-12-25 | confirmed |
| The same, on the page of errors | the 403 is "or the resource was not found"; but its 404 is also "if the resource doesn't exist (e.g. has been deleted)": the pages disagree, both must work | https://airtable.com/developers/web/api/errors.md | 2026-12-25 | confirmed |
| Error bodies | `error: { type, message? }`, or `{"error":"NOT_FOUND"}`; 400, 401, 403, 404, 413, 422, 429, 500, 502, 503; 422 `INVALID_REQUEST_UNKNOWN` is an example there | https://airtable.com/developers/web/api/errors.md | 2026-12-25 | confirmed |
| 406 | "blocked", for security reasons; may be an HTML page | https://support.airtable.com/articles/2111090641 | 2026-12-25 | confirmed |
| 401 | `authentication_required` without a token, `unauthorized` for a wrong one; a personal token is `pat` + 14 characters + `.` + a long secret | https://support.airtable.com/articles/2111090641 | 2026-12-25 | confirmed |
| Sign-in addresses | authorize `https://airtable.com/oauth2/v1/authorize`, token `https://airtable.com/oauth2/v1/token`, form encoded, PKCE `S256` | https://airtable.com/developers/web/api/oauth-reference.md | 2026-12-25 | confirmed |
| Client secret | `Basic` with "the base64 url-encoding of `{client_id}:{client_secret}`"; forbidden without a secret | https://airtable.com/developers/web/api/oauth-reference.md | 2026-12-25 | confirmed |
| Life of codes and tokens | code within 10 minutes and once, "even if the request fails"; access 60 minutes; refresh 60 days | https://airtable.com/developers/web/api/oauth-reference.md | 2026-12-25 | confirmed |
| Refresh | 409 when just refreshed; "frequent invalid refresh requests may result in token revocation"; below 10 a second per token | https://airtable.com/developers/web/api/oauth-reference.md | 2026-12-25 | confirmed |
| Revoke address for an integration | none named | https://airtable.com/developers/web/api/oauth-reference.md | 2026-12-25 | not documented |
| Scopes | `data.records:read`, `schema.bases:read`, `user.email:read`; the first two are basic scopes, open to all users | https://airtable.com/developers/web/api/scopes.md | 2026-12-25 | confirmed |
| Who am I | `GET /v0/meta/whoami` needs no scope; `id`; `email` only with `user.email:read`; `scopes` only for an OAuth token | https://airtable.com/developers/web/api/get-user-id-scopes.md | 2026-12-25 | confirmed |
| Beginnings of ids | `app`, `tbl`, `rec` and also `fld` are stated in words | https://support.airtable.com/articles/4688931572 | 2026-12-25 | confirmed |
| Length of ids | not stated | https://support.airtable.com/articles/4688931572 | 2026-12-25 | not documented |
| Cells | selects are names, links lists of record ids, lookups flat lists, percent a fraction, duration seconds, people `{ id, email?, name? }`, barcode `{ text, type? }`, AI text `{ state, value, isStale, errorType? }`, attachments `{ id, url, filename, size, type }` with links that end after 2 hours | https://airtable.com/developers/web/api/field-model.md | 2026-12-25 | confirmed |
| A computed cell in error | no form given; pyairtable 3.5.1 expects `{ error }` or `{ specialValue }` | https://airtable.com/developers/web/api/field-model.md | 2026-12-25 | not documented |
| `LAST_MODIFIED_TIME()`, meaning | last change by a user in a field that is not computed | https://support.airtable.com/articles/7330071120 | 2026-12-25 | confirmed |
| `LAST_MODIFIED_TIME()`, blank | blank for a record nobody edited, and for one last changed before May 2019 | https://support.airtable.com/articles/3423064340 | 2026-12-25 | confirmed |
| `LAST_MODIFIED_TIME()` in `filterByFormula` | that it works there, how exact, in which zone: nothing | https://support.airtable.com/articles/7330071120 | 2026-12-25 | not documented |
| Terms | "Last Updated: December 1, 2022"; no use without prior written consent by "a direct competitor"; not "Request or make use of a User’s personal access token"; "more than 15 API calls per second" is an excessive data load | https://www.airtable.com/company/developer-terms | 2026-12-25 | confirmed |

Where the pages differ from the brief's table:

- `INVALID_REQUEST_UNKNOWN` **is** documented (page of errors, 422). Only that a wrong query name gets it is not; the comment in the fake says so.
- `fld` is stated, not only shown.
- A deleted resource is 403 on the support page and may be 404 on the page of errors.
- An offset of the list of bases has a documented example; that those of records have the same form is still from memory.

## Not confirmed

- The official example's plain base64 for the client secret: read 2026-12-24 for the plan, not read again (the repository of the example is not reachable from here).
- pyairtable 3.5.1 on computed cells in error and on `manualSort`: read for the design note, not read again.
- The second form of a 429: from a third party, on no page of Airtable. The body around `PUBLIC_API_BILLING_LIMIT_EXCEEDED`: the word is documented, the body is assumed to be as that of other errors.
- The lifetime of an offset; whether it takes another page size; whether it gives the same page twice; what a deleted or new record does to it; what the list of bases answers to an offset it does not take.
- The answer to a wrong method or a too long address.
- `LAST_MODIFIED_TIME()` inside `filterByFormula`.

## Done when

- **This report has the four headings and at least 18 rows with an address**: 37 rows above.
- **Describes of `airtable-fake.test.ts` and `cursor names`**: the gate's own command, `pnpm exec vitest run packages/server/test/intake/sources --reporter=json …` with its check of the describes: exit 0. 770 tests, 770 passed, 0 failed, 0 skipped. `answers` 8, `bases` 5, `records` 7, `offsets` 9, `limits` 6, `world` 11; `cursor names` 6.
- **Added lines only**: `git diff --numstat`: `kit.ts` 23 added, 6 changed (all in `row-deleted`); `kit.test.ts` 107 added, 0 changed. The gate's line check: exit 0.
- **DECISIONS**: the three lines named under "Owns" (`cursorNames`, `accept:run`, `TUI06`) and one on where the fake is stricter.
- **Type check of the test files** (the gate's `tsc` line): exit 0.
- **The three phases**: typecheck and lint side by side: exit 0. `node tools/verify.mjs --only check`: `verify: ok in 86.5 s`, exit 0. No full `pnpm verify`, as the brief says.

Also done, not kept in the repository:

- A throw-away connector and source, written after the briefs of TIMPVAS02, TIMPVAS03a and TIMPVAS03, passed all 40 cases of the kit against this fake without its files, once with each entry first. So the hand-written cells, columns and notices agree with one independent reading of TIMPVAS03a; the same person wrote both. The list `files` was not run through the kit, only compared with the raw attachments.
- The same source read whole with `order: 'changing'` and a stop after every page, and with `perSecond: 5` was never refused; without a pace, at `perSecond: 2`, it was.
- Faults planted by hand, each seen red: the number check of `cursorNames` left out; the blank reason not looked at; only the first name judged; an offset taken for another list; an offset that never dies; a window of 900 ms; a repeated query name taken; one wrong expected text.

Existing code (rule 14): nothing generic is in this step (a test double and a line in our own kit), so nothing was searched or copied.

## Plan changes needed

- **TIMPVAS03, TIMPVAS03b (`perSecond`)**: do not pass `s.clock` to the world: its 200 ms for each request hide a loop that never waits. Use `clock: clockOfWaits(() => s)` from the fake; it shows the waits only. `perSecond` and `offsetDies` without a clock throw.
- **TIMPVAS03 (options)**: their forms are `tooFast: { form: 'error' | 'errors' | 'spent', count, after? }` and `lostTable: { table, from }`; requests are counted from 1 over all with a good token. For `quota_spent` after the hour use `count: Infinity` and `after` large enough to let `fields` through.
- **TIMPVAS03 (notices)**: `airtableFake.notices` have `code`, `column` and `count`, as TIMPVAS03a says, and no `object`. If the source adds `object`, the case `notices` fails.
- **TIMPVAS03a (nothing to change, one reading to know)**: the fake expects a lookup of attachments to give the file names, and values inside any joined list to have `|` written `/`, also numbers and `true` as text (`x/y|7|true`).
- **TIMPVAS02**: `Retry-After` may come with a 503. The runner cannot see it, so nothing changes, but the head of the file should not say that no such header exists.

Deviations:

- The comment for `INVALID_REQUEST_UNKNOWN` says what is really not documented, since the word itself is (see above).
- The case `row-deleted` also fails a blank reason when the name is never sent, and notes every declared reason; stricter than the brief's words.
- `clockOfWaits` and `addRow` are not in the brief: without the first, `perSecond` proves nothing in the kit; without the second, "a new one does not come" cannot be tested.
- Where two pages disagree, each has a row of its own in the table.

Skipped: none. No live check belongs to this step.
