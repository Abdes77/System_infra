# TINB2S15 · Routes: suspended tenants refused, uniform refusals, channel-checked release, the poll keeps `inbox_route_taken`, the `command_id` index

## Outcome

Five of the eight points TINB left open (`autobuild/SPEC.md`, "Must-close points handed over by
TINB", items 2 to 6) are closed, each with a test, before any inbox channel can be switched on.
Requirements QINB.37 and QINB.38 of `autobuild/plan.json`.

1. **Suspended or closed tenants refused (item 3).** Platform migration
   `packages/db/migrations/platform/3610_inbox_routes_safety.sql` (part 36's platform numbers: TINB
   used `3600`, this track `3610`–`3619`): `create or replace function platform_api.inbox_route_find`
   with the same signature, `search_path`, `pg_temp` last and grants as `3600_inbox_routes.sql`,
   answering a row only when `platform.tenants.status = 'active'` for the route's tenant (the
   platform schema only; no tenant schema). The hook then answers `401` for such a tenant after the
   same work as for an unknown account.
2. **Release only while the route names the channel (item 4).** In the same migration, a new
   definer `platform_api.inbox_route_release_channel(p_tenant_id, p_kind, p_external_id,
   p_channel_id) returns bool` that deletes the tenant's route only while it still names that
   channel (pattern and grants of `inbox_route_release`). Its TypeScript side in
   `packages/db/src/platform-api.ts` (beside `inbox_route_release`, line ~472); a line
   `"EXECUTE on platform_api.inbox_route_release_channel"` in `packages/db/test/client-role.extras.json`;
   the function in the `SURFACE` list of `packages/server/test/isolation/client-functions.test.ts`
   (`at('CF-8')`, beside the four inbox functions) and in the CF-8 row of `docs/THREAT_MODEL.md`;
   an entry in `packages/server/test/isolation-inputs/platform-api.ts` (B's route is never
   released by A). `reconcileRoutes` (`packages/server/src/inbox/routes.ts`) releases an orphan
   with the channel id it read, and `removeChannel` (`inbox/channels/store.ts`, line ~690) uses the
   new function instead of find-then-release. Test: two overlapping reconcile runs with a new
   claim for a new channel between them leave the new route in place.
3. **The poll keeps `inbox_route_taken` (item 5).** `packages/server/src/inbox/email/poll.ts`
   (around line 623) never sets a channel in `error` with `last_error_code = 'inbox_route_taken'`
   (`ROUTE_TAKEN_CODE` of `inbox/routes.ts`) back to `active`; only the reconcile's successful
   claim does. Test in `packages/server/test/inbox/email/poll.test.ts`: a good poll of such a
   channel leaves it in error and notifies nobody again.
4. **The `command_id` index (item 6).** Tenant migration
   `packages/db/migrations/tenant/3613_inbox_messages_command_idx.sql`, first line
   `-- erp:no-transaction`, `create index concurrently if not exists` on `tenant.inbox_messages
   (tenant_id, command_id) where direction = 'out'` (the lookup of `earlierOf` in
   `inbox/outbound.ts`; pattern `platform/1100_fleet_tenants_created_idx.sql`). Test: the index
   exists, and `explain` of that query on a filled table uses it.
5. **Uniform refusals (item 2).** `POST /api/inbox/hooks/test`
   (`packages/server/src/routes/inbox-hooks.ts`) refuses an unknown account, a channel or tenant
   that takes no hooks, a suspended tenant and a bad signature with the same answer, the same
   work and the same time: the unknown path opens a dummy channel box (a box sealed once at module
   load with `sealChannelSecrets` for a nil channel) as the known path opens the channel's, and
   every `401` of the route is sent no earlier than `INBOX_REFUSAL_FLOOR_MS` (one exported
   constant, chosen above the known path's p99 on this machine, stated in `docs/DECISIONS.md`)
   after the request started. Put the floor and the dummy-box helper in
   `packages/server/src/inbox/refusal.ts`, so the Meta route (TINB2S06) and the widget routes
   (TINB2S18) use the same one. Valid requests are not delayed (KINB1's 150 ms answer target).

Tests, new: `packages/db/test/inbox-routes-2.test.ts` (find refuses a suspended and a closed
tenant, the channel-checked release, the index and its plan) and
`packages/server/test/inbox/hooks-timing.test.ts`: by default, a seam shows both paths open one box
and compute one HMAC, and each refusal waits for the floor; with `INBOX_KPI=1`, 100 refusals of
each kind (unknown, known with a bad signature, suspended tenant) whose medians differ by less than
5 ms, printed as `TINB2 refusal timing ...`.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): extend TINB's functions, route and
reconcile; nothing to port (the source has no platform route table). A second route-lookup or
signature helper beside the existing ones is a MUST finding for the reviewer. Write one line in
`docs/DECISIONS.md`: "TINB2S15: reuse existing inbox_route_* functions, reconcile and the test hook
instead of port (the source keeps routes in its channel table)".

Verify time: `pnpm verify` runs near its 1,000 s gate; the default forms of the new tests take a
few seconds; say how long in the report.

## Read

- `autobuild/SPEC.md` "Must-close points handed over by TINB"; `docs/design/part-36.md` D4, D5, 4.1 (platform)
- `autobuild/archive/TINB/reports/TINBS12.review.md` (items 2 and 3), `TINBS14.md` lines 20–45
- `packages/db/migrations/platform/3600_inbox_routes.sql`, `1100_fleet_tenants_created_idx.sql`; `docs/HOWTO.md` "How to add a definer function"
- `packages/server/src/routes/inbox-hooks.ts`, `packages/server/src/inbox/routes.ts`, `inbox/channels/store.ts` lines 640–700, `inbox/email/poll.ts` lines 600–660, `inbox/outbound.ts` lines 95–130

## Owns

- `packages/db/migrations/platform/3610_*.sql`, `packages/db/migrations/tenant/3613_*.sql`, `packages/db/src/platform-api.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/inbox-routes-2.test.ts`
- `packages/server/src/inbox/refusal.ts`, `routes/inbox-hooks.ts`, `inbox/routes.ts`, `inbox/channels/store.ts`, `inbox/email/poll.ts`
- `packages/server/test/inbox/{hooks-timing,hooks-test,reconcile,email/poll}.test.ts`, `packages/server/test/isolation/client-functions.test.ts` (SURFACE line), `packages/server/test/isolation-inputs/platform-api.ts`, `docs/THREAT_MODEL.md` (CF-8 row), `docs/DECISIONS.md` (lines)

## Do not change

- Every frozen file; applied migrations (`3600_inbox_routes.sql` stays as it is); `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate` and `pnpm db:migrate --target test` each twice, and `pnpm check:migrations`, exit 0
- the step's checks pass: the inbox route, hook, reconcile, poll, outbound and admin-procedure tests, `client-functions.test.ts`, `platform-api.test.ts`
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/hooks-timing.test.ts` passes and prints the three medians
- `pnpm kpi:k1 --gate` and `K4_STEP=TINB2S15 pnpm kpi:k4 --gate` pass (run them in the background)
- the report names, for each of items 2 to 6, the test that fails without the change

## Out of scope

- The mailbox ownership proof (TINB2S16); the Meta and widget routes (they reuse `refusal.ts`).

## For the reviewer (independent: you did not see the work)

This is tenant isolation of an open route (`docs/REQUIREMENTS.md` section 12). Check: `_find`
answers nothing for a non-active tenant and keeps its old signature and grants; the new release
never deletes another tenant's or another channel's route; `pg_temp` last; every refusal path does
the same work and waits for the floor, and no valid request waits; the index migration has no
transaction and is concurrent; the poll never undoes `inbox_route_taken`. Revert one guarded line
per item and see its test fail. Do not read `autobuild/reports/TINB2S15.md` before your own
findings. Runs on Opus at high instead of Fable (`autobuild/CHAIN.md`); append to
`autobuild/FABLE_OWED.md`, in its format:
`| TINB2 | TINB2S15 | independent review of the route safety (suspended tenants, uniform refusals, channel-checked release, command_id index) done on Opus at high; Fable second look owed | autobuild/archive/TINB2/FABLE_OWED.md |`.
