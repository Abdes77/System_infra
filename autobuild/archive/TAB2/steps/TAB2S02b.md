# TAB2S02b · Migrations 4310 and 4311: the tables of totals

Needs in the tree: track TAB1 (as far as the chain session named a commit), merged at the head the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S04b`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

`platform.experiment_totals` and `tenant.experiment_totals` hold the figures of a test per goal, stage, version and source, in both homes with the same shape and the protection each home needs. No review follows this step: TAB2S09 reviews it.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, section "Totals"
- docs/HOWTO.md: "Add a tenant table"
- packages/db/migrations/platform/4300_experiments.sql and tenant/4301_tenant_experiments.sql (the look of a table in both homes, rights, constraint names)
- in packages/db: src/schema/platform.ts and src/schema/tenant.ts around `experimentEvents`; src/tenant-tables.ts, test/tenant-rows.ts, test/tenant-tables.test.ts and test/client-role.extras.json around `experiment_events`; test/experiments-tables.test.ts lines 1 to 120

## Owns

- packages/db/migrations/platform/4310_experiment_totals.sql, packages/db/migrations/tenant/4311_tenant_experiment_totals.sql, packages/db/test/experiment-totals.test.ts (new); added lines in the lists above, directly after TAB1's

## Interfaces

- Columns, both homes: `test_id uuid`, `goal text` (1 to 80 characters), `stage int` (at least 1), `version text` (`a` to `d`), `source text` (1 to 60), `n bigint`, `sum numeric`, `squares numeric`, `hits bigint`, `seq bigint` default 0, `updated_at timestamptz`. Primary key `(test_id, goal, stage, version, source)`, in the tenant with `tenant_id` first. Checks: `n >= 0`, `hits between 0 and n`, `sum >= 0`, `squares >= 0`, `seq >= 0`. No foreign key. An index `(test_id, source)` only if TAB2S04b's update by source needs one the key does not give: show the plan.
- **`numeric`, not a float**: money in minor units adds up exactly. A `numeric` that is not finite (`NaN`, `Infinity`) is refused by a check.
- The migrations name no table of 4300 or 4301 (they apply before or after them); the ids are the tests' ids.
- Rights: `erp_client` nothing on the platform table; both app roles the four verbs on the tenant's, under `tenant_fn.protect`.
  TAB1 lists the rights of every platform table named `experiment*` in `EXPERIMENT_TABLE_RIGHTS` (`packages/db/test/experiments-functions.test.ts`); a table without a line fails there. This step owns one added line in that map for its platform table: no rights.
- `TENANT_TABLES`: `experiment_totals` is `keep`, with TAB1's reason (what happened outside is not rewound). `packages/db/test/tenant-tables.test.ts` counts the tables of each kind: raise the two numbers by one and name the table beside TAB1's.
- `platform.experiment_totals` names no tenant (a `source` may be a tenant's id as text for the automations of part 44): no entry in `RESTORE_OUTSIDE`. Say in a comment why a deleted tenant's source row stays: it is a sum, and the test's figures must not change afterwards.

## Done when

- the three `pnpm db:migrate` commands exit 0, a second time too with nothing to apply; `pnpm check:migrations` and `pnpm check:frozen` exit 0
- `experiment-totals.test.ts`: each check with a value that breaks only it; both homes compared column by column with the Drizzle definitions; a sum of 10,000 amounts of 17 digits is exact; `erp_client` refused on the platform table; another tenant sees and changes nothing; `purge_tenant` removes the tenant's rows
- `pnpm test packages/db packages/server-admin/test/restore packages/server/test/isolation/tables.test.ts packages/server/test/isolation/client-role.test.ts` and `pnpm test:split packages/db/test/experiment-totals.test.ts` pass
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Writing totals (TAB2S03a, TAB2S03b, TAB2S04b); any function for the client role.
