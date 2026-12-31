# TS7BS09 · Review

One gap in the tests closed; no source, migration or document changed by this review.

## Found

1. **Minor, fixed.** No test proved the `kind = 'shared'` condition of `regionsOffered`: without it, `na` would be offered while its only accepting database is one customer's dedicated one, and a visitor could pay and then meet `NO_DATABASE`. packages/server/test/signup/region.test.ts now has that state in the case "none, closed, draining, dedicated or an unreadable registry"; its helper `databaseOfNa` sets the row back to `shared`. With the condition taken out of offered.ts the case fails; offered.ts was put back.
2. **Note, not changed (this step's brief leaves it to the moment between the two checks).** When the last database of a region closes between the region check of `tenants.create` and `provision_tenant`, the call fails with `NO_DATABASE` and the staff signup stays `paid`, so it holds the name until it is provisioned or removed. Any other failure of `provision` before the tenant row exists already leaves the same. Worth a look in TS7BS12, which owns `provision`.

## Frozen contract file changed by the step

- `docs/contracts/tenancy.md`: only §3, row `provision_tenant`, only the clause the brief names, with its wording. The sha256 of the file equals the one in docs/DECISIONS.md and tools/contract-frozen.json. Accepted.

## Checked

- **The body.** `diff` of 2004 and 3111 from `create or replace function` on: one statement differs (`v_region := v_signup.region;`), then the new trigger follows the grants. No migration newer than 2004 other than 3111 replaces `provision_tenant`. `security definer`, the search path, the revoke and the grants are the same.
- **A tenant in a region its signup did not choose.** Read and tested: the row is read `for update`, `signup_set_region` takes the same lock and refuses a provisioned signup, so either order gives the stored region; two signups of one address and name each use their own row; a repeated call returns before the insert; `tenants_place` never leaves the region it is given.
- **The tests can fail.** With the function of 2004 put back into the scratch database, 12 of the 19 cases of packages/db/test/regions/placement.test.ts fail, the catalog case among them; the file was restored.
- **Fixed region.** The trigger is invoker, has the search path and the revoke. A search of the repository found no code that updates `platform.databases.region`.
- **`regionsOffered`.** Conditions equal rule 3 of `tenants_place`; `eu` never depends on the registry; the log line holds the region id only. `databases_list` is reused.
- **Region tests.** `tenants.create` for `na` no longer asserts a 200, as the brief moves that case to TS7BS12; the new case asserts the signup's region and the tenant's region and database. No other assertion was loosened.
- No copied file, so no row for THIRD_PARTY.md. No secret in code or logs.

## Commands (each exit 0)

- `pnpm db:migrate` twice: 0 files applied both times
- After the change: `pnpm test` of packages/server/test/signup/region.test.ts, packages/db/test/regions/placement.test.ts and packages/server-admin/test/tenants/region.test.ts: 39 passed; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- Before the change, which touches one test file only:
  - `pnpm test:contract packages/db/test/contract/platform-api.test.ts`: 1011 passed
  - `pnpm test packages/db/test/security`: 88 passed
  - `pnpm test packages/server/test/security/F-02-branding-set.test.ts`: 2 passed
  - `pnpm test packages/db/test/portal-domains.test.ts packages/db/test/platform`: 182 passed
  - `pnpm test packages/server-admin/test/tenants/region.test.ts packages/server/test/signup`: 57 passed
  - `pnpm test packages/server/test/isolation/client-functions.test.ts packages/db/test/registry tools/db/databases.test.ts`: 140 passed (holds registry/placement.test.ts)

Not run: the full `pnpm verify` and the `kpi:*` commands, as the brief says (the gate runs them).
