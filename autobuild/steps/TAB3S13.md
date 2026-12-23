# TAB3S13 · Attacks across tenants and roles, K1, K2, and KTB 3 again

## Outcome

Somebody who did not write this track attacks its borders between tenants and between staff roles; each attack is a case that stays in the isolation suite. K1 and K2 hold with the new table, functions, procedures and job steps, and the app's normal pages still do not feel the engine.

You did not see the work. Do not read the builders' reports before your own attacks are written.

## Read

- autobuild/steps/TAB3-common.md
- packages/server/test/isolation/experiments.test.ts and packages/server-admin/test/experiments/permissions.test.ts (made by TAB1S11, not there when this brief was compared: the world, the titles, what is covered); packages/server-admin/test/experiments/procedures.test.ts, staff-read.test.ts (TAB1) and procedures-policy.test.ts (TAB3S10a): how staff, roles and a failing record are made (`adminTestApp({ session, rolePermissions })`, `setDbRole('admin')`, the mock of `noteStaffRead`); packages/server/test/isolation-inputs/platform-api.ts and packages/server/test/isolation-jobs/experiments.ts (the entries of this track)
- the code to attack: packages/db/migrations/platform/{4320,4321,4323}_*.sql, tenant/{4322,4324}_*.sql and later ones; packages/server/src/experiments/{policy,touch,by,locks,tenant-arm,tenant-apply,tenant-verdict,tenant-watch}.ts and steps/{returns,recheck,watch}.ts; packages/server-admin/src/experiments/{policy,apply,close}.ts; packages/server-admin/src/procedures/experiments.ts

## Owns

- packages/server/test/isolation/experiments-guard.test.ts (new), added cases in permissions.test.ts; repairs in the files listed above, each with its case (SQL: a new migration from 4325 on); docs/KPI_LOG.md, autobuild/kpi.json, docs/acceptance/experiments.json by the commands; docs/security/findings.json for a high finding

## Do not change

- Every existing case of the isolation suite; the stories; packages/db/test/contract/**

## Interfaces: the attacks (each a case `TAB3 attack <n>: …`)

20. `experiment_touch` with B's tenant id and A's test, A's tenant id and B's test, an unknown tenant, and as a tenant for a test of the platform: what is counted where, and that no row, state or stage of B or of the platform moves but by a `never` that brings back the version in use; the count of another owner's row never grows, whoever comes first 21. `experiment_touch_counts` with every swap: only the pair that belongs together answers, and only counts 22. `experiment_policy`: nothing of who confirmed, why, or the history; no other table through a crafted kind 23. every function of tenant-arm.ts, tenant-apply.ts and tenant-watch.ts with A's `TenantDb` and B's test id, apply id or tenant id 24. two tenants with the same kind and subject: an apply, an undo and a loss of the feature in A leave B's thing in use; caches of off, tests and policy never cross 25. a mark planted in A's versions, `before`, `after`, reason, subject and facts is searched in every platform table, touches included, in alerts, in the queue, in log output, in the staff audit and in answers for B (the staff audit holds on purpose the reasons staff typed and the subject and name they gave at `create`, TAB1S09: there the marks of versions, `before`, `after` and facts are searched, and the tenant's index row holds none at all) 26. the hourly job of A with events naming B and C, with a watched apply in each 27. closing: A and B lose and keep the feature at once 28. the client role on each table of 4320 and each verb; both app roles on the history and on deletes of `tenant.experiment_applies`; `by: 'ai'` or `'watch'` given to a tenant's function by a person of the tenant and by staff 29. **Staff**: `support` and every write; `manage` without `limits` saves nothing, also not through `start`, `decide` or a mode; `limits` without `manage`; `applies.list`, `decide` and `undo` with a tenant's id whose record (`noteStaffRead`) fails: nothing shown, nothing moved; the same without a `tenantId`, with another tenant's, and with a cursor of another tenant's list; a session of the client app and a support session inside the tenant 30. a restore of tenant A to a moment before an apply, and the deletion of A: what stays, what goes, and that B and the platform's things do not move

An attack that succeeds is a fault: repair it here and say so. Rate findings high, medium or low.

**KTB 3**: `KTB_STEP=TAB3S13 node tools/kpi/experiments.mjs --only KTB3 --gate` with 200 open tests, now with limits, policy and touches beside them (add them to the seed of state B if TAB1's harness has none). Target: p95 ≤ 1.05 ×, 0 statements added. Run it with nothing beside it. A miss of the ratio is written as a miss with its cause looked for; statements added are a fault. If you run it twice, name both readings and why.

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
