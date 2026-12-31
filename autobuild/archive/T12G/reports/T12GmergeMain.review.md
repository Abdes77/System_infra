# T12GmergeMain: independent review of the merge of main (a6d210799)

Verify: exit 0 in 1500 s

That is the second of two full runs on the same, unchanged tree. The first ended with exit 1 in 1615 s, on two test files the merge did not break (problem 2). 1500 s is over the 1,000 s gate limit, which is known.

## Problems found

1. **Serious, fixed: tax numbers and addresses in the tenant's log.** Main's `money.entity.create` and `money.entity.update` rows hold the legal name, registration number, VAT number and address of a legal entity; `money.rate.set` and `money.rate.remove` hold the free note. Main answers these only with the grant `customize` (`money.entities.list`, `money.rates.list`; `money.context` says "no tax number, no address"). `audit.list` and `GET /api/audit/export` need `manageMembers`, so a member with that grant and without `customize` read them there. The merger's claim that no new masking was needed was wrong.
   - Fix: `packages/server/src/procedures/audit.ts` (`MONEY_SHOWN`, in `auditDetails`, so the list and the export share it). Without `customize`, `changes` keeps only what every member reads elsewhere. It is a list of what is shown, so a member added later starts hidden.
   - Test: `packages/server/test/procedures/audit.test.ts`, "audit.list: money settings only `customize` reads" (list and export).
   - Also: one sentence in the T12G section of `docs/THREAT_MODEL.md`, two lines in `docs/DECISIONS.md`.
2. **Moderate, not fixed, not from this merge: two unstable tests.** Both failed in the first verify, passed run alone, and passed in the full contract run and the second verify.
   - `packages/db/test/isolation-probe.test.ts`: all its cases passed, its `afterAll` failed. While it has its scratch schema planted in `erp_test`, a tenant-restore test copies that database (`erp_rstcap_*`, `tools/tenant-restore/capture.ts`). The copy holds a table of the role the probe then drops. The PostgreSQL log shows the same error at 04:41 today, before this merge. Main has both sides of the race. A repair: the capture leaves out the schema `tenant_selftest`, or takes the probe's file lock.
   - `tools/kpi/test/kpi.test.ts`, `runSuite`: its `beforeAll` starts a Vitest of its own and passed the 10 s hook limit under load. I raised no limit.
3. **Minor, left:** the guard "a procedure that calls a function with a default opener passes staffTenantDb" checks that the file names `staffTenantDb(`, not each call. The procedure cases of the same file prove today's calls.

## Checked and found right

- **`authorizeProcedure`**, compared line by line with main's `rpcStage`: tenant state, work limit, session and switched-off sign-in, front door outcome, tenant bucket, unknown path and kind of host, session refusal with its data, person bucket, state, stage, feature, access (lazy too), grant, quota. Same order, same answers; the session is looked up once and each bucket is charged once. One difference without effect: the procedure call is outside the `TenantBusyError` catch, but the handler's interceptor and `onError` turn that error into the same 429.
- **The export** passes the same function once, then `endOfTenantRequest`. The front door counts `/api/rpc/*` only, as on main. A cross-site request is refused before any charge or database read.
- **Support redeem:** both questions, the shared lock in a read committed transaction and the delete on a late no are unchanged beside main's `signin_*` functions. Main added no other maker of support sessions or hand-offs, and no staff change that skips the lock.
- **Staff access:** `support.start` still takes the shared lock and reads the rights again. `upgrades.plan`, `apply`, `rollback` and `rollouts.rollback` open through `staffTenantDb` on the process role, as before. The two new exempt places run only from `runRolloutTick` (worker or cron). Main's other new staff procedures open no tenant database.
- **Main's other audit writers:** imports, currencies, sign-in policy and sessions, billing change and notice, design mode, portal domains hold ids, counts, settings and hostnames. The staff `audit.list` hides values by itself (`cleanDetail`).
- **Frozen files:** the hashes and both parents of the two merge lines match git; both sides' clauses stand in §1.4, §1.5 and §3. `audit.log` is once in the feature list, the key test and the plan lists.
- **Nothing weakened:** no test case of either side is missing in the merged test files; no skip or raised limit; no change under `e2e/` or `apps/`. No line of main is lost in the shared documents, except the THREAT_MODEL line on `support.start` that this track replaced.

## Frozen files reviewed

- `docs/contracts/tenancy.md`
- `packages/db/test/contract/client-role.allow.json`

No other frozen file differs from both parents. `packages/db/test/contract/client-role.test.ts` and `packages/db/test/contract/write-path.test.ts` are the track's versions (reviewed in T12GS03a); the others are main's.

## Commands

| Command | Exit |
| --- | --- |
| `node tools/verify.mjs --only typecheck`; `--only lint`; `--only check` | 0; 0; 0 |
| `npx vitest run packages/server/test/procedures/audit.test.ts` | 0 (13 tests) |
| `pnpm test:contract`, in full, after the fix | 0 in 1568 s (55,697 passed, 48 skipped) |
| `pnpm kpi:k4 --gate` | 0: 0 failed of 5112 requests, 0 jobs lost or run twice |
| `pnpm verify`, first run | 1 in 1615 s (problem 2) |
| `npx vitest run` on the two failed files | 0 (33 tests) |
| `pnpm verify`, second run, same tree | 0 in 1500 s (55,697 passed, 48 skipped) |
| `node tools/checks/frozen.mjs` | 0 |
| `node tools/checks/frozen.mjs --reviewed` | run after this file was written; its result is in the reviewer's last message |

`pnpm test:e2e` and `pnpm test:a11y` were not run. K4 wrote its reading to `autobuild/kpi.json` and `docs/KPI_LOG.md`. The changes to `autobuild/plan.json` and `autobuild/steps/T12GS06.md`, `T12GS07.md` in the working tree are not mine.
