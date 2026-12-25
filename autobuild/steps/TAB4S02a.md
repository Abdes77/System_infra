# TAB4S02a · The tables of the proposals

## Outcome

Four tables hold what the AI proposes, in the platform and in each tenant, what the questions cost, and whether and how much may be asked. A tenant's proposals are protected, restored, exported and deleted like its tests.

## Read

- autobuild/steps/TAB4-common.md; docs/HOWTO.md, "Add a migration" and what it says of a tenant table
- packages/db/migrations/platform/{4300_experiments,4304_experiments_repairs}.sql, packages/db/migrations/tenant/4301_tenant_experiments.sql: the exemplar
- packages/db/src/{tenant-tables.ts,schema/platform.ts,schema/tenant.ts}, packages/db/test/{tenant-rows.ts,client-role.extras.json,experiments-tables.test.ts,tenant-tables.test.ts}
- packages/server-admin/src/restore/outside.ts, packages/server-admin/src/lifecycle/delete.ts (lines 200 to 230)

## Owns

- packages/db/migrations/platform/4330_experiment_proposals.sql, packages/db/migrations/tenant/4331_tenant_experiment_proposals.sql; packages/db/migrations/platform/4332_experiment_proposals_checks.sql, packages/db/migrations/tenant/4333_tenant_experiment_proposals_checks.sql
- the lines of these tables in the files above; packages/db/test/experiment-proposals-tables.test.ts

## Interfaces

- `platform.experiment_proposals`: `id` uuid pk; `kind`, `subject` with the checks of `experiments`; `state` in `due asking written refused too_few waits started declined`; `sha256` (64 hex, null until a version that fits); `versions` jsonb null, a list of two objects as in `experiments`, `ref` null until `prepare`; `reason` at most 1,000 characters; `codes text[]` default `{}`, each `^[a-z][A-Za-z0-9_.:]{0,79}$` (capitals too: `price_floor:EUR` is the code of a limit per currency; a case stores it), at most 40; `forecast jsonb`; `amounts jsonb`; `test_id` uuid; `test_rev` int null (the draft's `rev` that staff were shown); `waits_since` timestamptz null; `model`; `requests`, `input_tokens`, `output_tokens` int default 0; `cost_micro_usd` bigint default 0, not below 0; `holder` uuid and `lease_until`, both set exactly in `asking`; `asked_at`; `decided_by` uuid (a staff member); `enter_after` timestamptz null (only in `written`: not entered before it; null: at once); `rev` int default 1; `at` and `updated_at`.
  Unique `(kind, subject, sha256)`; unique `(kind, subject)` where the state is `due`, `asking`, `written` or `waits`; unique `(test_id)` where not null. Checks: `asked_at` is set in every state but `due`; `waits` and `started` have a `test_id`; `waits` has a `test_rev`; `waits_since` is set exactly in `waits`. The comment of the table says: platform kinds only, a tenant's words never.
- **Second try (4330 and 4331 are committed and stay as they are).** The tables, tests and lists of the first try are in the tree and were read independently; keep them. 4332 (platform) and 4333 (tenant) change two checks, with the same change in both drizzle schemas:
  - new `experiment_proposals_version_check` (and its tenant name): `state in ('due', 'asking', 'refused') or (sha256 is not null and versions is not null)`. An answered proposal without its version blocks its subject for 30 days, and the unique rule on `sha256` does not see it.
  - `experiment_proposals_codes_len` is dropped and made again as `octet_length(codes::text) <= 4096`, the bound of `experiments.waived`, in place of "at most 40": a floor and a cap for each of 20 currencies are 41 codes already.
  - experiment-proposals-tables.test.ts: line 209 takes a row without a version only as `refused`; the pairs of states at line 303 get a hash each; a bad row for the new check, and one of 4,097 octets; 42 codes are taken.
- `tenant.experiment_proposals`: the same with `tenant_id` first in the key and every index, `tenant_fn.protect`, manifest `{ restore: 'keep' }`.
- `platform.experiment_ai_use`: pk `(month, kind)`, `month` as `YYYY-MM`; `scope` in `platform`, `tenant`; `calls`, `input_tokens`, `output_tokens`, `cost_micro_usd`, all bigint default 0 and not below 0. `cost_micro_usd` holds reserved amounts too.
- `platform.experiment_ai_settings`: `id` pk, only `one`; `on` default true; `month_most_micro_usd` bigint default 50,000,000, between 0 and 10,000,000,000; `rev`; `updated_at`. The migration inserts the row.
- `erp_admin` may read, insert and update the three platform tables, and delete rows of `platform.experiment_proposals` alone (rows that were `due` and never asked). `erp_client` gets no right on them. On the tenant table both roles hold the default verbs without DELETE, as the frozen catalogue tests expect them of a tenant table; each right stands in client-role.extras.json.

## Done when

- `pnpm db:migrate`, then `--target test` and `--target split`, exit 0; a second run changes nothing
- the new test proves every check and unique rule above with a row that is refused and one that is taken, and two unanswered proposals of one subject written at once: one wins. Everything this test writes into the settings, the use and the platform's proposals is rolled back; only the winner of the pair is committed, and the test reads nothing of it afterwards: later files of this track empty these tables (TAB4S02b)
- `TAB4 attack 3: …` the client role reads and writes none of the three platform tables; a tenant's row is not seen, changed or moved by another tenant
- deleting a tenant leaves none of its proposals (extend packages/server-admin/test/export-delete/** by a case); none of the three platform tables names a tenant, so none goes into `RESTORE_OUTSIDE`, and a test says so by their columns
- `pnpm test packages/db/test packages/server-admin/test/restore packages/server-admin/test/export-delete` passes; `pnpm check:migrations` and `pnpm check:frozen` exit 0, and no contract file changed. If one of them must change after all: its record line with clause and reason in docs/DECISIONS.md and `pnpm contract:record`, and `Frozen: <full path>` in the report for the reviewer
- docs/DECISIONS.md, section `## Final build, track TAB4`: that a tenant's proposals have a table of their own (the spec names only the platform's); the default of 50 dollars
- the three phases and one full `pnpm verify` exit 0 (it covers the stories of TAB4S01 too)

## For the reviewer

An independent review of a change to tenant isolation: list every changed file under packages/*/test/contract and docs/contracts by full path, or write that there is none.

## Out of scope

- Any code that reads or writes the tables (TAB4S02b, TAB4S05b), a function of `platform_api` (none, see the common page).

## The gate

These commands and no others, from the repository root, in this order:

- `pnpm db:migrate && { pnpm db:migrate --target test & a=$!; pnpm db:migrate --target split & b=$!; wait $a && wait $b; }`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '3' packages/db/test packages/server-admin/test/restore packages/server-admin/test/export-delete`
- `pnpm check:migrations`
- `pnpm check:frozen`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '## Final build, track TAB4'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S02a`
- `node autobuild/steps/tab4-checks.mjs report TAB4S02a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Frozen:'`
