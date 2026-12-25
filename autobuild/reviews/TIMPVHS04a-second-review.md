# TIMPVHS04a, second independent review (sign-in and isolation)

Commit 56596afb2, read in the frozen copy `/tmp/claude-0/s/907884968384/scratchpad/s04a-tree`.
No suite, database or server was run. Proof scripts (pure node, copies of the functions named):
`/tmp/claude-0/s/907884968384/scratchpad/s04a-try/` (`clean.mjs`, `cost.mjs`, `bypass.mjs`,
`clientid.mts`, `mutants.mjs`).

Status: DONE.

## Findings, worst first

### F1 (should, low to medium): `cleanTokenAnswer` holds the one thread for seconds on a token answer within the limits

- Lines: `packages/server/src/connectors/oauth/flow.ts` 514-524 (`repeats` builds the forms of the
  value and the readings of the text anew at every call), 551-552 and 558-560 (called for every scope
  times every value).
- How: a token answer may be 64 KiB, a token 16 KiB (`MAX_TOKEN_BYTES`), `scope` 4,096 characters,
  which is up to 2,048 scopes. For each scope and each of up to five values the value is form-encoded
  again (`formEncode`, two `replace`): cost = scopes x values x length of the value.
- Proof: `node cost.mjs`
  - ASCII tokens of 16 KiB, 2,048 scopes: 556 ms
  - tokens of 8,000 `é` (16,000 bytes), 2,048 scopes: 16,232 ms
  - the same with 100 scopes (what the table takes): 826 ms
  - an ordinary answer: 0.1 ms
- Who: only the vendor's token address (for every connector: the function runs at each finish and
  refresh). Over 100 scopes `storeTokens` then throws its `TypeError` (the known limit 10), nothing
  is marked, so every next call of that connection pays the same again.
- Smallest repair: build the forms of each value once in `cleanTokenAnswer` (before the loop over the
  scopes) and the readings of each scope once; `repeats` then only compares.
- Test: the 64 KiB answer of `cost.mjs` through `cleanTokenAnswer` in under 200 ms.

### F2 (low): a percent-encoded secret right after a `%` stays in the scopes

- Lines: flow.ts 505-512 (`readingsOf`: a run of `%xx` is decoded as a whole), 515-520 (the forms
  kept for that case: the form encoding and its `%20` variant, capitals or all small).
- How: `%` + a secret that begins with two hex digits is read as one more byte, so the decoded
  reading is spoiled; the plain reading then only matches the **form** encoding. `encodeURIComponent`
  leaves `~ ! ' ( )` as they are, the form encoding escapes them: that text matches no form. The same
  for hex digits of mixed case.
- Proof: `node bypass.mjs`
  - secret `ab~cd/efgh`, scope `100%ab~cd%2Fefgh` (= `100%` + `encodeURIComponent`): kept
  - secret `c0!de/XY12`, scope `x%c0!de%2FXY12`: kept
  - secret `ab/cd=efgh`, scope `100%ab%2Fcd%3defgh` (mixed case): kept
  - controls (plain, `encodeURIComponent`, form, twice encoded): dropped
  - outside the brief's rule, for the record: secret `a+b c12345`, scope `a+b+c12345` (space written
    `+`, `+` left): kept
- Smallest repair: match per character instead of per text: one pattern of the value in which every
  character stands for itself or its `%xx` bytes (either case) and a space also for `+`; no decoding
  of the text, so nothing before the value can spoil it.
- Test: the unit test's loop with a value such as `ab~c/d(1)` and the scope `100%${percent(value)}`.
  Today its values (`client-secret-13`, `access/token+13==`, ...) have no character on which the two
  encodings differ.

### F3 (low, the design's own choice): the client id is cleaned from every answer, whatever its length

- Lines: `registry.ts` 145, 159-173 (`splitSecrets`: `kept` holds `clientId`), `call.ts` 522-528
  (`cleanOf(def, own, [...kept, ...])`), 229-237 (`cleanResponse`: the body before it is read),
  212-228 (`cleanData`: a number that holds a value becomes null); `store.ts` 320-336 (`secretIssues`:
  any non-empty value up to 4,096 characters).
- How: a client id is no secret, has no least length, and APIs give ids back. A short or numeric id
  blanks every text and number of an answer that holds it; in the body the digits of a number are
  replaced before the JSON is read (`"id":104217` becomes `"id":10[secret]`), which ends the read.
- Proof: `node clientid.mts` (the real `replace.ts` of the gate, `cleanData` copied):
  client id `4217`: `{"id":null,"name":"Order [secret]",...}`; client id `acme`:
  `"email":"[secret]@example.com"`; a vendor's long id: rows unchanged.
- Not a leak; the brief and design 6.2 ask for it ("both values ... only cleaned from answers"), and
  no connector uses `client: 'connection'` yet. Worth a decision before the first real connector:
  keep the id back from the code and the gate, but clean only the secret (as `cleanTokenAnswer`
  already does for scopes), or clean the id only from a length on.

### F4 (note): what the rule of `cleanTokenAnswer` leaves by its own words

- `node bypass.mjs`, part 5: an `error` that holds a secret under 8 characters with more around it
  (`unknown_abc_def`, secret `abc_def`) or the client id with more around it
  (`client_my_client_unknown`) goes to the row, the audit row and the notice. This is the brief's
  rule, not a defect of the code.
- Part 6: good scopes lost. Secret `calendar` (8): `https://www.googleapis.com/auth/calendar.readonly`
  and `calendar.events` go; secret `api`: the scope `api` goes; secret `a b` (short, with a space):
  `data b2b:read` and `read data+b2b` lose **every** scope, because `apart` (flow.ts 559) searches the
  joined text with `whole = false` also for a value under 8 characters. Stored scopes decide nothing
  for a client-credentials connection (the only reader of scopes is advertising's
  `advertiser:<digits>`, `discovery.ts` 84, which no 8-character value can be part of unless the
  token itself is digits), so nothing follows today.

## Mutants the tests let live (by a run of the unit test's assertions, `node mutants.mjs`, and by reading)

- `SHORT_SECRET` = 6, 7, 9, 12, 16 (flow.ts 500): all pass. No test value has 6 to 15 characters and
  stands inside a longer scope; the integration tests (K13, 2127-2245) repeat each value as a whole
  scope, which every one of these mutants drops too. Test: a secret of 7 and one of 8 characters,
  each as `x-<secret>`.
- `encoded = [form]` without the `%20` variant (flow.ts 517): passes (this is the hole of F2 for a
  value with a space).
- By reading: in `splitSecrets` the names `clientId`/`clientSecret` kept back for **every** connector
  (registry.ts 164-165 without the condition of 150-151), while `updateConnection` still asks
  `clientSecretNames`. `K05: a connector with the platform's client and secrets of those names is
  untouched` (1626-1641) looks at the tokens, the row and the audit only; no test sends
  `{{secret:clientId}}` of such a connector through the gate or looks at what its `deriveSecrets`
  gets. Test: that connector, an operation with `{{secret:clientId}}`, the vendor sees the value.

## What held (traced by hand, lines in the frozen copy)

- **Who gets the two values.** `build` gets host and settings only (call.ts 584-587); `deriveSecrets`
  and `cleanSecrets` get `seen` (call.ts 522-527, store.ts 341-343: create 425, update 617); derived
  names of the kept list are dropped (525), so `{{secret:clientId|clientSecret}}` is `secret_unknown`.
  `read`, `readError` and a caller's `body.read` get the answer after `cleanResponse` with `kept`.
  The only other openers of a connection's box are `storeTokens`, `openTokens`/`clientOf`
  (oauth/store.ts 352-387), `updateConnection` and advertising's `readToken` (connected.ts 204-219,
  ads connectors only, code flow, so never a client of the connection).
- **Where the secret goes.** `clientOf(row)`, `signInTarget(row)` and `tokenRequest(.., row.settings)`
  use one row (refresh.ts 211-243; revoke.ts 29-43): the host is `accountHosts(row.settings).oauth`,
  the policy that host alone, no redirect (flow.ts 212-220). The box is sealed for tenant, id,
  connector, host and all settings (`boxOwner`, store.ts 190-197), so a row changed in the database
  or another tenant's row opens nothing (`secrets_unavailable`, first read caught at refresh.ts
  193-199, under the lease at 285).
- **Audit, outbox, notice, status.** `connection.update`: names and `oauthCleared` only (store.ts
  659-665); `storeTokens`: flow, cleaned scopes, expiry; `markRefreshFailed`: the cleaned code.
  Refusals are codes; no `console` or logger in the files of the step.
- **Change of client beside a refresh** (U = `updateConnection`, R = refresh; U locks the connection
  row `for update`, the claim takes it `for key share`, so they never overlap):
  - U before the claim: R reads the row again under the lease (211) and sends the new client (220).
  - U between claim and request: the OAuth row is gone, `ensureRefreshLease` (244) throws, no request.
  - U while the vendor answers: `storeTokens` finds no row or another lease id (oauth/store.ts 245):
    nothing stored; `markRefreshFailed` the same through `lockLeased` (460-465): no failure marked on
    the corrected connection. A third caller that claimed a new lease in between changes nothing: lease
    ids are new each time.
  - U while `storeTokens` holds the row: U waits, then drops the token it finds under its own lock
    (store.ts 590-597) and deletes the row (644-651).
  - U after the refresh, before the second read: `tokenGone` (call.ts 479-483, 569-571), transient, no
    call record, only for account hosts or a client of the connection.
  - Left, and not avoidable without a lock around the vendor call: a call that read the row before U
    sends the old client's token once.
- **15 minutes.** The failure lives only in the OAuth row, which every given or cleared client value
  deletes (store.ts 557-559, 644-651); a stale reader answers `oauth_refresh_failed` once at most.
- **Removal, disabling.** Removal deletes both rows in one change; a refresh in flight ends
  `connection_missing`, its release finds no lease. A disabled connection is refused before the
  refresh (`usableConnection`); the job reads active rows only.
- **Platform client, advertising, job.** `oauthClient` is unchanged but for the null branch (flow.ts
  156-158); `clientOf` is `oauthClient` for every other connector (oauth/store.ts 384), in the same
  order of checks as before in `refreshConnection`. The job's filter (`oauthClient(def) !== null`,
  jobs/connections-oauth-refresh.ts 110) leaves a client of the connection out. Advertising's files are
  untouched by the commit.
- **`oauthAccessToken`** is the one OAuth name in `seen` (registry.ts 163-166) and so still reaches
  the gate, `deriveSecrets` and `cleanSecrets`.

## Verdict

**Sound for its purpose; no finding blocks the step.** Nothing was found by which the client id or
secret reaches the connector's code, the gate's API requests, an answer, a row other than the sealed
box, another host or another tenant; no interleaving of an update with a refresh stores or keeps a
token of the old client; the lease, the failure and the 15 minutes go with the OAuth row.

To do, in this order: F1 (should, a few lines in `cleanTokenAnswer`, one test); F2 with the two test
gaps of `cleanTokenAnswer` (low, same function); the call-side test for a platform connector with a
secret named `clientId` (test only); F3 is a decision for the plan before the first connector with
`client: 'connection'`, not a repair of this step.

Not done: no suite was run (by instruction); the tests were read, and only the unit test of
`cleanTokenAnswer` was re-run as a port against copies of the function.
