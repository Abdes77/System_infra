# TIMPVAS02 · independent security reading of the Airtable connectors

Read only; nothing was run, no test, type check, phase, server or browser. Every point is **SUSPECTED**.
Read: `packages/server/src/connectors/types/airtable.ts` (whole), its lines in `types/index.ts`,
`packages/config/src/features.ts`, `en.json`, `.env.example`, `registry.test.ts`, `contract.test.ts`,
the `- TIMPVAS02:` lines of `docs/DECISIONS.md`, `airtable-connector.test.ts` (whole), the step file,
and every caller: `connectors/call.ts`, `registry.ts`, `store.ts`, `secret-box.ts` (binding only),
`oauth/{start,state,pkce,redirect,dialects,flow,callback,refresh,revoke,store}.ts`,
`jobs/connections-oauth-refresh.ts`, `intake/sources/{answer,run,wait}.ts`, `procedures/connections.ts`,
`workflows/steps/callConnector.ts`, `datasources/{rows,connector-kind}.ts`,
`import-schedules/definition.ts`, `schedule/calendly*.ts` (the `current_user` name),
`packages/egress/src/{request,replace,check}.ts`. No file named review or reading was opened.
Airtable's own pages could not be read from this session (`airtable.com` does not resolve: it is not
in the session's allowed network), so every vendor fact below is the one the head of airtable.ts states.

Paths below are relative to `packages/server/src/` unless they begin with `packages/`.

---

## A. In the connector itself (`connectors/types/airtable.ts`)

### A1 · SUSPECTED · LOW · the bearer token comes out of an answer when the vendor writes it in `\uXXXX` escapes
- Where: airtable.ts 334-355 and 361-370 (neither entry has `cleanSecrets`); 172-184 (`reading`,
  `readingRows` parse the body and hand strings on); with call.ts 662 and packages/egress/src/request.ts 115-127.
- What goes wrong: the gate cleans the injected value as sent, percent-encoded and as `JSON.stringify`
  writes it (request.ts `formsOf`). A 200 body such as `{"id":"\u0070\u0061\u0074…"}` (each sign of
  the token as a `\u` escape) passes the gate unchanged, `readAnswer` parses it to the plain token, and
  call.ts 662 cleans the output with `clean`, which names only `def.cleanSecrets` (none here) and the
  kept OAuth names (the refresh token). So `output.id`, or any cell of `output.rows`, holds the pasted
  token (`airtable`) or the access token (`airtable_signin`) in clear; from there it reaches a workflow
  step's output and variables, or the rows of an import. The error path and `body.read` are safe
  (`cleanWith(sentSecrets(...))`, call.ts 642 and 678); only `output` is not. The refresh token is covered.
- Who can do it: only the vendor (or whoever answers for it). A cell that holds the token as text
  comes back plain and is cleaned by the gate.
- Test: in `secrets`, per entry and operation, a fault whose raw body text carries the planted value
  with every character as `\u00XX` (in `id`, in a record cell, in a member name, in `offset`);
  expect `foundIn(textOf(seen), formsOf(...))` to be empty. Today the plain value is expected in `output`.
- Remedy in reach of this track: `cleanSecrets: (v) => [v.token ?? '']` and `[v.oauthAccessToken ?? '']`
  on the two entries (call.ts 180 gets `own`, which holds both). Mind B3 before doing so for `airtable`.

### A2 · SUSPECTED · LOW · a pasted token that can write is taken without a word
- Where: airtable.ts 126-129 (`accountOf` keeps `id` only), 328-332 (`TEST` looks at the status only).
- What goes wrong: the sign-in asks for exactly `data.records:read schema.bases:read`, but a personal
  token carries whatever its owner ticked (`data.records:write`, `schema.bases:write`, more). The
  answer of `/meta/whoami` names the token's scopes (not confirmed today, the page was out of reach);
  the connector drops them. So the entry that must only read stores, for as long as the connection
  lives, a secret that can write and delete: the stake of every other point here.
- Test: the fake's whoami answers `scopes: ['data.records:read','data.records:write']` for the token
  entry; expect `connections.test` not to be `ok` (a code such as `scope_too_wide`). Today `ok: true`.

### A3 · SUSPECTED · LOW · the test of a connection passes on any 2xx, whatever came
- Where: airtable.ts 328-332 (`ok: status 200..299`), 292-293 (`current_user` reads through `reading`,
  which never throws); procedures/connections.ts 130-136 (`def.test.ok?.(status) ?? result.ok`).
- What goes wrong: a 200 with `{}`, with a page of HTML, or a 204 gives the output
  `{ error: 'bad_answer' }`, yet the status is 2xx, so the test is stored and shown as passed.
- Test: `s.fault = says({})` (and `saysText('<html>', 200)`, and a 204) → `connections.test`; expect
  `ok: false`. Today `ok: true, status: 200`.

### A4 · SUSPECTED · LOW · the id of the account is the one id that is not judged
- Where: airtable.ts 126-129: any non-empty text, of any length (up to the 4 MiB of the answer) and
  any characters (NUL, control signs, a lone surrogate), while a base and a table must fit a pattern (145-148).
- What goes wrong: this id is what a source knows the account by (to notice that a connection was
  signed in to another account: store.ts 126-131 says a sign-in raises no version). Through the runner
  it is judged (`idOf`, run.ts 597-600); by a direct call (the known gap) megabytes of the vendor's
  text land in a workflow variable under `id`.
- Test: `says({ id: 'x'.repeat(100_000) })`, `says({ id: 'usr\u0000' })` → expect `BAD_ANSWER`.

### A5 · SUSPECTED · INFO · no read looks at the status; `empty` is not an end
- Where: airtable.ts 172-184. Every status below 400 with a fitting JSON body counts (a 203, a 3xx
  with a body: call.ts 631 fails only from 400 on, the gate follows no redirect and hands the 3xx on).
  A 204 or 304 in the middle of a list is `{ rows: [], empty: true }` with no `next`.
- What goes wrong: nothing in the connector; a source that takes "no `next`" for the end would cut a
  table without a word on a 204/304. For TIMPVAS03: `empty: true` with an offset sent is not the end.
- Test (source): page 2 answers 304 → the read must not be `done`.

### A6 · SUSPECTED · INFO · what `read` cannot see, for the source
- The number of rows is not held to `size` (a 4 MiB answer may hold a million `{}`; the runner's
  `pageRows` 1,000 judges it, a direct call does not).
- A `next` equal to the `offset` just sent is handed on (the vendor can page without end; the
  runner's `EMPTY_PAGES` rule ends only empty ones). The source should refuse a `next` it just used.
- `[secret]` fits `OFFSET`: an `offset` in which the vendor repeats the token becomes
  `…[secret]…` and is handed on as a `next` that the vendor never gave.
- A 422 `LIST_RECORDS_ITERATOR_NOT_AVAILABLE` reaches the runner as `refused` (run.ts 206-224 has no
  `http_422`), so the read stops instead of starting anew; the head names only the spent month.

---

## B. In existing shared code (closed to this track), shown up by this connector

### B1 · SUSPECTED · MEDIUM · a read is told `signed_out` because somebody else refreshed
- Where: jobs/connections-oauth-refresh.ts 46-56 and 82-86 (every token that runs out within 3,600 s
  and is older than 300 s is due: a token of 60 minutes is always due, so every Airtable connection is
  refreshed at each 30-minute tick); connectors/call.ts 530-544 (the token is judged before the call,
  not after); intake/sources/run.ts 211 (`http_401` → `signed_out`) and wait.ts (`signed_out` stops at once).
- What goes wrong: the head of airtable.ts 25-27 says a refresh ends the previous access token.
  Caller A (a slice of an import) has read the box and is on its way to the vendor; the job, a second
  slice on the same connection, or a workflow step refreshes; Airtable ends A's token; A gets 401 and
  the import stops as `signed_out`, with a connection that is sound. With vendors that let the old
  access token live to its end this cannot happen; here it can at every tick while a read runs.
- Test: sign in through `oauth-fake` (it ends the pair: test line 984); hold the fake's answer to a
  GET, call `refreshConnection(db, actor, id, { within: 3600, features })` as the job does, release.
  Expect the read to be tried once more with the new token (or `again`). Today `http_401`, and
  through `readSlice` `stopped: signed_out`.

### B2 · SUSPECTED · MEDIUM-LOW · a refresh whose answer is lost ends the sign-in
- Where: oauth/refresh.ts 216-224 (a `timeout`, `connect_failed` or `response_too_large` after the
  request was sent gives the lease back and keeps the old refresh token), 229-230 (an answer that
  `readTokenAnswer` cannot take is marked failed), oauth/store.ts 216-218 (a lost lease drops the
  rotated pair).
- What goes wrong: Airtable has spent the old refresh token; the next try sends it again, gets
  `invalid_grant`, and the connection waits for a person (refresh.ts 108-112). Sending a spent
  refresh token may also end the whole grant at the vendor (not confirmed). B1's 48 refreshes a day
  per connection are 48 such chances.
- Test: the fake rotates and the gate then throws `timeout` for that POST; the next call must end as
  `signed_out` with one notice to the administrators, and must not send the spent token more than once.
  Also worth measuring: how many token calls one idle Airtable connection makes in a day.

### B3 · SUSPECTED · MEDIUM-LOW · every text of an answer builds the search anew, on the one thread
- Where: connectors/call.ts 175-189 (`cleanOf` answers `(text) => redactSecrets(text, forms)`, and
  packages/egress/src/request.ts 71-73 builds the automaton of replace.ts at each call) and 662
  (`cleanJson(answer, clean)` calls it once per string and per member name). The comment at call.ts
  205-209 says so itself for rows, and `cleanData` was written to avoid it; `output` was not moved.
- What goes wrong: for `airtable_signin` `clean` is never the identity (the refresh token is kept,
  call.ts 491-503), and it is the first OAuth connector whose `output` holds whole pages: 100 records
  of a wide table are tens of thousands of strings; a hostile 4 MiB answer over a million. Each costs
  a fresh trie (six typed arrays the size of the forms). The thread all tenants share is held for the
  time; the gate's 6 s limit does not cover it. `airtable` (no named value) is not touched, until A1's
  remedy names its token.
- Test: `import_page` through `airtable_signin` on an answer of about 4 MiB made of 300,000 short
  cells; measure the time of `callConnector` after the vendor answered and the longest pause of the
  event loop; compare with the same answer through `airtable`. Expect both under some 200 ms.

### B4 · SUSPECTED · LOW · a new pasted token is taken while its switch is off
- Where: procedures/connections.ts 92-95 and connectors/store.ts 496-516: `updateConnection` asks for
  no feature of the connector (`createConnection` does, store.ts 391).
- What goes wrong: on a connection `airtable` made while `intake.airtable_token` was on, a member can
  still set `secrets.token` after the key was taken away. It is sealed and never used
  (`usableConnection` refuses), but the platform has asked for and keeps a personal token with the
  switch off, which is what Airtable's terms name.
- Test: make the connection with both keys, then `connections.update` with `secrets: { token }` for a
  tenant without `intake.airtable_token`; expect `connector_off`. Today it is stored.

### B5 · SUSPECTED · INFO · already known and pinned, repeated for completeness
- `createConnection` and `callConnector` ask for the connector's own key (registry.ts 299-302,
  call.ts 429-431): `intake.airtable_token` alone makes, tests and reads through a workflow step, and
  for the entry without OAuth not even `connectors.core` is asked by a direct call (the test pins
  `both without connectors.core`). Nothing ties `intake.airtable_token` to `intake.airtable` but the
  description in features.ts 418-421. A workflow step that calls `import_page` keeps whole pages of a
  customer's records in the run's output and variables.
- Basic for the token address is made of the form-encoded id and secret (oauth/flow.ts 180-184).
  A client secret with a sign the encoding changes would be refused by a vendor that does not decode
  it; a matter of working, not of safety. To be seen with the real client.

---

## C. Checked and found sound

- **Host and path.** One URL builder (airtable.ts 262-291): constant `https://api.airtable.com/v0`,
  path parts only from `BASE`/`TABLE` (ASCII letters and digits, anchored, no `i`/`u`/`m` flag, so no
  newline, dot, slash, percent, brace or look-alike letter), query only through `URLSearchParams`
  with constant names; an offset with `& = # + % / ? \` arrives as one parameter and 4,096 `%` stay
  under 16,000. `meta` can be no base. No setting, no input reaches host, port, method, header or body.
- **Redirects.** The policy sets no `maxRedirects` (gate default 0): a 301/302/307/308 is handed on
  and read as `bad_answer`; `airtable.com` is in the policy of `airtable_signin` only for the two
  sign-in addresses, and no operation builds an address there.
- **Only reading.** Every operation is a GET without a body; no `rows`, no `raw`, so data sources
  and scheduled imports refuse it (`operation_not_allowed`: datasources/rows.ts 236, import-schedules/definition.ts 68-71).
  No `fields`, `view`, `sort`, `maxRecords`, formula. The only POST is the token call of the sign-in.
- **Scopes of the sign-in.** Exactly the two; no `extraParams`; no dialect entry, so PKCE S256 stays.
- **Secrets as sent.** Only `authorization: Bearer {{secret:…}}`; the placeholder is filled once and
  not read again, a brace in an offset is refused and would be encoded anyway; a token with a line
  break or a sign above U+00FF is refused before a socket opens. The call record holds method, host
  and path without the query; the audit row source, status and code. `readError` gives one of four
  constant codes; `ConnectorInputError` texts stay inside `callConnector`. The client secret travels
  as `oauthClientBasic` to `airtable.com` alone and is cleaned from the answer. `.env.example` has
  two commented empty names.
- **Tenants.** A connection is read through the tenant's own database handle; the box is sealed with
  a key derived from the tenant id and bound to id, connector, host and settings (`api.airtable.com`
  first, as `openTokens` needs). The state is 32 random bytes kept as a hash, bound to tenant,
  connection and the person who began; the verifier is sealed for that state alone.
- **The two entries.** `startOAuthFlow` refuses `airtable` (`oauth_off`); `storeTokens` refuses a
  connector without OAuth; no administrator can set an `oauth*` name; `airtable_signin` declares no
  secret. The finish reads the connector of the state's own connection, so a code cannot be taken to
  another vendor's token address. Calendly's `current_user` checks the connector key first.
- **Switches.** Through the source both keys are needed for the token entry and `connectors.core`,
  `connectors.oauth` and `intake.airtable` for the sign-in (run.ts 273-279, `openSource`); start, finish, refresh
  and the job use `oauthFlowUsable`. Both keys are after `intake.pipedrive`, described as off, and no
  plan or test plan names them.
- **Hostile answers.** Strict UTF-8, JSON, at most 64 levels, found without recursion; every member is
  read as an own property of a parsed object (`__proto__` in JSON is an own key and changes no
  prototype); wrong types, a missing list, `offset: null`, an offset out of the pattern, a base or
  table id out of the pattern and tables with an offset are all `bad_answer`; `readError` catches a
  body that is no JSON. Rows are handed on untouched and `cleanJson` rebuilds them with `fromEntries`.
- **Two refreshes at once.** The lease, its renewal before the vendor is called and the lease check
  at the store keep one refresh token from being spent twice by this platform (B1 and B2 are what remains).
