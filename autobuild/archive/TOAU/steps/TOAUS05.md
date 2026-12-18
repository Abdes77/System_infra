# TOAUS05 · Callback on the app host, finish on the tenant host, and the KO1 code-flow test

## Outcome

The vendor sends the administrator's browser back to one platform callback; the flow then
finishes in the tenant the state names, only there, and only in the signed-in session of the
person who started it (`autobuild/SPEC.md` Q37.63, Q37.66 and its "Decisions taken by default";
`docs/design/part-37.md` section 5: sign-in-like, `docs/REQUIREMENTS.md` section 12). Binding the
flow to the starter's session closes the consent/CSRF hole of RFC 6749 §10.12 (an authorize URL
sent to someone else's browser): the plan review decided it, this step builds it. Two routes in a
new `packages/server/src/routes/oauth-callback.ts` (one `RouteModule`, stage `host`, listed in
`packages/server/src/routes/index.ts`); the flow logic in a new
`packages/server/src/connectors/oauth/callback.ts`. Every answer of both carries `cache-control:
no-store` and `referrer-policy: no-referrer` (as `packages/server/src/routes/handoff.ts`) and
echoes nothing of the request.

**Hop 1 — `GET /api/connections/oauth/callback`** (`OAUTH_CALLBACK_PATH` of TOAUS04; the vendor's
one redirect URL, on `platformAppHost()`; it answers on any host and the host never chooses the
tenant). It consumes nothing:

1. Exactly one `state` that passes `isStateShape`, at most one `code` and one `error`; else `400`
   `{"code":"oauth_state_invalid"}`.
2. `platformApi().oauth_state_peek(stateHash(state))` (TOAUS01): the row (tenant, connection,
   box) without consuming it; nothing (unknown, used, expired, or a tenant that is not active) →
   the same `400`. Nothing of a tenant is read before this.
3. The workspace host: open the peeked box (tenant, owner `'oauth_state:' + hash`) for its
   `host` (the verifier stays in this process, never in an answer); use it
   only when `resolveWorkspace(host)` (`packages/server/src/domain.ts`) names the state's tenant,
   else `<subdomain>.<tenantDomain()>` from `platformApi().email_tenant_info(tenantId)` (the
   pattern of `hooksBase` in `packages/server/src/procedures/workflow-hooks.ts`). A box that does
   not open: the subdomain host.
4. `302` to `https://<that host>/api/connections/oauth/finish?state=…` plus `code=…` or, when the
   vendor sent `error`, `error=<vendorErrorCode(error)>` (TOAUS02) — never the vendor's own text.

**Hop 2 — `GET /api/connections/oauth/finish`** (`OAUTH_FINISH_PATH`, exported beside the other),
only on a workspace host (`host.tenant`; else `404`):

1. The same shape rules; the row of `oauth_state_peek` must belong to the host's tenant, else the
   same `400` and nothing consumed. Its box (opened here, before any take) gives the starter's
   `userId` for step 2 and, later, the verifier.
2. Before the state is consumed, each refusal is a `302` to
   `/settings/connections?oauth=failed&code=<code>` on this host and leaves the state alone (it
   runs out in 10 minutes): no signed-in session of this tenant (`authenticate` of
   `packages/server/src/middleware/session.ts`) → `oauth_not_signed_in`; the box does not open →
   `secrets_unavailable`; the session's user is not the `userId` in the box → `oauth_wrong_user`;
   workspace not `active` or its billing stage refuses a change → `tenant_locked`: read the state
   freshly in the handler on each request (`runtimeReader().get(tenantId)` of
   `packages/server/src/middleware/tenant-state.ts`, a reader made per request, never one cached
   from mount for 30 s) and call `stageRefusal({ effect: 'change' }, runtime.billing.stage)` of
   `packages/server/src/middleware/rpc.ts`; `connectors.core` off, or
   `oauthUsable` (TOAUS02) false → `connector_off`; the user no longer holds
   `config.edit.workflows` in the published configuration (the grants of `accessFor` of
   `packages/server/src/context.ts`, read as `holdsGrant` reads them, never a preview) →
   `oauth_no_grant`.
3. `platformApi().oauth_state_take(stateHash(state))`: null (taken meanwhile) →
   `failed`/`oauth_state_invalid`. From here the state is spent; every outcome is a `302` to
   `/settings/connections?oauth=ok` or `…?oauth=failed&code=<code>` (`^[a-z0-9_]{1,60}$`).
4. `error` → that code, no exchange; no `code`, or one over 2048 characters or with a control
   character → `oauth_bad_code`; the connection gone, disabled or of a connector without a `code`
   flow → `connection_missing`, `connection_disabled`, `oauth_off`; client or redirect URI
   missing → `oauth_not_configured`.
5. Exchange: `tokenRequest(def, client, { kind: 'authorization_code', code, verifier,
   redirectUri })` with `egress().request({ ...request, secrets }, policy)` and no transaction
   open; an `EgressError` → its code; a `readTokenAnswer` refusal → its code.
6. `storeTokens(db, actor, { connectionId, flow: 'code', tokens, kind: 'connect' })` (TOAUS03),
   the actor being the session's; then `oauth=ok`.

No log line, error or audit row holds the state, the code, the verifier, a token or the vendor's
text, and neither route logs its query string (state, code); a thrown error leaves through
`scrubError` of `packages/server/src/adapters/scrub.ts`.

**KO1, code flow** — new `packages/server/test/connectors/oauth.test.ts` (later steps add their
`describe` blocks), with the fake vendor of TOAUS02 through `setEgressForTests` and `testApp()`:
start as the owner on the tenant's host; play the browser with `fake.issueCode(challenge)`; call
the callback on `https://<platformAppHost()>` and follow its `302` to the tenant host's finish
with the owner's cookie; then the `302` to `/settings/connections?oauth=ok`, status connected with
expiry and scopes, and `connections.test` of the fake connector reaches `/api/me` with the right
token. Refusals: the callback leaves the state usable (peek consumes nothing); finish without a
cookie, with another member's cookie (state left, then the owner can still finish), after the
owner lost the grant, on a locked workspace; the same state finished twice (second:
`oauth_state_invalid`, nothing changed); a forged state; a row made 11 minutes ago (`created_at`
set back as the migrator, no sleep): `400`; vendor `error=access_denied` and an `error` with
other text; `invalid_grant` from the token endpoint; a verifier that does not match; a `host` in
the box that names another tenant is never used. No token, code or verifier in any answer,
`location` header, audit row, outbox row or captured log output (the forms of
`packages/server/test/connectors/needles.ts`). Every answer of both hops (each `400`, each `302`)
carries `referrer-policy: no-referrer` and `cache-control: no-store` (asserted). The locked
workspace is made by changing the billing stage as the migrator. An `afterEach` deletes the
tenant's `platform.oauth_states` rows as the migrator, so `OAUTH_STATE_LIMIT` is never reached.
No test waits for a real timeout.

Add at the end of `docs/DECISIONS.md`:
`TOAUS05: the OAuth flow is bound to the starter's signed-in session in two hops (RFC 6749 §10.12): the app-host callback only peeks the state and forwards to /api/connections/oauth/finish on the tenant's host, which needs the starter's session, the grant config.edit.workflows and an active workspace before it takes the state (decision of the TOAU plan review)`,
`TOAUS05: reuse existing tenant host building (resolveWorkspace; email_tenant_info subdomain with tenantDomain(), hooksBase of packages/server/src/procedures/workflow-hooks.ts) for the forward instead of port of the source's redirect code`,
`TOAUS05: reuse existing authenticate, runtimeReader, stageRefusal and accessFor grants (packages/server/src/middleware/session.ts, tenant-state.ts, rpc.ts, packages/server/src/context.ts) at the finish instead of new checks`.

## Read

- `autobuild/SPEC.md` Q37.63, Q37.66, "Decisions taken by default"; `docs/design/part-37.md` section 5
- `packages/server/src/routes/handoff.ts`, `packages/server/src/routes/types.ts`, `packages/server/src/routes/index.ts`
- `packages/server/src/middleware/rpc.ts` lines 55–80 and 155–190 (session, runtime, stage, grants as a procedure gets them); `packages/server/src/context.ts` lines 185–280
- `packages/server/src/procedures/workflow-hooks.ts` lines 20–30; `packages/server/src/domain.ts` lines 195–260
- `packages/server/src/connectors/oauth/*.ts` (TOAUS02–TOAUS04); `packages/server/test/connectors/oauth-fake.ts`; `packages/server/test/procedures/connections-oauth.test.ts`

## Owns

- `packages/server/src/routes/oauth-callback.ts`, `packages/server/src/connectors/oauth/callback.ts` (new); `packages/server/src/connectors/oauth/redirect.ts` (`OAUTH_FINISH_PATH`); one line in `packages/server/src/routes/index.ts`
- `packages/server/test/connectors/oauth.test.ts` (new)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- The paths under `protect`, among them `packages/server/src/connectors/call.ts` (TOAUS06).

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/connectors/oauth.test.ts packages/server/test/procedures/connections-oauth.test.ts` passes with every case above
- the header assertions pass for every answer of both hops, and no captured log line holds a state or a code
- `node tools/checks/egress-only.mjs` exits 0
- the three DECISIONS lines exist (the gate also runs `pnpm kpi:k1 --gate`; you need not)

## Out of scope

- Refresh and client credentials (TOAUS06); the cross-tenant attack cases (TOAUS09); any screen.

## For the reviewer (independent: you did not see the work)

These are sign-in-like routes that write credentials. Check: the tenant comes only from the state
row, never from the host or the query; the callback consumes and reads nothing of a tenant but
the peeked row and the sealed host, and forwards only to a host of that tenant; peek consumes
nothing and answers nothing for a closed tenant; the verifier never leaves the server; the finish needs
the starter's own session, the grant and an active workspace before it takes the state; a state
works once and only for 10 minutes, and two finishes cannot both store tokens; no open redirect
through any parameter or header; the verifier box opens only for its own hash and tenant; no
secret leaves in an answer, header, log or audit row; a vendor's text is never reflected. Flag as
MUST any duplicate of code main already has (builder rule 15). Do not read
`autobuild/reports/TOAUS05.md` before you have formed your own findings. Then append one row to
`autobuild/FABLE_OWED.md`: `| TOAU | TOAUS05 | independent review of the OAuth callback and finish (sign-in-like routes) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
