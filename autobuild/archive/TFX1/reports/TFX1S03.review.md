# TFX1S03 review

No changes needed.

What I checked:

- **Correctness of the rewritten statements** (`packages/permissions/src/server/org.ts`):
  - `closureMove`'s delete: `= any (array(...))` / `<> all (array(...))` selects the same rows
    as the old `in` / `not in`. `descendant_id` is never null, and an empty subtree deletes
    nothing in both versions.
  - The insert through two materialized CTEs is the same cross product as before.
  - `parentFactsOf` keeps the old order and codes of the checks: unknown_org_unit (the parent
    row is missing, so `archived` is null), then cycle (only on update; a self-parent is still a
    cycle through the self row), then too_deep (height counts only on update), then
    archived_org_unit.
  - Every sub-select filters on `tenant_id = $1`, so no tenant boundary is crossed.
  - The per-tenant advisory lock (`lockOrg`) is still taken before any read. Removing the
    separate `unitById(parent)` read therefore changes nothing for concurrent moves; the
    concurrent-move cycle case still passes.
  - `commitChange`'s audit and outbox path is untouched.
- **The reviewer's reproduction from the brief:**
  - I put back the old `org.ts` and `units.test.ts` and ran
    `pnpm test packages/server/test packages/db/test` (1971 passed).
  - The 500-operation case then took 20234 ms and 22764 ms.
  - I restored the new code. In the same database state the case took 3948 ms and 3852 ms, and
    47 of 47 cases passed.
- **The new test is honest:**
  - I put only the old delete statement back into the new `org.ts`.
  - The case "reads each set of closure rows once per statement…" then failed with closure
    scans of 49 and 151 loops. With the new statement it passes.
  - It runs in a rolled-back transaction (`inTenant` without commit), so it leaves nothing
    behind.
- **Guards:**
  - `owned`, `loosen` and `kept` for TFX1S03 exit 0.
  - The 500-operation case still has its title, `OPERATIONS = 500`, its seed, `timeout: 30_000`,
    `expectExactClosure(db)` inside the loop, and all 46 original cases.
- **Done-when commands:**
  - `pnpm verify` exited 0: 474 test files passed, 10 skipped; 19000 tests passed, 19 skipped.
  - The 20-run proof printed
    `units: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/permissions/test/org/units.test.ts (150 s)`.
  - `pnpm kpi:k1 --gate`: 0 leaks (565 cases). `pnpm kpi:k2 --gate`: 100% (6627 of 6627).
  - I did not run `units-full` again. The builder reported 4845 ms, and the full test run inside
    `pnpm verify` passed.
- **Scope and contracts:**
  - The step changed only `org.ts`, `units.test.ts`, its own `docs/DECISIONS.md` line at the
    end, and its report.
  - No migration and no frozen contract file (`packages/*/test/contract/**`,
    `docs/contracts/**`) changed.
  - Nothing was copied, so `THIRD_PARTY.md` needs no row.
  - `closureAdd`, `closureMove` and `parentFactsOf` are exported from `org.ts` only for the test;
    the package entry point does not export them.
