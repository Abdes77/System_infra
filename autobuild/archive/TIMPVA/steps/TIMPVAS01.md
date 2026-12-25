# TIMPVAS01 · The vendor facts, one member of the kit, the made-up Airtable

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", none failed, skipped or todo, all of
packages/server/test/intake/sources green, a type check of the test files, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so run the gate's `tsc` line too. No full `pnpm verify` here: only test code changes, and the run at the end of TIMPVAS02 covers it (order 159).

**Reviewer.** You did not see the work; try to break it. First the change in kit.ts: can a source that really reads by number now pass `row-deleted`? Then open five of the pages named in the facts and compare. Then the fake: one kinder than the vendor hides faults.
Run the step's tests even if you change nothing, plant faults of your own and see red, and list in the review what you ran and what you read.

## Outcome

The facts stand in the repository with address and date. The kit can judge a vendor whose cursor parameter is named `offset`. A fake Airtable stands, written before connector and source, with what a complete read must give written by hand.

## Read

- autobuild/SPEC.md Q40.265, Q40.271; docs/design/part-40-vendors/airtable.md sections 3 to 6; docs/design/part-40-sources.md sections 4, 5, 7
- packages/server/test/intake/sources/kit.ts: `SourceFake` and its parts (lines 78 to 185), `OFFSET` (257), `faults`, and the cases `row-deleted`, `same-columns`, `three-pages`, `bad-text`, `too-large`, `empty-body`, `expired-cursor`, `never-ending`, `hostile-cursor`, `foreign-next`; kit.test.ts lines 300 to 380 (how `fixedFields` is tested); fakes/sample.ts, fakes/pipedrive.ts
- autobuild/steps/TIMPVAS02.md "Operations", TIMPVAS03a.md, TIMPVAS03.md and TIMPVAS03b.md "Interfaces": what will be asked and what must come out

## Owns

- packages/server/test/intake/sources/fakes/airtable.ts, packages/server/test/intake/sources/airtable-fake.test.ts (both new)
- packages/server/test/intake/sources/kit.ts and kit.test.ts: added lines for the one member below, nothing else
- `- TIMPVAS01:` lines in docs/DECISIONS.md, new section `## Final build, track TIMPVA` at the end of the file. The plan changed lines of autobuild/SPEC.md that no longer held; one line here for each of these, with its reason: the kit gets the member `cursorNames`; the closing run is one `pnpm verify` read by the gate, not `accept:run --only verify`;
  no screen is built here: nothing starts a read before TIMPVW, and TIMPVW builds the API only. TUI06 of part 59 ("imports, data sources and connected accounts") is the nearest track in the catalog, but its list of steps does not name the picker, the sign-in or the words for the codes, so they stand in the closing report for the chain session to place

## Do not change

All of packages/*/src; cases.ts, cases-extra.ts, breakers.ts, the other fakes, oauth-fake.ts.

## Interfaces

### Airtable facts

Read on Airtable's own pages on 24 December 2026 while this plan was written. **Check each against its page again** with `curl -sS <address>` (documentation only: never `api.airtable.com`, never the OAuth addresses, no account, no key) and write the table into the report, **one row for each fact and page, the address in full** (a fact of two pages is two rows): fact, value, address, date read, `confirmed` or `not documented`.
A page that does not open keeps the value with "read 2026-12-24 for the plan, not read again". W/x = `https://airtable.com/developers/web/api/x.md`, S/n = `https://support.airtable.com/articles/n`.

| Fact | Page |
| --- | --- |
| `GET /v0/meta/bases`: 1,000 a page, `{ bases: [{ id, name, permissionLevel }], offset? }`; levels none, read, comment, edit, create, interfaceOnly, permissionSetOnly; 200 with an empty list when a company blocks the integration | W/list-bases, W/errors |
| `GET /v0/meta/bases/{base}/tables`: all tables with fields `{ id, name, type, options? }`, no paging; new field types may come any day | W/get-base-schema, W/model/table-model, W/field-model |
| `GET /v0/{base}/{table}`: `pageSize` 100 by default and at most; `{ records: [{ id, createdTime, fields }], offset? }`; `returnFieldsByFieldId=true` gives ids as keys; `""`, `[]`, `false` are left out; without `sort` and `view` "the order of records is arbitrary"; address at most 16,000 characters | W/list-records |
| An offset no longer taken: 422 `{"error":{"type":"LIST_RECORDS_ITERATOR_NOT_AVAILABLE"}}`, start from the beginning. Its lifetime: not documented | W/list-records |
| 5 requests a second per base; 50 for all personal tokens of one user; then 429 and 30 s. No header that tells what is left, and no `retry-after` for 429, is documented | W/rate-limits, W/errors |
| 429 body `{"error":{"type":"RATE_LIMIT_REACHED","message"}}`, elsewhere `TOO_MANY_REQUESTS`: do not rely on the word. A third party shows `{"errors":[{"error":"RATE_LIMIT_REACHED"}]}` (not documented) | W/errors, S/2111090641 |
| Calls a month: Free 1,000, one grace period of 30 days, then 429 `PUBLIC_API_BILLING_LIMIT_EXCEEDED`; Team 100,000, then slowed to 2 a second, while S/2111090641 names the 429 for Team too: the pages disagree, both must work | S/7735693959, S/2111090641 |
| A deleted or missing base, table or record: **403** `INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND`, not 404 | S/2111090641 |
| Error body `error: { type, message? }`, or plain `{"error":"NOT_FOUND"}`; 400, 401, 403, 404, 406 (blocked), 413, 422, 500, 502, 503 | W/errors |
| Authorize `https://airtable.com/oauth2/v1/authorize`, token `/oauth2/v1/token`, form, PKCE S256; "Basic base64url(id:secret)" where the official example uses plain base64 | W/oauth-reference |
| Code 10 minutes and once; access 60 minutes, refresh 60 days; a refresh ends the old pair; 409 when just refreshed; "frequent invalid refresh requests may result in token revocation"; no revoke address for an integration | W/oauth-reference |
| Scopes `data.records:read`, `schema.bases:read`; `GET /v0/meta/whoami` needs none: `id`, and `email` only with `user.email:read` | W/scopes, W/get-user-id-scopes |
| Ids begin `app`, `tbl`, `rec` (stated), `fld` (examples); the length is not documented | S/4688931572 |
| Cells: selects are names, links lists of record ids, lookups flat lists, percent a fraction, duration seconds, people `{ id, email?, name? }`, barcode `{ text, type? }`, AI text `{ state, value, … }`, attachments `{ id, url, filename, size, type }` whose links end after 2 hours. A computed cell in error: not documented; pyairtable 3.5.1 expects `{ error }` or `{ specialValue }` | W/field-model |
| `LAST_MODIFIED_TIME()` is the last change by a person in a field that is not computed, blank for a record never edited. That it works inside `filterByFormula`, how exact and in which zone: **not documented** | S/7330071120, S/3423064340 |
| Terms (last updated December 1, 2022): no direct competitor without written consent; no use of "a User's personal access token"; more than 15 calls a second is an "excessive data load" | https://www.airtable.com/company/developer-terms |

### The kit member

`SourceFake.cursorNames?: Readonly<Record<string, string>>`: query names that look like an offset but carry the vendor's opaque cursor, each with its reason. Only `row-deleted` reads it: a name matched by `OFFSET` and
declared there does not fail the case, **unless** the reason is blank or any value sent under it is a plain number (`/^\d+$/`). The case takes only the first matching name today (`name.find`): now **every** matching name of a request is judged, so a declared name hides no other. The reasons go into the note the case returns. Without the member nothing changes.
Tests in kit.test.ts, describe `cursor names`: declared with a token passes and is noted; declared with a number, a blank reason, an undeclared one, and a declared `offset` beside an undeclared `start` all fail with their message.

### The fake

Exports `AIRTABLE_TOKEN`, `airtableWorld(options?)`, `airtableVendor` (as pipedriveVendor: the fake without what only a source needs) and `airtableFake: SourceFake`. Hosts `api.airtable.com` first, `airtable.com`. Entries, in this order: `airtable_signin` with `secrets: {}`, which the kit signs in through its own OAuth vendor, then
`airtable` with `secrets: { token: AIRTABLE_TOKEN }`. The kit runs four cases for both and the others for the first, the way the terms allow; TIMPVAS03 and TIMPVAS03b run all of them for the second too, so nothing in the fake may depend on the order of the entries. No `params`, `posts`, `users`, `pipelines`.
`cursorNames: { offset: … }`; every object `paging: 'cursor'`, `changes: 'full'`; account `{ id: 'usr…', label: null }`. Everybody and everything is invented; mail at `example.com`.
Three things the kit expects without a word: `notices` are the sums of the pages of **rows** only, not those of `fields` or `objects`; `freeText` lists the field **ids** of the text fields too, since the answers name cells by id; and the cases `bad-text`, `row-without-id` and `deep` change `raw.id` and `raw.text` on a flat row, so `edit` hands them a flat row and puts the changed values back under `fields`.

**As the pages say, and stricter.** Only GET; bearer token of `tokens`, else 401; an unknown path 404; a base, table or right that is missing 403 as above; an unknown, repeated or empty query name 422 `INVALID_REQUEST_UNKNOWN`; `returnFieldsByFieldId` must be `true`; `pageSize` 1 to 100. An offset this world did not give for this table: 422 as above.
Each shape no page documents (computed cells in error, the form and life of an offset, the second form of 429, the word `INVALID_REQUEST_UNKNOWN`) has a comment `not documented: <where it is from>`. Offsets are `itr<14>/rec<14>` (from memory): an iterator that fixes the ids at the first page, and the record after which to go on, so any page size works from any offset, unless `offsetPerSize` is set. A record deleted meanwhile is left out, a new one does not come. The default order is fixed and is not the order of creation.
Options: `order: 'changing'` (every read without an offset starts in another order), `offsetPerSize` (an offset asked with another `pageSize` than it was given for: 422; whether Airtable does so is not documented), `offsetDies: <seconds>`, `perSecond` with a `clock` (a sixth request to one base inside 1,000 ms of that clock is a 429, and the base refuses for 30 s; an answer moves that clock by 50 ms, since the kit's own 200 ms would hide a loop without a pace), `basesPerPage` (default 2), `tooFast: 'error' | 'errors' | 'spent'` with a count of requests to refuse in each form of 429, `hiddenBase` (403 on the tables of one base), `lostTable` (403 from a given request on), `emptyTable`, `noBases`.

**Data.** Three bases: two readable, one with `permissionLevel: 'none'`. Largest table 340 records (three full pages of 100 and one of 40), one of 130 whose links point to the first and to itself, two small ones. By hand in `cells`, over all tables: every field type of the table in TIMPVAS03a at least once full and once missing;
long text of 20,000 characters; `|`, quotes, line breaks, emoji, Arabic; two selects that differ only in case; a choice no longer in the schema; both error forms; AI text in each state; a person without e-mail; records with one `createdTime`; a field named like another, one named `__proto__`, one with an empty name; `files` complete.

## Done when

- autobuild/reports/TIMPVAS01.md has `## What exists`, `## Airtable facts` (at least 18 rows with an address), `## Not confirmed`, `## Plan changes needed`
- describes of airtable-fake.test.ts: `answers`, `bases`, `records`, `offsets` (also `offsetPerSize`, `offsetDies`), `limits` (also `perSecond`), `world`; and `cursor names` in kit.test.ts
- kit.ts and kit.test.ts have added lines only (up to 6 lines of `row-deleted` itself may change); the three DECISIONS lines named under "Owns"
- all tests of packages/server/test/intake/sources and the three phases pass

## Out of scope

Connector, source, feature keys; any call but reading documentation.
