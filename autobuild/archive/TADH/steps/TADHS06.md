# TADHS06 · Pacing, stop and alarm tables (migration 4100)

## Outcome

Four platform tables and their definer functions exist: one shared counter per platform and second, a
stop per account that holds over all processes, and the count behind the staff alarm. The client role
reaches them only through the functions.

## Read

- docs/HOWTO.md: lines 167 to 175, 640 to 696 (definer functions: line by line), 946 to 968
- packages/db/migrations/platform/3741_oauth_states.sql (the pattern); packages/db/test/oauth-tables.test.ts
- packages/db/src/platform-api.ts and contract.ts: `oauth_state_*`, `job_cursor_*`, `PlatformApi`
- packages/db/src/schema/platform.ts lines 430 to 520; packages/db/test/client-role.extras.json
- packages/server/test/isolation-inputs/platform-api.ts lines 1 to 32, 186 to 232, 1012 to 1050 (how a
  text argument carries a swapped id); packages/server/test/isolation/platform-api.test.ts lines 142 to 205
- packages/server-admin/src/restore/outside.ts; packages/server-admin/src/procedures/delete.ts lines 95 to 150;
  packages/server-admin/test/export-delete/export-delete.test.ts lines 758 to 825

## Owns

- packages/db/migrations/platform/4100_ads_pace.sql, packages/db/test/ads-pace.test.ts (new)
- added lines in: packages/db/src/platform-api.ts, contract.ts, schema/platform.ts;
  packages/db/test/client-role.extras.json; packages/server/test/isolation-inputs/platform-api.ts;
  packages/server-admin/src/restore/outside.ts, src/procedures/delete.ts and its test
- docs/DECISIONS.md: one line per choice, `- TADHS06: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/db/test/contract/** (frozen; `client-role.allow.json` is not touched), every applied migration.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

"All functions follow `docs/HOWTO.md`, "How to add a definer function": fixed `search_path`, qualified
names, grants by name, a line in `client-role.extras.json`, a typed method in `PlatformApi`, an input in
`isolation-inputs/platform-api.ts`. [...] No table has a grant to the client role."

**Q41.407 Pacing tables, migration `4100_ads_pace.sql`.** `platform.ads_pace (platform text,
bucket text, window_start timestamptz, used integer)`, key the first three;
`platform.ads_pace_tenants (platform, window_start, tenant_id uuid, used integer)`, key the first
three; `platform.ads_holds (platform, account text, until timestamptz, safety_until timestamptz,
streak smallint)`, key `(platform, account)`. `ads_holds` is an addition to design 7: a `rate`
stop must hold over all processes. `created_at` and `updated_at` everywhere. Functions:
`platform_api.ads_pace_take(p_platform, p_bucket, p_window_seconds, p_max, p_tenant_id,
p_tenant_max, p_cost)` returns the wait in milliseconds, 0 when taken. It takes all or nothing and
locks the bucket row first, then the tenant row, so it cannot deadlock. A null tenant skips the
tenant's share. The database's clock decides. It deletes windows older than one hour in small
batches. `platform_api.ads_hold_get(p_platform, p_account)` returns the milliseconds left, normal
and safety; `ads_hold_put(p_platform, p_account, p_retry_after_ms)` writes a stop;
`ads_hold_clear(p_platform, p_account)` resets the streak after an answer that is no `rate`.
`platform.ads_pace_tenants` goes to `RESTORE_OUTSIDE`, not restored.

**Q41.409 The staff alarm.** In `4100`: `platform.ads_alarms (platform, tenant_id uuid, day date,
code text, count integer)`, key the first four; `platform_api.ads_alarm_note(p_platform,
p_tenant_id, p_code)` adds one; `p_code` is of a closed list (`wrong_account`).
`RESTORE_OUTSIDE`, not restored. The alert rule `ads_wrong_account` (critical, tenant, every
300 s, `defineAlertRule`) opens when a count of today or yesterday (UTC) is above 0; its params
are the tenant id, the platform and the count, never a platform's account id.

Settled here (the alert rule itself is TADHS13's):

- Each `platform` column is checked against the six keys `google`, `meta`, `microsoft`, `tiktok`, `linkedin`,
  `amazon`. `account` is at most 100 characters; `'*'` stands for the whole platform. `bucket` at most 120.
- `ads_pace_take`: the window starts at the multiple of `p_window_seconds` that holds the database's now;
  the answer is the time to the end of that window, at least 1. "A tenant with nothing used in the window
  may take a cost above its share" (Q41.422) is decided here, under the tenant row's lock. A cost below 1
  or above `p_max`, a window outside 1 to 3,600, a share below 1 are refused (`ADS_PACE_INPUT`). The
  tenant row belongs to the platform and window, not to a bucket: a null tenant leaves it alone.
- **A migration applied once refuses a changed file** (`MigrationChangedError`). While the track is unmerged
  4100 and 4101 stay the only files: correct them in place (builder and reviewer), then rebuild the local
  databases: drop every database that `tools/db/lib.mjs` lists under `databases`, `pnpm db:setup`,
  `pnpm db:migrate`, `pnpm db:migrate --target test`, then `pnpm test tools/seed/platform.test.ts` once before any
  other test (it puts back plan rows other tests need). Local throwaway data only.
- Clean-up: at most 100 old rows per call, `for update skip locked`, so it can neither wait nor deadlock.
- `ads_hold_get(p_platform, p_account, p_platform_account default '*')` answers one row: the milliseconds left for
  normal and for safety callers, each the longer of the account's stop and the platform-wide one, **and both
  streaks** (`streak`, `platform_streak`), which stay after a stop has ended: without them no caller could know
  that there is one to clear. `p_platform_account` is the key of the platform-wide row; tests pass their own
  (`<scope>*`), the product never does.
- `ads_hold_put`: with a wait named by the platform both times get it; without one it is 60 s, doubled by the
  streak to 30 minutes, and the safety time at most 60 s. **The streak grows only when the previous stop has
  ended**: ten `429` of requests under way together are one stop. A stop is never shortened. At most 24 hours.
- `ads_alarm_note` writes nothing for a tenant id that names no tenant, and deletes that tenant's rows older
  than 30 days. No foreign key on `ads_alarms` and `ads_pace_tenants` (as `platform.billing_notices`), so
  **`delete.ts` deletes both** when a tenant is deleted (added lines; the spec's file list does not name
  this file) with a test beside the one for OAuth states.
- `RESTORE_OUTSIDE`: `platform.ads_pace_tenants` and `platform.ads_alarms`, treatment `keep` (the design's
  "not restored"), one reason each. `ads_pace` and `ads_holds` name no tenant and need none.
- Isolation inputs: a function without a tenant id carries A's id inside a text argument (`k1-<tenant id>` as
  bucket or account) and swaps it, as `job_cursor_get` does; do not add to `ACROSS_TENANTS` (the suite
  pins its names).

Tests in `ads-pace.test.ts` (own bucket and account names, other files share the tables; **a test of `'*'` uses the
platform `amazon`**, on which nothing else sends): 50 parallel
takers of a bucket of 8 get exactly 8; share, cost above share only first, all or nothing (a refused tenant
takes nothing from the bucket); null tenant; two connections in opposite order do not deadlock; doubling to
30 minutes, one stop for ten answers at once, the streak still answered after the stop and gone after clear; platform-wide stop; another account free;
old windows go; the client role is refused on each table; an unknown platform.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS06.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS06.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (independent review: you must not have seen the work; this review was owed to Fable and runs on Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS06.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS06.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm db:migrate` exits 0, twice
- `pnpm test packages/db packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete packages/server/test/connectors/oauth-golden.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- `transport/pacing.ts` and the alert rule (TADHS13), `ads_managers` (TADHS07). The numbers 4102 to
  4104 stay free.
