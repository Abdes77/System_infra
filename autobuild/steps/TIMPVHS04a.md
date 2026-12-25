# TIMPVHS04a · A client per connection

## Outcome

A connector may say that the OAuth client belongs to the connection: id and secret are two of its own secrets, used only for the token requests, seen neither in
the gate's requests nor by the connector's code. A change of either ends the old token at once, also while a refresh runs.

## Read

- docs/design/part-40-sources.md 6.2; autobuild/reports/TIMPVHS03.md; docs/DECISIONS.md, the line of TOAUS09
- autobuild/reviews/TIMPVH-security-reading.md, items 5, 8, 16
- packages/server/test/connectors/account-cases.ts (K01 to K13), account-support.ts, needles.ts, leak-support.ts
- packages/server/src/connectors/registry.ts, call.ts (`secretsOf`), store.ts (`derivedIssues`, `updateConnection`); oauth/flow.ts, refresh.ts, revoke.ts, callback.ts,
  start.ts, store.ts; packages/server/src/jobs/connections-oauth-refresh.ts

## Owns

- packages/server/src/connectors/registry.ts, call.ts, store.ts, index.ts; oauth/flow.ts, start.ts, callback.ts, refresh.ts, revoke.ts, store.ts;
  packages/server/src/jobs/connections-oauth-refresh.ts
- cases added to account-oauth.test.ts and packages/server/test/isolation/account-hosts.test.ts; docs/DECISIONS.md: `- TIMPVHS04a: ...`

Other open work on `connectors/call.ts`: `claude/chain-f-repairs-7` adds one retry after a 401 when the stored token was refreshed during the call, and a linear
cleaning of answers (`cleanOf`, `cleanData`). Keep your change there small and in a function of its own; build neither of those two things.

## Do not change

Every existing test, `account.test.ts`, advertising (it asks `oauthClient` in four more places), `oauth/dialects.ts`, `packages/db`. In call.ts work inside `secretsOf`,
the new function and the one check after a refresh; leave `cleanOf`, `cleanData` (TIMPVG) and the answer's status (TINT) alone.

## Interfaces

- Types: `ConnectorOAuth` keeps its two required `...Env` names and gains `client?: 'platform'`. A second type for `client: 'connection'` has them as `?: undefined`;
  `ConnectorDef.oauth` is the union. **Never make the two names optional on `ConnectorOAuth` itself:** the frozen `oauth-fake.ts` casts to it and hands them to `vi.stubEnv` as `string`.
  Tried on a copy of the code after S01: only `oauthOf` and `oauthClient` in `flow.ts` need to tell the two apart; advertising, `oauth-fake.ts` and S01's files compile as they are.
- `defineConnector` refuses a connection client with the code flow, with an `...Env` name, or without the declared secrets `clientId` and `clientSecret` (K01). With account
  hosts it is allowed, in both forms: `label` without a fixed `oauth` host (Salesforce: the secret is the customer's own) and `choices` (ServiceTitan's two environments).
- `oauthClient(def)` keeps its one argument (nine calls in eight files, four of them in advertising), reads the environment as before and answers null for a connection client by a branch of its own, so the job and advertising need no second rule. A new
  function beside `openTokens` in `oauth/store.ts` opens the connection's client from its box; missing or blank is `oauth_not_configured`. It makes the checks of `openTokens` (connector key, `hostOf`
  equal to `row.host`) and throws `SecretsUnavailableError` for a box that does not open.
- **The client is read twice.** First from the row of step 1 of refresh.ts: missing means `oauth_not_configured` with no lease, no audit and no outbox row. Then from the row
  read **under the lease**, and only that one is used; else an update between read and claim leaves a token of the old client beside the new one.
- **At the first read, which is outside the `try` of refresh.ts, `SecretsUnavailableError` is caught and answered `secrets_unavailable`: no lease, no audit row.** Under the lease it is the same code and the
  lease is given back. `prepare` does not catch this case: a changed `tenantId` keeps the host but not the owner of the box. An ordinary test in the isolation file: `tenantId` changed only in the database,
  through `callConnector` and through `refreshConnection`.
- `updateConnection`: when `clientId` or `clientSecret` of such a connector is given or cleared (the same value given again counts), access token, refresh token and the
  `integration_oauth` row go in the same transaction. That ends a running lease and the 15 minutes after a refusal. The audit says `oauthCleared`, never a value. A connector
  with the platform's client and a secret of that name is untouched.
- One function splits opened values into what the connector's code may see and what is kept back (`OAUTH_KEPT_NAMES` of call.ts:
  `OAUTH_SECRET_NAMES` **without `oauthAccessToken`**, which stays a gate value and stays visible to `deriveSecrets` and `cleanSecrets` as today; and for a client of the connection the two values). It
  stands beside `OAUTH_SECRET_NAMES` in registry.ts, since call.ts already imports store.ts. `secretsOf` and
  `derivedIssues` both use it: **`derivedIssues` hands every value to `deriveSecrets` today**, at create and update. Kept values are cleaned from answers and are no names for
  `{{secret:...}}`.
- **A token answer that repeats a secret** (K13). `readTokenAnswer` stays as it is. One function **in `oauth/flow.ts`**, which gets `def`, goes over its result at the finish and at the refresh, for every
  connector, before anything is stored, marked or answered. Its values: the client secret, the value of a `Basic` header, both tokens of the answer and the refresh token the request sent. It looks for them
  in each scope and in all scopes joined by one space (a run of spaces in a value counts as one), as they are, percent-encoded and form-encoded, hex digits in either case. A scope that contains a value, or equals
  one shorter than 8 characters, is dropped; a value with a space found in the joined text drops every scope (the split at spaces would leave its parts). An `error` that holds a value by the same rule, or equals the
  client id, becomes `oauth_vendor_error`. Else they land in the OAuth row, the audit row, the administrators' notice and `connections.oauth.status`. A client id in a scope stays: some vendors name scopes by it.
- **A client changed between a refresh and the second read of the row** in `callConnector`: that row holds no `oauthAccessToken`, and the gate would answer `secret_unknown`, which ends an import. After a refresh that
  answered `refreshed`, a connector with account hosts or a client of the connection whose opened row has no `oauthAccessToken` answers `oauth_refresh_busy`, transient, before `build`, without a call record. Others keep today's answer.

**Fixtures** (`account-support.ts`, as built): `vendor.addClient(id, secret?)` makes a customer's client, `vendor.clientOf(token)` says whose a stored token is, `seen[].client` whose secret or
token a request carried. `vendor.hold()` and `stopBeforeClaim(connectionId)` (S03's brief: release within 10 s, in a `finally`; an update may run while it waits). `changeRow` with the whole
`settings` changes `tenantId` in the database only. `mode.scope` repeats a value known before; for K13's answers that repeat their own new token, or name no new refresh token, give the
connector a token address of its own, answered by `other`. A host of `api` serves the token address too (Salesforce's shape), so look at `seen` or `asked`, never at the outcome alone.

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. K12 goes into the isolation file. K07 is tried with `vendor.hold()` (`oauth_refresh_busy`), with `stopBeforeClaim` (the refresh goes on with the new client), and between the refresh and the second
read (`vi.spyOn(db, 'read')`, as `afterClaim` in `oauth-refresh.test.ts` does): `oauth_refresh_busy`, transient, no request to the API. K08, K10 and K13 search answers, call records,
audit rows, outbox and captured output for every form of the values. All values are made up. K13 has a refresh whose answer names no new refresh token and repeats the old one in
`scope`; a client secret with a space (`my secret1`) and one with `/` and `+`, each plain and encoded in `scope`; and a client secret and a client id of `[a-z_]` that come back as `error`. K10 also shows that `deriveSecrets` still gets `oauthAccessToken`, as today.

**This brief wins over the case list of S01**: the meaning of K07 and K13 is the one written here. `account-cases.ts` is protected in this step; name the difference in
the report and leave the file (S07 corrects the descriptions).

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It took 47 minutes in S02 and S03: set the command's own time limit well above that, and wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS04a.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS04a.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the new tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/account-oauth.test.ts","../packages/server/test/isolation/account-hosts.test.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
  A new test never imports `procedures/support.ts`, `inbox/support.ts`, `isolation/world.ts` or a `tools/*.mjs`: they fail this check. Use
  `account-support.ts` and `src/testing.ts`. A helper that is missing there goes into your own test file.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- K01 to K13 have passing tests; the H and O cases still pass
- every existing connector, isolation, procedure, advertising and runner test passes unchanged
- the type check above exits 0
- no migration, no contract, no screen, no line in `.env.example`
- `- TIMPVHS04a:` lines: the drop also for the same value, the client read twice, the dropped scopes and the hidden `error`, the busy answer after a refresh
- the three phases and one full verify

## Review

By an agent that did not see the work (isolation and sign-in). It follows client id, client secret and refresh token from the box to every place they end, and
interleaves an update with a refresh by hand.

## Out of scope

Platform values (S04b), the code flow with a client per customer, JSON bodies and lifetimes (S05), a limit on failed sign-ins (known limit, S09).
