# TSI1S04 review: Units

No changes needed.

## The brief's two questions

**Can TSI3 work on it without a changed migration? Yes, as far as the design says today** (read against part 44, sections 5.4 to 5.8, 6 and "Which version a unit gets").
- A tenant that moves has two rows in one trial: the versions of the two arms have different numbers, so the primary key holds both, and the unique rule allows one row per arm. A second row of the same arm with another number is refused; the design ends a trial when the version in use changes, so none is needed.
- The unit's own row in the open trial is found by the first three columns of the primary key. A unit that ran before the trial starts a new row on either side, because `trial_id` is in the key.
- A row with a real trial id and no arm is allowed. That is right: tenant number one is placed and not drawn, and a unit that came while the draw was closed is not counted.

**Do the indexes serve a tenant with a million rows? Yes.** Measured in a scratch database (dropped afterwards), 1,000,000 rows of one tenant in two keys and 100,000 of 90 others, as `erp_client` with row security on:

| Read | Index | Rows | Time |
| --- | --- | --- | --- |
| one UTC day of one key | `began_idx` | 3,783 | 2.9 ms |
| newest row of one unit | primary key | 1 | 0.08 ms |
| days of the rows written in the last 15 days | `updated_idx` | 93,241 | 199 ms |
| rows older than 180 days, 1,000 at a time | `old_idx` | 1,000 | 0.5 ms |
| the same, none there | `old_idx` | 0 | 0.02 ms |

The third index `(tenant_id, began_at)`, which section C does not name, is justified: the retention names no key, and it also reaches rows of an automation that no longer exists.

## Also checked

- Every column, default, check, key and index against section C; the checks added beyond it (`key` length, `share` 0 to 100, `tokens`, `figures` an object of at most 4,096 bytes) refuse nothing the contract or `defineAutomation` (at most four figures) needs.
- Isolation: row security is enabled and forced, the grants in the catalog equal those of `assistant_files` and `knowledge_crawl_pages`. Another tenant and no tenant read, change and delete 0 rows and get 42501 on insert, for `erp_client` and `erp_admin`.
- The tests: each bad value is asserted by the name of its check, so none passes because of another one; values at the limits are stored; the Drizzle definition is compared with the catalog. The count in `tenant-tables.test.ts` only grew by the new entry.
- Restore kind `keep` with its reason; the line in `client-role.extras.json`; no file outside "Owns" but the build's own.

## For later steps (nothing wrong here)

- S07, units whose figure is due and missing: 4 ms for 200 of them here. When none is missing, the query reads the tenant's rows of up to 180 days (81 ms here, a parallel scan of the table). That fits the job's 5 seconds; no index can cover it, the figure keys are data.
- S06: the table does not refuse a quiet reason that is there twice, or a null in `quiet`. The writer adds each reason once, as rule 9 of S06 says.

## Commands

- `tsi1-checks.mjs tests` with the brief's four files: `43 tests passed in 4 files`, `tsi1 tests ok`.
- `tsi1-checks.mjs split packages/db/test/automation-units-table.test.ts`: `29 tests passed in 1 files`, `tsi1 split ok`.
- `tsi1-checks.mjs static`: typecheck (from the cache), lint and check exit 0.
- `pnpm db:migrate`: 0 files applied.
- Not run, as the common rules say for reviewers: the full `pnpm verify`, and what is marked (gate). No code changed, so the builder's stamp still holds.

Frozen files changed: none.
