# TIMPVAS04a · Harden: signing in, refreshing, switches, tenants, the direct call

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Interfaces", for each known gap called shown its test and its line in FINDINGS, none failed, skipped or todo, all tests of sources and connectors, a type check of the test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line too.
No full `pnpm verify` here: TIMPVAS04 follows and the run at its end covers this step's files too, on one commit (order 159). Say so in the report.

**Reviewer: independent, Fable at high.** You saw neither the build nor this step. Start from the declaration of `airtable_signin` in types/airtable.ts and follow it through the OAuth code to every caller. Run the tests even if you change nothing, take each repair out and see red, plant faults of your own, and list what you ran and what you read. Rows for which the builder only wrote down today's behaviour: is it really today's, and is anything worse than the row says?
**For the orchestrator.** If this account's Fable usage of the week is above 70 %, the review runs on opus at high, so that nothing waits, and autobuild/FABLE_OWED.md gets a line: track TIMPVA, step TIMPVAS04a, "independent review of the Airtable sign-in, refresh, scopes and switches, done on Opus at high; Fable second look owed", the commits (COORDINATION.md section 13).

## Outcome

It is known, by a test each, what somebody gets who tampers with the sign-in, the refresh, the scopes, the switches or another tenant's ids. What is wrong in the connector is repaired (A1 to A4); what lies in shared code is shown by a test, pinned as a known gap and handed on by name (G1 to G7).

## Read

- autobuild/SPEC.md Q40.266, Q40.271; autobuild/steps/TIMPVAS02.md "Interfaces" (keys, entries, what the direct call can do); the reviews of TIMPVAS02, TIMPVAS03 and TIMPVAS03b, and the reader's notes on H10, H11, H13 and H15 if there are any
- packages/server/src/connectors/types/airtable.ts, whole; packages/server/src/connectors/oauth/ (flow.ts lines 150 to 190 and from `readTokenAnswer` on; refresh.ts, above all steps 3 and 7 to 9); call.ts `cleanOf`, `cleanJson`, `cleanData` and the steps 1b, 5 and 7; store.ts `createConnection`, `updateConnection`; src/jobs/connections-oauth-refresh.ts `dueConnections`; procedures/connections.ts `test`; intake/sources/run.ts lines 205 to 320, wait.ts
- packages/server/test/intake/sources/airtable-connector.test.ts, the describe `sign-in`: **take its set-up**, not the kit's, which rewrites the token address and stores a life of its own; packages/server/test/connectors/oauth-fake.ts; harden.test.ts lines 1 to 215 (A1: another tenant); test/workflows/connector-step.test.ts (a real step); run.test.ts lines 1219 to 1300 (a gate wrapped with `setEgressForTests`)
- the two readings of the connector, if the orchestrator hands them on: they suspect, a test proves
- docs/THREAT_MODEL.md, its lines on connectors and OAuth

## Owns

- packages/server/test/intake/sources/airtable-signin-harden.test.ts (new)
- repairs with a test each in packages/server/src/connectors/types/airtable.ts, packages/server/src/intake/sources/airtable.ts, the fake and their tests
- in airtable-connector.test.ts the one expectation that A3 changes (`never throws: bad_answer`, for `current_user`)
- `- TIMPVAS04a:` lines in docs/DECISIONS.md; lines at the end of autobuild/FINDINGS.md

## Do not change

`connectors/oauth/`, `call.ts`, `registry.ts`, `store.ts`, `run.ts`, everything of auth and permissions, oauth-fake.ts, the kit, tools/checks. A fault there is not repaired here, see "Known gaps".

## Interfaces

A describe for each heading below, beginning with its first word (`connector`, `H10 …`, `H11 …`, `H13 …`, `H15 …`). H1 to H9, H12 and H14 are TIMPVAS04. What another test already holds is not tested again: the report names that test.

### connector: repaired here, each test seen red first

| | Attack | End after the repair |
| --- | --- | --- |
| A1 | A 200 writes the token with `\u` escapes (all signs, or a single one; in `id`, a cell, a member name, `offset`). The gate cleans plain, percent-encoded and JSON forms, `JSON.parse` then makes the plain token, and `output` hands it on | `bad_answer`, token nowhere, both entries |
| A2 | The sign-in gave fewer or more rights than the two asked (`whoami` names the `scopes` of an OAuth token) | the connection's test fails |
| A3 | The connection's test meets a 200 with `{}`, HTML, or a 204: `ok` today, since it looks at the status only | the test fails |
| A4 | An account id of 100,000 characters, with NUL or a lone surrogate | no answer: `^[!-~]{1,200}$` |

- **A1** without making pages slow. `cleanSecrets` is not the way: call.ts builds its search anew for every text of an answer. Look at the body once before it is parsed: an escape that spells a sign a bearer token may hold (letters, digits, `- . _ ~ + / =`, RFC 6750) is an odd answer; one behind an escaped backslash is plain text and stays. JSON does not need such escapes; others (`\u003c`, `\u00e5`, control signs) pass, and so does `\/`, which many servers write (a token with a `/` stays a known limit). That Airtable writes none is not documented: "Not confirmed" in the head, and TIMPVAS05's live test looks.
  **Measure** `import_page` on an answer of about 4 MiB with 300,000 short cells and one of 4 MiB of backslashes, CPU before and after: at most 50 ms more. The figures go into the report.
- **A2, A3**: `current_user` alone reads strictly and throws `ConnectorInputError` for what it does not take; `callConnector` makes `invalid_answer` without a status of it, which `connections.test` shows as failed. `import_account` keeps `bad_answer`. Without `scopes` in the answer nothing is said: Airtable names them for OAuth tokens only, so a **pasted** token that can write is not seen (known limit, for docs/HUMAN_TODO.md).

### H10 sign-in, with the real definition

| Attack | Expected end |
| --- | --- |
| a forged `state`; a second finish with a used one | 400, 400; one token POST in all |
| fewer scopes than asked (`vendor.mode.scope`) | `?oauth=ok` (G5); the connection's test fails (A2) |
| more: `data.records:write` | stored as it comes (G5); the test fails (A2); every operation still builds a GET without a body |
| a client secret `a+b/c=` | the header is base64 of the **form-encoded** pair (`a%2Bb%2Fc%3D`), Airtable's page joins them raw. The fake decodes and cannot show a refusal, so look at the header. Safe: letters, digits, `- _ . *`. For HUMAN_TODO |

### H11 refresh

Two kinds of dead token. **Run out by our row** (`expiresIn = 30`):

| Attack | Expected end |
| --- | --- |
| a read, twice | one refresh each, a new pair each time, the old one never sent again |
| two reads at once | one POST; the other waits, at most 5 s, then `unavailable` |
| `invalid_grant`; 409 with JSON; 401 for the client | one POST, `signed_out`, then no request until a new sign-in, which clears it |
| the client id or secret is missing on the server | `refused`: no screen can explain it; say so for TIMPVW |

**Killed at the vendor while the row calls it good**: `callConnector` never refreshes after a 401. That is G1 and G2. The fake lets an old access token live, so the test deletes it from `vendor.live.access` itself, or both stay green.

### H13 switches and tenants, both entries

| Attack | Expected end |
| --- | --- |
| `intake.airtable` off: start, finish, the refresh job | `connector_off`, the state not spent, no POST |
| a key taken away between two slices | an `OpenSource` already open still reads, the next `openSource` is `connection_off` |
| the connection disabled or removed in the middle of a slice | `connection_off` at the very next call |
| tenant B with A's connection id: `openSource`, `callConnector`, `refreshConnection` | `connection_off`, `connection_missing` twice; no request, no call record in B |
| B's own connection with A's object key, A's offset, A's `left` in a cursor of `objects` | `not_allowed`; `cursor_expired`; `base_gone` counted and that base never asked for |
| A read, then B, then A, with one source object | nothing of one in the other |

### H15 direct calls, `known gap:` until TIMPVH sets `sources: ['import']`

| Attack | Expected end today |
| --- | --- |
| a **real** workflow step calls `import_page` on a colleague's sign-in, `size` as the formula `3` | done, with the rows |
| the same with a full page | the run fails with `too_large` (16,384 bytes), after the call was made |
| `connectors.core` and `intake.airtable_token` without `intake.airtable`: the procedures `create` and `test`, a direct call | all work: the very use the terms forbid |
| a data source and a scheduled import, all five operations, both entries | `operation_not_allowed`, no request (an ordinary test) |

### Known gaps in shared code

One test each, its name beginning `known gap: G1 ` (to G7). **What a test does not show is no finding**: then there is no such test and no line in FINDINGS, and the report's row says `not shown` and why. For what is shown: a line in autobuild/FINDINGS.md, `- TIMPVAS04a-G<n>, <date> (…): …`, with file, lines, what happens, the proposed repair and the test; and the report, as kind 1 for the orchestrator.

| | Where | What to show | Proposed repair |
| --- | --- | --- | --- |
| G1 | call.ts step 1b, refresh.ts step 3, the refresh job (it takes every 60-minute token at each run) | a refresh between a read's look at the box and its GET (wrap the gate) ends the old token: `http_401`, `readSlice` stops with `signed_out`; the row says connected, no failure; the next call is `ok` | after a 401 of an OAuth connector read the box again and repeat a GET once with a newer token, as advertising/transport/connected.ts `tokenAfter` does |
| G2 | refresh.ts step 8 | the refresh reached Airtable, its answer is lost (`timeout`): the row calls the dead token good, reads are `signed_out`; the next refresh sends the **used** token, is refused and marked; only a new sign-in helps | mark the pair as doubtful, tell the administrators at once |
| G3 | refresh.ts step 8, flow.ts `readTokenAnswer` | a 403 with HTML, a 409 without a body, and `invalid_client` after a wrong `OAUTH_AIRTABLE_CLIENT_SECRET` mark the connection for good, though the grant is alive; with the right secret back there is still no request | only an RFC 6749 refusal of the grant is final |
| G4 | store.ts `updateConnection` | with `intake.airtable_token` off a new token is still taken and sealed; the call after it is `connector_off` | ask for the connector's key as `createConnection` does |
| G5 | oauth/callback.ts, flow.ts | too few or too many scopes end in `?oauth=ok` | compare at the finish |
| G6 | oauth/store.ts `storeTokens`, the state of run.ts | the same connection signed in again as **another person**: a read goes on with the first one's cursor; the version is the same | TIMPVW keeps `account().id` with the state and starts anew when it changes |
| G7 | call.ts `cleanOf`, `cleanJson` | `import_page` with 300,000 short cells costs many times the CPU through `airtable_signin` (a refresh token is cleaned from each text) of what it costs through `airtable`; compare the two, no fixed time | clean `output` with `cleanData`, all texts at once |

## Done when

- the report has `## Looked at` with rows H10, H11, H13, H15 (`| H10 | what was tried | the test |`), `## Known gaps` with rows `| G1 | shown or not shown | the test |` to G7, the figures of A1, `## Findings` (severity, repair, test), `## For TIMPVH and TIMPVW`, `Known limits:` and the line `Open at high: 0`
- airtable-signin-harden.test.ts and all tests under packages/server/test/intake/sources and packages/server/test/connectors pass; the figures of the source stay at 0
- the three phases pass

## Out of scope

The rows of TIMPVAS04; a change of the OAuth code or of the call path; the live service.
