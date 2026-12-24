# TINB2S15a · Route functions: suspended and shut tenants refused, channel-checked release, the `command_id` index

## Outcome

Three of the eight points TINB left open (`autobuild/SPEC.md`, "Must-close points handed over by
TINB", items 3, 4 and 6) are closed in the database and its callers, each with a test. Requirements
QINB.37 and QINB.38 of `autobuild/plan.json`.

1. **Suspended or closed tenants refused (item 3).** `platform.tenants.status` allows only
   `active` and `closed` (`0002_platform_tables.sql`); a suspended workspace is one whose billing
   stage is `shut` (`platform_api.billing_stage`, `0103_launch_billing_stage.sql`; the API refuses
   it with `stageRefusal` of `packages/server/src/middleware/rpc.ts`). Refused means: status not
   `active`, **or** billing stage `shut`. Platform migration
   `packages/db/migrations/platform/3610_inbox_routes_safety.sql` (part 36's platform numbers: TINB
   used `3600`, this track `3610`–`3619`): `create or replace function platform_api.inbox_route_find`
   with the same signature, `search_path` (`pg_temp` last), grants and answer shape as
   `3600_inbox_routes.sql`, answering a row only for a tenant that is not refused (platform schema
   only; no tenant schema). The test hook then answers `401` for such a tenant on the unknown path.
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
   with the channel id it read; `removeChannel` (`inbox/channels/store.ts`, line ~690) uses the new
   function instead of find-then-release. Test: two overlapping reconcile runs with a new claim for
   a new channel between them leave the new route in place.
3. **The `command_id` index (item 6).** Tenant migration
   `packages/db/migrations/tenant/3613_inbox_messages_command_idx.sql`, first line
   `-- erp:no-transaction`, `create index concurrently if not exists` on `tenant.inbox_messages
   (tenant_id, command_id) where direction = 'out'` (the lookup of `earlierOf` in
   `inbox/outbound.ts`; pattern `platform/1100_fleet_tenants_created_idx.sql`).

Tests, new: `packages/db/test/inbox-routes-2.test.ts`: `_find` answers nothing for a closed tenant
and for a tenant past due beyond its shut days (`platform_api.billing_set_past_due` with a date
older than the default 30 days, as `packages/server/test/request-path/support.ts` uses it), and
answers again once the payment is cleared; the channel-checked release; the index exists and
`explain` of the `earlierOf` query on a filled table uses it. `hooks-test.test.ts` gains: a shut
tenant's account answers `401` and stages nothing.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): extend TINB's functions and reconcile;
reuse `billing_stage`; nothing to port (the source keeps routes in its channel table). A second
route lookup or stage computation is a MUST finding for the reviewer. Write one line in
`docs/DECISIONS.md`: "TINB2S15a: reuse existing inbox_route_* functions, billing_stage and the
reconcile instead of port (the source has no platform route table); a suspended tenant is one whose
billing stage is shut".

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit. The report gives the duration of each
new test file.

## Read

- `autobuild/SPEC.md` "Must-close points handed over by TINB"; `docs/design/part-36.md` D4, 4.1 (platform)
- `autobuild/archive/TINB/reports/TINBS12.review.md` (item 2), `TINBS14.md` lines 20–45
- `packages/db/migrations/platform/3600_inbox_routes.sql`, `0103_launch_billing_stage.sql` (lines 1–80), `1100_fleet_tenants_created_idx.sql`; `docs/HOWTO.md` "How to add a definer function"
- `packages/server/src/inbox/routes.ts`, `inbox/channels/store.ts` lines 640–700, `inbox/outbound.ts` lines 95–130

## Owns

- `packages/db/migrations/platform/3610_*.sql`, `packages/db/migrations/tenant/3613_*.sql`, `packages/db/src/platform-api.ts`, `packages/db/test/client-role.extras.json`, `packages/db/test/inbox-routes-2.test.ts`
- `packages/server/src/inbox/routes.ts`, `inbox/channels/store.ts` (remove only)
- `packages/server/test/inbox/{hooks-test,reconcile}.test.ts`, `packages/server/test/isolation/client-functions.test.ts` (SURFACE line), `packages/server/test/isolation-inputs/platform-api.ts`, `docs/THREAT_MODEL.md` (CF-8 row), `docs/DECISIONS.md` (lines)

## Do not change

- Every frozen file; applied migrations (`3600_inbox_routes.sql` stays as it is); `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm db:migrate` and `pnpm db:migrate --target test` each twice, and `pnpm check:migrations`, exit 0
- the step's test checks pass (routes, hook, reconcile, outbound, admin procedures, `client-functions.test.ts`, `platform-api.test.ts`)
- `pnpm kpi:k1 --gate` and `K4_STEP=TINB2S15a pnpm kpi:k4 --gate` pass (run them in the background)
- the report names, for items 3, 4 and 6, the test that fails without the change

## Out of scope

- Uniform refusals and the poll (TINB2S15b); the mailbox proof (TINB2S16).

## For the reviewer (independent: you did not see the work)

Tenant isolation of the route lookup (`docs/REQUIREMENTS.md` section 12). Check: `_find` answers
nothing for a closed or shut tenant and keeps its old signature, answer and grants; the new release
never deletes another tenant's or another channel's route; `pg_temp` last, types qualified; the
index migration has no transaction and is concurrent; a duplicate of existing code is a MUST. Revert
one guarded line per item and see its test fail. Do not read `autobuild/reports/TINB2S15a.md`
before your own findings. Runs on Opus at high instead of Fable (`autobuild/CHAIN.md`); append to
`autobuild/FABLE_OWED.md`, in its format, with the step's commits:

    | TINB2 | TINB2S15a | independent review of the route functions (shut tenants, channel-checked release, command_id index) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S15a:'`: <commit hashes> |

