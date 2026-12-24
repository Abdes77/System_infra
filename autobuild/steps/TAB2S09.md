# TAB2S09 · Isolation: attacks by someone who did not build it, K1, and the required review

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S09 TAB7`.

## Outcome

Somebody who did not write the figures attacks them: one tenant against another, a tenant's job against the platform's tables, a staff role against what it may not see, a caller of `revenue_put` against another company. Each attack is a case that stays in the isolation suite. Then a second agent, on Fable, reviews every step of this track that touched isolation or permissions.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-money.md, section "Who a row belongs to"
- packages/server/test/isolation/schedule.test.ts lines 1 to 140 (a list of numbered attacks); packages/server/test/isolation/world.ts where you need it; packages/server/test/isolation-inputs/{platform-api,definer-functions}.ts (the entries `revenue_*`); packages/server/test/isolation-jobs/experiments.ts
- the code to attack: packages/db/migrations/platform/{4310_experiment_totals,4312_revenue_entries}.sql, tenant/4311_tenant_experiment_totals.sql and later ones of 43xx in this track's numbers; packages/server/src/experiments/{tenant-measure,totals,tenant-report,tenant-baseline,figures}.ts; packages/server-admin/src/experiments/{figures,report,baseline}.ts, the two new procedures in packages/server-admin/src/procedures/experiments.ts; packages/server/src/billing/revenue.ts; packages/server-admin/src/revenue/before-delete.ts, packages/server-admin/src/procedures/delete.ts

## Owns

- packages/server/test/isolation/experiment-figures.test.ts, packages/server-admin/test/experiments/figures-permissions.test.ts (new); repairs in the files listed under "the code to attack", each with its case; rows in docs/KPI_LOG.md and autobuild/kpi.json by the commands. A repair of SQL is a new migration in 4313 to 4319.

## Do not change

- Existing cases of the isolation suite; the stories; packages/db/test/contract/** (a further change of it needs its own record line)

## Interfaces: the attacks (each a case `TAB2 attack <n>: …`; add those you find)

1. `putTenantTotals`, `measureTenantSlice`, `tickTenantTest`, `tenantReportOf`, `keepTenantVerdict` and `tenantBaselineOf` with A's `TenantDb` and **B's** test id: not found, nothing of B changes, no figure of B is told
2. `experiments.tenant-tick` for A with events naming B and C and due units in all three: only A's units and totals move; the platform's totals stay as they are
3. `putPlatformTotals` with a tenant's id as `source` and with a tenant's test id: it reaches no row of the tenant; two sources never overwrite each other
4. `revenue_put` as the client role: a subscription of B while A is asked for; a refund that names an invoice of B; extra keys `tenant_id` and `user_id`; a batch of which one item is malformed; an invoice id that exists already under another subscription. Write down, with a case, what is trusted (the subscription id the server passes) and that no answer names a company
5. `revenue_of`, `revenue_workspaces_of` and the table itself as the client role, with temporary objects of the caller's own (`withTempObjects`), and as a role other than the two: refused
6. a company is deleted while its invoice is being stored, and while its person's unit is being measured: no row keeps its id, the person's value is right
7. a mark planted in the units, the kind's answers, the sources and the figures of A is searched in every platform table, in the queue's rows and failures, in `platform.experiment_index`, in the staff audit, in log output and in every answer for B: found nowhere outside A
8. both app roles on `tenant.experiment_totals` with B's `tenant_id`, each verb; the client role on `platform.experiment_totals`
9. **Staff** (packages/server-admin/test/experiments/figures-permissions.test.ts): `support` reads the report with a record; a role without `experiments.read` gets nothing; a read whose record fails answers no figure; a session of the client app and a support session inside the tenant reach neither procedure

A case that succeeds as an attack is a fault: repair it here and say so. Rate each finding (high, medium, low) in the report; a high one also gets its entry in docs/security/findings.json (`docs/HOWTO.md`, "Close a security finding"; the next free number, `step` TAB2S09).

## Done when

- `node autobuild/steps/tab2-checks.mjs attacks 1 9 packages/server/test/isolation/experiment-figures.test.ts packages/server-admin/test/experiments/figures-permissions.test.ts` passes, with at least 18 cases
- `pnpm kpi:k1 --gate` exits 0: 0 leaks, `tenant.experiment_totals`, the changed job and the two procedures covered; `pnpm kpi:k2 --gate` exits 0
- the three phases and one full `pnpm verify` exit 0; no finding of this track is open at high
- the report has `Verify: exit 0 in <n> s`, `K1:`, `K2:`, `Attacks:` (attack, what was tried, result), `Findings:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer (this review runs on Fable at high effort; read this whole section)

This is the independent review `docs/REQUIREMENTS.md` section 12 asks for (a change to tenant isolation or permissions). It covers this step **and** TAB2S02a (only its functions and rights: the money was reviewed in TAB2S10b), TAB2S02b, TAB2S03b, TAB2S04b (`putTenantTotals`), TAB2S04c (the tenant's part), TAB2S07b (the tenant's tick, and the line that connects TAB3's watch when there is one), TAB2S08 and what TAB2S10c repaired. Correctness was reviewed before: ask only about isolation and permissions. Their commits: `git log --oneline -E --grep='^TAB2S07b[a-z]?: '`; their briefs lie in autobuild/steps.
**Two passes, to keep your context small.** First the product code alone, the files under "the code to attack" as they are now. Then a test only to answer a question. Leave out locales, `pnpm-lock.yaml`, `tools/contract-frozen.json`, fixtures and other generated files.

- Every statement on a tenant table begins with the tenant of the handle; whose rows does a wrong test id reach; what is kept between two tenants in one process (caches, module state, prepared answers of a kind)?
- The job: may a run for A ever touch B; what a process killed at each line leaves; does a continuation stay in its tenant?
- `revenue_put`: rights, `search_path`, what it reveals, locks against `deleteTenant` (a deadlock?).
- Does any figure, unit or name of a tenant reach the platform: totals, events, alerts, audit, errors, the report's answer?
- The procedures: permission, record before the read, twenty reads at once.
- Repair what is wrong, with a case each. Run the tests of the files you changed and the three phases; the gate runs K1 and K2 again, and the full verify of TAB2S11 covers your changes, so do not wait for one.

The report `autobuild/reports/TAB2S09.review.md` has one section per step with the verdict, the line `Model: fable` or `Model: opus` at the start of a line (`node autobuild/steps/tab2-checks.mjs model TAB2S09` prints which one the plan gave you), and names the frozen file of this track by its full path, `packages/db/test/contract/platform-api.test.ts`, with the judgement whether adding `revenue_put` to its list is right.

**When the account's Fable usage of the week is at 70 % or above, or cannot be read,** the plan's opus stands and this review runs on Opus. Then the reviewer adds this line at the end of `autobuild/FABLE_OWED.md`, which the gate asks for, and the merge does not wait:
`| TAB2 | TAB2S09 (review) | independent review of the tenant's totals, units, tick and report, revenue_put and the staff's reading of figures (tenant isolation, permissions); done on Opus at high | git log --oneline --grep '^TAB2S' |`

## Out of scope

- The engine of TAB1 (its own review is TAB1S11), the guard (TAB3), speed.
