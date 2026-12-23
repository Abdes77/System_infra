# Spec of track TOAU: OAuth 2 connections for connectors

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M2, 3, 4, 5); port list and overlaps: `autobuild/designs/modules-cs.md`.
Step ids `TOAUS01` to `TOAUS12`. Migrations: tenant `3740`, platform `3741` (block `3740`–`3749`).
Branch `claude/final-build-toau`. Suggested priority 4.

Needs, all merged: T00, T02A, T08A (connector registry, `callConnector`, the secret box,
`connections.*` procedures). Port source (rule 15): `packages/integrations/src/oauth.ts`,
`packages/scheduling/src/oauth.ts`, `packages/channels/email/src/providers/oauth.ts`,
`packages/channels/email/src/server/oauth-state.ts`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1` (the three are merged into one).

Words: the *authorization code flow* sends the administrator to the vendor, who sends them back
to our *callback* with a code; *PKCE* binds the code to this flow; the *state* is a one-time value
that names the flow; *client credentials* is the flow without a person (server to server).

## Where the track starts

- `ConnectorDef` has `hosts`, `settings`, `secrets`, `operations`, `test`, `deriveSecrets`;
  `docs/HOWTO.md` "Add a connector" says OAuth is not supported. Secrets are sealed per connection
  and opened only by `callConnector`.

## Requirements

- **Q37.60 Registry member.** `ConnectorDef.oauth?: { flow: 'code' | 'client_credentials',
  authorizeUrl?, tokenUrl, scopes, clientIdEnv, clientSecretEnv, extraParams?, revokeUrl? }`;
  `defineConnector` checks that the token and authorize hosts are among the connector's hosts;
  `docs/HOWTO.md` "Add a connector" is changed to say how.
- **Q37.61 Tables.** Tenant `3740_integration_oauth.sql` (token metadata; the tokens themselves in
  the connection's secret box under the names `oauthAccessToken`, `oauthRefreshToken`); platform
  `3741_oauth_states.sql` with `platform_api.oauth_state_put(p_state_hash, p_tenant_id,
  p_connection_id, p_verifier_box)`, `oauth_state_peek(p_state_hash)` (returns the row, consuming
  nothing) and `oauth_state_take(p_state_hash)` (deletes and returns the row); both answer only a
  row less than 10 minutes old whose tenant is active. Only a SHA-256 of the state is stored.
- **Q37.62 Start.** `connections.oauth.start({ connectionId })` (grant `config.edit.workflows`, as
  `connections.*`): makes a 32-byte state and a PKCE verifier, stores them, returns the vendor's
  URL with `redirect_uri` = the platform's one callback (`https://<app host>/api/connections/oauth/
  callback`, from the environment).
- **Q37.63 Callback.** (Done in two hops, callback then finish: see "Decisions taken by default".) `GET /api/connections/oauth/callback`: takes the state (one use), opens the
  tenant named by the state row only, exchanges the code through the gate (`egress()` with the
  connector's policy), seals the tokens into that connection, records the expiry and scopes, then
  redirects the browser to the tenant's own host (`/settings/connections?oauth=ok|failed`); an
  unknown, used or expired state answers `400` and changes nothing; the vendor's `error` is shown as
  a code only.
- **Q37.64 Refresh and client credentials.** `callConnector` refreshes a token that expires within
  60 seconds before the call (one refresh at a time per connection, through a row lock); job
  `connections.oauth.refresh` (every 30 minutes) refreshes tokens expiring within the hour; a
  refused refresh marks the connection `refresh_failed_at` and notifies the administrators (a
  notification kind `connections.oauth.failed`). Client-credentials connectors get their token the
  same way without a person.
- **Q37.65 Status and revoke.** `connections.oauth.status` (connected, expires, scopes, failure);
  removing a connection calls the vendor's revoke URL when it has one.
- **Q37.66 Isolation.** Attack cases: a state started by tenant A completes only in A whatever
  host the callback is called on; a state is used once; a state older than 10 minutes fails; the
  code verifier never leaves the server; tokens appear in no answer, log, audit row or error; a
  member without the grant cannot start; `connections.oauth.refresh` of A touches nothing of B.
- **Q37.67 No screen, no browser test; ported, recorded.** Feature key `connectors.oauth` (off).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; `k1.mjs` counts the tenant table `integration_oauth`, the procedures `connections.oauth.start`, `.status` and the job `connections.oauth.refresh` (n of n); the routes are proven by the named `TOAU attack` cases of `packages/server/test/isolation/oauth.test.ts`, the platform table by the `oauth_state_*` entries of `packages/server/test/isolation-inputs/platform-api.ts` | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3740`, `3741` | `pnpm kpi:k4 --gate` |
| KO1 flow | fake vendor: code flow with PKCE, refresh, revoke, client credentials all pass; every forged, reused and expired state refused | `pnpm test packages/server/test/connectors/oauth.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

## What changes for people using the app

Administrators can connect services that require "Sign in with…" (calendars, some CRMs) through
the API; tokens refresh by themselves. No new screen.

## Frozen clauses changed

None (`docs/HOWTO.md` is not a contract). The independent review is required all the same: the
callback is an open route that writes credentials (`docs/REQUIREMENTS.md` section 12 treats
sign-in-like flows as sign-in).

## Out of scope

Signing people in with these vendors (part 5), dynamic client registration, a tenant's own OAuth
app (the platform's apps only), every screen.

## Decisions taken by default

- One OAuth app per vendor for the platform; ids and secrets from the environment.
- The callback is on the app host, never on a tenant host, so the vendor needs one redirect URL.
- (Plan review, 17 December 2026; RFC 6749 §10.12.) The flow is bound to the starter's signed-in
  session in two hops: the app-host callback only looks the state up (`oauth_state_peek`, nothing
  consumed) and sends the browser to `https://<tenant host>/api/connections/oauth/finish`, which
  needs a session of the user who started, still holding `config.edit.workflows`, on an active
  workspace, before it takes the state, exchanges the code and seals the tokens.
- Client-credentials connectors use the platform's app; a connector that picks the vendor account
  by a tenant-typed setting must not be built on platform client credentials without its own
  review (per-connection client credentials are TINT2's to add).

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TOAU | TOAUS04 | On a connection: "Connect with <vendor>", status, expiry, reconnect after a failure | `connections.oauth.start`, `.status` |

## Step outline

Rewritten to the plan's ids by the plan review of 17 December 2026 (`autobuild/plan.json` is the
authority; every review on Opus at high, an agent that did not see the work, Fable owed).

| Step | Title | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- |
| TOAUS01 | Tables: tenant 3740 `integration_oauth`, platform 3741 `oauth_states` with `oauth_state_put`, `oauth_state_peek`, `oauth_state_take` | build | opus, high | opus, high, independent | Q37.61 |
| TOAUS02 | `ConnectorDef.oauth`, feature key `connectors.oauth`, the pure flow code, a fake vendor | build | opus, high | opus, high, independent | Q37.60, Q37.67 |
| TOAUS03 | Token store: tokens in the connection's box, the `integration_oauth` row, the refresh lease | build | opus, high | opus, high, independent | Q37.61, Q37.64 |
| TOAUS04 | Procedures `connections.oauth.start` and `connections.oauth.status` | build | opus, high | opus, high, independent | Q37.62, Q37.65 |
| TOAUS05 | Callback (app host) and finish (tenant host, the starter's session); KO1 code flow | build | opus, high | opus, high, independent | Q37.63, Q37.66 |
| TOAUS06 | Refresh before a call, client credentials, one refresh at a time, the feature rule | build | opus, high | opus, high, independent | Q37.64 |
| TOAUS07 | Schedule `connections.oauth.refresh`, notification kind `connections.oauth.failed` | build | sonnet, high | opus, high, independent | Q37.64 |
| TOAUS08 | Revoke at the vendor when a connection is removed | build | sonnet, high | opus, high, independent | Q37.65 |
| TOAUS09 | Hardening: the attack cases, threat-model rows, K1 | harden | opus, high | (TOAUS10) | Q37.66 |
| TOAUS10 | Independent review of the whole track | harden | opus, high | opus, high (its own repairs) | Q37.66 |
| TOAUS11 | Acceptance: `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,connectors:leak,findings:schema,kpi:k1,kpi:k2,kpi:k4 --strict`; K3, K5–K7 not worse; KO1; `e2e` untouched | accept | sonnet, high | — | all |
| TOAUS12 | Documents: HOWTO "Add a connector with OAuth", architecture, runbook, build report, `.env.example`, UI_DEFERRED row, THIRD_PARTY | accept | sonnet, medium | opus, high | Q37.60, Q37.67 |

Order: in the order listed.
