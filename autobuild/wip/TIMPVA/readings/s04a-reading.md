# Reading for TIMPVAS04a: sign-in, refresh, scopes, switches, tenant, direct calls

Read in /home/user/va-s03 at fcde3cdc8 (connector of TIMPVAS02 still in work). An uncommitted S/airtable.ts of TIMPVAS03 lies
there too; I read it once for H13 and F4 only, and it may change. Nothing was run. Every fault is SUSPECTED until a test shows it.
Paths: `C/` = packages/server/src/connectors/, `S/` = packages/server/src/intake/sources/, `T/` = packages/server/test/.

## 1. Suspected faults

### F1 · SUSPECTED · medium to high (a working connection is reported signed out) · kind 1, call.ts / oauth
**A refresh kills the token of a read that is running, and the read stops for good.**
- Airtable: "the previous access and refresh tokens are invalidated" at a refresh (oauth-reference, "Token expiry").
- The job refreshes every code-flow token that ends within 3,600 s and is older than 300 s, every 1,800 s
  (src/jobs/connections-oauth-refresh.ts, `dueConnections`). An Airtable token lives 60 minutes, so it is always due.
- `callConnector` reads the box, then asks `refreshConnection` with `within: 60` (C/call.ts 531). A token with 30 minutes
  left is `fresh`, so step 3 answers at once and never looks at the lease (C/oauth/refresh.ts 171). From the moment Airtable
  takes the refresh until `storeTokens` has committed, and for a call that read the box just before, the old token is sent.
- 401 → `http_401` → `signed_out` (S/run.ts 211) → `nextWait` stops at once (S/wait.ts) → `{ state: 'stopped', code:
  'signed_out' }`. Yet the connection works, `connected` is true, no failure is marked, nobody is told.
- A long read meets this window about every 30 minutes. That it hits often is an estimate, not measured.
- advertising already knows this: src/advertising/transport/connected.ts 279 (`tokenAfter`) and 384 repeat once with a
  newer token after a 401. `callConnector` and the runner do not.
- **Why no test is red:** the fake keeps the old access token alive; `refresh.delete(old)` only (T/connectors/oauth-fake.ts 216).
- **Test (H11):** real definition, `vendor.mode.expiresIn = 2_400`, sign in. Wrap the gate with `setEgressForTests`: before
  the first GET goes on, once, note `[...vendor.live.access]`, run `refreshConnection(db, actor, id, { within: 3_600,
  features })`, delete the noted tokens from `vendor.live.access as Set<string>`, then send the GET.
  Expect today `http_401`, through `readSlice` `stopped` / `signed_out`, `readOAuthStatus` connected with `refreshFailedAt`
  null, and that the very next call is `ok`. Second form: hold the answer of the token POST back and read meanwhile.
  Name it `known gap:`. Repair for the owner of call.ts: after a 401 of an OAuth connector read the box again and repeat
  once if the token is another one (a GET only), and wait for a running lease.
- For TIMPVW: until then `signed_out` must not end a run without one more try after the refresh.

### F2 · SUSPECTED · medium · kind 1, oauth/refresh.ts 223 and 225 (the brief's timeout row, but worse than it says)
**A refresh Airtable took but whose answer is lost: the old access token is dead too, and the row still calls it good.**
- Started by the job, up to about 55 minutes are left on the row. Until 60 s before that end (80 s for a slice) every call
  finds it `fresh`, sends the dead token and gets 401 → `signed_out`. Status: connected, no failure, no notice.
  Only the job's next run (30 minutes) sends the used refresh token, gets 409 or `invalid_grant`, marks it and tells the admins.
- The same end by other ways than a timeout: 5xx or 429 after the token was changed, `connect_failed` when the socket breaks,
  `response_too_large`, a thrown error in `storeTokens`, a process that dies (the lease runs out after 60 s).
- **Test:** wrap the gate: let the token POST reach the fake, delete the old access token, then throw `new
  EgressError('timeout')`. Expect: `refreshConnection(within 3_600)` gives `{ code: 'timeout', transient: true }`; a read gives
  `http_401` / `signed_out` with status connected; the next refresh sends the **same** refresh token, is refused
  (`oauth_refresh_failed`, row `oauth_invalid_grant`), and one more call makes no request. Then sign in again: a read works.

### F3 · SUSPECTED · medium (every tenant at once) · kind 1, oauth/refresh.ts 229 to 230 and 175
**A fault of the platform signs customers out for good.** Every refusal is marked and a code-flow connection is never tried
again without a new sign-in, whatever the refusal was:
- 401 `invalid_client`: a wrong or changed `OAUTH_AIRTABLE_CLIENT_SECRET` in one deployment. Within half an hour the job marks
  every Airtable connection of every tenant and writes to their admins. The grants are still good at Airtable.
- any 4xx or 3xx that is no JSON with `error` (a firewall page 403, 404, 408, a 409 with an empty body) is `oauth_bad_answer`
  and marked the same way.
- **Test:** sign in with `expiresIn = 30`; `vi.stubEnv('OAUTH_AIRTABLE_CLIENT_SECRET', 'other')`; read → `oauth_refresh_failed`;
  put the right secret back; read → still `oauth_refresh_failed`, no request, while `vendor.live.refresh` still holds the
  token. The same with a gate that answers the POST with 403 and HTML. `known gap:`.
- For docs/HUMAN_TODO.md (TIMPVAS05): never change the client secret at Airtable before the new one is deployed.

### F4 · SUSPECTED · medium · C/types/airtable.ts `TEST`, C/oauth/callback.ts after step 5
**Too few scopes: everything is green until the first read.** `whoami` needs no scope, so a sign-in that gave only
`data.records:read`, or no useful scope, ends in `?oauth=ok`, `connections.test` is ok, and `import_bases` is 403 →
`not_allowed`, which reads as "gone, or no longer yours". Only `connections.oauth.status.scopes` shows it, and no screen asks it.
  With `schema.bases:read` alone it is quieter still: all tables are listed, and each one ends `not_allowed` by itself.
- **Test (H10, fewer):** `vendor.mode.scope = 'data.records:read'`; full way back → `oauth=ok`; `oauth.status` lists the one
  scope; `connections.test` ok; the fake does not check scopes, so give `import_bases` a 403 by a fault of the test. `known gap:`.
- `whoami` returns `scopes` for an OAuth token, so `accountOf` could notice both too few and too many inside this track. I would not
  repair it there: it is the finish that should compare. Name it for the owner of the OAuth code together with "more".

### F5 · SUSPECTED · medium · C/oauth/store.ts `storeTokens`, S/run.ts `isState` · for TIMPVW
**Signing in again as somebody else goes on with the first one's read.** The connection keeps its id and version (the comment at
`connectionPin`, C/store.ts, says so); the runner's state holds nothing of the account. A saved cursor is then used with the
other account's token: a mixture of two accounts under one import, or `cursor_expired`. The same by pasting another token
(`connections.update`; this one raises `version`). The brief has only "another connection", not "the same one, another person".
- **Test (H13):** two worlds in one fake, chosen by bearer token; read one page, sign in again, go on. Write down what happens.
  TIMPVW must keep `account().id`, or `connected_at` and `version`, with the state and start anew when it changes.

### F6 · SUSPECTED · red test in the snapshot · T/intake/sources/airtable-connector.test.ts 1058
`['airtable_signin', 'both without connectors.oauth']` expects `createConnection` to refuse with `connector_off`. That set holds
`intake.airtable`, and `createConnection` asks only for `connector.feature` (C/store.ts 391), so it should resolve and the test be
red. Tell the builder of TIMPVAS02; the row can be made without `connectors.oauth`, only the start of the sign-in refuses.
- **Proof:** `-t 'a connection is made only with the key of its entry'`.

### F7 · SUSPECTED · low · C/oauth/store.ts 112 to 115 against flow.ts `readTokenAnswer`
**A `scope` of more than 100 names** passes `readTokenAnswer` (up to 4,096 characters) and `storeTokens` then throws a `TypeError`.
At the finish: `oauth_error`, state and code spent. At a refresh: the new pair is lost, the lease given back, then the used
token is sent (as F2). Only the vendor can do it. **Test:** `vendor.mode.scope = Array(101).fill('a').join(' ')` for both.

### F8 · SUSPECTED · low · src/procedures/connections.ts 132, src/workflows/steps/callConnector.ts
**A 200 that is no Airtable answer counts as success.** `readAnswer` gives `{ error: 'bad_answer' }` inside a successful result:
`connections.test` looks at the status only and is green for an HTML page with 200; a workflow step ends `done` with
`output.error`. Pipedrive is alike. **Test:** `s.fault = saysText('<html>', 200)`, then the procedure and a step.

### F9 · SUSPECTED · low · C/oauth/store.ts `storeTokens`
What the vendor writes into `scope` goes as it is into `integration_oauth.scopes`, the audit row and `oauth.status`. A token
echoed there would be stored in the clear: the new token was never handed to the gate, so nothing cleans it. Only the vendor
can do it and it has the token. **Test:** a token endpoint that puts the access token into `scope`; look with `foundIn`. Known limit.

## 2. Corrections of the brief

1. **H10, "assert Airtable's address, then send it on to the fake's `/token`"**: not needed. `startFakeVendor` has `tokenUrl` and `hosts`; the
   describe `sign-in` of airtable-connector.test.ts already runs `https://airtable.com/oauth2/v1/token` on the exact address. Only the kit
   (`startSource`) rewrites it, and stores 2 hours of life whatever the answer says. Use the setup of `sign-in`, not the kit.
2. **H10, base64**: the brief misses the larger difference. `formPost` form-encodes id and secret first (C/oauth/flow.ts 156, 182, RFC 6749
   2.3.1); Airtable's page and example join them raw.
   - After that encoding only `A-Z a-z 0-9 * - . _ + % :` are left, and base64 of such text never holds `+` or `/`. So for our flow plain and url form
     differ **only by the padding `=`**, there when the length of `id:secret` is no multiple of 3.
   - The real difference is a secret (or id) with any other character: `/ + = ~ ! @` and so on are sent as `%2F`, `%2B`, `%3D`. If Airtable does
     not decode, that is `invalid_client`. Letters, digits, `-`, `_`, `.` and `*` are safe.
   - The fake decodes (`formDecode`, oauth-fake.ts 154), so it can never show this. Test the header itself for a secret `a+b/c=`; the live check decides.
3. **H11, "a dead access token"** has two meanings. Run out by our row: one refresh. Killed at the vendor while the row calls it good: **no**
   refresh at all, two 401s (`callConnector` never refreshes after a 401). Test both and name them apart.
4. **H11, "the next try sends the same refresh token"**: true, but not at once; before it come up to about 55 minutes of 401 (F2). And 409 is not
   special to our code: with `{ error }` it is `oauth_<error>`, without it `oauth_bad_answer`; both are marked for good.
5. **H11, "a code a screen can explain"**: the source says `signed_out` for all of them; the reason stands only in `refresh_failed_code`. For a 401 in
   the middle of a read nothing is marked, so `oauth.status` still says connected. A client id or secret missing on the server is
   `oauth_not_configured` → `refused` (no entry in `CODES_OF_CALLS`): no screen can explain that. Add it to the row.
6. **H10, "what the person sees"**: nothing but the address `?oauth=ok` or `?oauth=failed&code=…`. apps/client/src/views/settings/connections.tsx has no sign-in,
   no scopes, no status and no words for these codes, so "until a person signs in again" has no screen today. For TIMPVW and the closing report.
7. **H11, the fake** is milder than Airtable: a refresh ends the refresh token only, there is no 409, no code after a timeout. oauth-fake.ts is closed, so the
   test must delete the old access token itself (`vendor.live.access as Set<string>`), else F1 and F2 stay green.
8. **H13, "with the token key alone"**: the source answers `connection_off`, right. But the procedures (`create`, `test`) also need `connectors.core`, and a workflow
   needs `workflows.core` and `workflows.connectors`. "Alone" holds only for a direct `callConnector`. Say which one a test uses.
9. **H13, "not in the middle of a slice"**: right for the feature keys, which `openSource` copies. A connection that is **disabled or removed** acts at the very next
   call, since `prepare` reads the row each time. Test both. The next slice notices a key only if its caller hands `openSource` fresh features (TIMPVW).
10. **H15, "a workflow step can call `import_page`"**: true, but a step's output over 16,384 bytes fails the run as `too_large` (src/workflows/advance.ts 34, 253), after the
    call was made. 100 records will mostly fail, a small `size` goes through and can be repeated with `next`. `size` must be a formula (`{ formula: '3' }`): a template is text,
    so `invalid_input`. The existing `known gap:` test only passes `source: 'workflow'` to `callConnector`; H15 should run a real step
    (T/workflows/connector-step.test.ts is the pattern). The step also sends an `idempotency-key` header to Airtable.
11. **TIMPVAS02, "`createConnection` asks only for the connector's own key (`oauthUsable`)"**: it does not use `oauthUsable`, it looks at `connector.feature` alone. A row
    of `airtable_signin` can be made without `connectors.oauth` (F6); it can do nothing until the sign-in starts. `connections.types` shows it as `enabled` too.
12. **docs/THREAT_MODEL.md, "a rotated one is always stored"** (OAuth refresh): not when the answer is lost (F2). TIMPVAS05 should correct the line, not only add one.
13. The line numbers of the brief (registry 295 to 316, run.ts 262 to 320, kit 640 to 705, run.test 1156 to 1230, harden 1 to 215) are right in this snapshot; `callVendor` and the codes of
    run.ts are at 205 to 224 and 326 to 350, worth reading too.

## 3. What the list forgets

- F1 (job against a running read), F3 (client secret), F5 (another person signs in), the status that says connected after a 401.
- `connections.update` asks for no key of the connector: with `intake.airtable_token` off a token can still be replaced and the row enabled. No request
  is made. One ordinary test: the call afterwards is `connector_off`.
- Any member with `config.edit.workflows` can sign a colleague's connection in again and so replace that grant; allowed by design, for the H15 line in HUMAN_TODO.
- Turning `intake.airtable` off ends the job's refreshes; after 60 days the grant is gone at Airtable. Removing the connection leaves the grant alive there
  until the person ends it (no revoke address): a line for the customer's help text.
- A finish on tenant B's host with tenant A's state for an Airtable connection: 400, nothing spent. Held by T/isolation/oauth.test.ts for the fake connector.
- Not followed: how soon a workflow step is tried again after a 429, against Airtable's 30 seconds.

## 4. Rows that hold

| Row | Holds because | A test that would go red today | What TIMPVAS04a should do |
| --- | --- | --- | --- |
| H10 scopes, S256, Basic, addresses | definition, flow.ts | yes: airtable-connector `registered`, `sign-in` | not again; one whole way start → finish → read is there |
| H10 wrong, used, foreign state; other person; `error=` | callback.ts `finisherOf`, `oauth_state_take` | yes, with a fake connector: connectors/oauth.test.ts, isolation/oauth.test.ts | one test with the real definition: forged state 400, second finish 400, one token POST |
| H10 more scopes | gap as the brief says: stored, nobody compares | no | `mode.scope` = the two and `data.records:write`; `ok`; status lists three; every operation of both entries still a GET without body; `known gap:` |
| H11 pair stored, old one never sent again | refresh.ts steps 6 to 9 | yes: oauth-refresh.test.ts and airtable `refreshes at the same address` | through a read, twice, with `expiresIn = 30`, then compare the pairs sent |
| H11 two reads at once, token run out | lease, `waitForHolder` | yes, fake connector (`makes one /token request`) | with the real definition; the loser waits 5 s at most, then `oauth_refresh_busy` → `unavailable` |
| H11 refused refresh is not tried again | `failedNow` | yes, fake connector | `invalid_grant`, 409 with and without JSON, 401: one POST, then none; `signed_out`; a new sign-in clears it |
| H11 lost lease, new sign-in during a refresh | `OAuthLeaseLostError`, connect clears the lease | yes, fake connector | nothing |
| H13 keys through the source, both entries | openSource run.ts 277 to 279 | yes: `switches` | add start, finish and the job with `intake.airtable` off: `connector_off`, state not spent, no POST |
| H13 key off between two slices | features copied at `openSource` | no | two slices; the old `OpenSource` still reads, the new one is `connection_off` |
| H13 tenant B opens A's id | row-level security under `readConnection`; box sealed per tenant | yes for the sample source (harden A1), not for these two | both entries: `openSource` `connection_off`; `callConnector` and `refreshConnection` from B `connection_missing`; no request, no record in B |
| H13 A's object key and cursor in B | the token decides, ids and offset only checked by pattern | no | two token sets with one world each behind one gate (a second `startSource` takes the gate from the first); by the source as it stands: A's key 403 → `not_allowed`, A's offset 422 → `cursor_expired`, A's `left` in `objects` only counts `base_gone` and asks nothing of that base |
| H13 nothing stays in a module | airtable.ts has constants only, no `g` pattern, `policy` and `header` copied per build | no | read A, then B, then A with the same source object; the draft of S/airtable.ts holds constants only as well |
| H15 token key alone: made, tested, called | gap as the brief says | yes, `known gap:` (call only) | the procedures `create` and `test`, and a real step |
| H15 step on a colleague's sign-in | `callConnector` asks for no person | no | a real step, `size` 3 as a formula; then a full page → `too_large` |
| H15 data source, scheduled import | `rows` unset: rows.ts `connectorRows` and import-schedules/definition.ts `callIssue` | half: `registered` checks `rows` is undefined, no caller is asked | `connectorRows` and `definitionIssues` for all five operations of both entries: `operation_not_allowed`, no request |
| Other callers | inbox, calendars, Calendly and advertising call their own connectors' operation names or check the connector | no | nothing |
| Host, redirect, header | fixed hosts, no redirect followed, one placeholder header | yes: `only reading`, `secrets` | nothing (TIMPVAS04 H1) |
