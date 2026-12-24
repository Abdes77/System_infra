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
  `TypeError`. **The policy names `accountHosts(def, settings).oauth`, never the host read back from the filled URL**; a filled URL on another host is refused before the
  gate. Fixed connectors keep today's path.
- **The state box already has a member `host`: the workspace's own host.** It stays. New members: `connector` (every connector), and for account hosts `apiHost` and
  `oauthHost`. The finish compares them with the row as it is now, after the take and before any token call; a difference is `oauth_state_invalid`. A state without `connector` was
  opened before the deploy and stays valid for fixed connectors; an account connector needs all three.
- `storeTokens` gets an optional `apiHost`: **the `api` host (`hostOf`) of the row the request was built from, not the host the token came from** (the sign-in host is often
  another one). For account hosts it is required (`TypeError`). Under the row lock it must equal `row.host` and `hostOf` of the row's settings, else nothing is written.
  Do not compare `connectionPin` there: a rename during a refresh would then lose a refresh token the vendor already rotated.
- A refresh builds its request from the row read **under the lease**.
- **The answer for a row whose host no longer fits**, tested with the code, also with a name that is none:

  | Caller | Answer |
  | --- | --- |
  | call, test, refresh, `openTokens` | `secrets_unavailable`, a lease given back, no failure marked |
  | start | `ConnectionInputError` at `connectionId`, `secrets_unavailable` |
  | finish, also when `storeTokens` refuses | `oauth_state_invalid` |
  | revoke | `secrets_unavailable`; the removal goes on |
  | job `connections.oauth.refresh` | the other connections of the run go on, and the run does not throw |

- `updateConnection` makes no vendor call when the host moves, as today: a decision line; the old grant ends at the vendor (known limit, S09).

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. O07 and O08 go into the isolation file. O02, O05 and O06 use a connector whose `oauth` host differs from its `api` host; O03 also one whose accounts host
serves token, refresh and revoke for several choices (Zoho's shape). O04 to O06 are tried twice: changed through `updateConnection`, and only in the database. Hold the token
answer, no sleeps. All use the code flow.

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
- `- TIMPVHS03:` lines: the members of the state box, `{oauth}`, the two refused mixes, no revoke at a move
- the three phases and one full verify

## Review

By an agent that did not see the work (sign-in). For start, finish, refresh, revoke and update it writes down each moment the host can change and the line that
refuses it; a moment without a line is a must.

## Out of scope

A client per connection (S04a), JSON bodies and lifetimes (S05), a host or account read from the token answer, any vendor.
