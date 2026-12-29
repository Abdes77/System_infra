# Review of TS7BS17 · Repairs of the independent security review

One problem found and repaired. No critical or high finding is in the review, and none was found here.

## Found

1. **Low, repaired: F6 was only half closed.** Migration 3113 takes DELETE on `platform.databases` from `erp_admin`, but the role keeps UPDATE on every column, `id` included. Run on `erp_test` as `erp_admin` in a transaction that was rolled back: insert `zz1` in `na`, `update ... set id = 'zz1-gone'`, insert `zz1` in `eu` all passed. That is the end F6 describes: an id comes back in another region while a process remembers the old one without an expiry. No code of the repository changes an id.
   - Added `packages/db/migrations/platform/3114_database_id_fixed.sql`: a trigger refuses a change of `id` for every role (`DATABASE_ID_FIXED`), as 3111 does for the region. It is a file of its own because 3113 has already run on the local databases; the step's brief planned one migration.
   - Test: `packages/db/test/regions/placement.test.ts`, "migrator / admin: a row does not give its id away, so another region cannot take it (3114)".
   - One line in `docs/DECISIONS.md`.

## Checked, no change needed

- Every finding has its line (11 of 11). No finding is answered `wrong`.
- Tests fail without the repair. I took out 15 rules one at a time and ran the named test file; all 15 turned red:
  - F1: the region comparison of the health stage. F2: the lookup of an unlisted database.
  - F3: the refusals of `tenants.delete` and of the export's answer (`exportResponse`). The same refusal in the router's `tenantsExport` handler was not tried.
  - F7: both rules of `servedByMemory` and the worker's asking again. F8. F9.
  - F11: three guards of `tenant-db.ts`, both uses of `makes`, and the region of a hostname in `provision.ts`.
- Not tried by removal: F5 and the deploy command of F1. Their tests and fixtures were read and pass; the two new CI fixtures differ from `ci.yml` by exactly the missing line.
- F1: the EU's deploy is refused only by a readable `APP_REGION` that is not `eu`; messages hold no value.
- F3 and F4: the refusal comes before any write, in both procedures; `TS7B-F4` is in `autobuild/FINDINGS.md` and is the last name of `OPENING_WAITS_FOR`. `deleteTenant` has no other caller in the product.
- F7, the two choices the builder left to the reviewer: both are right. Keeping every named id while `databases_list` does not exist matches the pool guard. Checking the role on an undecided database reads the catalog only, and leaving it out would hide an unsafe role. The changed assertions follow the new rule and are not looser, except that a database known to be another region's is no longer role-checked, which the client is refused anyway.
- F7, a side effect that changes no verdict: with an unreadable list a regional deployment's readiness facts report a queue lag of 0 instead of the lag of the databases its environment names.
- F10 `left` is justified: `set.test.ts` ("counts the three names of this machine as this machine") uses a random password on `localhost`, so judging the login would need a changed test.
- No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row. No second implementation of something that exists was found.

## Commands

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after my change.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, 53 files.
- `pnpm test packages/db/test packages/server/test/isolation/regions.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/regions packages/server-admin/test/tenants tools/db/databases tools/regions`: exit 0, 174 files, 3,893 passed.
- Before that, also with `export-delete`, `tools/deploy`, `tools/standby/test/regions.test.ts`, the `ci-workflow` tests and `packages/jobs/test/region-databases.test.ts`: exit 0, 45 files, 665 passed.
- Not run, as the brief says: the full `pnpm verify` and the `kpi:*` gates. The builder's full run was before migration 3114.

For docs (TS7BS19, beside the builder's lines): HOWTO: the id of a database never changes (`DATABASE_ID_FIXED`, migration 3114). `docs/RUNBOOK.md` has no section "Open the North American region" yet, although `tools/regions/set.mjs` and `region-env.test.ts` name it.
