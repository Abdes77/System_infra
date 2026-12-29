# TIMPVH: a security and tenant-isolation reading, before the build

Read on `b069e2035` (24 December 2026) by an agent that saw none of the planning. The contract is
`docs/design/part-40-sources.md` section 6 (with 2, 3 and 5) and Q40.220 to Q40.229 of
`autobuild/specs/TIMPVH/SPEC.md`. Nothing of TIMPVH is built, so every item is about the code as it
stands and the smallest change the contract asks of it.

**Every item is "by reading, not run".** No suite, server, browser or database was started and
`pnpm verify` was not run (the task forbade it). The one thing executed was Node 22's own URL parser
on made-up host texts (item 1), with no code of the repository. Nothing here counts as a finding
until the named test shows it.

Paths are short for `packages/server/src/connectors/…` unless they start with another folder.
"Contract" says whether section 6 or Q40.229 already has the case.

## The items, worst first

### 1. A host built from a setting is checked by the definition's own pattern only

- **Where.** `registry.ts:375` (a setting's `pattern` is a regular expression source from the
  definition, tested as `^(?:…)$`); `oauth/flow.ts:161-169` and `registry.ts:338-347` (the host of a
  URL is whatever `new URL` makes of the text); `packages/egress/src/hosts.ts:5,8-12` (the gate's
  label allows `_` and a leading or trailing `-`, and `normalizeHost` maps full-width forms).
- **Sequence.** The contract lets `defineConnector` judge that `label.pattern` "passes only names of
  1 to 63 characters". No code can decide that for a regular expression. A pattern one character
  too wide lets a label through that ends the host early. Node's parser, asked alone:
  `evil.com\`, `evil.com/`, `evil.com?` and `evil.com#` before `.my.salesforce.com` all give the
  host `evil.com`; a tab, a line break and a soft hyphen (U+00AD) vanish from the host; `%2e`,
  U+FF0E and U+3002 become a dot; `x@evil.com` becomes user info. The token request of
  `formPost` (`oauth/flow.ts:172-194`) then carries the client's proof, and an API call the access
  token, to that host.
- **Contract.** Partly. Q40.229 lists dot, slash, `@`, `#`, port, encoded and full-width dot,
  punycode, capitals, empty, 64 characters. It does not list `\`, `?`, tab, line break, U+3002,
  U+00AD, a leading or trailing `-`, `_`, `{{secret:`, or a trailing dot; and it puts the proof on
  the pattern, not on the result.
- **Smallest rule.** `accountHosts` checks what it returns, whatever the pattern said: each label
  `^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`, the text ends with the suffix, the number of labels is
  the suffix's plus one (plus the listed second part), and `new URL('https://' + host + '/')` gives
  back exactly that host, path `/`, no port, no user. Anything else is the setting's issue.
- **Test.** `account.test.ts`: the missing characters above, each as a label, against a made-up
  connector whose pattern is `.*`: no host is returned and the gate fake sees no request. The 5,000
  generated settings of the KPI use the same wide pattern.
- by reading, not run

### 2. The policy of a token, refresh or revoke call is read from the URL it is about to allow

- **Where.** `oauth/flow.ts:161-169` (`policyOf(url)`), used at `:189-193` and `:244`; callers
  `oauth/callback.ts:301-309`, `oauth/refresh.ts:216-220`, `oauth/revoke.ts:38-44`.
- **Sequence.** Today the URL is a constant that `checkOAuth` tied to a fixed host
  (`registry.ts:231-252`), so reading the host back from it is safe. With `{api}` and `{oauth}`
  filled from a setting, a wrong fill (item 1, or a placeholder left in a path) writes its own
  permission: the gate is told to allow the host the mistake produced. The second line of defence
  is gone exactly where the host starts to come from a tenant.
- **Contract.** Not covered. 6.1 says "the form post then goes to that host only" but not who names
  the host to the gate. It also leaves open which literal host an account connector's OAuth URL may
  have ("the placeholder is the whole host or nothing"): `checkOAuth` compares with `fixed`, which
  is empty for the new form.
- **Smallest rule.** For an account connector the policy's one host is `accountHosts(def,
  settings).oauth`, handed to the flow code, never parsed from the filled URL; the request is
  refused before the gate when the filled URL's host is another. A literal host is allowed only
  when it equals `label.oauth`; with `choices` only the placeholders are allowed.
- **Test.** `account-oauth.test.ts`: a made-up connector whose `tokenUrl` is
  `https://{api}.evil.example/token` or `https://login.example/{api}` is refused by
  `defineConnector`; with `accountHosts` stubbed to a host that parses to another one, no request
  reaches the gate fake.
- by reading, not run

### 3. The platform's client secret and platform values can go to a host a tenant named

- **Where.** `oauth/flow.ts:180-187` (Basic proof or `client_secret` in the body, from
  `oauthClient`, `:107-115`); `registry.ts:255-277`; for 6.3 `call.ts:499` and `:613` (the secrets
  map handed to the gate on every call).
- **Sequence.** A connector with the `label` form, no `label.oauth` and the platform's client: the
  token URL is `https://{api}/…`, so the platform's proof is posted to `<what the tenant
  typed><suffix>`. The same holds for a `platformSecrets` value in a header of an API call. "The
  vendor's own hosts" is then true only if every name under the suffix is the vendor's own server,
  which no code checks.
- **Contract.** As an aim of the review only (6.6). No refusal in `defineConnector`. None of the
  planned vendors needs it: Pipedrive's sign-in has a fixed OAuth host, Zoho a closed list,
  Salesforce the customer's client, ServiceTitan fixed hosts.
- **Smallest rule.** `defineConnector` refuses: the `label` form with `client: 'platform'` unless
  `label.oauth` is given and every OAuth URL is on it (`{api}` refused there); `platformSecrets`
  with the `label` form.
- **Test.** `account.test.ts`: three made-up definitions, each refused with a message that names
  the rule.
- by reading, not run

### 4. Client credentials with the platform's client on a host from a setting

- **Where.** `registry.ts:255-292` (no rule on the flow and the settings); `oauth/refresh.ts:205-206`
  (a token with no person); `docs/DECISIONS.md:3302` and `docs/THREAT_MODEL.md:193` (TOAUS09).
- **Sequence.** Tenant A sets the account name of customer B. The platform's client asks B's host
  for a token with no person signing in. Where B has installed the platform's app, A reads B's
  data. This is TOAUS09's case, with the host as the setting that picks the account.
- **Contract.** Not covered. 6.2 says `connection` is allowed only for `client_credentials`; it
  does not say the reverse, that `client_credentials` on account hosts needs `connection`.
- **Smallest rule.** `defineConnector` refuses `flow: 'client_credentials'` with the account form
  unless `client` is `'connection'`.
- **Test.** `account.test.ts`: the made-up definition is refused; the same with
  `client: 'connection'` is accepted.
- by reading, not run

### 5. A refresh can use the client it read before it held the lease

- **Where.** `oauth/refresh.ts:158` (first read), `:178` (the client is resolved here, before the
  lease), `:182` (claim), `:190` (second read, under the lease), `:216` (the request is built with
  the client of `:178`), `oauth/store.ts:216` (only the lease id is compared).
- **Sequence.** With 6.2 the client comes from the connection's box. Caller A reads the row with
  client X. The administrator changes the secret to Y; the contract deletes the
  `integration_oauth` row. A then claims a lease, which makes the row anew, so nothing is lost. If
  the client is still the one of the first read, A asks with X, the vendor answers (X is still
  valid there), and `storeTokens` stores a token of X beside client Y. "A token of the old client is
  never used with the new one" fails without any error. The lease closes only changes made after
  the claim.
- **Contract.** Not covered: 6.2 relies on the lost lease.
- **Smallest rule.** The client and the hosts are taken from the row read under the lease
  (`:190`), never from `:158`. And `storeTokens` takes the `connectionPin` (`store.ts:133-135`,
  version and creation time; a token write does not change it) of the row the request was built
  from, and refuses under the row lock when the locked row's pin is another. That one comparison
  also covers the host moved during the exchange, which the contract closes with a host argument.
- **Test.** `account-oauth.test.ts`: stop a refresh between its first read and its claim, change
  `clientSecret`, let it go on: the token request carries Y or is not made; the box never holds a
  token the fake issued to X. Covered today for a lease lost after the claim:
  `oauth-refresh.test.ts:451` and `:560`.
- by reading, not run

### 6. What the state box seals: one host is not enough, and the name `host` is taken

- **Where.** `oauth/start.ts:83` (the box already holds `host`: the workspace host the start came
  on), `oauth/callback.ts:136-142,159` (it is read back to forward the browser);
  `oauth/callback.ts:287-309` (the connector and the URL of the exchange come from the row as it is
  at the finish); `store.ts:383-406` and `:647-670` (a connection id is given by the caller, and a
  removal leaves `platform.oauth_states` alone).
- **Sequence.** (a) A builder who follows "the host in use at the start is sealed in the state box"
  writes the vendor's host under `host`: `sealedHost` then resolves a vendor host as a workspace
  host, or the finish compares the workspace host with the vendor's and refuses every sign-in.
  (b) With a fixed `label.oauth` (Pipedrive's sign-in) the host the code goes to never changes
  while the API host does; "the host the tokens came from" is then never "the row's host", so the
  check of `storeTokens` either refuses always or compares the wrong pair. (c) A connection removed
  and made again under the same id with another connector within ten minutes: the code and the
  PKCE verifier of vendor A are posted to vendor B's token address (`callback.ts:294-309`).
- **Contract.** (a) and (b) not covered; (c) not covered ("a connector without the new members
  behaves exactly as before" keeps fixed connectors out of the check).
- **Smallest rule.** The box gains `connector`, `apiHost` and `oauthHost` (new names; `host` stays
  what it is). The finish refuses with `oauth_state_invalid`, before any token call, unless all
  three equal the row's as it is now. This runs for every connector; it adds a refusal only in a
  race no existing test makes.
- **Test.** `account-oauth.test.ts`: the three cases; for (c) the fake of vendor B receives no
  request. Covered today: one finish per state `oauth.test.ts:497,515`; the workspace host in the
  box `isolation/oauth.test.ts:1146`; a connection gone or disabled after the take
  `oauth.test.ts:676`.
- by reading, not run

### 7. A platform value can be named by a tenant's input

- **Where.** `call.ts:556-567` (the request is what `build` made of the input), `:613` (all
  secrets of the map go to the gate); `packages/egress/src/request.ts:309-316` (a placeholder is
  filled wherever it stands in the URL); `call.ts:157-168` and the gate's own forms (cleaning is by
  known forms of the value).
- **Sequence.** For a tenant's own secret, naming `{{secret:token}}` in an input is harmless: it is
  theirs. A `platformSecrets` value (ServiceTitan's app key) is the same for all tenants and is in
  the map on every call of the connector. An operation that puts an input into a header or an
  unencoded part of the URL lets a tenant place it where the vendor echoes it in a form the
  cleaning does not know (cut, upper case, HTML-escaped). Only `datasources/rows.ts:39-66` refuses
  placeholders in input today.
- **Contract.** Partly. Section 5 has `{{secret:` for the inputs of sources; 6.3 has only the clash
  of names; Q40.229 has `{{secret:clientSecret}}` but no platform value named by input.
- **Smallest rule.** For a connector with `platformSecrets`, `callConnector` answers
  `invalid_input` before `build` when any text of the input holds `{{secret:`.
- **Test.** `account.test.ts`: a made-up connector with a platform value and an operation that
  copies an input into a header; the input `{{secret:appKey}}`; the vendor fake echoes the header
  reversed: `invalid_input`, no request. Related today: `whatsapp-cloud.test.ts:341`.
- by reading, not run

### 8. The store hands the client's secrets to the connector's `deriveSecrets`

- **Where.** `store.ts:332-340` (`derivedIssues`), called at `:401` (create, all given secrets) and
  `:589` (update, every value kept from the opened box plus the given ones; `:570-580` keeps the
  OAuth names whenever the update does not move the connection).
- **Sequence.** The contract keeps `clientId` and `clientSecret` from the connector's code "in
  `callConnector`". Create and update pass them to `deriveSecrets` all the same; an update that
  reseals passes the refresh token too, today. The function is pure and its result is dropped, so
  nothing leaves, but the rule of 6.2 is false in two places the contract does not name.
- **Contract.** Not covered (only `call.ts` is named).
- **Smallest rule.** `derivedIssues` gets the declared secrets only, without `OAUTH_SECRET_NAMES`
  and, for `client: 'connection'`, without `clientId` and `clientSecret`; the same list
  `secretsOf` uses (`call.ts:491-502`), written once.
- **Test.** `account.test.ts`: a made-up connector whose `deriveSecrets` notes the names it is
  given; create, update with a kept token, call: it never saw a client value or an OAuth name.
- by reading, not run

### 9. The policy of an API call would list the sign-in host too

- **Where.** `registry.ts:344-347` (`policyFor`), `call.ts:584-590` (an operation's own policy may
  set `maxRedirects`; hosts are replaced by `policyFor`'s).
- **Sequence.** 6.1: "`policyFor` gives exactly these one or two hosts". An API call may then go,
  or be redirected, to the OAuth host with the access token and every platform value. The OAuth
  calls never use `policyFor` (item 2), so the second host buys nothing.
- **Contract.** Says the opposite; this is a proposal to change it.
- **Smallest rule.** `policyFor` gives the `api` host only; `hostIssues` still checks both.
- **Test.** `account.test.ts`: an operation that builds a URL on the `oauth` host is
  `host_not_allowed` and recorded; a 307 from the `api` host to the `oauth` host with
  `maxRedirects: 1` is not followed. Redirects today: `isolation/connectors.test.ts:745`,
  `leak.test.ts:730`.
- by reading, not run

### 10. A token answer that names another account is taken without a word

- **Where.** `oauth/flow.ts:400-431` (`readTokenAnswer` reads the token, its end and the scopes and
  nothing else); S8 of the contract.
- **Sequence.** S8 drops the host of the answer so that no answer writes a host, and gives as a
  reason that "the person sees where the data comes from". With a fixed sign-in host the person can
  pick another company in the vendor's window than the one named in the setting; the token then
  belongs to an account the connection does not show. Whether the vendor refuses it on the named
  host is the vendor's choice. (That Pipedrive answers `api_domain` and Salesforce `instance_url`
  is remembered, not read: the track's first step checks.)
- **Contract.** Not covered; S8 decides only that the answer never sets the host.
- **Smallest rule.** `ConnectorOAuth.answerHost?: string` (the member's name in the answer): when
  set and present, its host must equal `accountHosts().api`, else `oauth_bad_answer` and nothing is
  stored. The answer confirms, it never chooses.
- **Test.** `account-oauth.test.ts`: the fake answers a token with another account's host:
  `oauth_bad_answer`, the box unchanged.
- by reading, not run

### 11. A row no host can be built from throws where a code is expected

- **Where.** `oauth/store.ts:289-292` (`openTokens`, to compare with `hostOf`), `registry.ts:327-341`
  (`hostOf` throws `ConnectorInputError`), `oauth/refresh.ts:209,216` inside `attempt` and its
  `catch` at `:248-262` (three error classes, not this one), `call.ts:531` (no `try`), `call.ts:584`
  (`policyFor` outside any `try`; `secretsOf` asks `hostOf` only when there is a box, `:474`),
  `store.ts:352` (`hostIssues` asks `hostOf` outside a `try`),
  `packages/server/src/jobs/connections-oauth-refresh.ts:132-138`.
- **Sequence.** A row whose account setting was changed in the database only (Q40.229), or a
  setting that passes its field's pattern but not `label.pattern`: `accountHosts` throws. A call
  and `connections.test` then end in an error instead of `secrets_unavailable`; the lease is given
  back, nothing is marked, so the refresh job fails its whole run at every tick for that tenant;
  create and update answer 500 instead of a `settings.<setting>` issue. Closed, but loud and for
  ever.
- **Contract.** The case is listed in Q40.229; the answer is not said.
- **Smallest rule.** On a stored row a refusal of `accountHosts` is `secrets_unavailable` (call,
  refresh, revoke); on an input it is the issue `{ path: 'settings.<setting>', code: 'host' }`.
- **Test.** `account-oauth.test.ts`: the row changed by the migrator; `callConnector` and
  `refreshConnection` answer `secrets_unavailable`, no lease is left, the job's run does not throw.
  Covered today for a changed `host` column: `oauth-refresh.test.ts:603`,
  `isolation/connectors.test.ts:450`, `oauth.test.ts:1092`.
- by reading, not run

### 12. Token requests to a host a tenant names are neither recorded nor limited

- **Where.** `call.ts:530-539` (a failed token fetch ends the call with no call record);
  `packages/server/src/procedures/connections.ts:110-115` (ten tests an hour per connection, counted
  from `connector_calls`); `oauth/refresh.ts:221-225` (a passing failure marks nothing);
  `store.ts:383` (connections can be made without limit).
- **Sequence.** With a client per connection and a host from a setting, each new connection is one
  pair of client id and secret tried at an address of the tenant's choice, from the platform's
  address, with no `connector_calls` row; only audit rows (`connection.oauth.lease`,
  `…refresh_failed`). 6.2 also clears the 15 minutes after a refusal whenever the secret changes,
  which is the only brake there was. A tenant can use the platform to try credentials against
  another organisation of the same vendor.
- **Contract.** Not covered. Not a leak of ours; abuse of the gate.
- **Smallest rule.** A token request of a `client: 'connection'` connector takes an hourly slot per
  tenant and host (`limits/hourly-slots.ts`), counted from the audit rows of refused refreshes; a
  changed secret does not give the slots back.
- **Test.** `account-oauth.test.ts`: eleven connections with wrong secrets against one host within
  the hour; the eleventh makes no request and answers `rate_limited`.
- by reading, not run

### 13. A read that runs over several slices is not tied to the account it started on

- **Where.** `packages/server/src/intake/sources/run.ts:256-292` (the bound keeps the connection id
  and the connector key only), `store.ts:126-135` (`connectionPin` and its own warning about OAuth
  connectors).
- **Sequence.** Between two slices the administrator changes the account name (allowed: it is a
  move, tokens dropped, signed in again). The next slice sends the cursor of account A to account
  B and adds B's rows to the same read. One staging holds two customers' accounts.
- **Contract.** Section 5 names "a connection swapped to another connector between two slices" for
  TIMPVW; not a moved host, which only TIMPVH makes possible.
- **Smallest rule.** TIMPVW's run keeps `connectionPin` and the API host from its first slice and
  stops with `connection_off` when either differs; TIMPVH's report says so to TIMPVW.
- **Test.** In the kit: move the connection between two `readSlice` calls; the second makes no
  call. Covered today for a swapped connector: `test/intake/sources/harden.test.ts:192`.
- by reading, not run

### 14. Places that take "not fixed" to mean "from `baseUrl`"

- **Where and what happens with a third form, as the code stands.**
  `packages/server/src/procedures/connections.ts:66-68`,
  `packages/server-admin/src/procedures/connector-types.ts:12` and
  `apps/admin/src/routes/connectors.tsx:49-51`: shown as "from the base URL" (wrong, not open).
  `registry.ts:173-178`: neither check runs, so a definition with a missing setting is accepted.
  `registry.ts:339-345`: `hostOf` and `policyFor` fall to `baseUrl` and throw (closed).
  `store.ts:347-351`: the gate's URL check at create and update runs for `fromSetting` only, so the
  block list (`EGRESS_BLOCKED_HOSTS`) and the private names are found at the first call, not at
  create. `oauth/store.ts:289`: no token opens (closed). `registry.ts:260-261`: OAuth refused
  (closed). `packages/server/test/connectors/ads-fake.ts:106`: a test helper with the same branch.
- **Contract.** All but `store.ts:347-351` and the admin screen are named in 6.1 or Q40.228.
- **Smallest rule.** One function `hostsForm(def)` with a `switch` that has no default branch, so
  the compiler names every place; `hostIssues` runs `egress().check` on `https://<host>/` for each
  host of `accountHosts`.
- **Test.** `account.test.ts`: create with a host on the block list is refused at create with the
  gate's code; the type check itself is the proof for the `switch`.
- by reading, not run

### 15. A moved connection leaves a live grant at the old host

- **Where.** `store.ts:560,614-621` (a move drops the tokens and the OAuth row),
  `packages/server/src/procedures/connections.ts:98-103` (the vendor is asked to forget only on
  `connections.remove`).
- **Sequence.** With hosts that belong to customers a move is an ordinary act: from one
  organisation to another. The refresh token of the first stays valid at the vendor, held by
  nobody. Not a leak; a grant the customer believes gone.
- **Contract.** Not covered. Not needed for Salesforce (no refresh token); it matters for
  Pipedrive's sign-in and Zoho.
- **Smallest rule.** `connections.update` asks `revokeTokens` first when the update will move a
  connection whose connector has a `revokeUrl`, as `remove` does; the outcome goes into the audit
  row and never decides the update.
- **Test.** `account-oauth.test.ts`: a move sends one revoke to the old host with the old token,
  then drops; a 503 there changes nothing.
- by reading, not run

### 16. Where the contract's names no longer match the code

- "`oauthClient(def)` is asked in five places" (6.2): nine. Also
  `packages/server/src/advertising/transport/secrets.ts:79`, `connected.ts:162`,
  `managers.ts:501,572`. For `client: 'connection'` it must answer `null` by a branch of its own:
  today it would read `process.env[undefined]` (`oauth/flow.ts:110-111`).
- "The token request is a form post" (section 2): `oauth/dialects.ts:15,22-34` already has a JSON
  token request (`token: 'tiktok'`), and `tokenRequest` leaves early for it (`oauth/flow.ts:257`).
  `tokenBody` needs a rule against a connector that has both. `readTokenAnswer` is called with the
  dialect at `oauth/callback.ts:310` and without it at `oauth/refresh.ts:229`: whatever carries
  `defaultLifetimeSeconds` must reach both, or a refreshed token keeps the old 3,600 s
  (`oauth/flow.ts:63,422`).
- "The runner, the only code that touches `callConnector`" with `import` (section 4):
  `packages/server/src/datasources/rows.ts:125,238` also calls with `source: 'import'`. It asks for
  `op.rows`, which no `import_*` operation has, so `sources: ['import']` does not open them there;
  a test should say so.
- `ConnectorCallSource` has seven words now (`call.ts:56-63`), `import` among them: S4 is done.
- "`hostIssues` reports under `settings.baseUrl`": true, `store.ts:347`.
- A second place opens a connection's box and sends its token without `callConnector`:
  `packages/server/src/advertising/transport/connected.ts:204-221`. It is bound to the advertising
  connectors (`:207`), all fixed; it seals by `boxOwner(row)`, the stored column, not by `hostOf`.
  No advertising connector may take the account form without a change there.
- `call.ts:555`: `build` is given the stored `host` column, while the box (`:475-481`) and the
  policy (`:584`) use `hostOf(def, settings)`. For an account connector `build` should get the same
  computed host.
- Section 2 was checked on `f9f71a50`; this reading is on `b069e2035`. The spec says "the nine
  files"; with `account.ts`, the job, the two procedures and `run.ts` it is fourteen.
- by reading, not run

## Existing tests that already cover a case

| Case | Test |
| --- | --- |
| A kept secret never follows a connection to a new host | `test/procedures/connections.test.ts:693`, `test/connectors/leak.test.ts:519` |
| A move drops the tokens and the OAuth row; another update keeps them | `test/procedures/connections.test.ts:1126,1147` |
| A row changed in the database only carries no secret | `test/isolation/connectors.test.ts:450`, `test/connectors/oauth-refresh.test.ts:603` |
| A box copied to another tenant or row does not open | `test/isolation/connectors.test.ts:332`, `test/isolation/oauth.test.ts:918`, `test/connectors/oauth-store.test.ts:238` |
| A lost lease writes neither tokens nor a failure; no vendor call after a take-over | `test/connectors/oauth-refresh.test.ts:451,560`, `oauth-store.test.ts:580` |
| 15 minutes after a refused client-credentials grant | `test/connectors/oauth-refresh.test.ts:376`, `oauth-job.test.ts:447` |
| An update reseals from the box under its lock | `test/connectors/oauth-store.test.ts:328` |
| A state finishes once; two finishes at once | `test/connectors/oauth.test.ts:497,515`, `test/isolation/oauth.test.ts:620` |
| OAuth URLs off the fixed hosts, with a port or user info | `test/connectors/oauth-flow.test.ts:213,226`, `registry.test.ts:169` |
| The refresh token never reaches the gate or an answer | `test/connectors/oauth-refresh.test.ts:622,635,775` |
| The platform's own hosts; a host no policy can name | `test/connectors/call.test.ts:638,657` |
| The same connection id in two tenants | `test/isolation/oauth.test.ts:588` |

No test today makes: a connection removed and made again under one id between start and finish; a
redirect answered by a token address; a change between the first read of a refresh and its claim.

## Looked at, nothing found

- **Restore of a tenant.** `integration_connections`, `integration_oauth` and `connector_calls` are
  `keep` (`packages/db/src/tenant-tables.ts:124-129`), `platform.oauth_states` too
  (`packages/server-admin/src/restore/outside.ts:74`): a restore neither revives a token nor moves
  a host.
- **Copies and exports.** The box is bound to the tenant id by its key and to the row by its
  additional data (`secret-box.ts:55-62`, `store.ts:183-190`), so a copied row opens nowhere; the
  export writes the sealed box and the settings only. Two tenants with one vendor account share no
  row, lease or memory: no map in `connectors/` is keyed by a vendor account.
- **The staff side.** `connectorTypes.list` reads the registry and names five members; a
  `platformSecrets` map would not be shown unless someone spreads the definition.
- **Logs and audit rows.** The flow code answers codes only; the runner logs an error's class
  (`intake/sources/run.ts:148-150`); the audit rows of an update name settings and secrets, never a
  value (`store.ts:629-635`).
