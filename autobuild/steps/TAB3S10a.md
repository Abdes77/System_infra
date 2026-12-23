# TAB3S10a · Staff procedures: modes, limits, deciding, undoing

## Outcome

Through the admin API staff read and set the mode of a kind or family, read and save the hard limits with their history, see what tests put into use, start a test with the confirmation of its amounts, decide a test, and take a version back. The procedures hold no rule: they check the permission, call the functions of earlier steps, and map refusals.

## Read

- autobuild/steps/TAB3-common.md
- packages/server-admin/src/procedures/experiments.ts and packages/server-admin/test/experiments/procedures.test.ts (TAB1S09: the pattern for both homes, transaction, audit, errors, the record that staff read a tenant's tests; follow it line by line; compared with this brief on 23 December 2026)
- packages/api-contract-admin/src/contract.ts (from "---- experiments": the schemas, `experimentPage`, `experimentRef`, `experimentRev`, the group), roles.ts, meta.ts (`adminProcedure`, `ADMIN_ERRORS`); `conflictDataSchema` in packages/api-contract/src/errors.ts; packages/api-contract-admin/test/contract.test.ts where it names `experiments`
- packages/server-admin/src/experiments/{policy,apply,store,watch}.ts (exports), packages/server/src/experiments/{tenant-apply,tenant-store,errors}.ts (exports); packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`, `REDACTED_INPUT`, `summarizeInput`)

## Owns

- packages/api-contract-admin/src/contract.ts (group `experiments`) with the types in index.ts; packages/server-admin/src/procedures/experiments.ts, its entries in procedures/index.ts and lines in audit.ts; packages/server-admin/test/experiments/procedures-policy.test.ts (new)
- added names in the tests that list procedures: packages/api-contract-admin/test/contract.test.ts ("the experiments procedures: …"), packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts,overrides/no-record-data.test.ts} (the last one wants an input and the expected refusal of each; TAB1S09's first full verify failed on them)
- `ok`, `refused`, `staffAudit`, `tenantAudit` and the inputs of procedures.test.ts are private to it: move what both files need into one file beside them, its cases unchanged. The two `vi.mock` calls (a shared transaction, a record that fails) stay in the test file that needs them

## Interfaces

No new permission and no migration: `experiments.read` (owner and `support`), `.manage` and `.limits` (owner) exist since 4302. Feature `admin.core`.

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `experiments.kinds.list` | read | → per kind: key, family, scope, `watchedBy`, mode in force and stored (own, family), `follows`, complete, missing codes, suggested values, `rev`; and the six families with their stored mode |
| `experiments.kinds.setMode` | manage | `{ target: <kind> \| 'family:<family>', mode, expectedRev }` → `{ rev }` |
| `experiments.limits.get` | read | `{ kind }` → per code: act, fact, `op`, type, `min`, `max`, `per`, fixed or staff's value, suggested; `limitsRev`, `rev`, confirmed when and by whom |
| `experiments.limits.save` | **limits** | `{ kind, values, expectedRev, reason }` → `{ rev, limitsRev, complete, openTests }`; `null` removes |
| `experiments.limits.history` | read | `{ kind, cursor? }` → revisions, newest first, 50 a page |
| `experiments.applies.list` | read | `{ kind?, subject?, testId?, tenantId?, cursor? }` → what was put into use and taken back, by whom, why |
| `experiments.start` | manage | as before (`{ testId, tenantId?, rev }` → `{ rev }`), and `confirm?: { codes, rev }`; `limits_missing` is a `CONFLICT` with `{ codes, rev, amounts }`, `changed_since` carries the new amounts |
| `experiments.decide` | manage | `{ testId, tenantId?, rev, use: <version> \| 'keep', reason }` → `{ state, rev }` |
| `experiments.undo` | manage | `{ applyId, tenantId?, reason }` → `{ result: 'done' \| 'changed_since', breaks: string[] }` |

- **`decide`** works on a test that `waits` and on one that is `running`. A version: `applyVersion` by staff (or the tenant's); a dropped one is `version_dropped`. `keep`: a waiting test ends by `declineWinner` (`declineTenantTest`), a running one is ended by the stop, both with the outcome `declined`. No story tells `decide` on a running test and the reference home refuses it, so it is no pattern here: the design allows it, and both answers of it need cases in both homes. `use: 'a'` is `VALIDATION` (say `keep`). `rev` is compared **after** the locks: the handler hands it to the function that takes them (each has a `rev`: TAB3-common.md, "One lock order" and "`rev`") and locks nothing itself; of `experiments.setShares` and `.stop` it is optional, as TAB1S09 made it; another one is `changed_since`. After an undo of an apply without an open test the answer also names the limits that what is now in use breaks (read after the commit), because nobody checked it before.
- `experiments.stop` keeps its contract (`{ rev }`, outcome `stopped`, code `by_staff`) and now takes a watched winner back first (TAB3S08a). Only when there was one the answer has a second member: `undone: true`, or `false` when something else was in use (the test's code is then `undo_blocked`). Both homes are tested here through the procedure.
- `start` keeps accepting what TAB1's callers send. The store takes one `Confirm`, today `{ codes: [], rev }`: now with the codes of `confirm`. An input whose `rev` and `confirm.rev` differ, or that has `confirm` beside a `tenantId` (a tenant's kind never confirms), is `VALIDATION`. A refused call writes nothing: the app writes an audit row only after a success.
- **The detail of a refusal needs a place in the contract.** `CONFLICT` carries `conflictDataSchema` (`current`, `fields`, `reason`), and every other member is cut off on the way out. `codes`, `rev`, `amounts`, the version and the breaks need `.errors({ CONFLICT: … })` with an extended schema on the procedures that answer them, in packages/api-contract-admin alone: the tenant API's errors.ts stays as it is. `answered` of the handlers passes the code alone today; it gets the detail. For a tenant's test a detail holds codes, version keys and numbers, never a subject, ref or content.
- `reason` (3 to 500 characters, `reasonOf`) stands whole in the `detail` of the staff audit row, as `stop` does it; for a tenant's test the tenant's own audit row exists too. `values` of a save are recorded there too, because the summary of an input turns an object into `{…}` (they are no secret and nobody's data); `before` and `after` of an apply are answered to staff by `applies.list` and never written into an audit row.
- **No tenant's test without the record.** `applies.list`, `decide` and `undo` with a `tenantId` await `lookInto(errors, context, tenantId)` of the handlers file before anything of the tenant is read, moved or answered, as `experiments.get` does: it answers `NOT_FOUND` for an unknown tenant, awaits `noteStaffRead(tenantId, { staffId, requestId })` of `../experiments/staff-read.ts` and gives the tenant's database. The two moves show the test's state, its rev, what refused it and what is in use, so they need it too. When the record cannot be written, the answer is an error with nothing of the test, and nothing was moved. Ids, cursor and reason are checked before it. `kinds.*`, `limits.*` and `applies.list` without a `tenantId` read platform tables alone and need none; without a `tenantId` no row of a tenant is ever answered, and the answer says nothing of tenants. A procedure this step adds beyond the table keeps the same rule.
- Reads: `experiments.kinds.list`, `.limits.get`, `.limits.history` and `.applies.list` join `READ_ONLY_PROCEDURES`. `applies.list` pages with `pageOf` (time `at`, id `id`) under a shape of its own. The history has no uuid: its cursor is `encodeCursor({ s: 'history', k: <kind>, r: <limitsRev> })`, read with `decodeCursor`; one of another list or kind is `VALIDATION`, `cursor invalid_cursor`.
- `ExperimentError` maps as before: `invalid` → `VALIDATION` with the issues, `unknown_kind` and `wrong_home` → `VALIDATION` at `kind`, `not_found` → `NOT_FOUND`, every other code (`switched_off`, `in_use_breaks`, `in_test`, `limits_missing`, `staff_first`, `no_winner`, `leads_differ`, `version_dropped`, `no_apply`, a limit's own) → `CONFLICT` with the code as reason, now with its detail.
- A platform write is one `authDb('admin').transaction` with `context.audit.record(tx, …)` (`movePlatform`; the target of an apply without a test, of a kind and of a list is yours to name), a tenant's is followed by `recordTenantMove`. Nothing inside a platform transaction asks for a second connection (TAB3-common.md, "Connections").

- `experiments.get` shows staff the code of a wanted return: `experimentSchema` (packages/api-contract-admin/src/contract.ts) gets `returnWanted: string | null`, filled from `TestRow.returnWanted` in both homes; with a case in the procedures test.

- From TAB3S07 (autobuild/reports/TAB3S07.md, findings and "Plan changes needed"): `confirm` of `experiments.start` is `{ codes, rev, amounts }`, all three required, `amounts` handed on exactly as the refusal showed them. With codes and `rev` alone staff could still start a draft whose amounts they never saw (finding 1). A case with two drafts of one `rev` and different amounts.

## Done when

- `needs TAB3S10a` passes; `pnpm test packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/overrides/no-record-data.test.ts packages/server-admin/test/staff-roles apps/admin/test/staff-catalog.test.ts` passes, every case of TAB1's procedures.test.ts among them
- `procedures-policy.test.ts`: every procedure for the platform and, where it takes a `tenantId`, for a tenant; the matrix: `support` reads and is refused every write with no row changed; (roles as in "who may" of procedures.test.ts: `adminTestApp({ session, rolePermissions: () => […] })`) **a role with `manage` and without `limits` cannot save limits**, one with `limits` and without `manage` cannot set a mode, decide or undo; `decide` for waits and running, a version and `keep`, a dropped version, an old rev; a stop of a watched test in both homes; an undo that is refused `in_test`; two staff at once; the confirmation from the first answer to the start, every member of the detail read from the HTTP answer; a start while the tenant or the kind is switched off (`switched_off`); 8 calls of each new write at once in both homes; 51 history rows; no content or `before` in `platform.staff_audit`; **a failing record: `applies.list`, `decide` and `undo` answer an error without id, state or code, and test, apply and what is in use are as before**; one record a day for the three together
- `pnpm kpi:k2 --gate` exits 0
- the three phases and one full `pnpm verify` exit 0; the report has `Verify: exit 0 in <n> s`, `K2:`, `Rule 14:`, `Settled details:`, `For later steps:` and two `Screen:` lines: *Limits and modes* (`kinds.*`, `limits.*`) and *One test* (`decide`, `undo`, `applies.list`, `start` with `confirm`)

## For the reviewer

Is there a rule in a handler that belongs to `packages/experiment-rules` or to policy.ts? Can a role reach a write through the wrong permission, or anything of a tenant's test without the record (each new procedure that takes a `tenantId`, its refusals too)? Does every refusal leave nothing behind? Is what staff confirm exactly what the first answer showed?

## Out of scope

- Alerts (TAB3S10b), reports and forecasts (TAB2), proposals (TAB4), any screen.
