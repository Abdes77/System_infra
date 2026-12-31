# TINB4S01 review

One problem found and fixed. Reviewed: commit 99acee9d2 only (the rest of the range is main).

Independence: the brief says not to read the builder's report before forming own findings. I printed
`autobuild/reports/TINB4S01.md` together with the brief in my first commands, so I had seen it before
I read the diff. The findings below come from the code and from runs of my own, but the second look
owed (`FABLE_OWED.TINB4.md`) should not count this review as fully blind.

## Fixed

1. **Medium, correctness: the CSV dry run refused lead files that the import accepts.** `status` is the
   first template field that is both required and has a default. The store gives the default before it
   validates (records.md 6.8); `dryCheck`, the dry run of `records.importCsv`, did not. Since this step
   a lead file without a `status` column got `status: required` on every row in the dry run, while the
   real import created the leads. Reproduced with a failing test first.
   - `packages/server/src/procedures/csv-import.ts`, `csv.ts`: `dryCheck` applies the store's own
     `applyDefaults` to a new row, after the locked and numbered values are dropped, as the store does.
   - `packages/records/src/index.ts`: exports `applyDefaults` and `ComputeContext`.
   - New `packages/server/test/csv/csv-dry-defaults.test.ts` (2 tests): dry run and import give the
     same answer for a lead without a status (created, `new`), with an empty one, with an unknown one,
     and without a name.
   - These product files are outside the step's "Owns"; the reason is a line in `docs/DECISIONS.md`.

## Not changed, for later steps

- **Low, for TINB4S04 and TINB4S07a: leads that exist before the upgrade have no `status`.** A default
  is given only on create, so their value is empty, not `new`. Updates of them still work (an update
  does not ask for a field it does not send). Read an empty status as "new": the filter that leaves out
  merged leads must keep leads with an empty status.
- **Low: `pending_values` can stay without a `writing_seq`.** The comment in 3630 says it is set "with
  it, and only with it", but no check holds that for `pending_values`; the brief lists checks only for
  `command_id` and `pending_base_version`. Not changed: the migration is applied and matches the brief.
  TINB4S07a must clear it itself, as its brief says.
- **Low, already in `docs/DECISIONS.md`: the role `viewer` reads `budget` of a lead**, while `amount`
  of a deal is hidden from it. The brief fixes the roles as unchanged. It stays open for a later step.

## Checked, no problem

- Tenant isolation: both tables start their key with `tenant_id`, are protected with forced row
  security, have no foreign key; client-role lines and `restore` kinds are there; tests write as
  `erp_client` and prove that another tenant cannot read, change, delete or add.
- 3630 and 3631 against the brief: every column, default, check, size and index; the outcome check
  keeps all ten values of 3621; the Drizzle descriptions match the SQL. The suggestion table has no
  column for a key value.
- `lead.json`: ids `...036309` to `...036319`, types, options, `merged_into` with `clear`; the map names
  existing fields and options; the seed does not load it. The ingest gives a new lead `new`.
- Tests: none weakened. The four test files changed outside "Owns" only add entries or pass on
  `defaultValue`.
- K4: `docs/KPI_LOG.md` has a run of this step with 1 failed request of 5115. The state file lists K4 as
  a flaky check of the gate, and single lost requests are logged on other tracks since 17 December. My
  run lost none.
- No duplicate of existing code, no copied file, no stub, no secret. No frozen contract file changed.

## Runs after the fix

- Full `pnpm verify`: 1500 files and 57636 tests passed; 26 files and 48 tests skipped, as in the
  builder's run. In it: `inbox-leads-tables.test.ts` 48 tests, 1.1 s; `crm-leads-upgrade.test.ts` 6
  tests, 0.1 s; `csv-dry-defaults.test.ts` 2 tests, 0.3 s.
- `pnpm db:migrate` twice, and twice with `--target test`: 0 files applied each time (both migrations
  were already applied here). `pnpm check:migrations`, `pnpm check:no-crm-code`: ok.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts`: 26 passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, tenant tables covered 98 of 98.
- `K4_STEP=TINB4S01 pnpm kpi:k4 --gate`: exit 0, 0 failed of 5116; 3630 and 3631 held to step 4. These
  two runs updated `autobuild/kpi.json` and `docs/KPI_LOG.md`.

Verify: exit 0 in 1552 s
