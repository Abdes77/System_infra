# Independent review: TIMPVGS08a + TIMPVGS09 (bdcaf5422..4f41d90f3, without autobuild)

VERDICT: **B** — may go on after MUST-1 and MUST-2. No regression found in the diff: 30 of 32 planted faults were red. If the owner keeps threat-model limit 2 as accepted, MUST-1 becomes a SHOULD and only MUST-2 is left.
Nothing in the product calls `openSource`/`readSlice` yet (grep: only tests), so today no source data is stored, queued or shown; every finding below becomes live when TIMPVW wires the job.

## MUST

**MUST-1. The access token reaches labels and cells exactly, when it comes back in JSON `\u` escapes.** `packages/server/src/connectors/call.ts:669` cleans what an operation read with `clean` (refresh token and named values) and not with the secrets the request carried; `errorDetail` (:649) and `body.read` (:685) do use `cleanWith(sentSecrets(req, secrets))`.
- Shown through the real gate and `callConnector` (kit `startSource`, token echoed in the vendor's body): contacts, account label = the exact access token; sheets, column labels `A`,`B`,`C` = the exact token. Same for upper-case escapes and for only the first character escaped. The refresh token in the same forms is cleaned (`[secret]`).
- It is a documented limit (docs/THREAT_MODEL.md:1380, "open at medium; the place to close it is … connectors/call.ts") and is pinned by a test that expects the leak (`test/intake/sources/harden.test.ts:555`, "A5, a known limit"). Only the vendor can trigger it.
- Smallest repair, tried: line 669 → `cleanData(answer, cleanWith(sentSecrets(req, secrets)))`. With it the three escape forms give `[secret]`; `test/connectors`, `test/intake/sources`, `test/workflows`: 68 files, 2070 passed, 1 failed, and the one is A5 itself, which must then be turned round. Not closed by this line: the token with U+0000 inside (run: exact token after the source's `cleanText`), split over two texts, base64, lower-case percent hex, reversed (all run: pass through; limits 1 and 2 of the threat model).

**MUST-2. H9's proof for sheets is empty.** `test/intake/sources/google-harden.test.ts:1536`: the `echo` fault replaces `"name":"[^"]*"`, which cuts a tab title of the fake at its escaped quote (`"title":"<token>"2025\"!A1"`), so the body is no JSON. Run: under `echo` all sheets questions answer `bad_answer` (objects, fields, page; `JSON.parse`: "Expected ',' or '}' … position 399"); the test's only positive check (`toContain('[secret]')`) is met by contacts alone. With output cleaning removed entirely (F04) google-harden stays 94/94 green. Repair: a pattern that respects escapes (`"(?:[^"\\]|\\.)*"`), a check that each source's answers hold `[secret]`, and the escaped form once MUST-1 is in.

## SHOULD

S1. **A title row with two filled cells is taken as the header, silently** (`google-sheets-cells.ts:44-53`, first row with ≥2 filled cells). Run: rows `["Customer list","exported 2026-01-01"]`, `["Name","Town","Phone"]`, … → columns `Customer list`, `exported 2026-01-01`, `column_3`; `Name/Town/Phone` handed on as record 2; no notice. The S09 review's "2,495 sheets with titles above the header read whole" did not cover it. Repair: a notice when a row below the chosen header has more filled cells.
S2. **Contacts: a 200 `{}` in the middle ends the read as complete.** Run: page 1 with 2 people, `nextPageToken`, `totalItems: 500`; page 2 `{}` → `done`, 2 rows, no mark, no notice (`google_contacts.ts:525-545`; the builder lists it as known). Repair: with a page token used and neither rows, next nor sync token → `bad_answer`; or a notice when `contacts` ends without a mark.
S3. **Sheet cells changed in meaning without a notice** (`google-sheets-cells.ts:238-247`), run: `TIME` 36:00:00 → `1.5`, −6:00 → `-0.25` (type number); `PERCENT` 50% → `0.5`; `DATE` out of range → the bare serial. By reading the code: leading zeros are dropped for `-007`, `007.50`, `01,234` (`keptForm`, :204-211). Repair: a counted notice with the column, as for `time_cut`.
S4. **The mark machinery exists only because `redactSecrets` builds its search anew for every text** (`packages/egress/src/request.ts:72`). Building it once in `cleanOf` (`call.ts:175-189`) makes text-by-text as fast as one pass and removes the mark, the redraws and the slow path. Until then the slow path is unbounded (see timing).
S5. **Built-in text outside the catalog:** `google_contacts.ts:360,365` (`'Contacts'`, `'Labels'`), from TIMPVGS08, not this diff. No notice code (`row_repeated`, `rows_added`, `currency_not_read`, …) has a catalog text anywhere in the tree (grep): "said to the person" is today a code in `SourcePage.notices`.
S6. **A 1-column tab with a 2,000,000-row grid and 50 filled rows**: run: `done`, 2,001 pages, 4,004 calls (two per page, `google_sheets.ts:711,727`); at the pace of 1 s a call over an hour, and 4,004 call, audit and outbox rows, for 50 rows.

## NOTE

N1. Rows swapped during a read (one already read, one not, last row handed on unchanged): run: `done`, 2,500 rows, 2,499 distinct, `Person 2400` missing, `Person 5` twice, no notice. Known (`google_sheets.ts:11-14`); the sentence the S09 review proposes for the person is in no catalog.
N2. Contacts members never read or dropped silently (run with one full person; `connectors/types/google.ts:485`, `google_contacts.ts:279-322`): second name, second nickname, second note; `phoneticGivenName`; e-mail `displayName`; organisation `location`, `jobDescription`, `startDate`; address `countryCode`; `imClients`, `occupations` and every field not in `PERSON_FIELDS`.
N3. Sheets, by the field masks (`google.ts:157-165`; not runnable here): merged cells come as empty cells; a link behind a cell's text, notes and images in cells are not asked for.
N4. Two page tokens that take turns (contacts): run: 250,002 calls until `too_many_rows`; at 700 ms a call about two days. A token equal to the one just used is `bad_answer` at once.
N5. Page tokens with a space, a brace, non-ASCII or 16,385 characters: `bad_answer` (run). If Google's real tokens have such characters, every read of more than one page stops.
N6. F05 (refresh token no longer cleaned) is green in the three files of this change and red only in older ones; G09 (named values not cleaned from answer headers, `call.ts:237`) is green in 10 connector test files: `contentType` (:675, :681) is returned from the header and no test echoes a secret there.
N7. Not cleaned by design: a secret of digits echoed as a JSON number in `output` (numbers stay, `call.ts:669`); a secret split over two texts.
N8. Money cells are handed on as decimal text of the double plus a currency column (`"1234.5"`, `"EUR"`); minor units are the importer's work. A `DATE_TIME` in an unknown zone is a wall clock without `Z`, with `time_zone_unknown` and the column.
N9. The policy of every `import_*` call also allows the two sign-in hosts (`google.ts:426,576`); the URL is a constant host, so no input can use them.

## Answers

1. **Secrets.** Raw, percent-encoded (upper-case hex) and JSON-escaped echoes are cleaned in names, cells, page tokens, headers and error bodies (run). Leaks: MUST-1 and the forms listed there. Log: one line, source key and error class only (`run.ts:149`). Call record: method, host, path, status, sizes (`call.ts:390-411`); audit `{source,status,code}`. Thrown errors: fixed texts. No regex is built from a secret (Aho-Corasick, `egress/src/replace.ts`), so regex characters and a one-character secret are harmless. **Time**, through `callConnector`, quiet machine, 1.7 million empty texts: one pass 0.25 s (one secret) and 0.24 s (three); three cut marks then text by text 7.2 s (one secret of one private-use character) and 44.5 s (three secrets, 1+100+99 characters; the S09 review had 118-130 s). 4 million `a` against `a^199 b`: 0.05 s. During all of it the thread is held (0 of 889 timer ticks in the 44.5 s): every tenant of the process waits and no time limit applies, the gate's being over. Reaching it needs a named value with a private-use character and three cut marks in a row, about 2 in a thousand million calls; Google's tokens cannot.
2. **Isolation and egress.** No module-level cache holds tenant data: `bounds` (WeakMap by the opened object, `run.ts:241`), `labelsOf` (WeakMap by the caller's option list, `cells.ts:120`), registries of code. The credential is read by `getTenantDb`'s `TenantDb` and opened for tenant, connection and host (`call.ts:482-488`). Hosts: `sheets.googleapis.com`, `people.googleapis.com`, constants; id by pattern (F10 red), tab name quoted and through `URLSearchParams` (F09 red), tokens by pattern (F12 red); redirects are not followed (`egress/src/request.ts:593`, default 0). Cursors: the sheets cursor is bound to spreadsheet and tab (F11 red), to no tenant or connection; the contacts cursor is Google's token and a size, and whether Google binds it to the account cannot be checked here.
3. **Reading.** Right or said, by run: repeated id (`row_repeated`), rows appended or pushed past the end (`rows_added` with count), row inserted or deleted above, cells shifted up (`cursor_expired`), error and loading cells (notice with column), unclear currency (notice with column), duplicate and empty headers (`Name`, `Name_3`, `column_3`, `column_3_2`), leading zeros, `+46…`, booleans, 1e21, dates as serial and as text, missing or low row count (F14 red). Silent: S1, S2, S3, N1, N2, N3.
4. **Limits.** 429 and 5xx: 30, 60, 120, 240, 480, 900 s plus up to a tenth, hourly after an hour, stop after 24 h (`wait.ts`); `Retry-After` is not read. All calls are GETs; the state moves only after `onPage` returned (`run.ts:954-962`), so a retry reads the same page again, and each try writes one more call record. A page starts only if its worst case fits into the 15 s slice. Memory: one answer of at most 4 MiB at a time; a tab stops at 250,000 rows with `too_many_rows`, so a million-row sheet is never read whole (said as a code). Revoked or expired sign-in: `signed_out`, stops at once. A stop half-way leaves the cursor; resume has no duplicates or holes but for N1.
5. **Rules.** Writes: `commitChange` only (`call.ts:382`). No raw connection, `eval`, `new Function` or dynamic import in the changed files (grep). Ids `newId()` (:380). Feature keys on both sources, off unless granted. No `package.json`, lockfile or THIRD_PARTY change: no new dependency. Catalog: S5. Copying from the named projects: nothing seen; not provable by reading.
6. **Tests unmodified:** `connectors/call.test.ts` 49/49; `google-harden.test.ts` 94/94; `google-sheets.test.ts` 90/90.

## Planted faults (one at a time, file restored after each)

| Id | Fault | Test files run | Result |
|---|---|---|---|
| F01 | text-by-text fallback does not clean | call | red 5 |
| F02 | a cut mark is accepted | call | red 13 |
| F03 | object keys not cleaned | call | red 15 |
| F04 | output not cleaned again | call, harden | red 16 in call; harden green |
| F05 | refresh token not cleaned | call, harden, leak | **NOT red** (158 passed); red 5 in oauth-refresh, body-option, google-*connector*, isolation/oauth |
| F06 | the same mark for every call | call | red 10 |
| F07 | error detail not cleaned | call, harden | red 3 |
| F08 | one mark only before text by text | call | red 9 |
| F09 | quote in tab name not doubled | harden | red 3 |
| F10 | spreadsheet id unchecked | harden, google-connectors | red 1 |
| F11 | cursor hash without the ids | harden | red 1 |
| F12 | page token unchecked | harden, google-connectors | red 1 |
| F13 | no `onceEach` | harden | red 1 |
| F14 | low row count accepted | harden | red 3 |
| F16 | `rows_added` not said | harden, sheets | red 2 |
| F17 | leading zeros dropped over 1,000 characters | harden, cells | red 1 |
| F18 | `knownZone` not used | harden | red 1 |
| F19 | two tabs with one id accepted in reads | harden | red 2 |
| F20 | last row handed on not compared | harden, sheets | red 5 |
| F21 | lost currency not said | harden, sheets, cells | red 1 |
| F22 | empty 204 mid-read accepted | harden, contacts | red 4 |
| F23 | shrunk tab read on | harden, sheets | red 1 |
| F24 | currency searched at any length | harden | red 1 |
| F25 | `deleted` of any type accepted | harden, contacts | red 1 |
| F26 | search cursor without `r` | harden | red 1 |
| G02 | spreadsheet without a tab accepted | harden | red 2 |
| G04 | offset zones not rewritten | harden, cells | red 1 |
| G05 | `row_repeated` not said | harden | red 1 |
| G06 | re-ask of the kept row without `r` | harden, sheets | red 1 |
| G09 | answer headers not cleaned | call, leak, body-option, then 7 more connector files | **NOT red** (77 and 184 passed) |
| G10 | error detail without the sent secrets | call, leak, body-option, harden | red 2 |
| G11 | first of a repeated id kept | harden | red 1 |

## Where the builders' reports are wrong or incomplete

- TIMPVGS09.md, row H9 ("the token written into names, cells, page tokens, headers and errors"): for sheets the echo gives `bad_answer` everywhere (MUST-2).
- TIMPVGS09.md known limits and THREAT_MODEL.md:1380 ("the gate cleans the bytes, before the JSON is read"): incomplete; `call.ts` already cleans after the parse, for the refresh token and, in two of three paths, for the sent token. Only line 669 leaves it out.
- TIMPVGS09.review.md, "all 2,495 that have a header were read whole": not for a title row with two cells (S1).
- Timing: their figures are the function alone; mine through `callConnector` are lower (7.2 s and 44.5 s against 11-15 s and 118-130 s) with other secrets. Both agree there is no bound.
- TIMPVGS08a reports: nothing found wrong; their planted faults match F02, F06, F08.

## What I ran, read, did not look at

- Ran (after 20:10 UTC; databases dropped and rebuilt with this tree): the three changed test files unmodified; 32 faults in 34 runs; a throwaway experiment file through the kit and the gate (echo forms, cell conversions, changes during a read, contacts) and a timing file through `callConnector` with planted marks; the repair of MUST-1 against 68 files. Kept: `/tmp/claude-0/s/270679771557/scratchpad/rev/faults.py` and `/tmp/claude-0/s/270679771557/scratchpad/rev/zz-review.test.ts.txt`. Worktree left clean and removed; nothing committed or pushed.
- Read: the whole source diff, `call.ts`, `connectors/types/google.ts`, `google_sheets.ts`, `google_contacts.ts`, `google-sheets-cells.ts`, `cells.ts`, `run.ts`, `define.ts`, `answer.ts`, `wait.ts`, `egress/src/replace.ts`, parts of `egress/src/request.ts`, `oauth/refresh.ts`, the head and H9 of google-harden.test.ts, the added tests of call.test.ts, the four reports (last).
- Not looked at: OAuth sign-in, callback and token store; the gate's DNS and address checks; the fakes' faithfulness; pipedrive; summer-time edges of `zonedInstant`; most of the 2,028 lines of google-harden.test.ts beyond what the faults exercised. Not run: `pnpm verify`, typecheck, lint, `pnpm check`, e2e, the full suite.
- Could not verify: anything against the real Google — token shapes and lengths, the 404 of `check_access`, that zero values and trailing empty rows are left out, whether the last page always carries a sync token, whether quota refusals are 429 or 403, what merged cells look like, whether a page token is bound to the account.
