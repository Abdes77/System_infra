# Findings handed to later tracks

Problems seen outside a track's own work. The chain session gives each one to the next track
that touches the code named, which repairs the cause with a test and never loosens a check.

| Seen | By | Where | Finding | Given to |
| --- | --- | --- | --- | --- |
| 8 Dec 2026 | T14P closing | `packages/server/test/background/cron.test.ts` | failed once, then passed 3 of 3; timing-dependent | T02A (job worker), 13:25 UTC; repaired by T02A (cursor per test file) |
| 8 Dec 2026 | T10C closing | `e2e/blocks-board.spec.ts:88` | failed once in one run, passed in every later run | the next track that touches the board block (`packages/blocks/src/blocks/board/`); none running now |
| 8 Dec 2026 | owner's conversation, T11C merge | `pnpm kpi:k3` | K3 on main after T01B (31.5 ms) not re-read with the code now in main | T02A read it after merging main cafa3ee: list p95 30.9 ms, grouped 813.2 ms (confirmed) |
| 8 Dec 2026 | T12A closing | `pnpm kpi:k3` | T12A read K3 list p95 542 ms on main where T02A read 30.9 ms the same hour; the reading depends on the machine or on whether the record index was filled | settled 20:40 UTC: T12A never ran K3; its 542 ms was T00's stale reading from before the index. Fresh run on main a06f002, twice: 44.7 / 42.2 ms list p95, 968 / 932 ms grouped; index used (all fields ready; 524 ms only with RECORD_INDEX=off). No bug |
| 8 Dec 2026 | T12A closing | staff support sessions | `support.start` takes no staff lock; the tenant redeem route does not re-check the staff member (medium, in THREAT_MODEL) | T12G |
| 8 Dec 2026 | T14R closing | `pnpm kpi:k4` (main) | jobs lost in about half the runs on main too | repair track TK4 (priority 1) |
| 8 Dec 2026 | T14R closing | `e2e/blocks-actions.spec.ts:61` | flaky once | the next track that touches the actions block |
| 8 Dec 2026 | T14R closing | `packages/db/test/ping.test.ts` | timeout race | TK4 if it changes the db package, else the next track that does |
| 9 Dec 2026 | T15T closing | KPI id `KT1` | the tax package's KT1 collides with part 32's KT1 (`autobuild/specs/TS9*/SPEC.md`) | rename part 32's before TS9B starts |
| 9 Dec 2026 | T15T closing | `e2e/blocks-actions.spec.ts:61` (second time) | race on main: the optimistic row shows before `records.create` commits, then the test calls `records.list` | the next track touching the actions block, or a small repair track if it fails a third time |
| 9 Dec 2026 | T08A closing | `callConnector` output | decoded basic-auth value echoed | T08E (a Done-when in its spec) |
| 9 Dec 2026 | T08A closing | procedure error reporting (T08AS16) | the reporting gap recorded in DECISIONS | the next track that changes the request path |
| 9 Dec 2026 | T08A closing | `pnpm kpi:k3` | 622.6 ms taken before T01B's index was in the branch; settled: not a regression | rule: a K3 reading without a ready record index is recorded as "not measured" |
| 9 Dec 2026 | TSEC1 closing | `e2e/builder-page.spec.ts:30` | flaky once | the next track touching the builder page |
| 9 Dec 2026 | TSEC1 closing | `e2e/blocks-board.spec.ts:68` | flaky once (board block, second board flake) | the next track touching the board block |
| 9 Dec 2026 | TSEC1 closing | permissions `units.test.ts` | runs 28.8 s of its 30 s limit | the next track touching permissions: make it faster, never raise the limit |
| 9 Dec 2026 | TSEC1 closing | `report.mjs` | prints "no row for suite kpi:jobs" (exit 0) | the next track touching tools/accept |
| 9 Dec 2026 | T01A closing | migrations: `provision_tenant`, `signup_insert`, `domain_request` | 0090 (TSEC1) re-created them; T01A's 0126 restores T01A's versions with the safe search path. A later change to these functions re-creates them in a migration numbered after 0126, keeping F-02 closed and the pg_temp rule | every track that changes these three functions (T06B, T06C, TS6A, TS7B, T19W, T12E so far by design) |
| 9 Dec 2026 | T01A closing | migration `1499` | T01A used 1499 (pg_temp on fx_rates_*) inside part 14's block | part 14 tracks: do not reuse 1499 |
| 9 Dec 2026 | T01A closing | flaky once: `isolation-probe.test.ts`, `connectors/leak.test.ts`, `background/cron.test.ts`, `e2e/blocks-actions.spec.ts` | seen once each | TFX1 (add to its list) and TK4 (blocks-actions) |
| 9 Dec 2026 | TK4 closing | `e2e/crm.spec.ts:81` | CRM board keyboard drag fails in 2 of 4 full runs | TFX1 |
| 9 Dec 2026 | TK4 closing | `packages/db/test/ping.test.ts`, `e2e/blocks-actions.spec.ts:61` | made deterministic | repaired by TK4 |
| 9 Dec 2026 | T13A closing | `pnpm kpi:k3` grouped total | 992 ms of 1,000 (one run 1,075 ms) on unchanged query code | watch: the next track that runs K3 reports it; if it misses on a ready index, a repair track |
| 9 Dec 2026 | T13A closing | browser suite time | 1,905 of 2,100 s | the next track adding browser tests keeps within the limit |
| 9 Dec 2026 | T13A closing | client `members.tsx`, Welcome page | read data through the runtime's query client instead of the block hooks | the next track touching those screens (no new UI: repair only if a change needs it) |
| 9 Dec 2026 | T13A closing | `docs/HUMAN_TODO.md` | two items numbered 9.19 (T13A and T09C) | renumbered: T09C's item is now 9.20 (9 December) |
| 9 Dec 2026 | TOBS closing | guard against a Sentry SDK or a DSN in the repository | runs only in TOBS's step gates; no permanent `pnpm check` | the next track touching tools/checks: add it to `pnpm check` |

- 9 Dec 2026 (chain): T14E (T14ES02 review) and T15V (T15VS01 review) both changed `closureMove` in `packages/permissions/src/server/org.ts` to cure the slow org-units delete/timeout (also on TFX1's list as the `units.test.ts` flake). Three branches touch it; whichever merges first sets it, the others reconcile at their main merge, with the independent review the permissions rule needs.

- 10 Dec 2026 (chain): T08C open points (runAs not checked against author's rights; watched fields/step value keys not checked against hidden fields; upgrades.rollback and template upgrades skip workflow checks) handed to T08E (spec note). Security-relevant: T08E must close them before workflows run for tenants.

- 10 Dec 2026 (chain), accounting-resume list: from T15X (merged c7b9931, report autobuild/archive/T15X/reports/T15XS11a.md): the KPI id KX1 clashes with part 13's KX1 (rename one when accounting resumes); six e-invoice model members have no record source yet (to be mapped by T15S/T15I). Also T14C note (T14S must validate packs after the layer merge) and T14E notes (empty AWAITING_SECTION_10; reconcile closureMove with TFX1's insert).
| 11 Dec 2026 | T12C closing | design part 12 §2.6; `packages/records` index plan | a role scope over an indexed `orgUnit` field is not served by the record index (read conditions are never index candidates); scoped list p95 over 2,000,000 records: 215 ms at 13 units, 685 ms at 2,000, 2,395 ms at 10,000 (K3 target 300 ms exceeded from about 2,000 units) | the next track that touches the index plan or row scopes |
| 11 Dec 2026 | T12C closing (T12CS06 review) | `packages/api-contract/src/schemas/config.ts` `fieldBodySchema` and the draft merge | a field's `unique`, `onDelete` and `autoNumber` are dropped on a `builder.draftGet`/`draftApply` round trip (since T03S08): data loss in the builder | the next track that touches `packages/api-contract` field schemas |
| 11 Dec 2026 | T12C closing (T12CS14a) | `tools/db/prune-test-tenants.mjs` | only closes old test tenants, never deletes them; the local `erp_test` reached 74,209 tenants and `packages/db/test/reserved-subdomains.test.ts` timed out (5 s) | the next track that touches `tools/db` |
| 11 Dec 2026 | T12C merge of main | `packages/records` reads of a `json` type in the split layout | a read with a large permission condition (the 20,000-parameter rule of `packages/records/test/via/via-read.test.ts`) takes about 3.5 s on `tenant.records_v2` (32 hash parts, pruned only by the row policy at run time) against 0.25 s on a typed table; the test now has a 30 s limit. Cause (found by the CI failure of PR #42): `in` compiled to one `or`-ed equality per entry, copied into the plan of each of the 32 parts; planning took 3.5 s and a parallel plan needed 295 MB to 570 MB of shared memory (CI: "could not resize shared memory segment") | repaired by T12C (CI repair): a field `in` constants is one `= any(array[...])` per node, a scalar subquery from 100 entries, every value still its own parameter (`docs/DECISIONS.md`); the case now takes about 1.1 s in all (planning 3,540 ms to 77 ms, plan 39 MB to 0.9 MB), proven by `packages/records/test/via/via-bound-plan.test.ts` |

- 10 Dec 2026 (chain, from T02B): the shared local test database accumulates closed test tenants (~70,000; prune closes, never deletes), so any test walking all tenants slows verify (T02B's forEachTenant{all} test pushed verify over 600 s; it now uses a scratch DB). Candidate repair: tests that walk all tenants use a scratch database, or the test setup deletes closed test tenants. Not assigned yet.

- 11 Dec 2026 (chain, from the TK3 independent review): non-blocking test gaps: no committed test runs totals with workers launched beside another tenant's rows, nor grouped/by-period totals under a read condition or hidden field; the settings-reset test may read another pooled connection; the new 'stored date that is no date' test fails under SAMPLE_FORCE_INDEXED=1 (4 other records files already fail there); get.ts:194-197 comment inaccurate. Candidate for a later test-hardening step (TS10 or a repair track).

- 11 Dec 2026 (chain, from TDEP): open low findings: Stripe onPaid guard for platform hosts (billing/hooks.ts); staff support.start and tools/domains/backfill do not check platform hosts. T20A/T20B (portal) must use server/hosted.ts and the function build instead of apps/portal/api/index.ts.
| 11 Dec 2026 | T12C merge of main | `packages/records` reads of a `json` type in the split layout | a read with a large permission condition (the 20,000-parameter rule of `packages/records/test/via/via-read.test.ts`) takes about 3.5 s on `tenant.records_v2` (32 hash parts, pruned only by the row policy at run time) against 0.25 s on a typed table; the test now has a 30 s limit. Cause (found by the CI failure of PR #42): `in` compiled to one `or`-ed equality per entry, copied into the plan of each of the 32 parts; planning took 3.5 s and a parallel plan needed 295 MB to 570 MB of shared memory (CI: "could not resize shared memory segment") | repaired by T12C (CI repair): a field `in` constants is one `= any(array[...])` per node, a scalar subquery from 100 entries, every value still its own parameter (`docs/DECISIONS.md`); the case now takes about 1.1 s in all (planning 3,540 ms to 77 ms, plan 39 MB to 0.9 MB), proven by `packages/records/test/via/via-bound-plan.test.ts` |

- 12 Dec 2026 (chain, from TRST1 CI): packages/server/test/request-path/request-path.test.ts:395 "with unsafeDbEnv('superuser') the server entry refuses to start" timed out at the default 5 s on a GitHub runner (spawns the server with tsx; cold start). Passed on re-run/locally. Candidate for the next flaky-test repair track: repair by cause (e.g. spawn a prebuilt entry or wait on the process's own exit signal), never just a longer timeout.

- 12 Dec 2026 (chain, T08E merged 84f7ea7), accepted lows confirmed by the owner's conversation:
  1. **Must close before any `workflows.*` key goes on (go-live checklist, HUMAN_TODO next to the workflows switch):** a `runAs: trigger` workflow's `trigger_user` reveals who saved a record the publisher cannot read. Not assigned yet; candidate for a small priority-1 track before the workflows switch.
  2. Two limit checks made either side of UTC midnight lock different `workflow_usage` rows, so steps at that instant may together pass a monthly limit by a small amount.
  3. A run in flight at a restore point can come back stuck (RUNBOOK: cancel it).

- 12 Dec 2026 (chain, from TPERF): acceptance records without an `at` time can carry stale readings through merges (it produced a stale 200 s test:split limit). Candidate check: refuse acceptance rows without `at`.

- 14 Dec 2026 (chain, from T07D): full `pnpm verify` of main + a track now takes ~1,311 s on a 4-CPU container (acceptance limit 1,000 s); under that load main's custom-domains-safety "email the admins…" and permissions service.test "union of several roles" time out at 5 s. Verify time is the next bottleneck: candidate priority-1 track after the reset (split or parallelise verify, find the slowest suites by measurement; never drop or loosen a test).

- 2026-12-17 (chain, TOBX pull request 53): `packages/records/test/scope-index-review/implies.test.ts` hit its 5 s TestTimeoutError on GitHub's verify (run 50158988632, head 415a763), passed on rerun. Same family as the 5 s GitHub timeouts TVSP's close left open. Needs a by-cause repair (no timeout raise) in a later track.

- 2026-12-18 (chain, TS9M pull request 57): `tools/tenant-restore/test/cli.test.ts` failed once on GitHub's verify (head c1767744: "capture needs the fake source", source_failed under load), passed on the next run. Needs a by-cause repair in a later track (no timeout raise).

- 2026-12-18 (chain, T07D close): `connectors/call.test.ts` lock probe deadlocked once (PostgreSQL 40P01) on main. Needs a by-cause repair in a later track (no timeout raise, no retry added to hide it).
- 2026-12-18 (merge session, MUST before customer data goes live): `config.resolved` pages can name hidden field ids (pre-existing). Assigned to TS10A as a MUST repair with an isolation test and independent review.

- 2026-12-18 (T10D, chain B): when a gate's `pnpm verify` times out, `ab.mjs`'s `killTree` kills only the gate's process group; the `pnpm test`/vitest tree started by `tools/verify.mjs` keeps running (re-parented to init) and slows the next gate. Seen after the T10DS03 build gate; the orphan was stopped by hand. Candidate repair in the tooling: kill the verify child's own group too. Also: this container's `pnpm verify` ran 890–1,080 s against the 1,000 s limit; three T10D gates timed out with every test passing and passed on the re-run.
- 2026-12-18 (T10D): `frozen:reviewed` fails in a shallow clone (the 2026-12-09 merge it reads is cut off); `git fetch --unshallow` fixed it. Track sessions should start from a full clone.
