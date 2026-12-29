STATUS: DONE

# TS7BS09 · The region of a new tenant

New: migration `packages/db/migrations/platform/3111_provision_tenant_region.sql` and `packages/db/test/regions/placement.test.ts` (19 cases). Changed: `packages/server/src/regions/offered.ts`, the two region tests, `docs/contracts/tenancy.md` §3 with its record, `docs/DECISIONS.md`.

Verify: exit 0 in 1161 s

## Done when

1. `pnpm verify`: one full run to its end, nothing beside it: "Tests 60116 passed | 48 skipped", `verify: ok in 1160.6 s`, exit 0 (.tmp/ts7b-verify.log).
2. `pnpm test packages/db/test/regions/placement.test.ts`: 19 passed. Covers every placement case the brief lists, with `paid`, `trial` and staff signups for `na` and for `eu`; the two waiting signups in both orders; `signup_set_region` during a provisioning, and also a provisioning during `signup_set_region`; and the body in the catalog.
3. The same file: a change of `platform.databases.region` is refused for `migrator` and `admin`, also together with another column; another column alone and the same region pass.
4. `signup.start` and `tenants.create` with `na` open:
   - No database, a closed one or a draining one: `region_closed`, no signup row, for staff no user, one line `regions.no_database {"region":"na"}` over all cases. For `signup.start` also a registry that cannot be read (EXECUTE revoked).
   - With an accepting one: `signup.start` as before. `tenants.create` gets past the region check and places the tenant on `na1`, but the call does not succeed in this test (see Deviations 1).
5. The other commands, each exit 0:

   | Command | Passed |
   | --- | --- |
   | `pnpm test:contract packages/db/test/contract/platform-api.test.ts` (file unchanged) | 1011 |
   | `pnpm test packages/db/test/security` | 88 |
   | `pnpm test packages/server/test/security/F-02-branding-set.test.ts` | 2 |
   | `pnpm test packages/db/test/registry/placement.test.ts` | 16 |
   | `pnpm test packages/db/test/portal-domains.test.ts packages/db/test/platform` | 182 |
   | `pnpm test packages/server-admin/test/tenants/region.test.ts packages/server/test/signup` | 57 |

   After these runs only one comment in the two region tests changed; the full verify ran after that.
6. `pnpm db:migrate` twice in a row: exit 0, "migrate: ok, 0 file(s) applied" both times (3111 was applied to `erp_dev` by the run before).
7. `node tools/checks/frozen.mjs`: "frozen ok: 53 frozen files match the manifest". The CONTRACT line for `docs/contracts/tenancy.md` and four TS7BS09 lines (no trigger for the region and why; the fixed region; the order and source of the two checks; the row nothing connects to) are at the end of docs/DECISIONS.md.

Flaky: none

## For the reviewer

- `diff` of 2004 and 3111: in the function one statement differs, `v_region := v_signup.region;`. The header comment is new and the fixed-region trigger is added below the grants.
- Tried: the 2004 body put back into the scratch database makes 12 of the 19 cases of placement.test.ts fail, the catalog case among them. The test file was restored afterwards.
- `git grep` found no newer `provision_tenant` than 2004 before this step.
- The helper `databaseOfNa` is in both region tests, as their helper `open` already was.

Deviations:
1. The accepting `na` database of the two API tests is a registry row nothing can connect to, as the brief says. So provisioning into `na` stops after `provision_tenant`. The staff case that expected 200 for `na` and ` NA ` now does so for `eu` and ` EU `. A new case asserts for `na` and ` NA ` that the answer is not 422, that the signup is `na` and `provisioned`, and that the tenant is on `na1`. The successful answer and the finished workspace are not covered until TS7BS12's provision.test.ts. In the server file the existing assertions did not change; there the paid and the trial signup for `na` also end without a finished workspace.
2. `DATABASE_REGION_FIXED` is not in the platform error codes of `packages/db/src/platform-api.ts`: no function of `platform_api` updates that column.
3. `regionsOffered` checks the hosting project first, so a region that lacks both logs only `regions.hosting_missing`. The registry is not read while only `eu` is left.

Until TS7BS12 a real `na` signup would be placed but its workspace not finished. `na` stays closed (3110), so nobody can make one.

Skipped: none. K4 was not run, as the brief says: it is the gate's.

Reuse (rule 14): no search, nothing generic. Reused: `regionScratch`, `pollUntil`, `withConn`, `databases_list`.

UI deferred: none

For docs: ARCHITECTURE section 12 or 18: `provision_tenant` (migration 3111) takes the tenant's region from `platform.signups.region`, and `platform.tenants_place` picks the database in it or raises `NO_DATABASE`. HOWTO: a migration that replaces `provision_tenant` starts from the body of 3111 and keeps `v_region := v_signup.region;`. RUNBOOK: the log line `regions.no_database {"region":"<id>"}` (once per process and region) means that an open region has no `shared`, `active`, accepting database, or that the registry could not be read; the region is not offered until it has one. A database registered in the wrong region cannot be corrected (`DATABASE_REGION_FIXED`): set its state to `retired` with `pnpm db:databases set` and add it under a new id.
For HUMAN_TODO: none
For THREAT_MODEL: a tenant is placed only in the region its signup stored, read under the signup's row lock; a database's region cannot be changed by any role through an update while the trigger `databases_region_fixed` is there.
