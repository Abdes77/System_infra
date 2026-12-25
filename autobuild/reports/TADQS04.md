STATUS: DONE

# TADQS04: The table

`tenant.ads_business_profiles` exists (`packages/db/migrations/tenant/4195_ads_business_profiles.sql`): one row per tenant, protected with
`tenant_fn.protect`, with the settled columns and ten named checks. It has its entry in `TENANT_TABLES` (`keep`), its row factory, its description
in `schema/tenant.ts`, the client role's line in `client-role.extras.json`, and its `defineConnectionUse` line at the end of `uses.ts`.

## Done when

1. **Every check refuses its bad value and takes the good one at its limit, in every tenant database; isolation; a second row is refused.** Holds.
   `packages/db/test/ads-business-profiles.test.ts`, 77 tests. Each refused value is compared with the name of the one check it breaks. The size
   limits are tried at the byte (65,536 and 65,537; 32,768 and 32,769), also with letters of two bytes. Tenant B reads, changes and deletes no row
   of A, cannot write a row for A and cannot give its own row away; after B deletes with no condition, A's row is as before. A second row of a
   tenant is refused (23505). The tests loop over `tenantDatabases()`. Run with both targets:
   ```
   npx vitest run packages/db/test/ads-business-profiles.test.ts packages/db/test/tenant-tables.test.ts
    Test Files  2 passed (2)     Tests  85 passed (85)
   ERP_TEST_ENV=split npx vitest run <the same two> packages/server/test/connectors/uses.test.ts
    Test Files  3 passed (3)     Tests  157 passed (157)
   ```
2. **`pnpm db:migrate` exits 0, also a second time.** Holds: `applied tenant/4195_ads_business_profiles.sql to erp_dev`, `ok, 1 file(s) applied`,
   exit 0; then `ok, 0 file(s) applied`, exit 0.
3. **`node autobuild/steps/tadq-checks.mjs tests - packages/db packages/server/test/connectors/uses.test.ts packages/server/test/isolation/connection-uses.test.ts`**: exit 0.
   ```
   Test Files  170 passed (170)
        Tests  4244 passed (4244)
   tadq-checks tests: ok
   ```
4. **gate:** `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate`: not run by me; the gate runs them (TADQ-common, 1.5).
5. **`node autobuild/steps/tadq-checks.mjs scope TADQS04`**: exit 0, `scope: 10 changed files looked at`, `tadq-checks scope: ok` (run before this
   report was written).
6. **Typecheck, lint, check and the full run.** `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0. The full run,
   `node autobuild/steps/tadq-checks.mjs full TADQS04`:

Verify: exit 0 in 2979 s (2495 test files, 106456 tests)

   Of these tests 106393 passed and 63 were skipped; none of the skipped ones is in a file of this step.

## For the reviewer

- **Can every line of the table "States" be stored?** Yes. The test writes and reads back a row for each line that leaves a shape of its own (new, L1 to
  L5, R1 to R5, R7, C1, C5, T4, T5); the other lines write nothing or only times. I also compared the frozen rows of `states.json` and
  `attacks.json` with the rules for facts and candidates, by a script that was not kept and did not use the database: none breaks them.
- **Is there anything that can be stored and that no line allows?** Yes, some. The brief settles the checks, so I added no others. The table still takes
  `ready` without facts, `lost` with a location, and `choose` with a cursor or without candidates; the inside of `facts` and `candidates` is not
  checked either. None of these holds facts or candidates without their time or in a wrong state. If one should be refused by the table, it has to
  go into 4195 before it is on `origin`. A line in `docs/DECISIONS.md` says so.
- PostgreSQL looks at checks in the order of their names, not of the file. The type checks end in `_object`, so they come before `_size` and `_state`.
- A JSON `null` in `candidates` or `facts` is refused (it is no object): a writer must send SQL `null`.
- The sizes count the bytes of `jsonb` as PostgreSQL prints it, with a space after each `:` and `,`, so a little more than `JSON.stringify`. The
  settled limits of 60,000 and 30,000 leave room for that.

Rule 14: no search, the table is platform-specific (tenant isolation); reused `tenant_fn.protect`, `tableUse`, the test helpers of `packages/db/test/contract/support.ts` and the pattern of `schedule_calendars` and `assistant_files`; nothing was copied from outside.

Provides: table `tenant.ads_business_profiles`; `adsBusinessProfiles` in `packages/db/src/schema/tenant.ts`; the row factory `tenantRows.ads_business_profiles` (state `ready`, facts, every time, `missing_at` set); connection use `advertising_business_profile`.

Deviations: none from the brief. Beyond it, U-16 in `uses.test.ts` also names the new table, and U-10c also checks another workspace and another connection.

Skipped: nothing; the step has no live check.
