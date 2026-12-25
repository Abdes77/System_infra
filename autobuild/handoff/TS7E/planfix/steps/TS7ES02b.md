# TS7ES02b · Platform functions: the present state of one tenant for its region

## Outcome
Through definer functions the sender reads what a region must hold of one tenant, in parts that belong together, and provisioning notes a workspace for a region to finish (Q31.61, second part; design 2.24, 3.4).

## Read
- autobuild/SPEC.md "Corrections" C1 to C6, C10, C22, C23; docs/design/part-31.md 2.24, 3.4, 5.5
- packages/db/migrations/platform/{3120_region_sync,3122_region_queue_functions}.sql, autobuild/reports/TS7ES02a.md (its wiring); `provision_tenant` (3111, its newest body), `usage_now` (0620), `tenant_runtime` (0090), `billing_state` (0641), `database_endpoint` (3000)
- packages/server/test/isolation/{platform-api,client-functions}.test.ts, packages/server/test/isolation-inputs/platform-api.ts

## Owns
- packages/db/migrations/platform/3123_region_snapshot_functions.sql; packages/db/src/{contract,platform-api}.ts (added lines)
- packages/db/test/regions/snapshot-functions.test.ts, triggers.test.ts (added entries only); packages/db/test/client-role.extras.json; the isolation files named above and packages/server/test/isolation/regions.test.ts (added cases)
- docs/contracts/tenancy.md §3 (rows), tools/contract-frozen.json (by the command), docs/THREAT_MODEL.md (one row `CF-TS7E-1`), docs/DECISIONS.md

## Do not change
- 3120, 3122; packages/*/test/contract/**

## Interfaces
All in `platform_api`, for `erp_client` and `erp_admin`, never overloaded:
- `region_snapshot(p_region text, p_tenant_id uuid, p_kind text, p_after uuid, p_version bigint, p_only uuid)` returns jsonb, the body of the kind. Only when `p_region` serves the tenant and is not the control plane's; else, and for an unknown tenant, `{"removed": true, "version": …}` whatever the kind, which is sent as kind `removed`. Kind `removed` for a tenant that `p_region` does serve (it moved away and back before the delivery) returns null: there is nothing to send, and no session may end. `version` is `clock_timestamp()` in microseconds, taken in a statement of its own before the rows are read; the function is plpgsql and `volatile`, never `stable` as its neighbours: a `stable` one reads with the snapshot of its caller, older than the version, and two readers could give the older rows the higher version.
  Members and sessions come in parts of at most 1,000, in the order of their id after `p_after` (never by offset: a row deleted between two parts would shift another one out, and the region would end it). The first call has `p_version` null and makes the version of the set; the next ones pass it, so all parts carry one version, with `last` and `next` (the `p_after` of the next call). The caller adds `part`, from 1.
  - `tenant`: `databaseId, region, status, name, branding, hosts, runtime` (`hosts`: the hostnames of `tenant_domains` with `status = 'active'`, as `resolve_host`, since the region does not see the status; `runtime`: the columns of `tenant_runtime` by a named list: one added later travels only when somebody adds it), `lockedAt` (the moment `locked` turns true, or null), `billing` (the row of `billing_state`), `seats` (`auth_subscription_seats`), `presetName` (`tenant_overrides.setting_preset`, from 3791, which a new database runs after this file: named in a plpgsql body only, as a `language sql` body is checked when it is made), `usage`, and `setup` while the row of `region_setups` has no `done_at`
  - `usage`: day rows `{metric, day, value, seen}` of `usage_daily` from 35 days before today on (the window of `usage_now`); `seen` is the value in `region_usage_seen` for `p_region`, or null
  - `members`: `rows` of `userId, email, name`
  - `sessions`: `rows` of `id, tokenHash` (hex SHA-256 of the token's UTF-8 text), `userId, twoFactorEnabled, host, methods, authenticatedAt, remember, idleSeconds, absoluteExpiresAt, pending, supportStaffId, createdAt, expiresAt`, ended ones left out only 2 hours after their end
  - with `p_only` (a session or user id): `{version, only: true, rows: [one]}`, or `{version, only: true, rows: [], gone: [id]}`
  - `revocations`: `{version, ids}` of the rows with `region = p_region`, at most 2,000, which go back to `region_pending_done`
  - `databases` (`p_tenant_id` null or the nil uuid): `{version, rows}` of `id, kind, host, region, state, sealed`, all databases whose serving region is `p_region` (3110: those of `ca` go to `na`), retired ones too, `sealed` only of the role `client`; only when `session_user` is `erp_client`, any other login gets `NOT_ALLOWED`: tenancy §1.7 and row HS-2 of docs/THREAT_MODEL.md keep the client's credentials from the staff code
- `platform_api.provision_tenant`, the body of 3111 letter for letter but for one statement after the insert of the tenant: when `platform.serving_region(v_region)` is not `eu`, a row of `region_setups` with that region and the setup `{"signupId": …}`. So the setup is **announced** in the tenant's own transaction, its body always travels with a `setup`, and the region keeps the address shut from the first delivery on, also when the run dies before the setup is put. A tenant of the EU writes nothing. `none` means only: made before this track, or not by a signup. `region_setup_put(p_tenant_id uuid, p_setup jsonb)` (fills the announced row, or inserts one, and leaves a `tenant` mark, which 3120 does for an insert only; the first real setup, one with `ownerUserId`, wins; refused with `TENANT_NOT_FOUND`, and for a tenant the control plane serves with `REGION_CLOSED`), `region_setup_state(p_tenant_id uuid)` returning `none`, `waiting` (announced or put) or `done`, `region_setup_done(p_tenant_id uuid)`
TypeScript: one method each on `PlatformApi`, typed bodies `RegionSnapshot` in contract.ts: the one description of each body, which TS7ES03a, 04, 05 and 08b use.

## Rules
- The code wins over this brief in names and paths, the requirement stays; say each difference in the report. Track TS6B is not merged: use nothing of it. Existing code first (autobuild/RULES.md, builder rule 14).
- New lines at the end of docs/DECISIONS.md start `- TS7ES02b: ` (choices this brief left open); never open that file whole (`tail -n 20`). Shared documents and lists get added lines only.
- No log line, error or answer holds a key, a token, a sealed value or a URL with a password. No hosted service is touched.
- A contract change follows docs/HOWTO.md "How to change a frozen contract": only the clause named here, `pnpm contract:record`, then its `- CONTRACT` line with `review: autobuild/reports/TS7ES02b.review.md`.
- Tests run beside the whole suite: own tenants, own databases (`regionScratch`, `twoRegions`), moved clocks instead of sleeps, no file over 20 seconds unless this brief says so. Long output goes to `.tmp/`. Stop every server you start.
- A migration committed by an earlier step is never edited: a repair is a new file. Your own may be edited inside this step only; then rebuild the local databases (docs/HOWTO.md "Add a migration").
- The report ends with `For docs:`, `For HUMAN_TODO:`, `For THREAT_MODEL:`, each filled or `none`.

## Done when
- The checks of a step inside a batch, each once, nothing heavy beside it, output in `.tmp/`: `pnpm test:contract packages/db/test packages/server/test/contract packages/records/test/contract packages/permissions/test/contract packages/config/test/contract packages/server-admin/test/contract packages/blocks/test/contract`, `pnpm kpi:k1 --gate` (the isolation suite, all of it), `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0. A folder of these that is named again below needs no second run. The full `pnpm verify` is owed by batch B and proven by TS7ESVB: do not run it (this stands in place of builder rule 7). The report has the line `Full verify: owed by batch B` and no line that starts `Verify:`. A failing test your change cannot touch: run its file alone, note it under `Flaky:` with both results, then run the red command once more; when it is red again, stop and report BLOCKED
- snapshot-functions.test.ts: every kind and its parts at 0, 1, 1,000 and 1,001 rows; 4,500 members, one removed between two parts: every other one is in the set; `p_only` present and gone; `tokenHash` equals the SHA-256 the code computes, and no token, password, or admin or migrator credential is in any body; a tenant of another region or of the EU, also asked as `eu`, gives `removed`; kind `removed` of a tenant the region serves gives null; `databases` as `erp_admin` is refused; `usage` before and after a report; a body of 1,000 sessions stays under 900 KiB; a pending domain is in no body, and leaves it when it goes back to pending; `databases` for `na` has `ca1` (`twoRegions`); `provision_tenant` for a signup of `na` and of `ca`: the body has `setup` with the signup's id and nothing else, after `region_setup_put` the real one, with a new mark, and a second put changes nothing; for one of `eu` no row of `region_setups` and no mark; rolled back, or refused with `NO_DATABASE`: no tenant, no setup, no mark; a revocation noted for another region is not in `ids`; `presetName` with and without a preset, and 3123 runs in a database migrated from empty; `region_snapshot` has `provolatile = 'v'`
- a column added to `tenant_runtime` in a scratch database does not appear in the body
- `region_snapshot` of a tenant holds only that tenant's members, sessions and hosts, with a second tenant in the same database (title `regions: …`)
- `platform_api.region_snapshot` stands in `READ_FOR_A_REGION` of triggers.test.ts; what it reads that needs no mark gets its reason in `NO_TRIGGER` or `NO_COLUMN` (`usage_daily`, `region_usage_seen`, `region_revocations`, `region_setups` after its insert (`region_setup_put` marks by itself, and what is done is not sent), `platform.regions`, a new or deleted `auth.user`, ids that never change), a missing one is a trigger in 3123; every new function is in extras, `SURFACE` and the isolation inputs; tenancy §3 has a row per function with its `- CONTRACT` line; `pnpm test:contract packages/db/test/contract` exits 0
- `pnpm kpi:k1 --gate` exits 0 (with the functions of TS7ES02a)

## Out of scope
What a region reports back (TS7ES02c); the sender (TS7ES04).

## For the reviewer
- You did not see the work. Run the step's own test files and those your corrections touch, not the folders of the first "Done when" line, a `kpi:` command or the full `pnpm verify` (the gate runs the first two again after you, the batch's last step the third); instead `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- What does a client role that runs these functions learn beyond rows CF-1 to CF-10 of docs/THREAT_MODEL.md? Is the sealed credential more than `database_endpoint` gives it already? Compare the sessions body column by column with what `getSession` and `authenticate` read.
