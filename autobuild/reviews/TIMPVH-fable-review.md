# TIMPVH: independent review of tenant isolation and sign-in

Reviewed commit: 2f141580765b20a04ed36b2b6a5c7298cc911701

Base: b0f3c081fd0b56b33c32b39f9362f22602d895a1 (`git merge-base origin/main <commit>`). 72 files differ; no migration, no file of `packages/egress`, no frozen contract test and no test that existed before is changed.

How I worked. I read committed code only: an export made with `git archive <commit>` in `scratchpad/whole-review/`, and `git diff <base> <commit>`. Read whole: `connectors/account.ts`, `registry.ts`, `call.ts`, `store.ts`, `oauth/{flow,start,callback,refresh,revoke,store,state,redirect}.ts`, `secret-box.ts`, the gate's `replace.ts`, `check.ts`, `hosts.ts`, the callers (`procedures/connections.ts`, `server-admin/.../connector-types.ts`, `jobs/connections-oauth-refresh.ts`, `intake/sources/run.ts`, `datasources/rows.ts`, `types/pipedrive.ts`), design part 40 sections 5 and 6, `autobuild/SPEC.md`, and the cases file `account-cases.ts`. Of the tests I read the names and the bodies I cite. I used no database, started no server, ran no test of the repository and no `pnpm verify`, and made no network request. I changed nothing in the repository.

Every claim below carries one of three marks:

- **ran, real**: a pure node script (`scratchpad/scripts/t1.mjs` to `t8.mjs`) over the committed functions, imported from copies of the committed files in `scripts/real/`. The only edits to those copies: line 6 of `registry.ts` (the import of `FEATURE_KEYS` from `@erp/config` replaced by a constant of three keys), the import of `@erp/db` in `secret-box.ts` pointed at the committed `packages/db/src/seal.ts`, and two one-line stand-ins for the error classes that file imports.
- **ran, model**: a script that models the code instead of calling it (`boxsize.mjs` only).
- **reasoned**: read and followed by hand, not executed. Every statement about a test of the repository is of this kind: I read the test, I did not run it.

The findings stand at the end: three `should`, no `must`. The nine answers were written before I opened the earlier readings; what those readings changed is in the last section and is marked there.

## 1. Can a value of a tenant, a record, a request or an answer name a host outside the connector's constants?

No.

- **A setting.** The only way from a setting to a host of an account is `accountHostsOf` (`connectors/account.ts:84`). It reads the setting as an own member (`Object.hasOwn`), takes a choice only from the own keys of `choices`, and for a name builds `name + suffix` through `labelHost` (`account.ts:71`), which lets through at most one dot, the second part only when it is listed in `seconds`, then asks the fixed rule `isExactHost` of the finished host (each part `[a-z0-9]` with hyphens inside, no `xn--`, a round trip through the URL parser) whatever the connector's pattern passes. **ran, real** (`t4.mjs`): with the widest pattern (`[^]*`) 300,000 generated names of 60 hostile pieces (dots written three ways, `/ \ @ # ? :`, `%2e`, soft hyphen, zero-width space, the Kelvin sign, `xn--`, capitals, control characters, the names of the constants) gave 17,246 hosts, each exactly `name.my.vendor.example` or `name.<listed second>.my.vendor.example` with the sign-in host unchanged; 0 outside. **ran, real** (`t1.mjs`): `acme.sandbox` without `seconds`, `a.b`, `xn--acme`, `ACME`, `acme.`, `.acme`, 64 characters, `acme\n`, `acme\0`, a value carried by `__proto__` or inherited, and values that are no text all give no host. Tests read: H02 to H12 and H19 (`packages/server/test/connectors/account.test.ts:284-478`, `:672-716`).
- **The policy.** `policyFor` (`registry.ts:781`) names the `api` host alone for account hosts. An operation's own policy cannot widen it: `callConnector` always takes `hosts` and `ports` from `bounds` (`call.ts:651-657`). A redirect is checked per hop by the gate against that policy, and the default is no redirect. **reasoned**; tests read: H01 (`account.test.ts:251`, `:268`), H21 (`:636`, `:653`).
- **A row changed in the database.** `accountHostFits` (`call.ts:470`) refuses a row whose `host` column is not the host its settings give, before the refresh and without a box; `signInTarget` (`oauth/store.ts:341`) does the same for start, finish, refresh and revoke. **reasoned**; tests read: H14, O07 (`packages/server/test/isolation/account-hosts.test.ts:230-337`, `:431-495`), H19 (`account.test.ts:716`).
- **An OAuth URL.** For account hosts it may only be `https://{oauth}/…` (or `{api}` where the form names no sign-in host); a literal host, `{oauth}.evil.example` and `{oauth}@evil` are refused by `defineConnector` (`registry.ts:565-599`). **ran, real** (`t1.mjs`). `addressOf` (`oauth/flow.ts:121-142`) fills the URL from the settings, names `accountHosts().oauth` as the one host of the policy and throws when the filled URL is not on exactly that host; the policy has `maxRedirects: 0` (`flow.ts:219`). **ran, real** (`t5.mjs`): the settings `prod` and `test` give their two listed sign-in hosts, `__proto__`, `constructor` and no setting throw `ConnectorInputError`, no settings at all a `TypeError`; nothing is built. Tests read: O01 (`packages/server/test/connectors/account-oauth.test.ts:334-516`), O10 (`:540`).
- **A record, a request, an answer.** None of them is an argument of `accountHostsOf`, `hostOf`, `policyFor` or `addressOf`: the callers pass `connection.settings` or `row.settings` only (list of all callers, `grep` over `packages/*/src`; **reasoned**). An answer can name a host only as a redirect, which the policy refuses.

A remark, no finding: the definition lets a name be the fixed sign-in host only where both stand under one suffix, and then refuses it (`account.ts:105`, H11 `account.test.ts:439`; **ran, real** in `t4.mjs`).

## 2. Does the platform's client secret, and a platform value, reach only hosts written whole in the connector's constants, in all three forms of `hosts`?

The client secret: yes, in all three. A platform value: yes for `fromSetting` and for account hosts; for `fixed` the definition does not ask that the hosts are written whole (finding F2).

- **`fixed`.** The token and revoke URLs must be on a host of the list as written (`oauthUrlIssue`, `registry.ts:565`), unchanged from before; the request's policy is that one host with no redirect (`flow.ts:219`). **reasoned**.
- **Account hosts, `choices`.** Every host is a full name, checked by `accountFormIssue` (`account.ts:196`); the code flow sends the secret to `choices[x].oauth`. The platform's client with `client_credentials` on account hosts is refused. **ran, real** (`t1.mjs`). Tests read: O11 (`account-oauth.test.ts:424`), V03 (`account.test.ts:1596`, `:1686`).
- **Account hosts, `label`.** The platform's client is accepted only with a fixed `label.oauth`, and the URLs must then be `{oauth}`; `{api}` is refused there (`platformClientIssue`, `registry.ts:606`; `accountUrlIssue`, `:591`). **ran, real** (`t1.mjs`): refused without a fixed sign-in host, refused with the token URL on `{api}`. Test read: O11 (`account-oauth.test.ts:411`). `platformSecrets` with `label` is refused, with a fixed sign-in host too (`registry.ts:521-523`). **ran, real**.
- **`fromSetting`.** OAuth and `platformSecrets` are both refused (`registry.ts:520`, `checkOAuth` `:626`). **ran, real** (`t1.mjs`). A definition that carries both `fixed` and `fromSetting` in one object counts as `fixed` (`hostsForm`, `registry.ts:741`), and its policy is the fixed list alone, so the base URL moves nothing. **ran, real**.
- **Where a platform value goes.** Only into the gate's map of an API call (`secretsOf`, `call.ts:516-572`), whose policy is the connector's hosts; it is no member of a token request (**ran, real**, `t5.mjs`: the token request's `secrets` is `{}` and its body holds the client only). Tests read: V01 (`account.test.ts:1025`).
- **The gap.** `platformSecretsIssue` (`registry.ts:513-539`) does not look at the entries of `hosts.fixed`. **ran, real** (`t3.mjs`): `defineConnector` accepts `platformSecrets` beside `fixed: ['api.vendor.example', '*.cdn.vendor.example']`, and `policyFor` hands the wildcard to the gate. A wildcard in `fixed` exists today (`types/meta-messaging.ts:107`); no connector of this commit has `platformSecrets`, so nothing is reached today. See F2.

## 3. Does a customer's client secret reach only that customer's host?

Yes.

- The client of a connection is read from the row's own box (`clientOf`, `oauth/store.ts:383`), and the token request is built from the same row's settings: `clientOf(row, def)` and `tokenRequest(def, client, grant, row.settings)` in the refresh (`oauth/refresh.ts:219-237`), one read for both in the revoke (`oauth/revoke.ts:34-37`). **reasoned**.
- The box opens only for the tenant, the id, the connector, the host and the settings it was sealed for (`boxOwner`, `store.ts:189`; AAD `tenant:owner`, `secret-box.ts`), so a row moved to another account by hand opens nothing. **reasoned**; tests read: H14 (`isolation/account-hosts.test.ts:259`, `:337`), O08 (`:601`).
- A move through `updateConnection` asks for every secret again (`store.ts:544-555`), so a person who may edit but does not know the secret cannot carry it to another account. Tests read: H15 (`account.test.ts:536`), K02 (`account-oauth.test.ts:1490`), K03 (`:1518`).
- The two values never reach the gate of an API call nor the connector's code (`splitSecrets`, `registry.ts:214`; `secretsOf`, `call.ts:516`). A token request goes to one host with no redirect. **ran, real** (`t5.mjs`): with `clientAuth: 'body'` the request to `auth.vendor.example` carries the client, its policy is `["auth.vendor.example"]`, `maxRedirects` 0.
- The job `connections.oauth.refresh` leaves such connectors out (`jobs/connections-oauth-refresh.ts:110`, `oauthClient(def) !== null`). **reasoned**.

## 4. Does the state rule hold at every moment the host, the connector or the connection can change?

Yes for every state opened after the change; one weakness of the second box for connectors with fixed hosts (finding F1).

- **Start.** `signInTarget` of the one row read is sealed (`oauth/start.ts:117-140`); a row that no longer fits is `secrets_unavailable`. **reasoned**.
- **Finish.** After the take, the row is read once, compared with the sealed target (`targetFits`, `oauth/callback.ts:272-283`), and the same row's settings build the exchange (`callback.ts:338-343`). Tests read: O04 (`account-oauth.test.ts:673-715`), O02 (`:618`).
- **Exchange and storing.** `storeTokens` gets `signInTarget(connection, def)` of the compared row and, under the row lock and before it opens the box, compares the connector, the flow, the lease and the `api` host (`oauth/store.ts:234-249`, `checkApiHost` `:325`); the finish answers `oauth_state_invalid` (`callback.ts:367`). Tests read: O05 (`account-oauth.test.ts:773-830`, the order of the comparisons at `:830`).
- **Refresh.** Target and client come from the row read under the lease (`oauth/refresh.ts:219-221`); `storeTokens` compares again with the lease. `claimRefreshLease` compares the connector too. Tests read: O06 (`account-oauth.test.ts:923-1028`), and the two tests at `isolation/account-hosts.test.ts:714` and `:742`.
- **Revoke.** One read gives tokens, client and address (`oauth/revoke.ts:34-37`); `signInTarget` refuses a row that does not fit. **reasoned**; test read: O07 (`isolation/account-hosts.test.ts:431`).
- **A connection removed and made again under its id while the token answer is on its way** (`createConnection` takes the caller's id, `store.ts:420-428`, so a tenant's administrator can do this):
  - with another connector, fixed hosts too: the finish is refused by the sealed `connector` before any token call when the swap came first, and by `storeTokens` (`oauth/store.ts:234`) when it came during the exchange; a refresh is refused because the removal deleted the OAuth row and with it the lease (`store.ts:698`), and by the connector under the lock. **reasoned**; tests read: O12, three tests (`account-oauth.test.ts:1150-1203`).
  - with the same connector and another account: `apiHost !== row.host` under the lock. **reasoned**.
  - with the same connector and the same host: a code-flow answer on its way is stored into the new connection. I do not count that a fault: it is the same tenant, the same vendor and account, and the finisher held the grant; nothing of another client or host is mixed. For `client_credentials` the lease is gone, so nothing is stored. **reasoned**. The design decided against comparing a pin of the connection (DECISIONS, TIMPVHS03).
- **A remark, no finding.** `connection_id` of the state row is not sealed (as before the change): a writer of `platform.oauth_states` could point a state at another connection of the same tenant with the same connector and the same hosts. It needs the platform's database and stays inside one tenant.

**Added after S02: the second box.**

- **Swapping and replaying.** The second box is sealed for the tenant and `oauth_state:<hash>:connection`. **ran, real** (`t6.mjs`, the committed `secret-box.ts`): the second box of another state of the same tenant, the second box of another tenant under the same hash, the first box in the place of the second and the second in the place of the first all fail to open; `openStateTarget` then answers `invalid` (`start.ts:60-74`) and the finish `oauth_state_invalid` (`callback.ts:312`). A state is taken once (`oauth_state_take`), so a whole row cannot be replayed. Tests read: O04 (`account-oauth.test.ts:715-772`), O08 (`isolation/account-hosts.test.ts:548`).
- **Size.** **ran, model** (`boxsize.mjs`): the largest row (three hosts of 253 characters, a connector key of 40) is 1,512 bytes as text against the table's limit of 2,048. Test read: O02 (`account-oauth.test.ts:650`).
- **A state from before the change.** `targetFits(null, …)` is good only for a connector without account hosts (`callback.ts:274`), which is right: before the change no connector had account hosts. A state of the new code finished by an instance of the old code during a deploy works: **ran, real** (`t6.mjs`), the first box opens with the member `connection` beside it, and the old `openStateBox` (base, `callback.ts:117`) reads only its three names.
- **Stripping.** The member `connection` is outside the sealed first box, so removing it makes a new state look like an old one. For account hosts that is refused. For fixed hosts it is accepted (the test pins it: O04, case `none`, `ok` when `fixed`), and the finish then compares no connector. See F1.
- **My judgement of the choice.** Two boxes are sound against swapping and replay, and they keep the first box as old instances expect it. The same three members inside the first box would have been ignored by old instances just as well (**ran, real**: `openSecrets` returns every member, the base code reads three), and could not have been stripped. So for the code alone the second box buys nothing the first could not, and costs the stripped case. (Read afterwards: the reason was a test of `main` that pins the three names of the first box; see the last section and F1.)

## 5. Is the token dropped as design 6.2 says, also under a running refresh, between its read and its claim, and within the 15 minutes after a refusal?

Yes.

- `updateConnection`: `newClient` is true when `clientId` or `clientSecret` is given or cleared, also with the same value (`store.ts:557`); `signedOut = moved || newClient` drops the reserved names from the box and deletes the `integration_oauth` row in the same transaction (`store.ts:590`, `:644-650`). The row is at the expected version under the lock (`store.ts:578-580`), and only an update changes host or settings, so `moved` is judged of the row that is written. **reasoned**. Tests read: K05 (`account-oauth.test.ts:1573`, `:1604`), O09 (`:1102`).
- **Under a running refresh.** The deleted row takes the lease with it; `storeTokens` (`oauth/store.ts:245-247`) and `markRefreshFailed` (`:482`, through `lockLeased` `:450`) both ask for the lease, so the old client's token is not stored and no failure is written into a new row. The caller gets `oauth_refresh_busy`. Tests read: K07 (`account-oauth.test.ts:1679`, `:1702`).
- **Between its read and its claim.** The first read (`oauth/refresh.ts:196`) only finds a missing client or a box that does not open; the request is built from the row read again under the lease (`:219-221`). Tests read: K07 (`account-oauth.test.ts:1720`, `:1738`, `:1781`), and `account-today.test.ts:466`.
- **Within the 15 minutes after a refusal.** `refresh_failed_at` is a column of the deleted row, so the corrected values are tried at the next call. Test read: K06 (`account-oauth.test.ts:1643`).
- After a refresh that stored a token, a row that has lost it again answers `oauth_refresh_busy` (`tokenGone`, `call.ts:504`), not an unnamed error. **reasoned**. Tests read: K07 (`account-oauth.test.ts:1800`, `:1825`).

## 6. Can two tenants with one vendor account share or swap a token, a state or a lease?

No.

- **Token.** The box key is derived from the tenant and the box is bound to `tenant:owner`; all reads go through `getTenantDb`. Tests read: O08 (`isolation/account-hosts.test.ts:509`, `:601`), K12 (`:657`).
- **State.** The row holds the tenant, the finish refuses a state whose tenant is not the host's (`callback.ts:296`), and both boxes are sealed for the tenant. **ran, real** (`t6.mjs`): a second box of another tenant under the same hash does not open. Tests read: O08 (`:534`, `:548`).
- **Lease.** It is a column of `tenant.integration_oauth`, claimed with the tenant's id through the tenant's handle. Test read: O08 (`:567`).
- **Memory.** The diff adds no mutable state at module level: `platformCleaner` and `soughtOf` are built per call from the environment and the call's own values (**reasoned**, read of the whole diff). Platform values are the same for every tenant by design and are in no answer (question 7).

## 7. Is each kept value out of answers, logs, call records, audit rows, events, scopes, error texts and the connector's code? Can a tenant name or cut a platform value?

Kept out: yes. Named by a tenant: no, under the documented rule for `build`. Cut open or guessed by parts: no, with one small exception at the last character of a value (finding F3).

- **Kept from the connector's code and the gate.** `splitSecrets` (`registry.ts:214`) is the one place that says what is seen; client id, client secret and refresh token are `kept` and only cleaned; platform values never reach `build`, `deriveSecrets` or `cleanSecrets` (`call.ts:516-572`). Create and update use the same split (`store.ts`, `derivedIssues`). **reasoned**. Tests read: V02 (`account.test.ts:1575`), K09 (`account-oauth.test.ts:1895`), K10 (`:1926`, `:1966`).
- **Cleaning.** Two passes everywhere, the platform's values first and alone (`platformCleaner`, `registry.ts:317`), then the rest (`cleanOf`, `call.ts:179`); the detail of an error, the output, the raw body, the call record and the record of a redirect all go through them. **ran, real** (`t2.mjs`): a value of every allowed character is cleaned plain, in capitals, percent-encoded once and twice, as a JSON escape, as JSON inside JSON and as numbered entities; base64 is not, which is a named limit. Bodies of 5 MB made to keep the search busy took 9 to 97 ms for the value I chose; that is not true of every allowed value (last section). Tests read: V01 (`account.test.ts:1055-1428`), K08 (`account-oauth.test.ts:1859`).
- **Scopes and errors of a token answer.** `cleanTokenAnswer` (`flow.ts:678`) drops the platform's values first with a step count of their own. **ran, real** (`t5.mjs`): a scope that holds the whole value is dropped whether the typed client secret is a right beginning of the value or a wrong text (the same answer for both); a scope that holds only a part of the value is dropped only when it is the tenant's own secret, which tells the tenant nothing of ours; the value percent-encoded twice is found; an `error` that is the value becomes `oauth_vendor_error`. Tests read: K13 (`account.test.ts:2001-2119`, `account-oauth.test.ts:2036-2223`).
- **Naming a value.** `namesGateValue` (`registry.ts:334`) refuses `{{` and `{secret:` in every text and member name of the settings (create, update, call) and of the input (call), before the refresh and `build`. **ran, real** (`t3.mjs`): refused whole, cut in two at any place, with a tab or a line end between; `}}` alone passes. Cut in three (`{`, `{sec`, `ret:appKey}}`) passes, and so do percent-encoded braces: both are covered only by the rule written at `ConnectorDef.platformSecrets` (`registry.ts:405-411`: `build` joins no two texts without a fixed character and decodes none). No connector has `platformSecrets` yet, so the rule binds the next one; it is documented, so I make no finding of it. Tests read: V04, V05 (`account.test.ts:1741-1904`).
- **A value in a form that cannot be cleaned.** `platformValues` (`registry.ts:259`) answers `complete: false` and the call is `oauth_not_configured`. **ran, real** (`t3.mjs`): under 8 characters, with a space, `#`, `\`, a beginning that comes again, 201 characters, and one value holding another.
- **A typed secret beside a platform value.** Refused at the definition except the client of the connection (`registry.ts:535-538`), which the gate never gets. **ran, real** (`t1.mjs`). Tests read: V01 (`account.test.ts:1231`, `:1304`), V03.
- **Audit rows and events.** `storeTokens` writes flow, cleaned scopes and the end; events carry the connection's id (`oauth/store.ts:295-305`). **reasoned**. Tests read: V01 (`account.test.ts:1137`), B04 (`oauth-token-body.test.ts:404`, `:462`).
- **Time.** Not equal for every body; named as a limit at `ConnectorDef.platformSecrets`. I measured no difference a tenant could use, and did not try to.
- **The exception.** **ran, real** (`t7.mjs`, all 92 allowed last characters against 23 texts): a value that ends in `%` is cleaned together with a following `25`, `2525` or `252525`; one that ends in `&` together with a following `amp;`, `#38;` or `#x26;`. No other last character takes anything with it, and no text before a value changes what is cleaned except a `\`, which is taken for every value alike. See F3.

## 8. Can a caller other than the import reach an `import_*` operation, and can a vendor's error detail do more than choose a code?

No, and no.

- `prepare` (`call.ts:481-496`) refuses an operation whose `sources` lack the caller with `invalid_input`, the answer of an unknown operation, before secrets, refresh and request. `sources` is checked at the definition (`sourcesIssue`, `registry.ts:123`: a non-empty list of known callers, none twice; a tested operation must list `test`). Every caller passes its source as a literal (**reasoned**, read of all callers of `callConnector`).
- `connectorRows` (`datasources/rows.ts`) is also called with `source: 'import'` and an operation the tenant chose (`procedures/import-schedules.ts:131`, `import-schedules/fire.ts:172`). It needs `op.rows?.(input) === true` (`rows.ts:236`), which no `import_*` operation has (`types/pipedrive.ts:323`). **reasoned**. Tests read: P01, P02, P03, P05, P08 (`operation-sources.test.ts:158-284`).
- `connections.types` leaves out what a workflow may not call (`procedures/connections.ts`); the staff list shows all. Tests read: P04 (`operation-sources.test.ts:216`, `:227`).
- The detail is what the connector's own `readError` made of the answer, cleaned; the runner takes from it only `error`, only when it is one of the closed `SourceErrorCode` set, and never `bad_answer` (`codeOfDetail`, `intake/sources/run.ts:226-235`). Nothing else of it is logged, stored or shown by the runner. **reasoned**. Tests read: P06, P07 (`test/intake/sources/read-error.test.ts:111-150`).
- A rule for the next branch, no finding: only Pipedrive's operations got `sources` here; test P03 fails a branch that adds an `import_*` operation without the line.

## 9. Is every old connector unchanged? Does any caller end in an unnamed error? Does an OAuth call still get its access token?

Yes, with the changes that were meant.

- **Requests.** For a connector with fixed hosts `addressOf` returns the URL as written; header order, bodies and the TikTok dialect are as before (diff of `flow.ts`; **reasoned**). **ran, real** (`t5.mjs`): without `defaultLifetimeSeconds`, an answer without a lifetime has no end, and `expires_in` of 0 or text is `oauth_bad_answer`, as before. Tests read: B01 (`oauth-token-body.test.ts:287`), `account-today.test.ts:402-556` against `account-today.json`.
- **Hosts and lists.** `hostOf` and `policyFor` give the same for `fixed` and `fromSetting`; `shownHosts` gives the same shape. `connections.types` now leaves out Pipedrive's `import_*` operations (meant, 6.5). Tests read: H18 (`account.test.ts:598`, `server-admin/test/connector-types/account-hosts.test.ts:18`).
- **Kept and dropped secrets.** `openTokens` compares the row's host as before; an update of an old connector drops tokens only on a move, since `clientSecretNames` is empty for it (`store.ts:557`; test read: K05, `account-oauth.test.ts:1626`). One change of behaviour, recorded in DECISIONS (TIMPVHS04a): `deriveSecrets` no longer gets the refresh token when an update seals the box again, which is what it gets at a call. Test read: `account-today.test.ts:370`.
- **Token answers.** `cleanTokenAnswer` now runs for every connector: a scope or an error that repeats the client secret or the refresh token is dropped. A client id in a scope stays. **reasoned**.
- **Sign-ins open during a deploy.** Old state, new code: good for fixed hosts (`callback.ts:274`). New state, old code: the first box opens as before (**ran, real**, `t6.mjs`). No migration changes the table.
- **The access token.** It is the one OAuth name `splitSecrets` leaves in `seen` (`registry.ts:214-227`) and goes to the gate as `oauthAccessToken`, also for a connector with platform values. Tests read: V01 (`account.test.ts:1025`), B04, `account-today.test.ts:486`.
- **Unnamed errors.** I found no new one. A box that does not open is `SecretsUnavailableError` and is named by the call, the start, the finish, the refresh (`refresh.ts`, both reads) and the revoke; `OAuthHostChangedError` is named by finish and refresh; `ConnectorInputError` of settings that name no host is caught in `storedHostFits` (`oauth/store.ts:313`). `storeTokens` throws a `TypeError` for a token answer with more than 100 scopes (**ran, real** in `t5.mjs` that the reader lets 150 through); that stood before the change (base `oauth/store.ts:49`, `:112`) and is no work of this track. Tests read: H14 (`isolation/account-hosts.test.ts:311`).

## Findings

### F1 · should · A state without its second box passes for one from before the change, so a fixed-host sign-in loses the connector check

Place: `packages/server/src/connectors/oauth/start.ts:60-74` (`openStateTarget` answers `null` when the stored value has no member `connection`), `packages/server/src/connectors/oauth/callback.ts:274` (`targetFits`: `null` is good for every connector without account hosts). Pinned by the test O04, case `none` (`packages/server/test/connectors/account-oauth.test.ts:715-772`).

Sequence, two ways to it:

1. During the 10 minutes after the deploy, with no one hostile: a sign-in opened by the old code for connection X of connector A (fixed hosts, code flow); an administrator removes X and makes it again under its id with connector B (fixed hosts, code flow); the browser comes back. `targetFits(null, row of B)` is true.
2. At any time, for someone who can write `platform.oauth_states` but holds no key: take the member `connection` out of a new state's `code_verifier_box`, then as above.

What goes wrong: vendor A's code and the PKCE verifier are posted to vendor B's token address with B's client. `storeTokens` does not stop it, because the connector it is handed is that of the row read at the finish, which is already B. This is what the code did before the change, it stays inside one tenant, and B cannot redeem A's code without A's client secret. But the track's rule "a code never goes to another host than the one the person signed in at" then holds only for account hosts, the brief asks for it for fixed hosts too, and the allowance for old states has no end.

Smallest repair: end the allowance. `targetFits` answers false for `target === null` whatever the connector (one line, `callback.ts:274`), and O04's case `none` expects `oauth_state_invalid` for the fixed connector too; add the sequence above to O12 with the second box taken out. The cost is named, not hidden: a sign-in opened by the old code and finished by the new one, in the 10 minutes of the deploy, ends in `oauth_state_invalid` once and is started again. If that window must stay as S03 built it, the same line with an end written in the code (the branch is good only before a fixed instant shortly after the release) closes it from then on; the report of S07b then says the finding is open until that instant.

Not the repair, though it would be the cleanest: a mark of the new form sealed into the first box. `packages/server/test/procedures/connections-oauth.test.ts:296`, a test of `main`, pins that box to exactly `host`, `userId`, `verifier`, and S07b may not change it.

Where it stands in the earlier readings: recorded as a known limit (`autobuild/PLAN_REVIEW.md`, "After S02"; second review of S03, L3). It is not among S07's "Repairs already known", and S09 only writes down when it can be ended. No step ends it, so it stays a finding of this review.

Ran or reasoned: the box behaviour ran on the real `secret-box.ts` (`t6.mjs`); the two sequences are reasoned from the code and the test's expectation, not run.

### F2 · should · `platformSecrets` is accepted beside a wildcard in `hosts.fixed`

Place: `packages/server/src/connectors/registry.ts:513-539` (`platformSecretsIssue` checks the form of the hosts, not the entries of `fixed`).

Sequence: a connector declares `hosts: { fixed: ['api.vendor.example', '*.cdn.vendor.example'] }` and `platformSecrets: { appKey: 'OAUTH_APP_KEY' }`. **ran, real** (`t3.mjs`): `defineConnector` accepts it and `policyFor` gives the gate both entries. A `build` that puts `{{secret:appKey}}` on every request, and takes a file address from an input or from a vendor's answer, sends every tenant's value to any host under the wildcard.

What goes wrong: the rule of question 2, that a value of the platform reaches only hosts written whole in the connector, is not held by the definition for the `fixed` form, while `choices` are checked to be full names and `label` and `fromSetting` are refused. Nothing is reached today: no connector of this commit has `platformSecrets`. A wildcard in `fixed` is in use (`types/meta-messaging.ts:107`), and a vendor whose file hosts are shared with others is the case that would hurt.

Smallest repair: in `platformSecretsIssue`, for the `fixed` form, refuse an entry that is not a full name (`isExactHost` of `account.ts`), with a case in V03 (`account.test.ts:1596`).

### F3 · should · A platform value that ends in `%` or `&` is cleaned together with text that follows its echo

Already work of S07 (`autobuild/steps/TIMPVHS07.md`, "Repairs already known", F1 of the second review of S04c: `cleanable` refuses `%` and `&` anywhere in a platform value). That repair is wider than the one below and closes this finding with it; the reviewer of the repairs checks that a value ending in either sign is `oauth_not_configured`.

Place: `packages/server/src/connectors/registry.ts:292-308` (`characterForms`: a `%` is also found as `%25` and so on, an `&` as `&amp;`, `&#38;`, `&#x26;`), `registry.ts:236-240` (`cleanable` lets such a value through).

Sequence: the value of the platform ends in `%`. A vendor's answer repeats the value with a text the tenant chose directly behind it, and the tenant chooses `25`. **ran, real** (`t7.mjs`): `<Zq7-Wk3%25>` comes back as `<[secret]>`, where every other last character leaves `<[secret]25>`. The same with `&` and `amp;`, `#38;`, `#x26;`.

What goes wrong: the answer and its size tell whether the value's last character is `%` (or `&`): one fact about one character, of a value the tenant should learn nothing about. It needs a vendor that joins the echoed value and a tenant's text with nothing between, and a value that ends so; both are unlikely, and no more than that one character can be learned this way. The test at `account.test.ts:1428` shows the greedy match is wanted for the encoded echo, so the cleaner should stay as it is.

Smallest repair: `cleanable` refuses a value whose last character is `%` or `&` (it is then `oauth_not_configured`, as for the other forms that cannot be cleaned), one line in the comment and at `ConnectorDef.platformSecrets`, and two rows in V02 (`account.test.ts:1486`).

## After the earlier readings

Opened only after the nine answers and the three findings above were written: `autobuild/steps/TIMPVHS07.md` (part "Repairs already known"), `autobuild/steps/TIMPVHS07b.md` and `TIMPVHS09.md`, `autobuild/PLAN_REVIEW.md` ("After S02" and the tables of results), the second reviews of S02, S03 and S04c, `autobuild/reviews/TIMPVH-security-reading.md` (items 3 and "Looked at, nothing found") and `docs/THREAT_MODEL.md`, row "OAuth client credentials (track TOAU)". What they change:

- **F1** is a recorded limit that no step ends (see F1). Its repair was rewritten after I found the test of `main` that pins the first box; the first version asked for a member there, which S07b could not have built.
- **F2** stands in none of them. The second review of S02 speaks of `*` in `{ fixed }` only for the two list procedures; the security reading's item 3 asks for the refusals of `label` and `fromSetting`, which are built.
- **F3** is already work of S07 (marked at its heading).
- **A time bound I did not find myself, already work of S07** (the same F1 of the second review of S04c). My answer 7 measured 9 to 97 ms for 5 MB with one value. **ran, real** afterwards (`t8.mjs`, the committed `platformCleaner` and `platformValues`): the value `A` + `%41` 65 times + `Z!Z!` is `complete: true` and takes 1,268 ms for 256 KiB of `%41`, and `%` + `%25` 65 times + `Z!Z!` 2,109 ms, against 75 ms for an ordinary key of 38 characters; the time grows with the size, so 5 MB hold the one thread for some 25 to 40 s. It needs a value of the platform of that shape, which the operator sets and no vendor issues, so it is no path a tenant reaches today; the comment's claim is what is wrong. No finding of mine: S07 repairs it with the test it names, and the reviewer of the repairs reads that test.
- **The remark in answer 4** (the connection's id is not sealed) is already work of S07 (L2 of the second review of S03: the second box also holds the id and the finish compares it).
- **The definition with `fixed` and `fromSetting` in one object** (answer 2; safe as it is, the fixed list wins) is already work of S07 (second review of S02: `defineConnector` refuses a `hosts` object that has not exactly one known form).
- The threat model's row says a connector that chooses the vendor account by a typed setting is not built on the platform's client credentials; `defineConnector` now refuses exactly that (answer 2, O11). Nothing to add.

Not done by me, for whoever closes: no test of the repository was run, so every "test read" above says what the test asserts, not that it passes; the times of answer 7 and of this section are of this machine; the gate (`packages/egress`) was read, not run.
