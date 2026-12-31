STATUS: DONE

# TIMPL1S03: Tables and functions

Verify: red only in the attack cases
Verify time: 1516 s
Attack cases changed: none
Lock order: 1. `platform.intake_profiles_lock()` (one transaction advisory lock), 2. the tenant's row, 3. the offer, 4. the profile, 5. the other offers behind it. `withdraw` takes all five in this order and reads each in a statement after the lock, so it sees what the transaction before it committed; S04 calls the helper first in `publish`, `reject`, `rename` and `retire`; `deleteTenant` takes it before it deletes the offers and then the tenant's row. `intake_profile_offer` does not take it: it locks only its own tenant's row and inserts, and it never waits for the advisory lock, so it closes no ring.

## Done when

- **`pnpm db:migrate` applies 4030; `pnpm test packages/db` passes, with every title start of item 7.**
  `migrate: applied platform/4030_intake_profiles.sql to erp_dev`, the same with `--target test` for `erp_test`. `pnpm test packages/db`: 108 files, 2,991 tests passed.
  `timpl1-checks.mjs cases passed packages/db/test/intake-profiles-tables.test.ts ...`: 19 cases passed, ok (`names no tenant:` 1, `refused:` 6, `same id:` 2, `withdrawn first:` 3, `closed workspace:` 1, `size:` 1, `wrappers:` 2, and three more).
- **Cases 18, 20, 22, 25, 26 and 37 of the platform file pass; the K1 files and `restore/outside.test.ts` pass.**
  `cases passed packages/server/test/isolation/intake-profiles.test.ts ...`: 17 cases passed, ok. `pnpm test` of `platform-api`, `client-functions`, `definer-temp-types` and `restore/outside`: 4 files, 609 tests passed.
- **The full verify fails in `packages/server-admin/test/intake-profiles/attack.test.ts` and in no other file.**
  `.tmp/timpl1/TIMPL1S03.log` ends with `exit 1`; the kept JSON has 1,623 files (26 skipped by the suite's own settings), 64,137 tests passed, 21 failed, all in that file: the staff procedures are not there until S04.
- **The report has `Lock order:` and `Attack cases changed:`; the decisions are written; typecheck, lint, check pass.**
  Above; 13 lines `- TIMPL1S03:` at the end of `docs/DECISIONS.md`; one row `CF-8 (TIMPL1S03)` in `docs/THREAT_MODEL.md`. `timpl1-checks.mjs static`: typecheck, lint and check ok. `kept TIMPL1S02 ...`: ok.

## What was built

- `packages/db/migrations/platform/4030_intake_profiles.sql`: the two tables, the four functions, the lock, and two helpers of the table checks (`platform.intake_signatures_ok`, `platform.intake_headers_ok`), granted to `erp_admin` by name and refused to `erp_client`.
- Types, codes, wrappers and drizzle tables in `packages/db/src/{contract,platform-api,schema/platform}.ts`; the two lines of leaving in `delete.ts` and `restore/outside.ts`.
- Isolation wiring as item 6 lists it; the new test file `packages/db/test/intake-profiles-tables.test.ts`.

Deviations:
- The function and the table checks ask the same two helpers, so the limits stand once. The helpers read the elements with `unnest` instead of `array_position(x, null) is null`: a null element is refused and an array of two dimensions gives false, not PostgreSQL's own error.
- A little stricter than the brief: the tables also refuse a signature that stands twice, a profile's body that is no object, and a version below 1.
- The own case of `intake_profiles_by_signature` in `platform-api.test.ts` plants the profile with the offers of A and B behind it in a rolled-back transaction of the migrator and calls the function there; as `erp_client` it is then called once more and finds nothing. Case 22 of the attack file reads a planted profile as `erp_client`.
- `packages/db/test/intake-profiles-tables.test.ts` uses the helpers of `packages/server-admin/test/intake-profiles/support.ts` and `edgeBody` of S01, unchanged.

Known and left as the brief says: a tenant with 200 remembered withdrawals gets `TOO_MANY_OFFERS` for an id nobody has and nothing for an id of another tenant, so it could tell that a random UUID it already holds is taken.

Not run: `pnpm kpi:k1 --gate` (`docs/HOWTO.md` suggests it; it is not in this step's gate). The isolation suite ran inside the full verify and passed.

Skipped: none; the step needs no account.

Rule 14 (existing code): no search; tenant isolation, permissions and glue of the platform only. Rule 16: no screen left out. Frozen files changed: none.
