# Plan review of track T11D

Two rounds. No agent ran on Fable (owner, 9 December 2026): the completeness and architecture
critic, which the chain gives to Fable, ran on Opus at high and is owed to Fable
(`autobuild/FABLE_OWED.md`).

- **Round 1:** three read-only critics, all on Opus at high. C = completeness and architecture
  (in place of Fable), S = step design, K = model, effort and cost.
- **Round 2:** one critic on Opus at high (R).

The planning agent applied the findings, and `node autobuild/ab.mjs validate` reports no errors.
One warning is left: the last step is kind `docs`, not `accept`. That is answered below.

## Round 1

| Finding | Verdict | What was done, or why not |
| --- | --- | --- |
| C1 MUST `fleet/text.ts` would copy the email catalog lookup | applied | `catalogText` is now generic in `packages/server/src/emails/text.ts`; `emailText` is a thin wrapper of it, and `alertText`/`reasonText` are built on it (contract §5, T11DS03, DECISIONS). |
| C2 MUST T11DS02 has no review; T11DS06 could change reviewed modules; T11DS05b has no isolation item | applied | T11DS02 now has an independent review on Opus at high. T11DS06 owns only the tick, the cursors, the cron route and the worker; the reviewed modules are protected and pass a `kept T11DS05b` check. The T11DS05b reviewer has an isolation item. |
| C3 MUST `isolation.run` would run the real probe on the shared database | applied | A running check holds the lease row `<prefix>.isolation.running` (one statement to take, one to release). The seam `setIsolationCheckForTests` lets T11DS04 and T11DS05 use a fake probe; one dedicated case proves the 409. T11DS06 clears the keys it asserts first. |
| C4 MUST KF2 never measures a tick with the isolation check; a part could claim and then skip | applied | The KF2 harness runs one isolation-due tick inside its 8 s budget and records the probe's time. A part checks the time it needs before it claims (contract §3, §6). Per-database units are left for TS6 (DECISIONS). |
| C5 MUST KF2 is optimistic: the fleet tenants have no configuration | applied | The fleet tenants get real published configurations, copied from a tenant provisioned through the product path, or a measured `getPublished` time is added per tenant (T11DS05b, reviewer item). |
| C6 SHOULD the browser suite's stack would run fleet ticks | applied | `FLEET_TICKS=off`, read once in `worker.ts`, is set in `.env.e2e` and listed in `.env.example`. |
| C7 SHOULD the fleet tick takes the whole cron budget | applied | The cron route gives the fleet tick at most `FLEET_CRON_BUDGET_MS` (12 s), so the ticks of T11E and T11F keep the rest. |
| C8 SHOULD the param pattern accepts slugs | applied | Each rule declares a kind per param; `raiseAlert` refuses anything else. |
| C9 SHOULD snapshots of closed tenants count | applied | `tenant_bad`, `fleet.overview` and the list filter use active tenants' snapshots only, with tests. |
| C10 SHOULD no test that the catalog covers each rule's params | applied | Added to T11DS03b: every rule has a title and body, and every `{{name}}` is a declared param. |
| C11 SHOULD the change to design §10's interface (`admin:alerts.*`) is not named | applied | DECISIONS line; T11DS08 writes it into ARCHITECTURE. |
| C12 SHOULD T11DS05b's dependencies | applied | `depends_on` now includes T11DS05. |
| C13 SHOULD time cap for T11DS04; verify time before and after in each report | applied in part | 15 s per new file of T11DS04 and T11DS04b; the track's new files are held by `t11d-checks.mjs durations` on the gate's own verify report. The before-and-after report is declined: it would make every builder run the full verify (DECISIONS). |
| C14 SHOULD alert mail must not carry `tenantId`; the link points at a deferred screen | applied | T11DS03 tests that no `emails_sent` row is written; T11DS08 adds a line under Q11.49. |
| S1 MUST restricted evaluation could resolve other files' alerts | applied | `evaluateRules` takes `tenantIds`, `databaseIds`, `workerIds` and `includePlatform` and reconciles only inside the restriction, with a test (contract §5). |
| S2 MUST `jobs_failing` and `worker_down` read shared tables in tests | applied | Seams `workerIds` (passed to `liveWorker`'s `ids`) and `openCounts(tenantIds)` when restricted. |
| S3 MUST tests on default parts change as later steps add parts | applied | Exported part factories; every test passes `parts` explicitly; only the sweep's own test moves the clock 90 days. |
| S4 MUST (= C3) | applied | As C3. |
| S5 MUST T11DS05b `depends_on` | applied | As C12. |
| S6 MUST T11DS06 must run the full browser suite | applied | `pnpm test:e2e` with a 2,700 s limit; its wall time is compared with the last accepted reading. |
| S7 SHOULD inject a clock for the budget | applied | `clock?: () => number` on the tick options; the budget tests advance it from inside fake parts. |
| S8 SHOULD no fake timers around database work | applied | T11DS06 runs `startFleetTicks({ everyMs: 50 })` on real timers; contract §8 says the same. |
| S9 SHOULD `fleet.overview` and `isolation.checks` tests read platform-wide data | applied | They assert deltas and the file's own planted rows only. |
| S10 SHOULD case 1 does not see the failure reads | applied | Recorded through both seams (the `TenantDb` wrapper and a recording queue); the queue side sends only `openCounts`. |
| S11 SHOULD T11DS04 is too big | applied | New step T11DS04b, "Health in the tenant list" (sonnet at high, Opus review at high). It, or T11DS05b, may tune the list query for KF1. |
| S12 SHOULD `stopOnSignal` exits before the tick loop stops | applied | One combined stop handle; the call order is kept; `one-reporter.test.ts` is named in the brief. |
| S13 SHOULD environment, timers and cleanup in tests | applied | Contract §8: configuration through deps, real timers by default, each file deletes its alerts, checks and cursors; T11DS06 reports the slowest files. |
| K1 MUST builders run the full verify repeatedly | applied | Briefs list the narrow commands; the gate runs the full verify; reviewers are told the same. |
| K2 SHOULD a time budget for the new test files | applied | `t11d-checks.mjs durations` (20 s per file, 90 s together), in the checks of every step that adds tests. |
| K3 MUST (= C2) | applied | T11DS02 review on Opus at high; `poolProbe` assertions in T11DS02 and in T11DS05 case 1. |
| K4 MUST (= C2) | applied | T11DS06 scope narrowed, with the `kept` check. |
| K5 MUST owed Fable reviews | applied | The DECISIONS line names them; the BUILD_REPORT item of T11DS08 lists them; the orchestrator keeps `FABLE_OWED.md`. |
| K6 SHOULD (= C2) | applied | Isolation item for the T11DS05b reviewer. |
| K7 SHOULD T11DS05b on sonnet at high | declined | This round added real configurations, the isolation tick and possible tuning of `health.ts`, so it stays on Opus at medium (DECISIONS). |
| K8 SHOULD name the suites whose limits may be lowered | applied | Six named suites only, each at least 1.5 times its measured time, never `minPassed`. |
| K9 SHOULD (= S11) | applied | As S11. |
| K10 SHOULD T11DS03b on Opus at medium | applied | Review stays on Opus at high. |
| K11 SHOULD the acceptance suites run twice | applied | T11DS07 runs them once. Its gate checks the records after the newest code commit (`t11d-checks.mjs accept`) and reruns the short proofs; `skip_verify`. |
| K12 SHOULD T11DS08 does not need the full verify | applied | `skip_verify`; the gate runs `node tools/verify.mjs --only check` and the tests that read the shared documents; sonnet at medium. |
| K13 SHOULD checks repeat what verify runs | applied | Narrow test lists moved into the briefs; the checks keep migrations, contracts, KPI gates, slow and browser tests, and the track checks. |
| K14 SHOULD T11DS06 stays at medium | applied | Unchanged. |
| K (cost critic) change the Environment section of `autobuild/RULES.md` | declined | The track may not edit `RULES.md`; the advice is in the briefs and in contract §8 (DECISIONS). |

## Round 2

| Finding | Verdict | What was done, or why not |
| --- | --- | --- |
| R1 MUST a staff-permission migration numbered 1111 runs before `1200_staff_roles_data.sql` on a fresh database | applied | The migration is now `1205_fleet_staff_permissions.sql`. No part-11 number works: the `owner` and `support` rows and `version` come only from 1200 (whose insert is `on conflict do nothing`), and 1201 set the precedent for T11C's names. 1205 is free in design part 12's list. This is an exception to chain rule 1, recorded in DECISIONS. Changed in contract §1, T11DS04, T11DS07, T11DS08, the plan's checks and the K4 KPI, and `ALLOWED_MIGRATIONS`. |
| R2 MUST `dispatch-role.test.ts` calls the admin cron route with the secret | applied | Named in T11DS01: seam `fleetTick: false` only, `fleet: null` in the answer (contract §3). It is in "What you run yourself" and in the reviewer item, and a `test:contract` check of that file was added to the plan. |
| R3 MUST a protect path that may not exist turns protection off | applied | `text.test.ts` and `cursors.test.ts` are now required, and the files checks demand them. T11DS03 now also depends on T11DS02, so the T11DS02 test files it protects always exist. Every other protected path is created by a required earlier step or exists today. |
| R4 MUST the part factories' deps are not pinned | applied | Contract §3 and §6 pin them: `rulesPart(rules?, { queueOf, databaseIds, workerIds, includePlatform, alert })`, `isolationPart({ probe, databaseIds, alert })` and `runIsolationCheck({ …, deps })`. T11DS03b tests one case through each. |
| R5 SHOULD leftover cluster roles disturb T11DS06's probe | applied | The stack test wraps the probe and keeps only defects naming `tenant_selftest`. |
| R6 SHOULD the owed-review list must include T11DS04b | applied | The DECISIONS line and T11DS08's list now include it; the orchestrator fixed `FABLE_OWED.md`. |
| R7 SHOULD T11DS08's word list must match the plan; one verify figure | applied | Added `FLEET_TICKS` and `locales/en.json` to the word list; "about 810 of 1,000 s (812 s last measured)" everywhere. |

## Warnings left

- "The last step should be kind accept": the spec orders acceptance (T11DS07) before the documents
  (T11DS08), as T11C did, because the documents take their readings from the acceptance report.
