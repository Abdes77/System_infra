STATUS: DONE

# TAB1S11: attacks on the tests with real visitors

39 attack cases by an agent that did not build the engine. Two attacks succeeded; both are repaired with a case each. None is high.

Verify: exit 0 in 1587 s

K1: 0 leaks (2590 cases, 0 failed; tenant tables covered 99 of 99; tenant procedures covered 225 of 225; tenant jobs covered 50 of 50)

K2: 100% (13003 of 13003 matrix cases pass, 0 fail)

## Done when

- `pnpm test packages/server/test/isolation/experiments.test.ts packages/server-admin/test/experiments packages/db/test/security`: 15 files, 334 tests passed, on the final code. Attack cases: 28 in `experiments.test.ts`, 11 in `permissions.test.ts`. `node autobuild/steps/tab1-checks.mjs attacks 1 10 …`: "attacks 1 to 10 each have a passed case".
- `pnpm test:split` with the two attack files and `tick.test.ts`: 62 passed.
- `pnpm kpi:k1 --gate`: exit 0. `pnpm kpi:k2 --gate`: exit 0. Both ran before one last edit that changed comments only (`walk.ts`, `tick.ts`); the full verify ran after it.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: `VERIFY-END exit 0 in 1587 s`, 1,627 files, 63,178 tests. No code changed after it.
- No finding of this step is open at high, so `docs/security/findings.json` has no new entry.

The cases were tried against six planted faults, each put back afterwards, and each fault made cases fail: the redaction taken away (attack 6), the new step taken away (attack 1), one kept list for all tenants (6 and 7), the feature not asked for in the walk (1, 4, 5, 7), the record of a look not awaited (9), `experiments.events` audited as a write (9). The SQL functions, the triggers and the rights were not broken on purpose.

Attacks:

| Attack | What was tried | Result |
|---|---|---|
| 1 | B's tenant with A's test and the reverse, `rev` 3 and 2,147,483,647, through the wrapper and as raw SQL; nulls; an unknown tenant | refused, B unchanged, no answer names B |
| 1 | a forged row of a true pair (trusted) | taken when its `rev` is higher; `get` and closing read the test itself. **The row was never put right: finding 2, repaired** |
| 1 | a test id the index does not know (trusted) | taken; B's own row was then refused for good. **Part of finding 2, repaired** |
| 2 | B's tenant id, null values, text made to reach another scope; every function the client may call that reads a switch | one boolean; `experiment_off` is the only one |
| 3 | unit, visitor and user id of another person; parts and patterns of a name | stored version answered, nothing changes; a row that has a person is not taken over |
| 4 | five writing functions, `readTenantTest`, `resendIndexRows`, `purgeTenantUnits` and the staff procedures, with A's tenant and B's test; B's key | `not_found`, null or 404; B unchanged |
| 5 | the hourly job of A with events naming B and C; the fleet part after A lost the feature | A alone is worked on; B and C unchanged |
| 6 | a mark in A's versions, name, subject, key, units and events, then refusals, a failed index write and a job that failed for good | **found in `platform.staff_audit`: finding 1, repaired**; nowhere else outside A |
| 7 | A and B in turn, 40 calls at once, after failed reads, a changed list | never a test of the other |
| 8 | ten statements per `platform.experiment*` table as `erp_client`; events; 14 changes of a started test as client, admin and the owner of the table; B's rows with A's tenant set | refused |
| 9 | `support`, four roles of `staff.roles`, a role that lost its permission, a record that fails in either half, a client session, a support session, no second factor | exactly what the permission says; a refusal leaves no audit row |
| 10 | temporary tables, types and functions of the caller's own; every other role | not used; only `erp_client`, `erp_admin` and the owner may call |

What attack 3 reveals to a caller that is trusted with ids: whether a unit it names in full has a row, and that row's version, stage, share, `counted` and time. It can ask this without leaving a row. It never learns whose the row is. A visitor that no person has taken yet goes to the first caller who names it, once.

Findings:

1. **Medium, repaired: the words of a tenant's test stood in the platform's staff audit.** `experiments.create` for a tenant wrote `name`, `subject` and `key` into `platform.staff_audit`, outside the tenant and readable without the record of a look. They are now `[redacted]` (`packages/server-admin/src/audit.ts`), for both homes. Rows written before keep their words; no migration was written for them.
2. **Low, repaired: a wrong index row that is ahead of its test was never put right.** `experiment_index_put` keeps the higher `rev`, so a row forged with a high one stayed for good, and a row that held another tenant's test id kept that tenant's own row out. The brief expected the daily pass to repair it; it did not. New step `mend-index` (`packages/server-admin/src/experiments/steps/mend-index.ts`), once a day over every tenant with an index row. Four more cases in `tick.test.ts`: which rows change, more than one page, a move in between, a tenant that fails or is gone.

Rule 14: nothing generic (tenant isolation and staff rights of this product); no search outside the repository, nothing copied.

Settled details:
- `mend-index` reads the index first and the tenant second, and writes only over the `rev` it read, so a true move is not undone.
- No SQL migration: no attack on the functions, tables or rights of 4300 to 4305 succeeded.
- The K1 and K2 rows in `docs/KPI_LOG.md` are written by hand; the commands write `autobuild/kpi.json` only.

For later steps:
- TAB3: `PLATFORM_TICK_STEPS` has a fourth step, `mend-index`, last; the list in `tick.test.ts` names it. No start, store or closing changed; `forgetTenant` of `close.ts` is now exported.
- `walkTenants` takes `withFeature: true` to visit tenants that have the feature too.
- Still open, as TAB1S08c left it: a test whose index writes all failed and whose tenant then loses the feature is not closed. `mend-index` finds tenants by the index too, so it does not help there.
- The staff-audit lookup of `noteStaffRead` still has no index.
- No deadlock of the start's lock order was looked for or shown.

Deviations:
- **I broke rule 11 once.** After the full verify I ran `node autobuild/ab.mjs --help` by mistake, with its output thrown away, so I do not know what it printed. By file times and `git diff`, nothing under `autobuild/` or `.claude/` was written by it: `state.json` is still of 19:57:41, when this step was issued.
- Files outside "Owns" and the list under attack: `audit.ts`, `walk.ts` and the new `steps/mend-index.ts` (the repairs), `tick.test.ts` (its list of steps grew by one, four cases added). In `procedures/experiments.ts` only a comment changed.

Skipped: none.
