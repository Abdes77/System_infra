# TADMS04 · Slots and settings

- Mark: free. It needs nothing that TADS, TADK, TADH, TADT or TADY bring, and leaves `main` of 22 December 2026 green on its own
  (contract section 2).
- Requirements: Q41.1202, Q41.1227. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1202 Q41.1227`.
- Beside: nothing

## Outcome

A place under a platform's growth limit is given to the tenant that has waited longest, exactly once, whatever happens at the same
moment; an account id that was used once is never given to another tenant, also after its tenant was deleted; and what staff set is
stored in one table.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 5 6.1 6.15
  6.19 6.20 6.23 6.24 6.25 8`
- docs/HOWTO.md: "How to add a definer function", "Add a table that names a tenant outside schema tenant"
- `packages/db/migrations/platform/3722_schedule_hook_routes.sql` (the pattern), `packages/db/test/schedule-routes.test.ts`, and
  `schedule_route_*` in `packages/db/src/platform-api.ts`, `packages/db/src/contract.ts`,
  `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`
- `packages/server/test/isolation/world.ts` around lines 870 and 1770; `packages/server/test/isolation/platform-api.test.ts` lines 1
  to 60 and 140 to 330 (`ACROSS_TENANTS`)
- `packages/server-admin/src/procedures/delete.ts` lines 86 to 155 and its test, lines 840 to 875
- with `req`: Q41.1202 to Q41.1204, Q41.1227, Q41.1253

## Owns

- `packages/db/migrations/platform/4121_ads_slots.sql`
- `packages/db/test/ads-slots.test.ts`
- added lines: `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/platform.ts`,
  `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`,
  `packages/server/test/isolation/{world.ts,client-functions.test.ts,platform-api.test.ts}`,
  `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/src/restore/outside.ts`,
  `packages/server-admin/test/export-delete/export-delete.test.ts`, `docs/THREAT_MODEL.md` (one row `CF-8 (TADMS04)`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Tables `platform.ads_managed_settings` and `platform.ads_slots` as in Q41.1202; `ads_managed_settings.value` has a check of at
  most 256 KiB, because TikTok's list of trades will lie there (contract section 6, point 19). The platform is one of the five; no
  name of another track. `ads_managed_settings.key` has a format check only, no list of keys: later tracks add some. `tenant_id`
  references `platform.tenants (id)`.
- Functions in `platform_api`, for `erp_client` and `erp_admin`: `ads_slot_take(p_platform, p_tenant_id, p_by_hand, p_now)` →
  `taken`, `wait`, `shut`; `ads_slot_used(p_platform, p_tenant_id, p_external_id, p_parent_external_id, p_currency, p_time_zone,
  p_now)` → boolean (the last three before `p_now` may be null; the same id again fills what was null); `ads_slot_extra(p_platform,
  p_external_id, p_parent_external_id, p_currency, p_time_zone, p_now)` → boolean; `ads_slot_free(p_platform, p_tenant_id, p_now)`;
  `ads_slots_waiting(p_platform, p_now)` → how many wait: the `waiting` rows by the 36 hours, and the `held` rows taken more than 24
  hours before `p_now` (contract section 6, point 20); `ads_managed_setting(p_key)` → jsonb or null. `p_now`: contract section 6,
  point 1. The typed methods take the platform as `string`.
- **Columns for the look at closed accounts** (contract section 6, points 24 and 25), beside those of Q41.1202: `parent_external_id
  text`, `currency text` (three capitals), `time_zone text`; `closed_at` (since when no tenant's job looks after the account),
  `watch_since` (first look), `watch_due_at` (null: at once), `read_at`, `read_ok_at`, `failed_since`, `missing_since`,
  `close_ok_at`, `ended_at`, `new_at`, all `timestamptz` and null; `new_days jsonb not null default '{}'` (day → minor units spent
  on days after closing, an object of at most 16 KiB), `new_minor bigint not null default 0` (its sum, not below 0), `running int`,
  `cap_minor bigint`. Checks: `closed_at` and every column of the look only in `used` or `freed`; `ended_at` only with an external
  id. An index on `(platform, watch_due_at)` where `ended_at is null`. A comment says who sets each. This step writes three of them:
  `ads_slot_free` sets `closed_at` when `used` becomes `freed`, `ads_slot_extra` sets it at once, and `deleteTenant` sets it where
  it is null. The functions of the look are TADMS05c's.
- **`ads_slot_extra` only inserts.** When any slot row has the id, in whatever state and of whatever tenant, it changes nothing:
  without this a second hit for a marker could close the running account of another tenant. It answers false then, and the caller
  raises `wrong_account`; only for the row it made itself (no `tenant_id` and no `asked_at`, which `ads_slot_take` always sets) it
  answers true again, because the job that found the account runs more than once.
- The rule of Q41.1227 word for word: the advisory lock per platform; `held` answers `taken` at once; `asked_at` never moves;
  waiting rows count for 36 hours after `seen_at`; the lower of the two rooms. The defaults of the row `slots` of Q41.1203 and which
  platform's slots are `reusable` stand in the function as constants; TADMS06a compares them with `rules.ts`.
- `opening` comes from the settings row; no row means shut. `by_hand` tests only `opening`. `ads_slot_used` is false when any
  **other** slot row has the id, and then writes nothing.
- `deleteTenant`: rows that never had an account (`waiting`, `held`) go; of `used` and `freed` rows the `tenant_id` becomes null, so
  the id stays blocked and counted. **What Q41.1202 says about `left_minor` and `money_left` is TADMS23b's**, because it needs
  TADS's figures: leave one comment there.
- `RESTORE_OUTSIDE`: `keep` with a reason for both tables.
- **A slot in doubt** (contract section 6, point 15): `used` with a null `external_id` and a null `tenant_id` is a legal row,
  several may exist, and it counts under the limit. TADMS23b writes it.
- `ads_slot_extra`, `ads_slots_waiting` and `ads_managed_setting` take no tenant id: they go into `ACROSS_TENANTS`, each with a
  hand-written, rolled-back case in `packages/server/test/isolation/platform-api.test.ts` (an extra slot names no tenant and blocks
  the id for all; the number says nothing of who waits; a setting holds no tenant's data).
- **Time in the tests:** pass `p_now` and move it; no sleeping. A file that counts all slots of a platform or writes a setting works
  in a scratch database (contract section 4).

## Done when

- both `db:migrate` commands run twice without a change
- `ads-slots.test.ts`: 50 callers on 50 connections for the last place, one gets it; the oldest first under both limits; a tenant
  that stopped asking 37 hours ago holds nobody up; a place given back and taken again; Google's freed slot counts no more, Meta's
  does; `by_hand` over the limits; no setting: `shut`; `ads_slots_waiting` leaves out who stopped asking and counts a `held` row
  after 25 hours, not after 23; two slots in doubt without id and tenant count
- `closed_at`: null while a tenant uses the account; set by the giving back, for a second account and by `deleteTenant`; never moved
  afterwards; a second `ads_slot_used` with the parent's id fills it and changes nothing else
- `ads_slot_extra` with an id that another tenant's row has, `used`, `freed` and `held`, and one of a deleted tenant: false, and
  every column of that row is as before; the same new id twice: true, one row
- an id used once is refused for another tenant, also after `deleteTenant` of the first; the deletion of A leaves B's rows
- each function with a foreign, unknown and deleted tenant; `erp_client` gets 42501 on both tables
- `attacks --step TADMS04`, `pnpm test packages/db` and `pnpm kpi:k1 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs free`, `node autobuild/steps/tadm-checks.mjs
  contract`, `node autobuild/steps/tadm-checks.mjs tests packages/db/test/ads-slots.test.ts
  packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts
  packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete/export-delete.test.ts`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS04`, `pnpm db:migrate`, `pnpm db:migrate --target test`, `pnpm test
  packages/db`, `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS04`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS04` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `ads_need_put`, `ads_need_sum`, `ads_watch_*`, `ads_closed_accounts` (TADMS05b, 05c; their columns stand in 4121); tasks
  (TADMS05a); `settings.ts` (TADMS06a).

## Review

By an agent that did not see the work, on Opus at high effort. Take a second place, pass the queue, and learn another tenant's id or
existence from an answer. Run the take on two connections in every order of commit. Definer rules of `docs/HOWTO.md`. A reviewer
does not run the full `pnpm verify` (contract section 1).
