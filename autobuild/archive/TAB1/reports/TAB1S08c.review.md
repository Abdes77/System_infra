# TAB1S08c: review

One small problem found and repaired, in the contract text. No MUST. No code or test changed.

1. SHOULD (low): the new row of `experiment_unit_note` in `docs/contracts/tenancy.md` did not say that a new row stores the given `user` and counts. The takeover rule of the same row ("names `user` and still counts") depends on exactly that, so a reader could not tell how a visitor comes to name a person. Added: "counted and with `user_id = user` (null when none is given)". Manifest recorded again with `pnpm contract:record`, a second record line stands at the end of `docs/DECISIONS.md`.

Frozen files changed:
- `docs/contracts/tenancy.md` (section 3, four new rows). Judgement: right to change, additive, no other clause touched. `experiments_open`, `experiment_index_put` and `experiment_off` say what the functions of 4303 do, errors included. `experiment_unit_note` says what 4304 does, with the addition above. Section 1.4 does not name the narrower rights on `tenant.experiments`; that is how the other tables with narrower rights are kept too (`client-role.extras.json`, clause 1.2), so it was left.

## Each repair, tried

- **M1 holds.** 4304 differs from 4303 in that function by the one condition and a comment only. With the old function put back in the test database, 7 of the 44 cases of `experiments-functions.test.ts` fail; the repaired one was put back after. Stress: 300 visitors, half noted with a person's id, 12,000 calls on 30 connections by three users with two units each: no error or deadlock, every visitor was taken over by exactly one unit, that unit's `user_id` is the one on the visitor's row, and no visitor still counts.
- **M1, what stays, as the builder says:** a visitor's call and the person's call at the very same moment can leave both counted, when the person's call does not see the uncommitted row. It equals "the person came first", which counts twice too, and the finding's repair does not cover it. TAB3 must await the visitor's note before it notes the person.
- **S1 holds.** By hand as `erp_client` in the tenant home: DELETE, TRUNCATE, `merge … delete`, `on conflict do update` of the versions, back to `draft`, another `id`, another `tenant_id`, triggers off, `session_replication_role`, `purge_tenant`, and an ended test back to `running`: all refused. `erp_admin` in both homes: the rights read from the catalog (no DELETE on either table) and the cases of `experiments-tables.test.ts`, not by hand. `restore_swap` deletes and inserts as the owner and updates no started test, so the stricter guard does not block a restore.
- **S2 holds.** The `rev` is compared under the row lock and after the state, in both homes; without one nothing changes. By reading and by the tests; the comparison was not switched off again here.
- **S3 holds.** Read committed, so the deletes behind `platform.tenants` see a put that was waited for; a later put is refused. The new order also removes a possible circle of locks: a put that held the tenant and waited for its index row, against a deletion that held the row and waited for the tenant. By reading and by the test with two sessions.
- **S4: rightly left.** `overrides.setPlan`, `overrides.setFeature` and `plans.setFeature` each take the feature, and the client server does too (`tenant_set_plan`), so the brief's condition is not met. The gap stays open for TAB1S11.
- **S5 holds**, see above.

## Commands, on the final files

- `pnpm db:migrate` for the three targets: exit 0, nothing left to apply.
- `pnpm test packages/db`: 3,109 passed. Stories: 28 passed for tenant, 28 for platform.
- Experiments tests of server and server-admin with the two isolation files: 896 passed. `pnpm test:split packages/server/test/experiments`: 137 passed.
- Deletion and restore (`export-delete`, `restore`, `tenant-restore.test.ts`): 156 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:frozen`: 53 files match.
- The full `pnpm verify` was not run again (`autobuild/steps/TAB1-common.md`, "For every reviewer"). Since the builder's run this review changed `docs/contracts/tenancy.md`, `docs/DECISIONS.md` and the hash of the first in `tools/contract-frozen.json`; no code, migration or test.
