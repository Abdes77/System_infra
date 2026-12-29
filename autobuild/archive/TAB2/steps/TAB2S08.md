# TAB2S08 · Staff read the figures

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S09 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

Two procedures of the admin API: `experiments.report` (what the figures of a test say) and `experiments.forecast` (how long it needs). A tenant's figures are read inside the tenant, after the record that staff looked, and leave nothing on the platform.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-figures.md, section "The report"
- packages/api-contract-admin/src/contract.ts: the group `experiments`; packages/server-admin/src/procedures/experiments.ts whole (how `get` handles a tenant's test: `noteStaffRead`, the actor, the errors); src/audit.ts (`READ_ONLY_PROCEDURES`)
- packages/server-admin/src/experiments/{report,baseline}.ts, packages/server/src/experiments/{tenant-report,tenant-baseline,baseline}.ts
- packages/server-admin/test/experiments/procedures.test.ts (TAB1's), packages/server-admin/test/coverage.test.ts lines 80 to 160

## Owns

- added procedures in contract.ts and procedures/experiments.ts, two names in `READ_ONLY_PROCEDURES`; packages/server-admin/test/experiments/figures-procedures.test.ts (new); added names in the tests that list procedures or matrix rows

## Interfaces

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `experiments.report` | `experiments.read` | `{ testId, tenantId? }` → `{ report: TestReport, figures: TotalRow[] }`; `figures` per goal, stage and version, summed over sources, with `:uncut` and `:missing`; the names of sources are not told, only how many |
| `experiments.forecast` | `experiments.read` | `{ testId, tenantId? }` → `{ stored: StoredForecast \| null, now: StoredForecast \| null }`; for a draft `now` is worked out with `baselineOf` or `tenantBaselineOf`; for a started test only `stored` |

- Both name the feature `admin.core`, as the group does. For a tenant's test `noteStaffRead(tenantId, staff)` is awaited before anything of the tenant is read; when it throws, the answer is an error and holds nothing of the test. No tenant figure is written to the staff audit, a log or an error.
- `ExperimentError` is mapped by the function TAB1's file already has. Amounts go out as whole minor units with the goal's currency from the test itself.
- No screen: two `Screen:` lines in the report, "The figures inside *One test*" with `experiments.report` and with `experiments.forecast`.

## Done when

- `node autobuild/steps/tab2-checks.mjs named "a tenant's figures are read in the tenant|a failing record answers nothing|a role without experiments.read|the forecast of a draft" packages/server-admin/test/experiments/figures-procedures.test.ts` passes; more: a platform test and a tenant's test each with figures; an ended test; a test without figures; a malformed id; a mark planted in a tenant's test is in no platform row and no log line
- `pnpm test packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles` passes
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`, two `Screen:` lines

## Out of scope

- Any write; procedures of TAB3; a revenue report for staff. No review follows this step: TAB2S09 reviews it.
