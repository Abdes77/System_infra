# TOAUS01 · Tables: tenant 3740 `integration_oauth`, platform 3741 `oauth_states` and its three functions

## Outcome

OAuth connections have their machinery tables, so every later step writes against a fixed schema
(`autobuild/SPEC.md` Q37.61, `docs/design/part-37.md` section 3, row TOAU). Two additive
migrations that apply on an empty and on a filled database:

- tenant `packages/db/migrations/tenant/3740_integration_oauth.sql`: `tenant.integration_oauth`
  — the metadata of one connection's OAuth tokens; the tokens themselves are never here (they go
  into the connection's own secret box as `oauthAccessToken`, `oauthRefreshToken`, TOAUS03).
  Columns: `tenant_id uuid not null`, `connection_id uuid not null`, `flow text not null`
  (check `in ('code', 'client_credentials')`), `expires_at timestamptz` (null: the vendor gave no
  expiry), `scopes text[] not null default '{}'` (check `cardinality(scopes) <= 100`),
  `connected_at timestamptz` (nullable, no default: only `storeTokens` of TOAUS03 sets it, so a
  row that holds only a refresh lease never reads as connected), `connected_by uuid`, `refreshed_at
  timestamptz`, `refresh_failed_at timestamptz`, `refresh_failed_code text` (check
  `refresh_failed_code ~ '^[a-z0-9_]{1,60}$'` when not null), `refresh_lease_id uuid`,
  `refresh_lease_until timestamptz`, `version int not null default 1` (check `>= 1`),
  `updated_at timestamptz not null default now()`; `primary key (tenant_id, connection_id)`; no
  foreign key; index `(tenant_id, expires_at)` for the refresh schedule;
  `select tenant_fn.protect('tenant.integration_oauth');`.
- platform `packages/db/migrations/platform/3741_oauth_states.sql`: `platform.oauth_states
  (state_hash text primary key, tenant_id uuid not null references platform.tenants (id),
  connection_id uuid not null, code_verifier_box jsonb not null, created_at timestamptz not null
  default now())`, check `state_hash ~ '^[0-9a-f]{64}$'` (written `[0-9a-f]`, no backslash),
  check `jsonb_typeof(code_verifier_box) = 'object' and octet_length(code_verifier_box::text) <=
  2048`, index `(tenant_id, created_at)`. Only the SHA-256 (hex) of a state is ever stored; the
  verifier only sealed. Three definer functions, granted by name to `erp_client, erp_admin`:
  - `platform_api.oauth_state_put(p_state_hash pg_catalog.text, p_tenant_id pg_catalog.uuid,
    p_connection_id pg_catalog.uuid, p_verifier_box pg_catalog.jsonb) returns pg_catalog.void`:
    the tenant must exist and be `active` (`for no key update`, else `TENANT_NOT_FOUND`), as
    `inbox_route_claim` does; deletes the given tenant's rows older than 10 minutes; refuses with
    `OAUTH_STATE_LIMIT` when the tenant already holds 20 live rows; inserts (a repeated hash
    raises the unique violation, never overwrites).
  - `platform_api.oauth_state_take(p_state_hash pg_catalog.text) returns table (tenant_id
    pg_catalog.uuid, connection_id pg_catalog.uuid, code_verifier_box pg_catalog.jsonb)`: deletes
    the row of that hash in one statement (`delete ... returning`) and returns it only when its
    tenant is `active` in `platform.tenants` (a join, as `put` checks) and it was
    created less than 10 minutes ago (`'10 minutes'::pg_catalog.interval`); an expired row is
    deleted all the same and nothing is returned; an unknown hash returns nothing. Two takes of one
    hash at once: exactly one gets the row.
  - `platform_api.oauth_state_peek(p_state_hash pg_catalog.text) returns table (tenant_id
    pg_catalog.uuid, connection_id pg_catalog.uuid, code_verifier_box pg_catalog.jsonb)`: the row
    of that hash when it was created less than 10 minutes ago and its tenant is `active` (join),
    else nothing; it consumes nothing (no delete, no update). The callback and the finish
    (TOAUS05) open the box with it (sealed host, starter) before `take`; the state is consumed
    only by `take`, on the tenant's host under the starter's session (the session binding decided
    by the plan review, RFC 6749 §10.12). The verifier never leaves the server: it stays sealed.

Wire them in, as TINB did for `platform.inbox_routes` (`autobuild/archive/TINB/steps/TINBS01.md`
is the model):

- Drizzle: `packages/db/src/schema/tenant.ts` and `packages/db/src/schema/platform.ts`.
- `packages/db/src/platform-api.ts`, beside `inbox_route_*`, typed in `PlatformApi`: `oauth_state_put(stateHash,
  tenantId, connectionId, box)`; `oauth_state_peek` and `oauth_state_take(stateHash) → { tenantId, connectionId, codeVerifierBox } | null`.
- Row factory in `packages/db/test/tenant-rows.ts`; `SELECT, INSERT, UPDATE, DELETE on
  tenant.integration_oauth` and the three `EXECUTE on platform_api.oauth_state_*` lines in
  `packages/db/test/client-role.extras.json`.
- Restore: `integration_oauth: { restore: 'keep' }` in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`;
  tokens are `keep`); `'platform.oauth_states': { treatment: 'keep', reason: 'one-time states of OAuth flows in
  progress, ten minutes long; a restore must never bring a used state back' }` in `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`).
- Tenant deletion: `packages/server-admin/src/procedures/delete.ts` deletes the tenant's `platform.oauth_states`
  rows beside `platform.inbox_routes` (foreign key), with a case in `packages/server-admin/test/export-delete/export-delete.test.ts`.
- Isolation: the three functions in `functions` of `packages/server/test/isolation-inputs/platform-api.ts`
  (B's state is neither peeked, taken nor overwritten by A's calls); `SURFACE` of
  `packages/server/test/isolation/client-functions.test.ts` under `CF-8`, and the CF-8 row of
  `docs/THREAT_MODEL.md` admits them with added words only: `oauth_state_put` is keyed by the
  tenant id the server passes (tenancy.md §3) and touches only that tenant's rows;
  `oauth_state_take` and `oauth_state_peek` are keyed by the SHA-256 of a state that only the
  browser of the flow holds (a 32-byte random value) and answer nothing for an unknown or expired
  hash or a tenant that is not active; a row `take` answers is gone; `peek` answers the row
  without consuming it; the box opens only for its own hash (and tenant).

Add to the end of `docs/DECISIONS.md` (one line each, with the step id):
`TOAUS01: reuse existing hashed one-time token pattern of platform.handoffs (packages/db/migrations/platform/0003_platform_api.sql handoff_redeem; sha256 in packages/server/src/routes/handoff.ts) instead of port of packages/channels/email/src/server/oauth-state.ts; a table of its own because a hand-off holds a user and a session and no verifier box` and
`TOAUS01: reuse existing secret box (packages/server/src/connectors/secret-box.ts sealSecrets) for the code verifier column instead of port of the source's state encryption`.

## Read

- `autobuild/SPEC.md` Q37.61 and "Decisions taken by default"; `docs/design/part-37.md` sections 3 and 5
- `docs/HOWTO.md` "Add a migration", "How to add a definer function", "Add a tenant table", "Add a table that names a tenant outside schema tenant"
- `packages/db/migrations/platform/3600_inbox_routes.sql`, `packages/db/migrations/tenant/0800_integration_connections.sql`
- `packages/db/src/platform-api.ts` lines 455–500; `packages/db/src/schema/platform.ts` lines 220–245
- `packages/server/test/isolation/client-functions.test.ts` lines 100–140; `docs/THREAT_MODEL.md` row `CF-8`
- `packages/server/test/isolation-inputs/platform-api.ts` lines 660–725; `packages/db/test/inbox-tables.test.ts` (test shape)

## Owns

- `packages/db/migrations/tenant/3740_integration_oauth.sql`, `packages/db/migrations/platform/3741_oauth_states.sql`
- Additions in `packages/db/src/schema/{tenant,platform}.ts`, `packages/db/src/platform-api.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`
- `packages/db/test/oauth-tables.test.ts` (new)
- `packages/server-admin/src/restore/outside.ts`, `packages/server-admin/src/procedures/delete.ts` (one delete each), `packages/server-admin/test/export-delete/export-delete.test.ts` (one case)
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts` (entries), `docs/THREAT_MODEL.md` (CF-8, added words), `docs/DECISIONS.md` (lines at the end)

## Do not change

- The paths under `protect`; applied migrations. The frozen `packages/db/test/contract/platform-api.test.ts` filters by its own list and needs no entry.

## Interfaces

- Provides `tenant.integration_oauth` (TOAUS03, 06, 07) and `platformApi().oauth_state_*` (TOAUS04, 05).

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate && pnpm db:migrate` and the same with `--target test` succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/oauth-tables.test.ts` passes: each check refuses a bad value (flow,
  failed code, scopes over 100, version 0, state hash not 64 hex, box not an object or over 2048
  bytes); put for an unknown or closed tenant raises `TENANT_NOT_FOUND`; a 21st live state raises
  `OAUTH_STATE_LIMIT`; put removes only that tenant's expired rows; peek answers a fresh row
  (tenant, connection, box), nothing for an old or unknown one, and leaves the row; peek and take
  answer nothing once the tenant is closed (status set as the migrator); take returns a fresh row once,
  then nothing; a row made 11 minutes ago (`created_at` set back as the migrator, no sleep) is
  deleted and not returned; two parallel takes: one row; `connected_at` accepts null
- `pnpm test packages/db/test/security packages/db/test/tenant-tables.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete/export-delete.test.ts` passes
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts` passes
- `pnpm test packages/server/test/isolation/tables.test.ts` passes (the narrow K1 file for a new
  tenant table). The gate itself runs `pnpm kpi:k1 --gate` and `K4_STEP=TOAUS01 pnpm kpi:k4
  --gate` after you finish; you need not run those long suites (`autobuild/PLANNING.md` §8)
- the two DECISIONS lines exist

## Out of scope

- Code that reads or writes these tables outside the tests (TOAUS03 onwards).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (a new tenant table; a platform table reached from an open route
through three definer functions the client role may call). Check: the tenant table's primary key
starts with `tenant_id`, it is protected and has no foreign key; the functions follow both
definer rules and are granted by name; put touches only the named tenant's rows; peek answers the
row without consuming it, and neither peek nor take answers for a tenant that is not active; take returns a row once and never an expired one, and a
parallel take cannot return it twice; a lease-only `integration_oauth` row cannot look connected; no column could
hold a state or a verifier in clear; the CF-8 reasoning in `docs/THREAT_MODEL.md` holds; the
restore and deletion entries are right. Flag as MUST any duplicate of code main already has
(builder rule 15, reuse before port). Do not read `autobuild/reports/TOAUS01.md` before you have
formed your own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`, in its
format: `| TOAU | TOAUS01 | independent review of integration_oauth and platform_api.oauth_state_put/peek/take (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.
