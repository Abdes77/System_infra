# TIMPVH, next steps read against odd vendor answers and races (S04a, S04b, S05, S06)

Read on the frozen copy `s02-tree`; S03 taken as built as its brief says. Items 1 to 7 are for the briefs. Items 8 to 12 are older behaviour in `main` that no step
touches: notes, not work. No suite was run. What was run: the pure functions `readTokenAnswer`, `readAnswer` and `nextWait` with made-up answers (`adv/t.mjs`); such
results are marked "run". Everything else, the races above all, is by reading. Paths are under `packages/server/src/`; `flow`, `refresh`, `store` mean `connectors/oauth/*.ts`.

"Stops" for an import means `nextWait` answers `again: false`: every code but `rate_limited` and `unavailable`.

## For the briefs

### 1. S05, must: a refresh answer without a lifetime makes a token "without an end", and it is never renewed again

- **Lines.** `flow:421-422`, `store:230` and `:262`, `refresh:91-94`, `jobs/connections-oauth-refresh.ts:82-87`. The brief keeps it on purpose: "Without the member nothing changes: 3,600 s with a refresh token, no end without one".
- **Order, code flow.** Sign-in: access and refresh token, no `expires_in`: 3,600 s. Refresh: a new access token, no new refresh token (the usual answer of a vendor that does not rotate), no `expires_in`. `hasRefresh` looks at
  this answer only, so `expiresAt` is null (run), while `storeTokens` keeps the old refresh token in the box.
- **Order, client credentials.** One answer that leaves `expires_in` out is enough.
- **End.** `fresh()` is true for ever, and the job wants `expires_at is not null`. Once the token dies every call is `http_401`, nothing is marked, nobody is told, the connection shows as connected. Only a new sign-in helps; with a client of the
  connection only giving the secret again; with the platform's client only removing the connection.
- **Why work and not a note.** The rule is in `main`, but S05 rewrites it and its brief confirms the wrong half. `oauth-golden.test.ts` pins `readTokenAnswer` alone, so the repair stands in `refresh.ts`. No existing test was found that refreshes with the lifetime left out (by search).
- **Sentence (replaces "Without the member nothing changes: ..."):** "Without the member `readTokenAnswer`, the finish and advertising stay as they are; but `refreshConnection` never stores a token without an end: when a refresh or a `client_credentials` answer names no lifetime and the connector has no member, it stores 3,600 s, because the connection can ask again. Tested in both flows, the code flow with an answer that names neither a lifetime nor a new refresh token."

### 2. S06, must: a passing gateway page ends the import when `readError` is built on `readAnswer`

- **Lines.** `intake/sources/answer.ts:32-46`, `connectors/call.ts:250-265` and `:661-671`, `intake/sources/run.ts:202-203` and `:342-344`, `wait.ts:42`. Brief: a detail's `error` "that `isSourceCode` accepts ... is used in place of `codeOfCall(result)`".
- **Order.** `readAnswer` is the tree's one safe reader and every `import_*` operation uses it, so a vendor track will write `readError: (res) => readAnswer(res, pick)`. The vendor's edge answers 502, 503 or 429 with HTML or an empty body.
  `readAnswer` gives `{ error: 'bad_answer' }`, which `isSourceCode` accepts.
- **End.** `bad_answer` stops the read; today `unavailable` or `rate_limited` waits 30 s and goes on (run: 502 with HTML). P07 ("anything else: today's code") does not catch it, because `bad_answer` is an accepted code. No such `readError` exists yet; the rule is made here.
- **Sentence:** "`bad_answer` in a detail counts as no detail: it only says that nobody could read the error body, so `codeOfCall(result)` stays. P07 also has a `readError` made with `readAnswer` and a 502, a 429 and a 403 that carry HTML or nothing: `unavailable`, `rate_limited`, `not_allowed`."

### 3. S05, should: a useless `expires_in` beside a rotated refresh token loses the connection, also with the new member

- **Lines.** `flow:322-327`, `:413-414`; `refresh:229-230`; `refresh:108-112`. The brief takes the default only "when the answer names no lifetime".
- **Order.** Code flow, rotating vendor. The refresh is granted and the old refresh token dies. The answer has `expires_in` 0, -1, 3600.5, `"3600.0"`, `""` or 4,000,000,000 (run: each `oauth_bad_answer`).
- **End.** Both good tokens are thrown away, the connection is marked `oauth_refresh_failed`, and in the code flow only a new sign-in helps. With `client_credentials`: refused for 15 minutes, again and again, so it never works.
- Without the member this is `main`, pinned by `oauth-golden.json:1348-1387`: leave it. With the member there is a sensible value to fall back to.
- **Sentence:** "With the member, an `expires_in` that is there but is no lifetime (0, negative, a fraction, other text, too large) also takes the default; without the member it stays `oauth_bad_answer`, as the golden file pins. One refresh with a rotated refresh token and `expires_in: 0` keeps the connection."

### 4. S04a, should: K13 misses a secret with a space, an encoded one, and one in `error`

- **Lines.** `flow:416-420` splits `scope` at spaces; `flow:306-310` and `refresh:197-201` keep the vendor's `error`; shown at `procedures/connections.ts:180` and `:184`; also in the audit rows (`store:270-274`, `:462`) and, for `error`, the notice to administrators (`store:453-458`).
- **Order, scope.** The customer's own client secret is any text without a line break (`connectors/store.ts:327`). `my secret1`, repeated in `scope`, is split into `my` and `secret1`: neither contains the whole value, both are stored (run). An echo of the raw form body, `p%2Fw%2B1secret`, does not contain `p/w+1secret` either (run).
- **Order, error.** A client id or secret of `[a-z_]{1,40}` that comes back as `error` becomes the code `oauth_<value>` (run).
- **End.** Parts or a readable form of the client secret in the OAuth row, the audit row and `connections.oauth.status`. Needs a vendor that echoes; nothing leaves the tenant.
- **Sentence:** "The values are looked for in the whole `scope` text before it is split, and in every scope, as they are, percent-encoded and form-encoded; a value with a space found in the whole text drops all scopes of the answer. An `error` that equals one of the values, or the client id, is `oauth_vendor_error`. K13 tries a client secret with a space and one with `/` and `+`."

### 5. S04b, low: a token answer that names the platform value in `scope` shows it to the tenant

- **Lines.** As in 4. K13's list (S04a) knows the client secret and the tokens, not `platformSecrets`, and S04b may not change `oauth/`.
- **Order.** The app key goes to the vendor's API host with every call. The sign-in host of the same vendor names it in `scope`. It is stored, audited, and `connections.oauth.status` gives it to the tenant's administrator, against S04b's outcome "No tenant sees one".
- Needs a hostile or very odd vendor: the platform never sends the key to the token address.
- **Sentence:** "S04b also owns the one function in `oauth/` that drops scopes (S04a, K13): the connector's platform values count as secrets there, and V01 has a token answer that names the app key in `scope`."

### 6. S04a, low: a client changed between a refresh and the second read of the row gives `secret_unknown`

- **Lines.** `connectors/call.ts:551-563`, `:633-646`; `packages/egress/src/request.ts:548-551`; `run.ts:223-224`.
- **Order.** The call refreshes and gets `refreshed: true`. The administrator gives a new `clientSecret`; the token and the OAuth row go in that transaction (new with S04a). `prepare` reads the row again: no `oauthAccessToken`. The gate cannot fill the header.
- **End.** Nothing is sent and no token goes anywhere wrong. But the caller gets `secret_unknown`, not transient, with a call record: an import stops as `refused`, a workflow step is not tried again, although the next call would work. The window is milliseconds. `main` has it for a moved connection; S04a adds the ordinary change of a secret.
- **Sentence:** "After a refresh, a row read again that holds no `oauthAccessToken` answers `oauth_refresh_busy`, transient, before the gate and without a call record; this one check in `callConnector` is allowed. K07 has it as a third moment."

### 7. S04b, low: a vendor's own cursor that holds `}}` ends the read for good

- **Lines.** The brief's refusal of `{{` and `}}` in every input; `run.ts:223-224` and `:918-923`; `wait.ts:42`.
- **Order.** The vendor answers a page with an opaque place to go on from, for example JSON text such as `{"a":{"b":1}}`. The source hands it back as the input of the next call, which is refused with `invalid_input`; the runner says `refused` and stops.
- **End.** The saved state holds the same cursor, so each new try stops at the same place. Refusing it is right (the text comes from outside); that nobody is told is not. ServiceTitan's feeds are the only planned case, and the form of their cursor was not checked.
- **Sentence:** "The comment at `platformSecrets` also says: a place to go on from (`cursor`, `mark`) that a vendor gives is an input too, and one with `{{` or `}}` ends the read as `refused`; the vendor's track checks the form of its cursors, and `build` never decodes a text (base64, percent, JSON escapes) into a URL or a header."

## Older behaviour in `main` that the track does not touch: notes for S09, no work

### 8. A token address that answers anything but OAuth once ends a code-flow connection for good

- **Lines.** `refresh:225-230`, `flow:393-405`, `refresh:108-112`. Only 429 and 5xx are passing. A 200 or 403 with HTML, an empty 200, a redirect and a 409 are `oauth_bad_answer` (run); a 400 with `temporarily_unavailable` is a refusal too. All are marked.
- **End.** Code flow: the administrators are told and only a new sign-in helps, although the refresh token still works. Airtable names 409 for a refresh repeated too soon. Client credentials: 15 minutes, but the runner reads `signed_out` and the import stops. The job leaves connections with their own client out, so an import with a 900 s token asks about
  every 15 minutes and meets this more often. `main` has no `client_credentials` connector yet; Salesforce and ServiceTitan would be the first.
- **Owner S09, known limits:** "One token answer that is no OAuth answer (HTML, an empty body, a redirect, a 409) counts as a refusal: a code-flow connection then needs a new sign-in, one with client credentials waits 15 minutes, and a running import stops as `signed_out`; the first track with such a vendor makes an answer without a readable `error` a passing failure."

### 9. The vendor rotated the refresh token, and its answer never arrived

- **Lines.** `refresh:219-224`: timeout after 10 s, a broken connection, an answer over 64 KiB. The lease is given back and the old refresh token stays.
- **End.** The next refresh sends the dead token: `invalid_grant`, marked, a new sign-in is needed. monday gives the same pair again within a short retry window; after it a reuse revokes the whole authorization. Our next try comes after 30 s at the earliest in an import, 30 minutes in the job.
- **Owner S09, notes for later tracks:** "The sign-in entries of monday, Notion and Airtable decide on one immediate second try under the same lease when a token answer was lost (timeout, broken connection): the vendor may have rotated the refresh token already, and later tries end in `invalid_grant`."

### 10. More than 100 scopes in a token answer throw

- **Lines.** `flow:417-419` lets 4,096 characters through, `store:116-122` throws a `TypeError` over 100 (run: 101 scopes `x` are kept by the reader), `refresh:257-262` rethrows, `callback.ts:325-332` does not catch it.
- **End.** Nothing is stored or marked. A refresh throws into the caller, and the job's run fails each time; where the vendor rotated, the connection is lost. A finish throws after the state is spent.
- **Owner S09, known limits:** "A token answer with more than 100 scopes, repeated ones counted, is an error and not a refusal: nothing is stored." (If S04a wants it, it is one line where K13 drops scopes: each scope once, the first 100.)

### 11. A `401` on a token the platform believes alive is not answered with a refresh

- **Lines.** `call.ts:661-671`, `run.ts:211`. Only advertising asks again (`advertising/transport/connected.ts`, `tokenAfter`).
- **Orders.** (a) The job refreshes up to an hour early while a call holds the old row: Airtable ends the previous access token at once. (b) The vendor ends a token before the time we assume: with `defaultLifetimeSeconds` that time is a guess.
- **End.** The import stops as `signed_out` with a healthy connection; in (b) every call fails until the assumed end.
- **Owner S09, HOWTO at `defaultLifetimeSeconds`:** "Name the shortest time a customer can set at the vendor: `callConnector` does not ask for a new token after a `401`, so a token that dies earlier fails every call until its assumed end, and an import stops as `signed_out`."

### 12. A token answer over 64 KiB has no waiting time, and the import takes it for a page that is too large

- **Lines.** `refresh:221-224` (`response_too_large`: not marked, not transient), `run.ts:218`, `:918-928`.
- **End.** With client credentials every call posts the client secret again, without the 15 minutes. In an import, a token that lapses inside a slice makes the runner halve its page down to 1, one token request each, and then stop as `too_large`.
- **Owner S09, known limits:** "A token answer over 64 KiB is passed on as `response_too_large`: it is not held for 15 minutes, and an import reports `too_large`."

## Followed to the end, and right

- Duplicate members: the last one counts, in one parse. A list, an empty body or a wrong content type stores nothing. A redirect is not followed, so neither code nor client secret goes on. A slow answer ends at 10 s in all, not per chunk.
- `clientSecret` or `clientId` changed at any moment between the first read and the store: the second read under the lease, `ensureRefreshLease` or the lease check in `storeTokens` catches it; a late refusal of the old client cannot mark the new one (`lockLeased`), so K06 holds in the race too.
- Two callers, and a caller beside the job: one vendor call; whoever waits gets the new token, the marked refusal or `oauth_refresh_busy`.
- A connection removed, or removed and made again under its id, during a refresh: its lease is gone, nothing is stored. A new sign-in during a refresh wins; the refresh stores nothing.
- A lease that runs out during the exchange: the holder still stores unless someone else claimed it, and at least 50 s are left when the call starts.
