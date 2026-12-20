STATUS: DONE

# TINBS01: inbox tables and the platform route table

Tenant migrations `3600_inbox_settings.sql` to `3606_inbox_leads.sql`, platform migration
`3600_inbox_routes.sql` with `platform_api.inbox_route_claim`, `inbox_route_release`,
`inbox_route_find` and `inbox_routes_of`; Drizzle descriptions (`packages/db/src/schema/tenant.ts`,
`platform.ts`), row factories, `client-role.extras.json` lines, the TypeScript side in
`packages/db/src/platform-api.ts` (interface and `ROUTE_TAKEN` in `packages/db/src/contract.ts`),
isolation inputs, `SURFACE` entries, the CF-8 row, the tenant deletion of routes and its test case.

## Done when

- `pnpm verify` exits 0: ran it in the background (about 10 minutes here). The log ends with
  `Test Files  659 passed | 14 skipped (673)`, `Tests  25336 passed | 23 skipped (25359)`,
  `verify: ok`, `EXIT 0`.
- `pnpm db:migrate && pnpm db:migrate`, and the same with `--target test`: the first run printed
  `migrate: applied tenant/3600_inbox_settings.sql …` through `3606_inbox_leads.sql` and
  `platform/3600_inbox_routes.sql`, `migrate: ok, 76 file(s) applied`. The second run printed
  `migrate: ok, 0 file(s) applied`, and the same happened for `--target test`.
  `pnpm check:migrations` printed `migrations ok: 76 migration files`.
- `pnpm test packages/db/test/inbox-tables.test.ts`: `Tests  37 passed (37)`. It covers:
  - Every check refuses a bad value: bindings that are not an object or exceed 8,192 bytes; a
    channel's kind, status, name of 0 or 101 characters, external id of 0 or 321 characters,
    and settings that are not an object or too large; a thread state; a message direction and
    state; a payload in `stored`, `sent` or `failed`; a payload over 262,144 bytes; a part state;
    an identity key kind; `unread_count` -1.
  - The values at each limit are accepted, and the defaults are as the design gives them.
  - Every unique index refuses a duplicate in one tenant and accepts it in another: channel
    `(kind, external_id)`, identity `(channel_id, external_id)`, thread external id, the open
    thread per identity and channel (a closed thread or one with its own thread id is
    accepted), the message dedupe (a null external id repeats), and the identity key.
  - The index definitions match the design. Every primary key starts with `tenant_id`, and no
    table has a foreign key.
  - A row written in tenant A is invisible to B, and A's tenant id is refused in B's context
    (42501).
  - The functions are security definer, owned by `erp_migrator`, with
    `search_path=pg_catalog, platform, pg_temp`, executable by erp_client and erp_admin, and not
    by PUBLIC.
  - erp_client gets 42501 on the table for every verb.
  - Claim, repeated claim, `ROUTE_TAKEN` for another tenant or another channel, find, and list
    all behave as specified.
  - Release deletes only the tenant's own route.
  - Claim gives `TENANT_NOT_FOUND` for an unknown tenant and for a closed one.
  - When two tenants claim the same account at the same moment, the second waits and then gets
    `ROUTE_TAKEN`.
- `pnpm test packages/db/test packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server-admin/test/export-delete/export-delete.test.ts`
  (a superset of the brief's command, so `packages/db/test/security` is included):
  `Test Files  58 passed (58)`, `Tests  2547 passed (2547)`.
  `pnpm test:contract packages/db/test/contract/client-role.test.ts`: `Tests  26 passed (26)`.
- `pnpm kpi:k1 --gate` (run in the background):
  `K1: 0 leaks (1160 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 88 of 88; tenant jobs covered 15 of 15)`,
  exit 0. The eight inbox tables are among the 47.
- `pnpm kpi:k4 --gate` (run in the background):
  `K4: 0 failed of 5102 requests … jobs: 1531 events counted, 0 lost, 0 run twice; … target met`,
  exit 0.

## Deviations

- Columns the design leaves unspecified (each recorded in `docs/DECISIONS.md`):
  - `inbox_channels.external_id` and `inbox_identities.external_id` are `not null`, because the
    1-to-320 check, the route and the identity's unique key all need a value.
  - Every column the design gives a default is `not null`, as in `0911_email.sql`.
  - `inbox_identity_keys.lead_id` stays nullable, as written in the design.
- `platform.inbox_routes` gets two checks the design does not name: kind
  `^[a-z][a-z0-9_]{0,39}$` and an external id of 1 to 320 characters. It also gets an index on
  `tenant_id`, which the list and the deletion use.
- Function behaviour the design leaves open:
  - Claim locks the tenant row and refuses a closed tenant with `TENANT_NOT_FOUND`, as
    `email_domain_add` does since 0915.
  - Claim uses `on conflict do nothing` plus a re-read, so a concurrent claim never surfaces as
    23505.
  - Claim answers `ROUTE_TAKEN` when another channel of the same tenant holds the account.
  - Claim returns nothing; release returns a boolean, like `email_domain_remove`.
  - Each function also has `revoke all … from public`, as the HOWTO example does.
- Files outside "Owns", changed only to wire the work in:
  - `packages/db/src/contract.ts` gained the interface methods, the `InboxRouteTarget` and
    `InboxRoute` types, and the `ROUTE_TAKEN` code; `platformApi()` implements that interface.
  - `packages/server/test/isolation/world.ts` plants one route per tenant
    (`test` / `k1-route-<tenant id>`) and adds `platform.inbox_routes` to B's fingerprint.
    Without this the swapped calls of the isolation suite would prove nothing about routes.
- `docs/DECISIONS.md` gets three new lines at its end.

## Skipped

- None. No live check applies.

Rule 14 search: not run. This step is platform-specific (tenant tables, definer functions,
isolation), which the rule excludes. Rule 15: the owner's repository has nothing for the
platform route table or these tenant tables in this schema, so nothing was ported.
UI deferred: none; this step builds no screen.
