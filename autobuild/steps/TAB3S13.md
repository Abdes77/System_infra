# TAB3S13 · Attacks across tenants and roles, K1, K2, and KTB 3 again

## Outcome

Somebody who did not write this track attacks its borders between tenants and between staff roles; each attack is a case that stays in the isolation suite. K1 and K2 hold with the new table, functions, procedures and job steps, and the app's normal pages still do not feel the engine.

You did not see the work. Do not read the builders' reports before your own attacks are written.

## Read

- autobuild/steps/TAB3-common.md
- packages/server/test/isolation/experiments.test.ts and packages/server-admin/test/experiments/permissions.test.ts (TAB1S11: the world of the first, tenants A and B with a fingerprint of B before and after each attack, the mark that is searched in every table outside schema `tenant`; what its attacks 1 to 10 cover already); packages/server-admin/test/experiments/procedures.test.ts, staff-read.test.ts (TAB1) and procedures-policy.test.ts (TAB3S10a): how staff, roles and a failing record are made (`adminTestApp({ session, rolePermissions })`, `setDbRole('admin')`, the mock of `noteStaffRead`); packages/server/test/isolation-inputs/platform-api.ts and packages/server/test/isolation-jobs/experiments.ts (the entries of this track)
- the code to attack: packages/db/migrations/platform/{4320,4321,4323}_*.sql, tenant/{4322,4324}_*.sql and later ones; packages/server/src/experiments/{policy,touch,by,locks,tenant-arm,tenant-apply,tenant-verdict,tenant-watch}.ts and steps/{returns,recheck,watch}.ts; packages/server-admin/src/experiments/{policy,apply,close,walk}.ts and steps/{upkeep,mend-index}.ts; packages/server-admin/src/procedures/experiments.ts, src/audit.ts (`REDACTED_INPUT`)
- autobuild/reports/TAB1S11.md and TAB1S11.review.md, "Findings", "Found" and "For later steps", for the three things under "To judge", after your own attacks are written

## Owns

- packages/server/test/isolation/experiments-guard.test.ts (new), added cases in permissions.test.ts; repairs in the files listed above, each with its case (SQL: a new migration from 4325 on); docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/experiments.json by the commands; docs/security/findings.json for a high finding; one line each in autobuild/FINDINGS.md for what "To judge" leaves open; tools/kpi/experiments-child.ts, only what state B of KTB 3 holds more

## Do not change

- Every existing case of the isolation suite; the stories; packages/db/test/contract/**

## Interfaces: the attacks (each a case `TAB3 attack <n>: …`)

20. `experiment_touch` with B's tenant id and A's test, A's tenant id and B's test, an unknown tenant, and as a tenant for a test of the platform: what is counted where, and that no row, state or stage of B or of the platform moves but by a `never` that brings back the version in use; the count of another owner's row never grows, whoever comes first 21. `experiment_touch_counts` with every swap: only the pair that belongs together answers, and only counts 22. `experiment_policy`: nothing of who confirmed, why, or the history; no other table through a crafted kind 23. every function of tenant-arm.ts, tenant-apply.ts and tenant-watch.ts with A's `TenantDb` and B's test id, apply id or tenant id 24. two tenants with the same kind and subject: an apply, an undo and a loss of the feature in A leave B's thing in use; caches of off, tests and policy never cross 25. a mark planted in A's versions, `before`, `after`, reason, subject and facts is searched in every platform table, touches included, in alerts, in the queue, in log output, in the staff audit and in answers for B (the staff audit holds on purpose the reasons staff typed and nothing else of a tenant's test: since TAB1S11 name, subject and key of `experiments.create` are `[redacted]` there, so their marks are searched too, also after every procedure of TAB3S10a; the tenant's index row holds none at all) 26. the hourly job of A with events naming B and C, with a watched apply in each 27. closing: A and B lose and keep the feature at once 28. the client role on each table of 4320 and each verb; both app roles on the history and on deletes of `tenant.experiment_applies`; `by: 'ai'` or `'watch'` given to a tenant's function by a person of the tenant and by staff 29. **Staff**: `support` and every write; `manage` without `limits` saves nothing, also not through `start`, `decide` or a mode; `limits` without `manage`; `applies.list`, `decide` and `undo` with a tenant's id whose record (`noteStaffRead`) fails: nothing shown, nothing moved; the same without a `tenantId`, with another tenant's, and with a cursor of another tenant's list; a session of the client app and a support session inside the tenant 30. a restore of tenant A to a moment before an apply, and the deletion of A: what stays, what goes, and that B and the platform's things do not move

An attack that succeeds is a fault: repair it here and say so. Rate findings high, medium or low.

**To judge** (known and open, none above low). For each: repair it here with a case, when the repair is small and cannot weaken the brake, else one line in autobuild/FINDINGS.md (date, `track TAB3`, an id `TAB3-…`, what it is, what it can do at worst, whose it is), and the reason in the report either way:

- **How much a tenant's process can write.** `experiment_index_put` takes any test id the index does not know, `experiment_unit_note` any number of units of an open platform test, `experiment_touch` a row for each kind, code and day. Nothing limits the number of rows; `mend-index` then has work in every tick, within the budget. TAB1S11's review left it to this track. A limit may never refuse the true row of a test, the note of a real unit or a touch of a `never` limit.
- **A platform count under a tenant's test.** `experiment_touch` without a tenant takes a test id that the index holds for a tenant, or a tenant's own id; that tenant's count for the same kind, version, code and day then answers `TEST_TAKEN`. The drop in the tenant is committed before, so the brake holds, and `reportTouch` refuses it. If the function is to refuse it, only after it has looked for the id among the platform's tests: a wrong index row must never stop the brake of a platform test.
- The words that rows of `platform.staff_audit` kept from before TAB1S11 (names, subjects and keys of tenants' tests): no real tenant's test exists yet, so most likely a line and no migration.

**KTB 3**: `KTB_STEP=TAB3S13 node tools/kpi/experiments.mjs --only KTB3 --gate` with 200 open tests, now with limits, policy and touches beside them: TAB1's harness has none, so add a saved list, a mode and touches of its kinds to what `pages` in tools/kpi/experiments-child.ts makes for state B. What it times and counts, its sizes and its limits stay. It takes about 11 minutes (deadline 1,500 s), so it runs in the background. TAB1S12 read 1.0149, 208 statements in both states. Target: p95 ≤ 1.05 ×, 0 statements added. Run it with nothing beside it. A miss of the ratio is written as a miss with its cause looked for; statements added are a fault. If you run it twice, name both readings and why.

## Done when

- `needs TAB3S13` passes; `node autobuild/steps/tab3-checks.mjs attacks 20 30 packages/server/test/isolation/experiments-guard.test.ts packages/server-admin/test/experiments/permissions.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0 (0 leaks; the new tenant table, the functions, procedures and the job covered); `pnpm kpi:k2 --gate` exits 0
- `node autobuild/steps/tab3-checks.mjs reading TAB3S13 KTB3` passes
- if product code changed: `node tools/kpi/experiments.mjs --only KTB7 --gate` exits 0 again
- the three phases and one full `pnpm verify` exit 0; no finding of this track is open at high
- the report has `Verify: exit 0 in <n> s`, `K1:`, `K2:`, `KTB3: <value> …, target met` (or `target missed`), `Attacks:` (table), `Findings:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer

Which attack is missing? Which case would pass although the attack works (an empty table, an error swallowed, a swap that meets no row)? Was a repair made in the right place, or only for the case?

## Out of scope

- The guard's own logic (TAB3S07 did it), the whole path from version to return (TAB3S14).
