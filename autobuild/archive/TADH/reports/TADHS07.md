STATUS: DONE

# TADHS07: manager table, its functions, the two staff permissions (migration 4101)

## What was built

- `packages/db/migrations/platform/4101_ads_managers.sql`: table `platform.ads_managers` and the definer functions
  `platform_api.ads_manager_get`, `ads_manager_lease`, `ads_manager_store`, `ads_manager_release`,
  `ads_manager_verified`, executable by `erp_client` only; the grant of `advertising.read` to `support`.
- Typed methods in `PlatformApi` (`AdsManager`, `AdsManagerStore`, `AdsManagerState`, `AdsManagerError`, error code
  `ADS_MANAGER_INPUT`), the Drizzle table, five lines in `client-role.extras.json`, five isolation inputs.
- `advertising.read` and `advertising.money` at the end of `STAFF_PERMISSIONS`; `support` holds the first; labels in
  `en.json` and `ar-XB.json` (made by `packages/i18n/scripts/test-language.ts`).
- `packages/db/test/ads-managers-lock.ts` (`withManagerRows()`), `packages/db/test/ads-managers.test.ts` (66 tests).

Attack cases of the brief, all in `ads-managers.test.ts`, lease, store and release through `platformApi()`: eight leases
at once, one wins; store and release with an old id, with a lease that ran out and was taken by another, and after
a new credential was set (before the store, and while the store waits for that very write); a release keeps the
inbox; every function refused to `erp_admin`; the table refused to `erp_client`; every `check`; no plain value in
the answer of `ads_manager_get`.

## Done when

1. `pnpm db:migrate`, twice: exit 0 and exit 0, `migrate: ok, 0 file(s) applied` (first applied with
   `migrate: applied platform/4101_ads_managers.sql to erp_dev`).
2. `pnpm test packages/db packages/api-contract-admin apps/admin/test/staff-catalog.test.ts packages/server-admin/test/staff-roles packages/server/test/connectors/oauth-golden.test.ts`:
   last run exit 0, `Test Files  116 passed (116)`, `Tests  3588 passed (3588)`. **The run before it, on the same
   code, failed one test of TADHS06**; see "A defect of TADHS06" below.
3. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2401 cases, 0 failed; tenant tables covered 93 of 93; tenant
   procedures covered 208 of 208; tenant jobs covered 49 of 49)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
5. Full `pnpm verify` after the last change, into `.tmp/verify-TADHS07.log`: `Tests  50990 passed | 46 skipped (51036)`,
   `verify: ok in 1462.1 s`, last line `exit 0`.

Verify: exit 0

It was the second full run. The first ended with `exit 1` on one test this step had caused
(`tools/seed/platform.test.ts`, see "Deviations"); it was repaired and the full run repeated.

## A defect of TADHS06, not repaired here

`packages/db/test/ads-pace.test.ts`, "does not read the windows of the last hour to find the old ones", failed once
(`expected 5104 to be less than 2500`) and passed in the run before, in both full runs, in eight runs alone and in
the last run. It is not random and the test is right:

- The clean-up of `ads_pace_take` finds the old windows by the index, but its `delete ... using old` is planned as a
  hash join with a sequential scan of the whole table when the table's statistics were taken while it held mostly old
  windows. If old windows are then present, the call reads every row while it holds the bucket's lock.
- Shown on a temporary copy of `ads_pace` with such statistics: 100 old windows gave `Seq Scan on p b (actual rows=5100)`;
  with none the scan stops after one row. In the test database it needs windows left by a run more than an hour
  earlier, so the gate can meet it too.
- `4100_ads_pace.sql` is under "Do not change" of this step, and changing the test would hide the defect, so neither was
  touched. The likely repair is in 4100, while the track is unmerged: a `delete` that cannot become a scan of the
  table (for example by `ctid` of the locked rows), then a rebuild of the local databases.

## Deviations

- Files outside "Owns": `client-functions.test.ts` (five added names) and row CF-8 of `docs/THREAT_MODEL.md`, which
  the isolation suite asks for of every new client function, as in TADHS06; and `tools/seed/platform.test.ts`, which
  keeps its own copy of `OWNER_BY_DEFINITION`: both names joined it, as the brief settles for `staff-roles.test.ts`.
- One check more than the brief: `lease_id` and `lease_until` are both set or both null. A writer that clears only the
  time, as the text of Q41.410 reads, would leave the id, and an old refresh could still overwrite the new
  credential. TADHS08 clears both already.
- `ADS_MANAGER_INPUT` (new code) for a lease outside 1 to 120 seconds or without an id, and for a store the table's
  checks refuse: the database's own error names the whole failing row, sealed values included.
- `ads_manager_get` does not answer `lease_id`, `set_by`, `created_at` and `updated_at`.
- `advertising.read` and `advertising.money` name no procedure yet: TADHS08 adds them.

Known limit: `ads_manager_verified(p_platform)` takes only the platform, as the brief says. An answer to a request made
with the old credential that arrives after a new one was set and opened would mark the new one as verified. It
grants nothing; TADHS09 can call it only while the credential it used is still the stored one.

Existing code searched (rule 14): none; the step is platform-specific (table, functions, permissions).

## Skipped

None.
