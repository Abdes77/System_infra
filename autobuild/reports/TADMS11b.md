STATUS: DONE

Built in lane 5, uncommitted. No `save` and no full verify (contract section 3). Every command ran through `lane.sh run 5`.

## Done when

- `details.test.ts`: `a website whose host has an umlaut is taken, also after 10,000 calls in one process`: passes. `website` in `details.ts` uses `new URL` in a `try`.
- `details-procedures.test.ts`: read and change; each invalid member alone and all ten at once (`VALIDATION`, path = the member, no value in the answer, nothing written); `laterOnly` for each of the nine states of a request; the task `advertiser_data` appears, changes and ends. It runs in a scratch database, because M7-4 sets TikTok's numbers, which count for every customer.
- `the customer's screen needs no second call`: a table of 16 parts of TADMS34, each checked for a tenant with each of the seven needs; each need compared whole; nothing needed: an empty list and no member missing.
- The matrix (`part-41.test.ts`): no grant, grant only, `customize` only, admin, other tenant, nobody signed in, API key, feature off. A refusal writes no row, audit row, event or task.
- The three files: `tadm-checks.mjs tests ...`: exit 0, 3 files, 98 tests.
- `needs tadh`, `apart`, `contract`, `attacks --step TADMS11b` (5 cases: M6-11, M7-4, M8-1, M8-2, M8-3): each exit 0.
- `pnpm kpi:k2 --gate`: exit 0, 100% (23845 of 23845).
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (3918 cases, procedures covered 308 of 308). **This was the seventh run; the six before it were red**, see "K1" below.
- `phases.sh` under the `flock` of the coordinator: typecheck, lint and check exit 0. `scope TADMS11b`: exit 0.
- Beside them: `pnpm test packages/api-contract packages/server/test/isolation packages/server/test/billing-stage apps/client/test/page-data-chunks.test.tsx packages/server/test/request-path`: 105 files, 4650 tests passed. `packages/server/test/advertising/managed`, `packages/server-admin/test/advertising` and `packages/server/test/api-keys/attacks.test.ts` passed in an earlier run; its one failure, the list of procedures in `docs/ARCHITECTURE.md` section 10, is mended and passes in the run above.

The last change of code is the `afterAll` of `part-41.test.ts`, which deletes the tasks the file made. The three files, K2, typecheck, lint, check and `scope` ran after it; K1 and the 105 files ran before it, and neither runs that file. A first try of these checks was stopped at its time limit while it waited for the lock of a full run; it had tested nothing and was started again.

## K1

Seven runs, each with exactly one failed case, until the last. No failed case calls a procedure of this step.

| Run | Failed case | What it was |
| --- | --- | --- |
| 1 | `connectors.test.ts` case 10, over 5 s | load; passes alone; known (TADM-F35) |
| 2 | `experiments.test.ts` TAB1 attack 6, `relation "pgboss_t_..." does not exist` | the test lists the tables, then another test file drops its queue; passed in the isolation folder's own run |
| 3, 4, 5 | `platform-api.test.ts` `ads_watch_next`, over 5 s; also when run with one other file | **not load**, see below |
| 6 | `lifecycle.test.ts`, no lifecycle procedure answers a record value, over 5 s | load; passes alone |
| 7 | none | exit 0 |

`ads_watch_next`: the case takes every watched account at Google out of `erp_test`, twice, at about 18 ms each. Each isolation or K1 run leaves slots `k1-slot-<tenant>`; the next global setup closes their tenants, and from then on they are watched. After my repeated runs there were 396, 252 of them of closed tenants. **I deleted these leftover rows by hand in lane 5's own test database** (`platform.ads_slots`, `external_id like 'k1-slot-%'`; 252, 222 and 78 rows, before runs 5, 6 and 7), and no other database. No test, limit or check was changed. `join.sh` rebuilds the databases before its full run, so main starts without them; a lane that runs K1 often will meet this again.

Rule 14: nothing generic was built, so nothing was searched for. Used: `saveDetails`, `readDetails`, `missingFor`, `readRequests`, `putAdsTask`, `endAdsTask`, `tenantTasks`, `platformLink`, `managedText`, `trades`, `tenantAdmins`; in tests `crmWorkspace`, `keyFor`, `v1`, `scratchDatabases`.

Deviations:
- **`since` is not the instant the task was opened.** `platform_api.ads_tasks_of` does not answer `opened_at`, our migrations 4120 to 4126 are closed for changes (contract section 5) and no number is free. So `since` comes from the columns of the request (`reason_since`, `identity_asked_at`, `identity_none_at`, `made_at`, `barred_at`) and is null where they do not tell: always for `platform_not_possible`, and for `advertiser_data` until the job has set the reason `details`.
- **`pageName` is known only while `identity_wanted` still holds the Page that stands in the request**; no other column of ours has its name. Else null.
- `accountId` is null for the two needs that are not about one platform (`advertiser_data`, `platform_not_possible`).
- `lookedAt` and `nextLookAt` are always null, as the brief says, until TADMS16e.
- The need `advertiser_data` is shown with what is missing at the moment of reading, and not at all when nothing is, even if its task is still open. Reading writes nothing.
- `fixedForever` names `currency` by its code alone: `en.json` has no label for it, and it is not written here.
- "How far each platform is" on the screen of TADMS34 is `advertising.status` (TADS, TADMS12b) and is not in this answer.
- Size: about 1,300 changed lines with tests, above the aim of 770. The contract, the handler and their tests have no clean cut.

Known limits:
- The tasks are put after the data is committed, because a task cannot be in that transaction (contract section 4). When the process dies between the two, `details_changed` is missing; the event `advertising.details.changed` is there for the job of TADMS13c.
- A change while a request is `sending` or `unknown` puts no `details_changed`, because by the brief no account exists yet. The account may then be made with the older data.

Also changed: `packages/server/src/advertising/managed/tasks.ts`: `details_changed` takes the param `changed` (names of members), which attack case M6-11 asks for. `packages/api-contract/src/index.ts`: exports the schemas and lists (contract section 6, point 33). `docs/ARCHITECTURE.md`: one row in the table of section 10, which `packages/api-contract/test/contract.test.ts` compares with the contract.

Provides: `advertising.details.get`, `advertising.details.set`, `followDetails`, `missingNow`, `hasAccount` and the schemas of the answer:
- `@erp/api-contract`: `advertisingDetailsSchema`, `advertisingNeedSchema`, `advertisingDetailsInputSchema`, types `AdvertisingDetails`, `AdvertisingNeed`, lists `ADVERTISING_DETAIL_MEMBERS`, `ADVERTISING_DETAIL_SOURCES`, `ADVERTISING_NEEDS`, `ADVERTISING_PLATFORMS`.
- `advertising.details.get()` and `advertising.details.set({ values })` → `{ ok, missing }` or `{ ok, laterOnly }`. Both index files have `advertising: { ...advertisingManaged }`; TADS adds its members beside it.
- `managed/details.ts`: `followDetails(db, { changed, now }, deps?): Promise<{ missing, laterOnly }>`, to be called after every change of the data by whomever (TADMS13c, TADMS26); `missingNow(details, requests): DetailMember[]`; `hasAccount({ state }): boolean`.

For later steps:
- TADMS01, TADMS12b: `new Date()` stands once, at the top of `advertising.details.set` in `packages/server/src/procedures/advertising/managed.ts`.
- TADMS10r, or whoever next writes a function of ours: let `ads_tasks_of` answer `opened_at`; `since` then takes it.
- TADMS13c: call `followDetails` when a legal entity, domain or knowledge source may have changed; compare what was sent when a request becomes `made`.
- TADMS16a: keep the Page's name in `identity_wanted` after its route is claimed, else the screen cannot name the Page.
- TADMS26: after the staff's `details.set` call `followDetails`. TADMS26b, 26c: `details_changed` has `params.changed`; the staff view does not show it yet.

Skipped: none

First full run (30 December, 04:50 UTC): exit 1 after 2,901 s, one test red, `test/support/staff-member.test.ts`: the test file `details-procedures.test.ts` removed the member of staff it makes inside a larger hook, and the rule wants the line `afterAll(removeSupportStaff);`. Mended in that file; no other test and no check was changed.

Lines for docs/DECISIONS.md:
- TADMS11b: `advertising.details.get` says since when a need waits from the columns of the request, null where they do not tell, because `ads_tasks_of` does not answer when a task was opened and our migrations are closed.
- TADMS11b: `missing` is the union over the platforms that are wanted, in one task without a platform; while none is wanted `get` names what any platform would ask for, and no task is put.
- TADMS11b: `set` answers `{ ok, laterOnly }` without `missing` once an account exists, as Q41.1265 says; `get` has both.
- TADMS11b: `details_changed` is one task for each account that exists and names the members that changed now and those that are no longer as they were sent, because the params of an open task are replaced.

Lines for autobuild/FINDINGS.md:
- TADMS11b (open; a test of this track, TADMS05c): `packages/server/test/isolation/platform-api.test.ts`, "ads_watch_next", takes every watched account at Google out of the shared test database, twice, at about 18 ms each. Every isolation or K1 run leaves slots whose tenants the next global setup closes, so it goes over 5 s for good after some runs on one database: red in 3 of 7 `pnpm kpi:k1 --gate`, and when run with one other file. Remedy: the global setup, or the test's world, removes its `k1-slot-` rows.
- TADMS11b (tests this step does not touch): red once each in 7 runs of `pnpm kpi:k1 --gate` beside other lanes, green alone or in the isolation folder's own run: `connectors.test.ts` "case 10" and `lifecycle.test.ts` "no lifecycle procedure answers a record value" (5 s limit); `experiments.test.ts` "TAB1 attack 6" (`relation "pgboss_t_..." does not exist`: it lists the tables, then another file drops its queue).

Verify: exit 0 in 2746 s (2569 test files, 113436 tests)
