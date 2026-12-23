# TAB3S10a · Staff procedures: modes, limits, deciding, undoing

## Outcome

Through the admin API staff read and set the mode of a kind or family, read and save the hard limits with their history, see what tests put into use, start a test with the confirmation of its amounts, decide a test, and take a version back. The procedures hold no rule: they check the permission, call the functions of earlier steps, and map refusals.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/src/procedures/experiments.ts and packages/server-admin/test/experiments/procedures.test.ts (made by TAB1S09, not there when this brief was written: the pattern for both homes, transaction, audit, errors, the record that staff read a tenant's tests; follow it line by line)
- packages/api-contract-admin/src/contract.ts (the group `experiments`), roles.ts; packages/api-contract-admin/test/contract.test.ts where it names `experiments`
- packages/server-admin/src/experiments/{policy,apply,store,watch}.ts (exports), packages/server/src/experiments/{tenant-apply,tenant-store,errors}.ts (exports); packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`, `REDACTED_INPUT`)

## Owns

- packages/api-contract-admin/src/contract.ts (group `experiments`); packages/server-admin/src/procedures/experiments.ts and lines in audit.ts; packages/server-admin/test/experiments/procedures-policy.test.ts (new); added names in the tests that list procedures

## Interfaces

No new permission and no migration: `experiments.read`, `.manage` and `.limits` exist. Feature `admin.core`.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `experiments.kinds.list` | read | → per kind: key, family, scope, `watchedBy`, mode in force and stored (own, family), `follows`, complete, missing codes, suggested values, `rev`; and the six families with their stored mode |
| `experiments.kinds.setMode` | manage | `{ target: <kind> \| 'family:<family>', mode, expectedRev }` → `{ rev }` |
| `experiments.limits.get` | read | `{ kind }` → per code: act, fact, `op`, type, `min`, `max`, `per`, fixed or staff's value, suggested; `limitsRev`, `rev`, confirmed when and by whom |
| `experiments.limits.save` | **limits** | `{ kind, values, expectedRev, reason }` → `{ rev, limitsRev, complete, openTests }`; `null` removes |
| `experiments.limits.history` | read | `{ kind, cursor? }` → revisions, newest first, 50 a page |
| `experiments.applies.list` | read | `{ kind?, subject?, testId?, tenantId?, cursor? }` → what was put into use and taken back, by whom, why |
| `experiments.start` | manage | as before, and `confirm?: { codes, rev }`; `limits_missing` is a `CONFLICT` with `{ codes, rev, amounts }`, `changed_since` carries the new amounts |
| `experiments.decide` | manage | `{ testId, tenantId?, rev, use: <version> \| 'keep', reason }` → `{ state, rev }` |
| `experiments.undo` | manage | `{ applyId, tenantId?, reason }` → `{ result: 'done' \| 'changed_since', breaks: string[] }` |

- **`decide`** works on a test that `waits` and on one that is `running`. A version: `applyVersion` by staff (or the tenant's); a dropped one is `version_dropped`. `keep`: a waiting test ends by `declineWinner` (`declineTenantTest`), a running one is ended by the stop, both with the outcome `declined`. No story tells `decide` on a running test and the reference home refuses it, so it is no pattern here: the design allows it, and both answers of it need cases in both homes. `use: 'a'` is `VALIDATION` (say `keep`). `rev` is compared **after** the locks: the handler hands it to the function that takes them (each has a `rev`: TAB3-common.md, "One lock order" and "`rev`") and locks nothing itself; of `experiments.setShares` and `.stop` it is optional, as TAB1S09 made it; another one is `changed_since`. After an undo of an apply without an open test the answer also names the limits that what is now in use breaks (read after the commit), because nobody checked it before.
- `experiments.stop` keeps its contract and now takes a watched winner back first (TAB3S08a); its answer says `undone: true`, or `false` when something else was in use. Both homes are tested here through the procedure.
- `start` keeps accepting what TAB1's callers send. `limits_missing` writes nothing but the staff audit row of a refused call, if TAB1's pattern has one.
- `reason` (3 to 500 characters) stands in the staff audit; for a tenant's test the tenant's own audit row exists too. `values` of a save are recorded in the audit (they are no secret and nobody's data); `before` and `after` of an apply are answered to staff by `applies.list` and never written into an audit row.
- Every read with a `tenantId` awaits `noteStaffRead(tenantId, { staffId, requestId })` of `../experiments/staff-read.ts` first (it throws for a tenant that does not exist: look first; a test that calls it needs `setDbRole('admin')`), as `experiments.get` does; when that fails nothing is answered. The five reads join `READ_ONLY_PROCEDURES`.
- `ExperimentError` maps as before; `invalid` → `VALIDATION` with the issues; `in_use_breaks`, `in_test`, `limits_missing`, `staff_first`, `no_winner`, `leads_differ`, `version_dropped`, `no_apply` → `CONFLICT` with the code as reason and its detail.

## Done when

- `needs TAB3S10a` passes; `pnpm test packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles apps/admin/test/staff-catalog.test.ts` passes
- `procedures-policy.test.ts`: every procedure for the platform and, where it takes a `tenantId`, for a tenant; the matrix: `support` reads and is refused every write with no row changed; **a role with `manage` and without `limits` cannot save limits**, one with `limits` and without `manage` cannot set a mode, decide or undo; `decide` for waits and running, a version and `keep`, a dropped version, an old rev; a stop of a watched test in both homes; an undo that is refused `in_test`; two staff at once; the confirmation from the first answer to the start; 51 history rows; no content or `before` in `platform.staff_audit`; a failing record answers nothing
- `pnpm kpi:k2 --gate` exits 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `K2:`, `Rule 14:`, `Settled details:`, `For later steps:` and two `Screen:` lines: *Limits and modes* (`kinds.*`, `limits.*`) and *One test* (`decide`, `undo`, `applies.list`, `start` with `confirm`)

## For the reviewer

Is there a rule in a handler that belongs to `packages/experiment-rules` or to policy.ts? Can a role reach a write through the wrong permission, or a tenant's row without the record? Does every refusal leave nothing behind? Is what staff confirm exactly what the first answer showed?

## Out of scope

- Alerts (TAB3S10b), reports and forecasts (TAB2), proposals (TAB4), any screen.
