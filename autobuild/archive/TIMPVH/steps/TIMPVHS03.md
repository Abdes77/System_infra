# TIMPVHS03 · OAuth on account hosts: the addresses filled in, the hosts sealed in the state and checked under the row lock

## Outcome

An OAuth connector may have account hosts. Its URLs carry the sign-in host as `{oauth}`. A code or a token never belongs to a host other than the one the
person signed in at, whenever the host changes. The platform's client secret goes only to hosts written in the connector's constants.

## Read

- autobuild/SPEC.md, "Changes to the design"; docs/design/part-40-sources.md 6.1; autobuild/reports/TIMPVHS02.md
- autobuild/reviews/TIMPVH-security-reading.md, items 2, 3, 4, 6, 11
- packages/server/test/connectors/account-cases.ts (O01 to O12), account-support.ts
- packages/server/src/connectors/oauth/flow.ts, start.ts, callback.ts, refresh.ts, revoke.ts, store.ts; registry.ts (`checkOAuth`, `oauthUrlIssue`)
- packages/server/src/jobs/connections-oauth-refresh.ts; advertising/transport/managers.ts lines 485 to 525 (calls `tokenRequest` without a connection)

## Owns

- packages/server/src/connectors/oauth/flow.ts, start.ts, callback.ts, refresh.ts, revoke.ts, store.ts; registry.ts (OAuth checks), account.ts, index.ts
- packages/server/test/connectors/account-oauth.test.ts (new); cases added to packages/server/test/isolation/account-hosts.test.ts
- docs/DECISIONS.md: `- TIMPVHS03: ...`

## Do not change

Every existing test, `account.test.ts`, `oauth/dialects.ts`, advertising, `packages/db`.

## Interfaces

- `defineConnector`: a connector with account hosts writes each OAuth URL as `https://{oauth}/path`. `https://{api}/path` is accepted only when the form names no
  `oauth` host of its own (the two are then one). A literal host, a placeholder elsewhere, a port, user info: refused; a placeholder with fixed hosts too.
  `fromSetting` stays refused ("needs fixed hosts").
- **The platform's client secret never goes to a host whose name the tenant typed:** with the platform's client, the `label` form must name a fixed `oauth` host. And
  account hosts with `client_credentials` are refused with the platform's client (TOAUS09's danger: a typed setting would choose another customer's account);
  S04a opens them for a client of the connection. Case O11.
- One pure function fills a URL. `authorizeUrl`, `tokenRequest` and `revokeRequest` take the settings as one added optional argument; for account hosts a missing one is a
  `TypeError`. **`oauthClient(def)` and `tokenRequest(def, client, grant)` keep working with just these arguments:** `src/advertising/transport` (`secrets.ts`, `connected.ts`, `managers.ts`), which you
  may not change, calls them so, as do existing tests. **The policy names `accountHosts(def, settings).oauth`, never the host read back from the filled URL**; a filled URL on another host is refused before the
  gate. Fixed connectors keep today's path.
- **The state box already has a member `host`: the workspace's own host.** It stays. New members: `connector` (every connector), and for account hosts `apiHost` and
  `oauthHost`. **They do not go into that sealed map:** `test/procedures/connections-oauth.test.ts:296` pins its names for a fixed connector (`host`, `userId`, `verifier`). They are sealed in a
  second box with an owner of its own (`<oauthStateOwner(hash)>:connection`), stored as one more member of the same JSON (`openSecrets` ignores members it does not know; the column takes 2,048 bytes). A second box
  that is there and does not open is `oauth_state_invalid`. The finish compares them with the row as it is now, after the take and before any token call; a difference is `oauth_state_invalid`. A state without `connector` was
  opened before the deploy and stays valid for fixed connectors; an account connector needs all three.
- `storeTokens` gets an optional `apiHost` (optional in its type: S01's test and many older ones call without it): **the `api` host (`hostOf`) of the row the request was built from, not the host the token came from** (the sign-in host is often
  another one). For account hosts it is required (`TypeError`). Under the row lock it must equal `row.host` and `hostOf` of the row's settings (S02's `storedHostFits` in store.ts compares these two), else nothing is written.
  It throws a new class **`OAuthHostChangedError`** (also when `hostOf` throws), never `SecretsUnavailableError` or `ConnectionInputError`: the finish would answer the first with the wrong code, and
  the refresh rethrows the second, which fails the job's run.
- `storeTokens` also gets an optional **`connector`**; finish and refresh always pass the key the request was built with, for **every** connector. Under the lock it must equal `row.connector`, else the
  same refusal: a connection removed and made again under its id during the exchange must not get the other vendor's token.
- **Order under the lock:** the connector (before today's check of the flow, which throws errors of its own), the flow as today, the lease, the host, then the box.
- The finish answers `OAuthHostChangedError` with `oauth_state_invalid`. The refresh catches it beside its other classes, answers `secrets_unavailable` and gives the lease back. A refresh whose connection
  was moved through `updateConnection` has lost its lease and answers `oauth_refresh_busy`, as today.
- Do not compare `connectionPin` in `storeTokens`: a rename during a refresh would then lose a refresh token the vendor already rotated.
- A refresh builds its request from the row read **under the lease**. One test with `stopBeforeClaim`: `changeRow` moves the host there, and no host is asked for a token.
- **The answer for a row whose host no longer fits**, tested with the code, also with a name that is none:

  | Caller | Answer |
  | --- | --- |
  | call, test (built in S02: `prepare` refuses before the refresh, so no lease is claimed), `openTokens` (built in S02) | `secrets_unavailable` |
  | refresh | `secrets_unavailable`, a lease given back, no failure marked |
  | refresh, the connection moved through `updateConnection` meanwhile | `oauth_refresh_busy` (the lease is gone, nothing to give back) |
  | start | `ConnectionInputError` at `connectionId`, `secrets_unavailable` |
  | finish, also when `storeTokens` refuses | `oauth_state_invalid` |
  | revoke | `secrets_unavailable`; the removal goes on |
  | job `connections.oauth.refresh` | the other connections of the run go on, and the run does not throw |

- `updateConnection` makes no vendor call when the host moves, as today: a decision line; the old grant ends at the vendor (known limit, S09).

**Fixtures** (`account-support.ts`, as built): `startAccountVendor`, whose hosts all serve `/token` and `/revoke`: a connector whose sign-in host is its API host works too, but
`oauth` must name at least one host that is no API host. `vendor.hold()` holds the next token answer: `await hold.reached`, change, `hold.release()`. `stopBeforeClaim(connectionId)` has the
same two members; the claim's transaction is open while it waits, so release it within 10 s, in a `finally`. `vendor.stubClient(idEnv, secretEnv)`, `vendor.codeFor(url)` (throws for a host that
is not the vendor's), `vendor.seen`, `vendor.asked`. `accountWorkspace()`, two at once for O08: `startSignIn`, `finishSignIn`, `update`, `changeRow`, `oauthRow`, and `create` with an `id` to make
a removed connection again (O12). O10: `settingsFrom(seed, 5_000)`.
The vendor answers token and revoke on **every** one of its hosts, so a test of a wrong host looks at `seen` or `asked`, never at the outcome alone; for thousands of settings `asked`, since `seen` is slow.

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. O07 and O08 go into the isolation file. O02, O05 and O06 use a connector whose `oauth` host differs from its `api` host; O03 also one whose accounts host
serves token, refresh and revoke for several choices (Zoho's shape). O04 to O06 are tried twice: changed through `updateConnection`, and only in the database (`changeRow`). Hold the token
answer, no sleeps. All use the code flow.

**O06** expects `oauth_refresh_busy` in its first variant and `secrets_unavailable` in the database-only one; nothing is stored in either. **O12** makes the swap twice: between start and finish (no token
call), and while the token answer is held (nothing stored, `oauth_state_invalid`), the second time also with a connector of another flow. All its connectors have fixed hosts. **O10** runs its 5,000 settings
through the request builders with an unregistered definition whose pattern is `.*`; `defineConnector` is not loosened for it.

**This brief wins over the case list of S01**: the meaning of O06 and O12 is the one written here. `account-cases.ts` is protected in this step; name the difference in
the report and leave the file (S07 corrects the descriptions).

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It takes up to 32 minutes; wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS03.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS03.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the new tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/account.test.ts","../packages/server/test/connectors/account-oauth.test.ts","../packages/server/test/isolation/account-hosts.test.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
  A new test never imports `procedures/support.ts`, `inbox/support.ts`, `isolation/world.ts` or a `tools/*.mjs`: they fail this check. Use
  `account-support.ts` and `src/testing.ts`. A helper that is missing there goes into your own test file.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- O01 to O12 have passing tests, H01 to H21 still pass
- `oauth-golden.test.ts` and every other existing test pass unchanged, with the suites of isolation, procedures, calendars and advertising
- the type check above exits 0
- no migration, no contract, no screen changed
- `- TIMPVHS03:` lines: the members of the state box, `OAuthHostChangedError` and the connector under the lock, `{oauth}`, the two refused mixes, no revoke at a move
- the three phases and one full verify

## Review

By an agent that did not see the work (sign-in). For start, finish, refresh, revoke and update it writes down each moment the host can change and the line that
refuses it; a moment without a line is a must.

## Out of scope

A client per connection (S04a), JSON bodies and lifetimes (S05), a host or account read from the token answer, any vendor.
