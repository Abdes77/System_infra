STATUS: DONE

# TIMPVGS01: what exists already, and the vendor facts of Google Sheets and Google Contacts

No code was written. Nothing in this report was checked against the live service. Origins: `note` is a line of the two vendor notes marked [S], or the types of `@googleapis/sheets` 18.3.0 or `@googleapis/people` 12.0.1 (named in the value); `memory` covers memory and every note line marked [M], [T], [G] or [D]; `not confirmed` is where sources disagree or nothing is known.

## Done when

- Five headings, each asked fact with a row, one of three origins per row: the sections below.
- No sentence claims a live check.
- `node tools/verify.mjs --only check`: exit 0 ("check ok: ... selftest", "verify: ok in 65.2 s"), run after the decisions lines were added.

## What exists

| Need | What does it | Where | Used by |
| --- | --- | --- | --- |
| Outgoing call and its gate | `callConnector` through `egress()` (`createEgress` of `@erp/egress`): fixed hosts, secret placeholders, size and time limits, call record. A source reaches it only by `ctx.call`; a failure keeps the status | `packages/server/src/connectors/call.ts`, `adapters/egress.ts`, `intake/sources/run.ts` | S04, S05, S07, S08 |
| OAuth 2 with refresh and revoke | code flow with PKCE S256, `tokenRequest`, `revokeRequest`, `refreshConnection`, `finishOAuthFlow`, `revokeTokens` (called by `connections.remove`); two connectors may name the same `OAUTH_*` pair | `connectors/oauth/`, `connectors/registry.ts` (`ConnectorOAuth`), `procedures/connections.ts` | S04, S05 |
| Reading an answer safely | `readAnswer`: strict UTF-8, JSON, at most 64 levels, else `bad_answer`; `cleanText` | `intake/sources/answer.ts`, `cells.ts` | S04, S05 |
| Cells, unique columns, times | `cellOf`, `choiceCell`, `isoTime`, `uniqueColumns`, `joinFields` | `intake/sources/cells.ts` | S06 to S08 |
| Runner | `openSource`, `askSource`, `readPage`, `readSlice`, `nextWait`; `defineIntakeSource` wants `account()` and `pace.maxCalls` x `timeoutMs` at most 12,000 | `intake/sources/run.ts`, `wait.ts`, `define.ts` | S07, S08 |
| Kit and its OAuth stand-in | `sourceCases`, `SourceFake`; for an OAuth connector the kit signs in against `startFakeVendor` and passes other requests to the fake | `packages/server/test/intake/sources/kit.ts`, `packages/server/test/connectors/oauth-fake.ts` | S02, S03, S07, S08 |
| Local time to UTC | `zonedInstant(date, 'HH:MM', zone)`, `isValidTimeZone` (`@erp/scheduling`, a dependency of `@erp/server`); seconds are added by the caller. It throws when the UTC result leaves the years 1 to 9999, and it does not know `GMT-07:00` (both tried here) | `packages/scheduling/src/time.ts` | S06 |
| A1 ranges | nothing in the repository. Own lines (`columnLetters`, quoting). Searched npm ("a1-notation", "a1 range spreadsheet column letters", "spreadsheet column name"): `@flighter/a1-notation` and `@segment/a1-notation` (MIT, "work with A1 notation"), `excel-column-name` (MIT, last release 2019), `@shogo82148/a1notation` (MIT, source read: quotes a tab name only when it judges it needed; the plan quotes every name). None taken: two tiny functions | to be written in `connectors/types/google.ts` | S04 |
| Sheet serial numbers to dates | no reader of serials; `packages/print/src/xlsx.ts` line 202 does the reverse from 30 December 1899. Searched npm ("excel serial date"): `excel-date-to-js` (MIT, last release 2022), `ssf` (Apache-2.0, last release 2020); both are made for Excel, whose serials count a 29 February 1900 (from memory). `read-excel-file` (MIT, planned by part 40 for TIMPR) reads files, not API numbers. Own lines: days added to 1899-12-30 | to be written in `google-sheets-cells.ts` | S06 |
| Phone numbers | `libphonenumber-js` 1.13.17 (MIT, installed), `normalizePhoneKey`. This track parses none: a source hands on the shown text or Google's `canonicalForm` | `packages/server/src/inbox/leads-resolve.ts` | later intake tracks |

## Google Sheets facts

| Fact | Value we build | Origin | Used in |
| --- | --- | --- | --- |
| API host | `sheets.googleapis.com`, path `/v4/spreadsheets/{id}` (`@googleapis/sheets`) | note | S02, S04 |
| Scopes `spreadsheets.get` accepts | `drive`, `drive.file`, `drive.readonly`, `spreadsheets`, `spreadsheets.readonly`; we ask `spreadsheets.readonly` only (`@googleapis/sheets`) | note | S04 |
| Class of `spreadsheets.readonly` | sensitive: verification, no security assessment | memory | S04, S11 |
| OAuth addresses | authorize `https://accounts.google.com/o/oauth2/v2/auth`, token `https://oauth2.googleapis.com/token`, revoke `https://oauth2.googleapis.com/revoke` | note | S04 |
| PKCE | the client library supports `code_challenge`; our flow sends S256 | note | S04 |
| Refresh token | `access_type=offline`; returned at the first authorization | note | S04 |
| Again a refresh token; client in the body | `prompt=consent`; `client_secret` in the form | memory | S04 |
| Access token life | about one hour (note's example 3599) | note | S04 |
| Testing status | refresh token ends after 7 days | note | S11 |
| `ranges` | repeated query name, one per range (`@googleapis/sheets`: `ranges?: string[]`) | note | S02, S04 |
| `fields` and `includeGridData` | with a field mask `includeGridData` is ignored; we send `fields` only (`@googleapis/sheets`) | note | S04 |
| `sheets[]` with `ranges` | only the parts that intersect the ranges asked, so only those tabs (`@googleapis/sheets`) | note | S04, S07 |
| Order of `sheets[]` | tab order | memory | S02, S04 |
| Order of `data[]` | one block per range, in the order asked | not confirmed | S02, S07 |
| `GridData` place | `startRow`, `startColumn` zero-based (`@googleapis/sheets`) | note | S04 |
| Values 0 and false left out | `startRow`, `startColumn`, `sheetId`, `index` absent when 0, `hidden` when false; read as 0 and false. An object left empty by it (`properties` of tab 0 when only `sheetId` is asked) may be absent too | memory | S02, S04 |
| 0 and false as a cell's value | written: `effectiveValue` is `{ numberValue: 0 }` or `{ boolValue: false }`, so a cell with 0 is not an empty cell | memory | S02, S04 |
| Trailing empty cells and rows | left out of `rowData`; an empty row between others is `{}` | memory | S02, S07 |
| Default format | `effectiveFormat` not written when it equals the spreadsheet's default (`@googleapis/sheets`); read as a plain cell | note | S02, S06 |
| `numberFormat.type` values | `TEXT`, `NUMBER`, `PERCENT`, `CURRENCY`, `DATE`, `TIME`, `DATE_TIME`, `SCIENTIFIC` (note 3.6; the package types it as `string`) | note | S06 |
| `errorValue.type` values | `ERROR`, `NULL_VALUE`, `DIVIDE_BY_ZERO`, `VALUE`, `REF`, `NAME`, `NUM`, `N_A`, `LOADING` (note 3.6; the package types it as `string`) | note | S04, S06 |
| Cell values | `effectiveValue` holds `numberValue`, `stringValue`, `boolValue` or `errorValue`; `formattedValue` is the shown text (`@googleapis/sheets`) | note | S04, S06 |
| Dates are serial numbers | whole part days, fraction part of the day (`@googleapis/sheets`: doubles in serial number format) | note | S06 |
| Day 0 | 30 December 1899; 1900 is no leap year (note 3.6) | note | S06 |
| Dates with `UNFORMATTED_VALUE` and `FORMATTED_STRING` (Q40.245) | a `values.get` matter: date cells as text, other numbers as numbers. We do not use it | memory | S06 |
| Phone numbers that lost a leading zero (Q40.245) | a number cell holds no zero; only `formattedValue` can show one | memory | S06 |
| Time zone of a sheet | CLDR name such as `Europe/Stockholm`, or a custom one such as `GMT-07:00` (`@googleapis/sheets`) | note | S06, S07 |
| Locale | `en`, `fil` or `en_US` form (`@googleapis/sheets`) | note | S02 |
| `sheetType` | `GRID` (the default), `OBJECT` (no `gridProperties`), `DATA_SOURCE` (`@googleapis/sheets`) | note | S02, S07 |
| Tab id | `sheetId` not negative, cannot change (`@googleapis/sheets`) | note | S07 |
| Range that starts outside the grid | 400 `INVALID_ARGUMENT`; never asked | memory | S02, S07 |
| Range that ends outside the grid | unknown (the answer may be cut to the grid, or 400); the fake refuses it, we never ask it | not confirmed | S02, S07 |
| Unknown or renamed tab in a range | 400 `INVALID_ARGUMENT` | memory | S02, S07 |
| Excel file that only lies in Drive | 400 `FAILED_PRECONDITION` | memory | S02, S07 |
| Unknown id, no right | 404; 403 `PERMISSION_DENIED` | memory | S02, S04 |
| Account call with this scope | none; `test` asks for a spreadsheet that does not exist and takes 404 as working | memory | S04, S07 |
| Reads per person | 60 a minute | memory | S07 |
| Reads per project | 300 a minute, shared by all our customers | memory | S07 |
| Refusal at the limit | 429; no `Retry-After` or remaining-quota header known | memory | S04, S07 |
| Does revoking one connection's token end the person's whole grant | expected yes, for the other Google connections too ("Not confirmed" 1) | not confirmed | S04, S05, S11 |
| Largest answer advised | about 2 MB advised, no hard size limit, 180 s; our cap is 4,194,304 bytes and 20,000 cells | memory | S04, S07 |

## Google Contacts facts

| Fact | Value we build | Origin | Used in |
| --- | --- | --- | --- |
| API host | `people.googleapis.com` (`@googleapis/people`) | note | S03, S05 |
| Sign-in hosts and flow | the same three OAuth addresses as Sheets, code flow, PKCE S256, `client_secret_post` accepted | note | S05 |
| Scope of `people.connections.list` | `contacts` or `contacts.readonly`; we ask `contacts.readonly` (`@googleapis/people`) | note | S05 |
| Scope of `contactGroups.list` | `contacts` or `contacts.readonly` (`@googleapis/people`) | note | S05 |
| Scope of `people.get` (`people/me`) | accepts `contacts.readonly`, among others such as `userinfo.profile` (`@googleapis/people`) | note | S05 |
| Does `people/me` give names with `contacts.readonly` alone | expected yes from the scope list; a 403 gives a nameless account | not confirmed | S05, S08 |
| Class of `contacts.readonly` | sensitive, no security assessment | memory | S05, S11 |
| Page size of connections | 1 to 1000, default 100 (`@googleapis/people`); we ask 200 | note | S05, S08 |
| Page size of groups | 1 to 1000, default 30 (`@googleapis/people`) | note | S05, S08 |
| Parameters with a page token or sync token | `connections.list`: all other parameters must match the first call (`@googleapis/people`). For `contactGroups.list` the types say nothing; we keep them the same there too | note | S03, S05, S08 |
| Does `pageSize` count among them | unknown; we keep the first size in cursor and mark, and only lower it after `too_large` | not confirmed | S03, S08 |
| Length and signs of the two tokens | unknown; we take `^[A-Za-z0-9+/=_.~:-]{1,16384}$` | not confirmed | S05 |
| Where the tokens are | `nextPageToken` absent on the last page; `nextSyncToken` only on the last page and only with `requestSyncToken=true` (`@googleapis/people`) | note | S03, S05 |
| Sync token life | expires 7 days after the full sync (`@googleapis/people`) | note | S08 |
| Does a change read give 7 new days | unknown; an expired mark is `cursor_expired` either way | not confirmed | S08 |
| Expired sync token, reason | `google.rpc.ErrorInfo` reason `EXPIRED_SYNC_TOKEN` (`@googleapis/people`) | note | S03, S08 |
| Expired sync token, status | 400 `FAILED_PRECONDITION`, older pages say 410; we take both | not confirmed | S03, S08 |
| Deleted person | in a sync answer with `metadata.deleted` true (`@googleapis/people`) | note | S03, S08 |
| Does it carry `metadata.sources` with the id | unknown; the types do not say | not confirmed | S03, S08 |
| `people/c<number>` | the decimal form of the hexadecimal id of the `CONTACT` source; the number may pass 2^53 | memory | S03, S08 |
| `resourceName` can change | when a field linking to a profile is added or removed; old names in `previousResourceNames`, in sync reads (`@googleapis/people`) | note | S03, S08 |
| Source id stays the same | yes | memory | S08 |
| `primary`, `sourcePrimary` | `primary`: the main entry over all sources, at most one per field; `sourcePrimary`: the main one within a source (`@googleapis/people`) | note | S08 |
| Partial dates | `year`, `month`, `day` with 0 for absent; `birthdays.text` is free text, `date` preferred (`@googleapis/people`) | note | S08 |
| 0 and false left out of an answer | numbers 0 (`memberCount`, a date part) and false booleans are absent | memory | S03, S08 |
| Default `sources` | contact and profile (`@googleapis/people`); we send `READ_SOURCE_TYPE_CONTACT` | note | S05 |
| `personFields` | required; the fourteen we name are all in the valid list (`@googleapis/people`) | note | S05 |
| Count | `totalItems` (`@googleapis/people`) | note | S05 |
| Reads a minute | 90 per person (an error log of 2022, second-hand) | memory | S08 |
| First page of a full read | an extra fixed quota, 429 above it (`@googleapis/people`) | note | S08 |
| Refusal at the limit | 429 `RESOURCE_EXHAUSTED`, reason `RATE_LIMIT_EXCEEDED` (note 3.9) | note | S03, S05 |
| 403 for overuse | some Google APIs answer 403 "rate limit exceeded"; our code reads every 403 as `not_allowed` | memory | S05, S08 |
| Kinds of group | `groupType` is `USER_CONTACT_GROUP` or `SYSTEM_CONTACT_GROUP`; `contactGroups/myContacts` and `contactGroups/starred` are system groups in use (note 3.6) | note | S03, S08 |
| Old system groups | `friends`, `family`, `coworkers`, `chatBusy`, `blocked`, `all`: nobody can be added any more | memory | S03, S08 |
| Group fields | `resourceName`, `name`, `groupType`, `memberCount`, `metadata.updateTime`; members not listed (`@googleapis/people`) | note | S05, S08 |

## Not confirmed

A live check (TIMPVGS10) has to settle these. Each says what our code does if it is wrong.

1. Revoking the token of one connection ends the person's whole grant to our app (from memory it does). Then removing one Google connection also ends the person's other Google connections, Sheets and Contacts, in this workspace and in any other. Our code: `connections.remove` revokes; the others answer `signed_out` and are connected again. The heads of the connector file (S04, S05) and TIMPVGS11's documents should say it.
2. Google's revoke address accepts our form (token, `token_type_hint`, client id and secret). If not, removal still goes through and the outcome is a code.
3. The order of `data[]` is the order asked, and two equal ranges give two blocks (the header asked twice when it is also the last filled row). If not: `bad_answer`, nothing is guessed.
4. Values 0, trailing empty cells and rows are left out as assumed. Missing ones are read as 0 or empty either way. A missing `properties` is read as `{}`, so as tab 0 (plan change 2). If a cell's 0 or false were left out of `effectiveValue`, the cell would be read as empty: look at one cell with 0 and one with `FALSE` in the live check.
5. A range ending outside the grid. We never ask one; no effect.
6. 404 for the made-up id of `check_access`. If Google answers 400 or 403, the connection test of Sheets fails and the predicate is changed.
7. 400 for an Excel file, an unknown tab and a range outside; 403 and 404 as assumed. If other: the notice or code is less exact (`refused`, `not_found`).
8. The limits (60 and 300 a minute for Sheets, 90 for Contacts) and 429. If lower or 403: a Sheets or Contacts read gets `rate_limited` and waits, or with 403 stops as `not_allowed`.
9. `pageSize` with a page or sync token. If Google refuses a lowered size: 400, `cursor_expired`, the read starts again.
10. Signs and length of the tokens. If they do not match: `bad_answer`, the pattern is widened.
11. Status of an expired sync token (400 or 410). Both are `cursor_expired`; another status would be `refused` and the mark is never renewed.
12. A deleted person's answer carries the source id. If not, we use `people/c<number>`; if that form is wrong too, the deletion names an id no row has, or is counted in `deleted_without_id`.
13. `people/me` with this scope alone. If 403: the account has no id and no name.
14. Sync answers give a token with fresh life. If not: a full read at least every 7 days, by `cursor_expired`.
15. Classes of the two scopes and the verification Google asks. No effect on code; the owner's line in `docs/HUMAN_TODO.md` (S11).

## Plan changes needed

1. `autobuild/steps/TIMPVGS02.md` lines 47 to 49, from "`sheets[]` in tab order" to "is `{}`.". The list of what is left out misses the values 0 and false of a tab, so the fake would never show that TIMPVGS04 reads tab 0 (`Kunder`) rightly. Put: "`sheets[]` in tab order, with `ranges` only the tabs asked for, `data[]` in the order asked. Left out as Google does: `sheetId`, `index`, `startRow`, `startColumn` when 0, `hidden` when false, a `properties` that is empty by that, trailing empty cells, trailing empty rows (`rowData` when all are), `effectiveFormat` for a plain cell; an empty row between others is `{}`; a cell's `numberValue` 0 and `boolValue` false are always written."
2. `autobuild/steps/TIMPVGS04.md` line 79. The mask of `import_heads` asks only `sheetId` of `properties`, so for tab 0 `properties` may be `{}` or missing. Put: "a missing `properties` is `{}`; a missing `sheetId`, `startRow` or `startColumn` is 0".
3. `autobuild/steps/TIMPVGS04.md` line 83. "the type if it is one of the names in Google's types" cannot be done: `@googleapis/sheets` types it as `string`. Put: "the type if it is one of `ERROR`, `NULL_VALUE`, `DIVIDE_BY_ZERO`, `VALUE`, `REF`, `NAME`, `NUM`, `N_A`, `LOADING`, else `ERROR`".
4. `autobuild/steps/TIMPVGS06.md` line 72 (with line 45, "none throws"). "Ask `isValidTimeZone` first and never catch the error of `zonedInstant`" is not enough: `zonedInstant` also throws in a known zone when the UTC result leaves the years 1 to 9999 (0001-01-01 00:00 in `Europe/Stockholm`, 9999-12-31 23:59 in `America/New_York`). Add to the row: "A `DATE_TIME` whose local date, after rounding, is before 0001-01-02 or after 9999-12-30 is the decimal; `zonedInstant` is never called for it."
5. `autobuild/steps/TIMPVGS07.md` line 51. "rows 1 to 20 and at most 500 columns" must stay inside the grid, which the fake of TIMPVGS02 refuses to leave and which has 26 columns by default. Put: "`import_heads` with, for each tab, `to` = min(20, the tab's rows) and `columns` = min(500, the tab's columns); a tab with 0 rows or 0 columns is `tab_not_a_table` and is not asked".
6. `autobuild/steps/TIMPVGS07.md` line 54. A 400 means an Excel file only where the first call gave it; `import_heads` can give 400 for a tab renamed or shrunk between the two calls. Put: "400 of `import_spreadsheet` is `not_a_google_sheet`; a 400 of `import_heads` is returned as it is (`refused`, like the other codes), never `not_a_google_sheet`".
7. `autobuild/steps/TIMPVGS08.md` line 75. Add after "gives the digits as hexadecimal": "through `BigInt`, never `Number` (the id passes 2^53)".

## Deviations

- None from the brief. One remark: the note (3.3) and the types both list `contacts.readonly` among the scopes of `people.get`, so `people/me` with that scope alone is likelier to answer than TIMPVGS05 and TIMPVGS08 suppose; their fallback stays right.
- `packages/server/test/intake/sources/kit.ts` has no `fixedFields` today; TIMPVGS08 already says what to do then.
- Decisions: two `TIMPVGS01` lines at the end of `docs/DECISIONS.md`.

## Skipped

No live check in this step (TIMPVGS10).
