# TAB1S11 · Isolation and permissions: attacks by someone who did not build it, and the required review

## Outcome

Somebody who did not write the engine attacks it: one tenant against another, a tenant's job against the platform's tables, a staff role against what it may not do. Each attack is a case that stays in the isolation suite. Then a second agent, on Fable, reviews every step of this track that touched isolation or permissions and has had no review yet (TAB1S03, S04, S06, S08, S08c, S09a, S09; the reviews on Opus of S03, S04, S06, S08c, S09a and S09 came early for other tracks and do not replace this one), and the two files of TAB1S07 that hold a tenant's rows.

## Read

- autobuild/steps/TAB1-common.md
- packages/server/test/isolation/schedule.test.ts lines 1 to 140 (a list of numbered attacks against one subject, and its world); packages/server/test/isolation/{world,staff.test}.ts where you need them; packages/server/test/isolation-inputs/platform-api.ts (the entries `experiment*`); packages/server/test/isolation-jobs/experiments.ts
- the code to attack: packages/db/migrations/platform/{4300,4302,4303,4304}_*.sql, tenant/{4301,4305}_*.sql; packages/server/src/experiments/{tenant-store,index-row,tenant-units,open,tenant-tick,staff-read}.ts; packages/server-admin/src/experiments/{store,tick,close,staff-read}.ts; packages/server-admin/src/procedures/experiments.ts
- packages/server-admin/test/staff-roles/matrix.test.ts lines 1 to 60

## Owns

- packages/server/test/isolation/experiments.test.ts, packages/server-admin/test/experiments/permissions.test.ts (new); repairs in the files listed under "the code to attack", each with its case; rows in docs/KPI_LOG.md and autobuild/kpi.json by the commands
- a repair of an SQL function is a new migration (4304 to 4309, `create or replace`, grants repeated), never an edit of an applied one

## Do not change

- packages/server-admin/test/experiments/stories/**; packages/db/test/contract/** (TAB1S04 changed `platform-api.test.ts`, TAB1S08c the table in docs/contracts/tenancy.md; a further change needs its own record line); existing cases of the isolation suite

## Interfaces: the attacks (each a case `TAB1 attack <n>: …`; add those you find)

1. `experiment_index_put` as the client role with B's tenant id and A's test, and with A's tenant id and B's test, each also with a very high `rev`: refused, nothing of B changes, and no answer names B. Then write down, with a case, what is trusted: B's tenant id **with** B's own test (or with a test id the index does not know) is taken, and what follows from a forged row: closing and staff's `get` read the tenant's own test and are not deceived, and the daily pass puts the row right
2. `experiment_off` with B's tenant id says yes or no and nothing else; no function answers a switch's reason, scope or staff id
3. `experiment_unit_note` with a unit, a visitor or a user id that belongs to another person: whose version is answered, and can a caller read whether a unit exists, or take a visitor's row that already has a person? Write down what the function reveals to a caller that is trusted with ids, and that it is no more
4. every function of tenant-store.ts, `noteTenantUnits`, `resendIndexRows` and the staff procedures with A's `TenantDb` or tenant id and **B's** `testId`: not found, nothing of B changes
5. `experiments.tenant-tick` for A with events naming B and C; the fleet part closing A's tests while B, whose features are the same but for the key, keeps its own
6. a mark planted in A's versions, name, subject, units and events is searched in every platform table, in `experiment_index`, in the queue's rows and failures, in the staff audit, in log output and in every answer for B: found nowhere outside A
7. `openTenantTests` asked for A and B in turn, at once and after an error: no test of the other
8. the client role on each `platform.experiment*` table and each verb: refused; both app roles on the event tables: no update, no delete; a test's kind, subject, goals and content after the start: no role changes them
9. **Staff**: `support` reads with a record and is refused create, start, setShares, stop and switch, with no audit row; a role with `experiments.manage` and without `experiments.limits`; a role with neither; a staff read whose record fails returns nothing; a session of the client app and a support session inside the tenant reach no procedure
10. a definer function called with temporary objects of the caller's own (`withTempObjects`), and with a role other than the two

A case that succeeds as an attack is a fault: repair it here and say so. Rate each finding (high, medium, low) in the report; a high one also gets its entry in docs/security/findings.json (`docs/HOWTO.md`, "Close a security finding"; the next free number, `step` TAB1S11).
Attacks 1 to 8 and 10 stand in packages/server/test/isolation/experiments.test.ts, attack 9 in permissions.test.ts; each number has at least one case with that title.

## Done when

- `pnpm test packages/server/test/isolation/experiments.test.ts packages/server-admin/test/experiments packages/db/test/security` passes, with at least 20 attack cases
- `pnpm kpi:k1 --gate` exits 0: 0 leaks, every tenant table (the three new ones too), procedure and job covered; `pnpm kpi:k2 --gate` exits 0
- the three phases and one full `pnpm verify` exit 0; no finding of this track is open at high
- the report has `Verify: exit 0 in <n> s`, `K1:`, `K2:`, `Attacks:` (a table: attack, what was tried, result), `Findings:`, `Rule 14:`, `Settled details:`, `For later steps:`

## For the reviewer (this review runs on Fable at high effort; read this whole section)

This is the required independent review of `docs/REQUIREMENTS.md` section 12 (a change to tenant isolation or permissions). It covers this step **and** TAB1S03, TAB1S04, TAB1S06, TAB1S08, TAB1S08c, TAB1S09a and TAB1S09, and of TAB1S07 the files `tenant-units.ts` and `open.ts` in packages/server/src/experiments. For each of them:
`git log --oneline -E --grep='^TAB1S03[a-z]?: '` gives its commits, `git show <commit> -- <file>` its change; their briefs are `autobuild/steps/<step>.md`.
**Two passes, to keep your context small.** First the product code alone: the files under "the code to attack", read as they are now (with `git show` only where the history matters). Then a test only to answer a question you have. Leave out the locales, `pnpm-lock.yaml`, `tools/contract-frozen.json`, fixtures and other generated files.

- The definer functions: rights, `search_path`, what an unexpected null, a very long text or a repeated call does, what each reveals, locks and order of locks in `experiment_unit_note` (a deadlock of two takeovers), the clock.
- The tables: protection, append-only events for every role and through `purge_tenant`, the guard's comparison of versions (reordered keys, a version added, `null`), the deletion and the restore of a tenant.
- `noteTenantUnits` and `openTenantTests`: whose rows a wrong id reaches, and what is kept under which key.
- The tenant job and closing: may a run for A ever touch B; what a process killed at each line leaves; a tenant whose database does not answer.
- The permissions: 4302 against `STAFF_ROLES`, every procedure's permission, the record of `noteStaffRead` under 20 reads at once and after a failure at each of its writes.
- Repair what is wrong, with a case each. An SQL repair is a new migration in 4304 to 4309. **If you changed any file outside `docs/` and `autobuild/`,** run one full verify when all is final: `bash autobuild/steps/tab1-verify.sh start TAB1S11.review`, then `… wait TAB1S11.review` until it ends with exit 0, and write `Verify: exit 0 in <n> s` with its number into your report. The gate checks it. If the frozen file changed once more, it needs its own record line in docs/DECISIONS.md.

The report `autobuild/reports/TAB1S11.review.md` has one section per step (`## TAB1S03` … `## TAB1S11`) with the verdict, has the line `Model: fable` or `Model: opus` at the start of a line, names the frozen file that changed by its full path, `packages/db/test/contract/platform-api.test.ts`, with the judgement whether adding `experiments_open`, `experiment_unit_note`, `experiment_index_put` and `experiment_off` to its list is right.

**Which model.** Fable at high, by point 1 of the list in `autobuild/COORDINATION.md` section 13. The plan file says `opus` until this review is due, so that no retry of any step can reach Fable; the track session switches it (plan.json, `notes.models`). When the account's Fable usage of the week is above 70 %, or cannot be read, it does not switch: the review runs on Opus at high, and the reviewer adds this line at the end of `autobuild/FABLE_OWED.md`, which the gate asks for:
`| TAB1 | TAB1S11 (review) | independent review of the definer functions, tenant tables, tenant units and cache, tenant job and staff permissions of the test engine (tenant isolation, permissions; done on Opus at high) | git log --oneline --grep '^TAB1S' |`. The merge does not wait for the second look on Fable.

## Out of scope

- The guard, limits and applying (TAB3), figures (TAB2), speed (TAB1S12).

## Agreed with track TAB3 (it builds on this code)

- Taken by TAB3, so record and do not repair: the start locks the test's row before the subject (lock order); a tenant's test always acts as origin `kind` (no `by`); closing does not act as `watch`. If you show that the present lock order can already deadlock, write the proof under `For later steps:`.
- Never replace `experiments_open` in a migration 4306 to 4309 (TAB3's 4323 replaces it). If it must be, report it instead.
- Any change to a start, a store or closing gets its own line under `For later steps:`, beginning with `TAB3:`.
- `authDb` and `platformApi` share one small pool per process (4 connections, no time limit). Code inside an open transaction that asks for a second connection of that pool can hang for ever when four callers do it at once, and PostgreSQL sees no deadlock. Look for it.
- Left open by TAB1S08c and TAB1S09a: a test whose index writes all failed and whose tenant then loses the feature is not closed; the staff-audit lookup of `noteStaffRead` has no index.
