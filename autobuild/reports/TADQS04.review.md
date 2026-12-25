# TADQS04 · Review

The table, its protection and its tests were right. One gap was closed: five checks were added to migration 4195.

## Found and changed

1. **Medium, rows that no line of "States" makes could be stored.** The builder named them and left them out, because the brief settles the checks. The brief's own review question asks for "nothing that no line allows", so the ones that follow without doubt from TADQ-common section 3 are now in 4195:

   | Check (`ads_business_profiles_...`) | Refuses | Lines |
   | --- | --- | --- |
   | `ready_facts` | `ready` without facts | R1, T4 |
   | `choose_candidates` | `choose` without candidates, or with a cursor | L3, T5 |
   | `state_location` | `lost` with a location, `closed` without one | R5, C1, R2 |
   | `facts_location` | facts without a location | R1, R7, "drop" of L5, C1, C5 |
   | `candidates_location` | candidates beside a location | L1 to L3, `choose` of TADQS08 |

   Each has a test that refuses the bad row by the check's name, and a test takes the least row of each state. The description in `schema/tenant.ts` follows. A line at the end of `docs/DECISIONS.md` replaces the builder's.

Changed after the full run: packages/db/migrations/tenant/4195_ads_business_profiles.sql, packages/db/src/schema/tenant.ts, packages/db/test/ads-business-profiles.test.ts

Tests changed because the rows they stored are now refused: "each state with neither facts nor candidates nor times" became "the least of each state"; the test of a JSON `null` and that of the required columns got valid rows otherwise. "facts in choose" now meets `choose_candidates` first, because PostgreSQL reports the first name; such a row always breaks two checks.

No frozen contract file, frozen case or plan file was changed.

## Decided against

- **A code in `lost` and `failed`.** The lines always write one, and I had the check in. The frozen case `state-t1-lost` starts from a `lost` row without a code, so it would have refused a frozen row. The check went, not the case.
- **`missing_at` only with a location.** See the note for TADQS08 below.
- **`error_code` null in the other states, and the inside of `facts` and `candidates`.** The lines do not settle the first for `listing` and `choose`; the second is the work of `facts.ts` and the job.

## The migration was edited after its commit

4195 is already on `origin/claude/final-build-tadq` (commit ab84605d79), not in `main` and in no hosted database; the task allowed this edit. The runner refuses a changed migration (`MigrationChangedError`), so any other database that already took the old text needs the table and its line in `meta.schema_migrations` dropped first. Here that was done in `erp_dev`, `erp_test`, `erp_test_tenant`, `erp_test_tenant_b`, `erp_multi_a`, `erp_multi_b` and `erp_moved_tenant`, which then took the new text. In `erp_rehearsal` the table was dropped and not made again: the rehearsal rebuilds that database itself.

## Also checked

- Columns, defaults, sizes, `protect`, no foreign key, `keep` with its reason, counts 65 and 63, the one line in `client-role.extras.json`, `defineConnectionUse` with U-10c: as the brief says.
- Isolation: tenant B reads, changes and deletes nothing of A, and can neither write a row for A nor give its own away.
- Frozen cases: 186 rows built from `states.json` and `attacks.json` (the start rows, and the expected rows laid over them) were put into a copy of the table with its checks. All were stored. The script was not kept.
- Sizes: `jsonb` prints a space after `:` and `,`; the settled 60,000 and 30,000 leave room for it.

## For later steps (nothing changed here)

- TADQS05, TADQS06, TADQS08: the state and what belongs to it go in **one** `update`. Setting `facts` null in `ready`, or `candidates` null in `choose`, without the new state is refused, and then the old copy would stay. The cases of T4 and T5 cover it.
- TADQS08: `refresh` with the same connection makes `not_verified` a `listing` without a location, and its brief does not say that `missing_at` is cleared. After R4 in `not_verified` it is set, and would then stand without a location. It should be cleared there.

## Runs

- `pnpm db:migrate`: exit 0, `applied tenant/4195_ads_business_profiles.sql to erp_dev`; a second time exit 0, `0 file(s) applied`
- `node autobuild/steps/tadq-checks.mjs tests - packages/db packages/server/test/connectors/uses.test.ts packages/server/test/isolation/connection-uses.test.ts`: 170 files, 4252 tests passed, `tadq-checks tests: ok`
- With `ERP_TEST_ENV=split`, the two test files of the table and `uses.test.ts`: 3 files, 165 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`
- `pnpm verify`, whole, on the changed code: exit 0 in 2860 s, 2495 test files, 106464 tests, 106401 passed, 0 failed, 63 skipped. `TADQS04.verify.json` is still the builder's run.
- `node autobuild/steps/tadq-checks.mjs scope TADQS04`: ok
- Not run: `pnpm kpi:k1 --gate` and `pnpm kpi:k4 --gate`, which the gate runs. K4 last ran with the old text of 4195.
