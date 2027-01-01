STATUS: DONE

Verify: exit 0 in 2521 s

The green run was made by the orchestrator on edd62490e, alone in the container, 23 December 2026 (22:07 to 22:50 UTC): 76,122 tests passed, 0 failed, 50 skipped (log `.tmp/verify-TWS1S01-c.out`). The step's code has not changed since the builder's report; the branch has since merged the bundle (main 84d043c3) and the repair of `sql-isolation.test.ts` (f0d00218c), which end the time limits named below. It was the sixth full run: the builder's three, one after the first merge (17 red in 3 files) and one after the last merge (1 red: `tools/db/prune-test-tenants.test.ts` at its 120 s limit, with 2,968 left-over test tenants) were red. Before the green one the local throwaway database `erp_test` was dropped and made again with `pnpm db:setup` (`autobuild/CHAIN_C.md`, difference 5), and `page-data-settings.test.tsx` was run once so that its cache was warm. No test, check, limit or gate was changed by this step.

What follows is the builder's report of the earlier runs, kept as written; its "NOT green" and "does not hold" speak of those runs.

## Full verify

Verify: NOT green. Same code in all three runs; typecheck, lint and check passed in each.

| Run | Result | Red |
| --- | --- | --- |
| 1 | exit 1 in 2559 s; 75714 tests passed, 6 failed | `request-path` "a locked tenant answers 402"; `ai-eval/builder` (4); `packages/db/test/contract/sql-isolation.test.ts` "with tenant A set" (5005 ms) |
| 2 | exit 1 in 2701 s; 75716 passed, 4 failed | `request-path`, same case; `ai-eval/builder` (2); `sql-isolation`, same case (5006 ms) |
| 3 | exit 1 in 2579 s; 75713 passed, 3 failed and one hook | `request-path`, same case; `tools/kpi/test/kpi.test.ts` `runSuite` (hook, 10 s); `packages/server/test/isolation/offline.test.ts` "T21B grants" (5007 ms); `packages/server/test/inbox/ai/kpi.test.ts` KINB9 (p95 8,064 ms against 8,000) |

On the brief's list of known red tests: `request-path`, `ai-eval/builder`, `tools/kpi` `runSuite`. **Not on it**, so look at these: `sql-isolation`, `isolation/offline`, `inbox/ai/kpi`.

- `sql-isolation` (frozen, not touched): it fails here on an idle machine too, about every second time. First guess, a test database grown by earlier runs, was wrong: on a new `erp_test` it still took 4.9 to 5.0 s. Then measured against an export of HEAD without this step, alternating, new database for each side, `--testTimeout=30000` for the measurement only. Case "with tenant A set": HEAD 5497, 5217, 5182, 4963, 4949, 4534 ms (3 of 6 over 5 s); this step 5846, 4994, 5114, 5357, 4710, 5083 ms (4 of 6). The ranges overlap; the averages (5057 and 5184 ms) are too close for six samples to show a difference or to rule out a small one. The test covers schema `tenant`, where this step adds nothing.
- `isolation/offline`: it uses `world.ts`, which this step changed by one insert for each tenant and one more table in `fingerprint`. Alone it passed twice (4061 and 2754 ms). Not compared with HEAD.
- `inbox/ai/kpi`: a speed target; alone it passed twice.
- `request-path`: alone or beside a few files it passed 2 of 4 times (4448 ms in the last). `ai-eval/builder` and `tools/kpi` passed each time outside the full run.

## Done when

1. `pnpm test packages/db/test/site-domains.test.ts packages/db/test/portal-domains.test.ts packages/db/test/security packages/db/test/platform packages/db/test/domain-safety.test.ts packages/db/test/reserved-subdomains.test.ts packages/db/test/write-path/exports.test.ts`: `Test Files 22 passed (22)`, `Tests 381 passed (381)`; run again after the last verify, same result. The new file (47 cases) has every line of the table; all nine pairs of surfaces, pending and active; `provision_tenant` against a website's name; 20 rounds of three requests at once with exactly one row; the fourth custom name and the second subdomain, also at the same time; `site_switch()` without a row; a tenant's id with another tenant's name in every function.
2. `pnpm test packages/db/test/contract packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-role.test.ts`: `Test Files 10 passed (10)`, `Tests 2192 passed (2192)`. It holds `sql-isolation`, so on this machine it can also be red (above). `packages/db/test/contract` once more after the last verify: 7 files, 1522 tests passed.
3. `pnpm test packages/api-contract/test/contract.test.ts packages/server/test/custom-domains-safety.test.ts packages/server/test/domains packages/server/test/signup/founder.test.ts packages/server/test/isolation/portal-domains.test.ts`: `Test Files 9 passed (9)`, `Tests 112 passed (112)`.
4. `pnpm test packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete`: `Test Files 4 passed (4)`, `Tests 31 passed (31)`, with a tenant that has website names and a neighbour that keeps its own.
5. `pnpm db:migrate` twice on the development database: the second run `migrate: ok, 0 file(s) applied`. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.
6. docs/DECISIONS.md has the record line and the lines of the brief, and four more. **`Verify: exit 0`: does not hold.**

## Changed frozen files

`docs/contracts/tenancy.md` (section 3), with `tools/contract-frozen.json` and its record line. No other.

The three re-created functions were compared with their newest predecessors (`domain_request` and `portal_domain_request` of 2002, `provision_tenant` of 2004) by `diff`: the only differences are the check on `platform.site_domains`, one comment in `provision_tenant`, and `create or replace`.

Deviations:
- The brief says the portal's calls count with `noteHostChange`. They do not; only the workspace's do. The website's request, activate and deactivate count, as the workspace's; the portal's were left alone. `site_domain_check_record` does not count, because it changes no name.
- `site_domain_request` asks the rule on parent domains for `custom` names only. For a `subdomain` it would refuse every free address of a local stack (`sites.localhost` lies under `localhost`).
- The unique index and the limits count by tenant and site, not by site alone, so one tenant cannot take a place of another's site by sending its id.
- `site_domain_request` refuses a null hostname (`INVALID_HOSTNAME`); its twin only lists then.
- Outside "Owns": `packages/server/test/isolation-inputs/types.ts` got the id `siteHost`, which the inputs need. The isolation world seeds a website name for both tenants, not only for B.
- The local throwaway database `erp_test` was dropped and made again with `pnpm db:setup` several times (as S023 and T11A did), for the measurements and before runs 2 and 3.

Skipped: none. No live check belongs to this step.

Used: the portal's functions of migration 2002 and `provision_tenant` of 2004 as patterns, `platform.subdomain_reserved`, `changingHosts` of `platform-api.ts`, the isolation suite's registry and world. Nothing generic, so no package was searched for; none was added. No screen was left out.

For the chain session:
- On this machine `pnpm verify` takes 43 to 45 minutes and several tests stand at their 5 s limit, `sql-isolation` also without this step. Later steps will meet the same.
- SQL does not refuse a custom name at or under the platform's own domain for websites (`SITES_DOMAIN`): it does not know that domain. S04's `reserved()` must, on all three surfaces.
- `tools/domains/backfill.ts` (online step 0100) writes to `platform.tenant_domains` directly, without the lock on the hostname and without a look at portal or website names. That was so before this step.
- `docs/THREAT_MODEL.md` (rows CF-2 and CF-8) and `docs/ARCHITECTURE.md` do not name the eight new functions yet; the brief gave neither file to this step.

## After the merge of the bundle (added by the orchestrator, 23 December 2026)

Tree: 419a5858e (S01 plus 80917a115, which holds main 507155d4). Typecheck, lint and check: ok each.

`packages/server/test/isolation/offline.test.ts`, case "T21B grants", alone, one worker, alternating, in ms:

| | 1 | 2 | 3 | 4 | 5 | 6 | average |
| --- | --- | --- | --- | --- | --- | --- | --- |
| without S01's change to `world.ts` | 3321 | 3486 | 4219 | 3374 | 3836 | 3675 | 3652 |
| with it | 3300 | 3877 | 3687 | 3176 | 3998 | 3756 | 3632 |

No added time is seen; 12 of 12 runs passed.

One full `pnpm verify`, nothing else running: exit 1 in 2789 s; 75,881 tests passed, 17 failed in 3 files. `request-path`, `ai-eval`, `kpi.test.ts`, KINB9 and `offline` were green.

- `packages/db/test/contract/sql-isolation.test.ts`: 4 cases, all time limits (5 s). Alone afterwards: red in 3 of 3 runs (4, 4 and 1 cases, all time limits); before the merge it had passed 3 of 3. Each case opens a new connection for each table and role (`seeded` times `client` and `migrator`), so its time grows with the number of tenant tables: 106 tables now, about 5 s.
- `packages/server/test/inbox/send/window.test.ts`, KINB5 "through the job": time limit.
- `apps/client/test/page-data-settings.test.tsx`: 12 cases. The first ended on its 5 s limit; the others failed on assertions, some with "Failed to fetch dynamically imported module". Alone afterwards: 12 of 12 passed, 3 of 3 runs. S01 changes nothing in `apps/client`.

`inbox/send/window.test.ts` alone: red 3 of 3 on its 5 s limit before the merge of 8fd381775, which holds its repair (main 84d043c3).

Cause of the `page-data-settings` reds (independent agent, diagnosis only): a knock-on, no product defect. Case 1 passes its 5 s limit when the transform cache is cold (inferred for that verify from the cache's file times); its body runs on into case 2, the two `act` scopes of React overlap, and nothing is drawn any more in the file. Shown by experiment: case 1 delayed gives 12 red with the same messages; its body parked, 1 red and 11 green; a longer limit on case 1, 12 green. The "Failed to fetch dynamically imported module" lines belong to other files, which test that case. The file is not changed here.
