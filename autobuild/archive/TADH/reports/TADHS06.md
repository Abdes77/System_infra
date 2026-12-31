STATUS: DONE

# TADHS06: pacing, stop and alarm tables (migration 4100)

## What was built

- `packages/db/migrations/platform/4100_ads_pace.sql`: `platform.ads_pace`, `ads_pace_tenants`, `ads_holds`,
  `ads_alarms` and the definer functions `platform_api.ads_pace_take`, `ads_hold_get`, `ads_hold_put`,
  `ads_hold_clear`, `ads_alarm_note`. No grant on a table to `erp_client`; the functions are granted by name.
- Typed methods in `PlatformApi` (`AdsPaceTake`, `AdsHold`, `AdsPlatformKey`, `AdsAlarmCode`, error code
  `ADS_PACE_INPUT`), the Drizzle tables, five lines in `client-role.extras.json`, five isolation inputs.
- `RESTORE_OUTSIDE`: `platform.ads_pace_tenants` and `platform.ads_alarms`, treatment `keep`.
- `delete.ts` deletes both tables of a deleted tenant, with a test beside the one for OAuth states.

## Done when

1. `pnpm db:migrate`, twice: exit 0 and exit 0, `migrate: ok, 0 file(s) applied` (applied before with
   `migrate: ok, 140 file(s) applied` on rebuilt databases).
2. `pnpm test packages/db packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete packages/server/test/connectors/oauth-golden.test.ts`:
   exit 0, `Test Files 111 passed (111)`, `Tests 3134 passed (3134)`.
3. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2368 cases, 0 failed; tenant tables covered 93 of 93; tenant
   procedures covered 208 of 208; tenant jobs covered 49 of 49)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. Full `pnpm verify` after the last change, into `.tmp/verify-TADHS06.log`: `Test Files  1391 passed | 26 skipped (1417);Tests  50883 passed | 46 skipped (50929)`;
   `verify: ok in 1413.2 s`, last line `exit 0`.

Verify: exit 0

An earlier full run was ended by a restart of the machine (`SIGTERM`, no test had failed). It does not
count; the run above is a complete new one.

## Deviations

- Two files outside "Owns", because `pnpm kpi:k1 --gate` fails without them for every new client function: the
  pinned list of `packages/server/test/isolation/client-functions.test.ts` (five added names) and the row CF-8
  of `docs/THREAT_MODEL.md` it points to (added clauses).
- `delete.ts` deletes the two tables after the tenant's own row, not beside the OAuth states: only so can
  `ads_alarm_note`, which locks that row, leave no alarm behind for a tenant that is being deleted.
- `p_retry_after_ms` is `int4`. The isolation inputs know no `bigint`; the typed method cuts a longer wait to 24 hours.
- The migration was corrected in place once (`int8` to `int4`), and the five local databases were dropped and
  rebuilt as the brief says. Anything put by hand into the local databases is gone.

For the reviewer, choices the brief left open (each has its line in `docs/DECISIONS.md`):

- A refusal during a running stop may lengthen the stop (now plus the wait) and never raises the streak.
- `ads_hold_get` answers "no stop" for an unknown platform; the functions that write refuse it (23514).
- A take that waited for a lock beyond its window takes nothing and answers 1 ms.
- One limit of a test: in "never waits for an old one that is locked", a take of another test file could remove
  the old row in the instant before it is locked; the case then proves only that nothing waited.

Existing code (rule 14): not searched; the step is platform-specific SQL. No dependency, no copied file.

## Skipped

None. No live check belongs to this step.
