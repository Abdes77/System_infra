# Fable reviews owed (one list for the whole build)

Until 22 December 2026: The owner decided on 9 December 2026 (docs/DECISIONS.md) that Fable reviews wait for the very
end. Every review that would have run on Fable is listed here; the reviews the rules require
before a merge were done on Opus at high effort by an agent that did not see the work. The Fable
pass over this list runs only when the owner says so. Each track adds its lines at closing.

**Changed on 22 December 2026** (the owner: "Fable should be used when it is required"): the reviews no longer wait for the end. `autobuild/COORDINATION.md` section 13 names the four kinds of review that are required on Fable; a line below of one of those kinds is still owed and is done now, as each account's Fable usage allows; every other line is closed as done on Opus. The keeper of main sorts the list once.

Sorted on 31 December 2026 for the lines of chains A, B and E: 272 rows are closed and taken off, each with its evidence in `autobuild/reports/fable-owed/SORT.md`; 248 are still owed and are worked off by chain E.

Done on Fable on 2026-12-31 and taken off the list: 10 rows, the customer portal, its policy, public links and domains (`autobuild/reports/fable-owed/portal.md`). Sound. P-1 and P-2, both low and about availability only (open). 13 planted faults, all red.

Done on Fable on 2026-12-31 and taken off the list: 16 rows, payments, plans and sign-up of a paying customer (TUI08) (`autobuild/reports/fable-owed/billing.md`). The money paths hold: no way found to a second charge, a charge not shown, or another person's sign-up, workspace or payment. BIL-1 medium, BIL-2 to BIL-4 low (open). 45 planted faults, 43 red. Three rows stay on the list for the part named in them.

Done on Fable on 2026-12-31 and taken off the list: no row of its own (asked for after the review of the access policy), who may publish a configuration that gives rights (`autobuild/reports/fable-owed/publish-delegation.md`). The check holds for what the contract names, on publish and rollback alike. One medium and six low findings (open). 11 planted faults, 10 red.

Done on Fable on 2026-12-31 and taken off the list: 21 rows, the sign-in core (`autobuild/reports/fable-owed/signin.md`). Sound: no way found to a session, or a stronger one, than the rules allow. Two low findings, SI-1 and SI-2 (open). 38 planted faults, all red. One row (TUI01's last merges) stays on the list with its permission half.

Done on Fable on 2026-12-31 and taken off the list: 18 rows, the access policy inside one company (`autobuild/reports/fable-owed/access-policy.md`). 17 sound, 1 with a finding: AP-F1 (medium, new, open). 40 planted faults, all red.

Done on Fable on 31 December 2026, before it came on the list: the rows of track TINB4, by one review of the whole track (`autobuild/archive/TINB4/FABLE_OWED.md`; the repairs, reviewed on Opus, in `autobuild/archive/TINB4/reports/TINB4closing-repairs.md`). Nothing is owed.

Done on 30 December 2026 and taken off the list: the nineteen rows of track TADY, by one review of its whole money code on the merged head (`autobuild/archive/TADY/reports/MERGE29.review.md`; its repairs, reviewed as usual, in `MERGE29R.review.md`).

Done on Fable on 29 December 2026 and taken off the list: the two rows of track TSI1, S11 with the two merges of main (`autobuild/archive/TSI1/reports/TSI1S11.fable.review.md`) and S12a (`autobuild/archive/TSI1/reports/TSI1S12a.fable.review.md`). No must finding; what they led to is in `autobuild/archive/TSI1/reports/TSI1.repairs2.md`.

Done on 25 December 2026 and taken off the list: the five rows of track TS9C (its reports `autobuild/archive/TS9C/reports/*.fable.review.md`, no must finding).

Done on 23 December 2026 and taken off the list: the design review of part 45 (`docs/design/part-45-review.md`, "Second review").

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T04 | T04S15 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md`. **Read in part on Fable; left: A in part: kind checks of tenant-store/loader not read** |
| T04 | T04S16 | second look (review done on Opus at the Fable limit) | `autobuild/archive/T04/FABLE_OWED.md`. **Read in part on Fable; left: A in part: config merge.ts, diff.ts not read** |
| T15V | T15VS01 | review of the shared vendor request (network boundary carrying the access point's key), done on Opus at high | commits `2658350058d1`, `d636cf7e` |
| T15V | T15VS01 (review repair) | independent review of the `closureMove` delete rewrite in `packages/permissions/src/server/org.ts` (permissions area), done on Opus at high: approve | `d636cf7e`; `autobuild/reviews/T15VS01-org-closure.independent-review.md` |
| T15V | T15VS04 | review of the Storecove access-point adapter (handles the API key), done on Opus at high | commits `16b2d0ed52a3`, review commit of T15VS04 |
| T15V | T15VS05 | review of the access-point stand-in tests and the key-leak proof, done on Opus at high | commits `029705199ead`, review commit of T15VS05 |
| T15V | T15VS07 | review of the harden step of both adapters (network boundary carrying the key), done on Opus at high | commits `6f5bce906b90`, review commit of T15VS07 |
| TOBS | TOBS03 | independent review (section 12, tenant isolation) done on Opus; Fable second look owed | `autobuild/archive/TOBS/FABLE_OWED.md`. **Read in part on Fable; left: A in part: K1 cases not rerun** |
| TOBS | TOBS04 | independent review (section 12, tenant isolation) done on Opus; Fable second look owed | `autobuild/archive/TOBS/FABLE_OWED.md`. **Read in part on Fable; left: A in part: oRPC interceptor not read** |
| T08C | T08CS08 | second look at `workflows.check` (done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md`. **Read in part on Fable; left: B did not judge again (order 449); TUI05-fable-1 review read the draft rules of workflows.check only** |
| T08C | T08CS09 | second look at the hardening pass (done on Opus at high) | `autobuild/archive/T08C/FABLE_OWED.md` |
| T15X | plan review | completeness critic of the plan done on Opus (Fable reviews wait for the owner); no step of the track changes isolation, sign-in or permissions | `autobuild/archive/T15X/FABLE_OWED.md` |
| T10A | T10AS05 | independent review (section 12) done on Opus at high; Fable second look owed: the job `print.render` and `print.outputs.cleanup`: the job acts as the person, one tenant per statement, nothing removed that is attached | `git log --oneline --grep '^T10AS05'`: 98892bc8, 11687f37. **Read in part on Fable; left: F: job files print.render/outputs.cleanup not read line by line, tests run** |
| T02B | T02BS04 | Independent review (isolation tests converted to split; frozen tenancy.md and contract support.ts changed) (done on Opus at high) | commits b09dbe9..87cb040. **Read in part on Fable; left: A in part: converted isolation tests not rerun/read** |
| T02B | T02BS08 | Independent review (isolation: revert copies one tenant back under the exclusive lock) (done on Opus at high) | commits 6e6f2ad..53a3779. **Read in part on Fable; left: A in part: body of the split revert not read** |
| T02B | T02BS17 | Independent review (permissions: new staff path into one tenant data, tenants.read) (done on Opus at high) | commits 32b7f6e..0a6e52b |
| T02B | T02BS20 | Independent review (isolation hardening of the whole track: attack cases, K1 self-test, tool env isolation) (done on Opus at high) | commits 28fa363..abfea3c. **Read in part on Fable; left: A in part: attack cases not rerun/read** |
| T10B | T10BS01 | independent review (section 12, permissions; frozen `docs/contracts/records.md` §6.7) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: `thenBy` of `store.totals` through the same policy and `fieldSql` path as `groupBy`, the unchanged SQL of queries without it, the record line | commits: 0581526a, a829d1af. **Read in part on Fable; left: F part: only use in print/load.ts read; store thenBy/loader code not** |
| T10B | T10BS13 | independent review (section 12, tenant isolation and permissions) to be done on Opus at high; Fable second look owed over the step and the reviewer's fixes: the loader's report flag: exact counts, hidden measures as null, key labels and names, the deadline, every read through the person's store | commits: 2fcf7968, f11d357c. **Read in part on Fable; left: F part: only use in print/load.ts read; store thenBy/loader code not** |
| TINB | TINBS04 | independent review of resolveSocketTarget and mail-socket.ts (outgoing-call gate) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read in part on Fable; left: D read mail-socket.ts 1-140 of 470 only** |
| TINB | TINBS18 | independent review of the inbox.send job (exactly-once parts, suppression, secrets) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read in part on Fable; left: D read send/job.ts in ranges only (of 1046 lines)** |
| TINB | TINBS10 | independent review of the webhook route (mapping to the tenant, signature before write) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read in part on Fable; left: D: routes/inbox-hooks.ts 81-365 (Meta units) not read** |
| TINB | TINBS12 | independent review of the sweeper, the route reconcile and the received notification (isolation, routes) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read in part on Fable; left: D: bodies of inbox/sweep.ts and routes.ts not read** |
| TINB | TINBS14 | independent whole-track isolation review (design 6 and 13 L7) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md. **Read in part on Fable; left: D: stands on the lines above; signals.ts, sweep/routes bodies, hooks 81-365 unread** |
| T08E | T08ES01 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES03 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES04 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES05 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES06 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES07 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md`. **Read in part on Fable; left: B: decision only; escalation and the approval step not judged** |
| T08E | T08ES08 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES09 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES10 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES20 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES21 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES13 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES14 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES15 | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| T08E | T08ES18b | second look (review done on Opus at high by an agent that did not see the work) | `autobuild/archive/T08E/FABLE_OWED.md` |
| TRST1 | TRST1S03 | second look at the independent review of the snapshot reads (admin credential, host rule) and the fake source's superuser copies (done on Opus at high) | 57acd0c, be96692 |
| TRST1 | TRST1S04 | second look at the independent review of the Neon source (platform key, outside calls, branch clean-up) (done on Opus at high) | b204f4f, 8404356 |
| TRST1 | TRST1S05a | second look at the read grant on meta.schema_migrations and meta.online_steps for erp_admin added in packages/db/src/migrate.ts (outside the brief; reviewed on Opus at high) | be3c32d, 290b914 |
| TRST1 | TRST1S06 | second look at the independent isolation review of the stage and the swap (restore_swap call, applied-row check, config republish, outbox set-aside, replay hooks, pointers) (done on Opus at high) | e3544fe, b911bd7. **Read in part on Fable; left: C partly: restore/swap.ts head and republishConfig only** |
| TRST1 | TRST1S08 | second look at the independent permissions review of the tenantRestore procedures, tenants.restore, the feature tenant_restore and the job staff.tenant_restore.run (done on Opus at high) | 4ebbf41, 2903702. **Read in part on Fable; left: C partly: permissions and gate, not the handlers** |
| TRST1 | TRST1S09 | second look at the independent permissions review of pnpm tenant:restore (staff, permission and feature on preview, start, resume, cancel) (done on Opus at high) | dd9ec34, 0e2a5fb. **Read in part on Fable; left: C partly: tools/tenant-restore/cli.ts 1-60 only** |
| TRST1 | TRST1S10 | second look at the independent isolation review of the restore's K1 cases and their fixes (done on Opus at high) | 62bb035, a0711f7 |
| TRST1 | TRST1S12 | second look at the independent review of the whole track (isolation, sign-in, permissions; design section 5) and its fixes (request audit, access review at start, command feature check) (done on Opus at high) | 2eaca53, 8502161. **Read in part on Fable; left: C: sign-in/permissions partly (finding C-4); isolation not judged** |
| TRST1 | merge review | second look at the independent review of the merge of main (tenancy §1.4/§1.7, TENANT_TABLES kinds of main's tables, snapshot storage) and its fixes (records_copying guard, swap recheck of the layout, split counts) (done on Opus at high) | 656537cf..cbb05d80 |
| TRST1 | merge-fix review | second look at the independent review of the merge review's fixes (record-layout guard and swap recheck, per-page layout recheck in the count) (done on Opus at high) | cbb05d80, 67a4ca9f |
| TPERF | TPERFS03 | second look at the independent review (`docs/REQUIREMENTS.md` section 12) of the scoped-read change: `orgUnit` reads served through the record index (done on Opus at high; Fable second look owed) | `7f29831d`, `9eeefb1f`. **Read in part on Fable; left: F: TPERFS03 judged by its tests only, code not read** |
| TPERF | TPERFS06a (review) | second look at the review of the change to the isolation test CF-9 (`packages/server/test/isolation/client-functions.test.ts`; reviewed on Opus at high) | `6f962166`, `6fc8ca9b`. **Read in part on Fable; left: F: CF-9 test run only, the change not read** |
| T19A | T19AS10 | independent review of `platform_api.script_run_target` and `scripts_of_tenant` (trust of the tenant id, no code returned, grants) and the frozen change to `docs/contracts/tenancy.md` §3 done on Opus at high; Fable second look owed | commits: see step |
| T19A | T19AS09 | independent review of the script tables (`tenant.script_invocations` protected with `tenant_id` first, no client reach to `platform.script*`, restore kinds; tenant isolation) done on Opus at high; Fable second look owed | commits: see step |
| TVSP | TVSPS04 | review of the shared test setup (`packages/db/src/testing.ts`, `tools/db/global-setup.mjs`, `tools/db/lib.mjs`, `vitest.config.ts`): no review passed its gate (the split test run timed out), so the step is "not reviewed"; a first review is owed, then the Fable look | `git log --oneline --grep '^TVSPS04'`: 7fa01cb1, 09e06ec4. **Read in part on Fable; left: review A in part: tools/db/global-setup.mjs not read** |
| TVSP | TVSPS05a | second look at the review of the changed isolation and permission test helpers (`packages/server/test/isolation/world.ts`, `packages/server/test/permissions/support.ts`, `packages/permissions/test/matrix/part-03.test.ts`, `packages/server/test/email/tenant-support.ts`; no product code; reviewed on Opus at high, K1 and K2 pass) | 8288033f, f95aecb4. **Read in part on Fable; left: A in part: only withTempObjects read, other helpers not** |
| TOAU | TOAUS01 | independent review of integration_oauth and platform_api.oauth_state_put/peek/take (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md. **Read in part on Fable; left: C partly: SQL function bodies not read** |
| TOAU | TOAUS03 | independent review of the OAuth token store (token handling) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md. **Read in part on Fable; left: C read connectors/oauth/store.ts 1-420 of 843** |
| TOAU | TOAUS07 | independent review of the schedule connections.oauth.refresh and the notification connections.oauth.failed (tenant jobs) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md. **Read in part on Fable; left: C partly: refresh job after line 95 not read** |
| T21B | T21BS02 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `a184fbc8`, `d9833fcf`. **Read in part on Fable; left: F: offline/settings.ts not read (its isolation test ran)** |
| T21B | T21BS05 | independent review (section 12, tenant isolation and permissions) planned on Fable, run on Opus at high; Fable second look owed | `1f697cd9`, `8b449e62`. **Read in part on Fable; left: F: offline/settings.ts not read (its isolation test ran)** |
| TINB3 | TINB3S07 | independent review of takeover, signals, opt-out, the send-time withhold and inbox.handoff recipients (permissions) done on Opus at high; Fable second look owed | autobuild/archive/TINB3/FABLE_OWED.md. **Read in part on Fable; left: D: inbox/signals.ts not read** |
| T11D | T11DS04 | independent permissions review (section 12) of the six fleet and alert staff procedures, `fleet.read`, `alerts.manage`, and the role migration (spec: Fable at high; run on Opus at high) | `git log --oneline --grep '^T11DS04'`. **Read in part on Fable; left: C partly: permissions and gate, not the handlers** |
| T11D | T11DS02 | independent isolation review (section 12) of the health pass's admin reads of every tenant database and the grouped open-failure count over `erp_dispatch` (run on Opus at high) | `git log --oneline --grep '^T11DS02'`. **Read in part on Fable; left: C partly: heads of fleet/health.ts, isolation.ts** |
| T11D | T11DS03b | independent isolation review (section 12) of the hourly isolation check and the five alert rules (run on Opus at high) | `git log --oneline --grep '^T11DS03b'`. **Read in part on Fable; left: C partly: heads of fleet/health.ts, isolation.ts** |
| T11D | T11DS05 | independent isolation review (section 12) of the T11D K1 cases and their fixes (run on Opus at high) | `git log --oneline --grep '^T11DS05'` |
| T11D | T11DS04b | independent permissions review (section 12) of the `tenants.list` health input and summary field (run on Opus at high) | `git log --oneline --grep '^T11DS04b'`. **Read in part on Fable; left: C partly: permissions and gate, not the handlers** |
| TSET | TSETS03 | independent review of tenant.module_settings, platform.module_setting_presets and platform_api.module_setting_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |
| TSET | TSETS08 | hardening pass (13 attack cases, repairs) reviewed inside the independent whole-track review TSETS09 on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md. **Read in part on Fable; left: B: step not judged; code read under S04-S06, migrations/definer functions not** |
| TSET | TSETS09 | independent whole-track review (isolation and permissions of the settings registry) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md. **Read in part on Fable; left: B: step not judged; code read under S04-S06, migrations/definer functions not** |
| T07D | T07DS08 | independent review (section 12, tenant isolation) of `formula.reconcile`, `formula.recalc` and `writeComputed` writing records as the system; records.md §6.15; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS09 | independent review (section 12, permissions and isolation) of `RecordStore.computed` and `records.computed` reading under the reader's permissions with `partial`; records.md §1; done on Opus at high, Fable second look owed | commits: (filled at build). **Read in part on Fable; left: B: records.computed handler only; store method not read** |
| T07D | T07DS10a | independent review (section 12, tenant isolation) of `tenant.formula_links`, `computeJobValues` and `RecordStore.recompute` computing and writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS10b | independent review (section 12, tenant isolation) of `formula.recompute` (record events and `formula.values.changed`, targets through `formula_links` and `record_links`) writing `job` values as the system; done on Opus at high, Fable second look owed | commits: (filled at build) |
| T07D | T07DS15 | independent review (section 12) of the track's final isolation and permission pass: matrix `part-07d.test.ts`, the eight attack cases and three job cases, the review list of design 5 (T07D); extra scope added at the milestone refresh: `config.resolved` (`resolveConfig` applies `effectivePolicy`, no computed field or formula text over a hidden input, computed fields `readonly: true`; configuration.md §5.5, §5.8); done on Opus at high, Fable second look owed | commits: (filled at build) |
| TSCH | TSCHS07a | independent review of the Calendly connect flow (route claim, sealed key, subscription) done on Opus at high; Fable second look owed | autobuild/archive/TSCH/FABLE_OWED.md. **Read in part on Fable; left: D read calendly.ts 1-75 of 432; body not read** |
| TDSN | TDSNS10 | Independent review, section 12 (design selection: settings, permission design.manage, feature key design.packs, the tenant table, the definer function and the public pack routes) done on Opus at high; Fable second look owed | `9cc76a7b`. **Read in part on Fable; left: F: platform definer migration and public pack routes not read (tests only)** |
| TDSN | TDSNS10 (review) | Review of the TDSNS10 repairs (done on Opus at high) | `650cc980`. **Read in part on Fable; left: F: platform definer migration and public pack routes not read (tests only)** |
| T11E | T11ES04 | independent review (section 12, permissions) of the fourteen rollouts/changeSets procedures and their K2 rows, done on Opus at high; Fable second look owed | `git log --oneline --grep '^T11ES04'`: 18864614, 2a298d89. **Read in part on Fable; left: C partly: permissions and gate, not the handlers** |
| T11E | T11ES05 | independent review (section 12, tenant isolation) of the rollout and change-set isolation cases, done on Opus at high; Fable second look owed | `git log --oneline --grep '^T11ES05'`: fe64bb05, 8da97b37 |
| TKNW | TKNWS05 | independent review of the crawl's use of the gate (site policy, redirects, robots, private addresses) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS05.review.md. **Read in part on Fable; left: D read crawl.ts 1-200 of 454 and site.ts** |
| TKNW | TKNWS11 | independent whole-track review (gate policy, redirects, robots, quote checks, prompt as data, AI allowance, tenant scoping) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.md. **Read in part on Fable; left: D: crawl-job.ts, extract.ts, sources.ts, playbooks not read** |
| TKNW | TKNWS11 (review) | independent review of the whole-track review's repairs done on Opus at high; Fable second look owed | autobuild/reports/TKNWS11.review.md. **Read in part on Fable; left: D: crawl-job.ts, extract.ts, sources.ts, playbooks not read** |
| T11A | T11AS01 | independent review (isolation: schema, flag, dated tables) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `a1ed19b9`, `b737169d`. **Read in part on Fable; left: C partly: catalog check of dated parts only** |
| T11A | T11AS02 | independent review (isolation: owner function with security off inside it) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `72e5c619`, `656bd1bb`. **Read in part on Fable; left: C partly: migration 1123 read; TypeScript that makes/drops parts not** |
| T11A | T11AS03 | independent review (isolation: the write path) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `9e9bedeb`, `c3032b5e` |
| T11A | T11AS04 | independent review (isolation: readers of both tables, jobs.retry, audit.list) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `509314f4`, `2c837a75` |
| T11A | T11AS05 | independent review (isolation: remaining readers) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `a411bf0b`, `5e071e85` |
| T11A | T11AS07 | independent review (isolation: the migrator copies and deletes) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/`, commits `596e4c84`, `4c0354c3` |

## Track T06A: live updates (the change feed)

Owner rule of 9 December 2026: no Fable agent until the owner says so. Each review below runs on
Opus at high by an agent that did not see the work (the independent review of
`docs/REQUIREMENTS.md` section 12 and of every frozen-contract change); a Fable second look is
owed. The commits are filled in at closing. Open: 7, and up to 2 more (T06AS09 and T06AS10b owe a
line only when their reports carry `Fable owed:`, that is when they changed isolation or permission
code).

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
| T06A | T06AS05 | independent permissions review of the lazy access path of `rpc.ts` (`access: 'lazy'`) for `changes.since`, the versions remembered per tenant and user, and the memory answer (done on Opus at high) | (filled at closing). **Read in part on Fable; left: A read change feed code, B/C read middleware/rpc.ts; lazy path and versions memory not judged as such** |
| T11A | merge of main (T06A) | independent review of the merged write path and tenancy contract (isolation, frozen contract) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/T11AmergeT06A.review.md` |
| T11A | merge of main (T20A) | independent review of portal-users outbox count and tenancy merge (isolation, frozen contract) done on Opus at high; Fable second look owed | `autobuild/archive/T11A/reports/T11AmergeT20A.review.md` |
| T12E | T12ES03 | independent review of migrations platform 1206 (1204 until the second merge of main)/tenant 1210, the four sign-in definer functions and the frozen allow-list and tenancy §1.3 change, done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/db/src/schema/tenant.ts`, `packages/db/test/signin-company.test.ts`, `packages/db/test/tenant-rows.ts`, `packages/db/test/tenant-tables.test.ts`, `packages/db/test/client-role.extras.json`, `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable T12Emergemain2.review.md; unread: db/src/schema/tenant.ts and 6 test files (see line)** |
| T12E | T12ES04 | independent review of the OIDC client secret sealing (reuse of the part-8 secret box) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/secrets/tenant-secret.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES05 | independent review of verified domains and the recheck schedule (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/sso/domains.test.ts`, `packages/server/test/email/union.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-jobs/sso.ts`, `packages/api-contract/test/contract.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES06a | independent review of the connection procedures and the disable handler (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/sso/connections.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-inputs/types.ts`, `packages/server/test/isolation-jobs/sso.ts`, `packages/server/test/isolation/world.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES06b | independent review of sso as a first factor in the effective policy (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/auth/signin-methods.test.ts`, `packages/server/test/auth/signin-policy-sso.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES07a | independent review of the identity rules, membership, the SSO session and tenancy §6.1/§6.8 (sign-in, isolation) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/sso/identity.test.ts`, `packages/server/test/sso/session.test.ts`, `packages/server/test/auth/emails.test.ts`, `packages/server/test/email/union.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES07b | independent review of the OIDC flow and SSO routes (sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/auth/signin-options.test.ts`, `packages/server/test/request-path/route-limiter.test.ts`, `packages/server/test/sso/oidc-flow.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES08 | independent review of the SAML flow (signature, audience, recipient, InResponseTo, validity, replay) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/sso/saml-flow.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES09 | independent review of sso_required, break-glass and satisfies with the email domain (sign-in policy) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/auth/signin-policy.test.ts`, `packages/server/test/procedures/signin.test.ts`, `packages/server/test/sso/policy.test.ts`, `packages/server/test/isolation-jobs/sso.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES10 | independent review of the SSO takeover matrix (KS5) and its repairs done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/sso/sso-takeover.test.ts`, `packages/server/test/sso/oidc-flow.test.ts`, `packages/server/test/sso/saml-flow.test.ts`, `packages/server/test/sso/support.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES11 | independent review of SCIM token handling (sign-in credential) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/scim/tokens.test.ts`, `packages/api-contract/test/contract.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-inputs/types.ts`, `packages/server/test/isolation/world.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES12a | independent review of the SCIM protocol server and its token gate (isolation) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/src/scim/discovery.ts` (lines 61 to 149), `packages/server/test/scim/protocol.test.ts`, `packages/server/test/scim/protocol.slow.test.ts`, `packages/server/test/request-path/route-limiter.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable T12Emergemain2/T12Erepairs; unread: server/src/scim/discovery.ts 61-149 and test files** |
| T12E | T12ES12b | independent review of the SCIM provisioning effects and the deprovisioning bound (isolation, sign-in) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/scim/deprovision.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES13 | independent review of SCIM groups, group mapping and the directory_managed refusals (permissions) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/src/scim/discovery.ts` (lines 61 to 149), `packages/server/test/scim/directory-managed.test.ts`, `packages/server/test/scim/groups.test.ts`, `packages/server/test/scim/mapping.test.ts`, `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/isolation-inputs/signin-company.ts`, `packages/server/test/isolation-inputs/types.ts`, `packages/server/test/isolation/world.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable T12Emergemain2/T12Erepairs; unread: server/src/scim/discovery.ts 61-149 and test files** |
| T12E | T12ES14 | independent review of the T12E isolation cases and their repairs done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except `packages/server/test/isolation/sso.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | T12ES16 | independent whole-track review of company sign-on and SCIM (design 5.4) and the harden repairs done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/src/scim/discovery.ts` (lines 61 to 149), `packages/server/test/scim/harden.test.ts`, `packages/server/test/scim/protocol.test.ts`, `packages/server/test/sso/harden.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable T12Emergemain2/T12Erepairs; unread: server/src/scim/discovery.ts 61-149 and test files** |
| T12E | T12ES17 | independent review of the integration repairs (sign-in, isolation) done on Opus at high; Fable second look owed; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md` and `autobuild/archive/T12E/reports/T12Erepairs.review.md`, except `packages/server/test/sso/integration.test.ts`, `packages/server/test/adapters/fake-inbox.test.ts`, still open | autobuild/archive/T12E/FABLE_OWED.md. **Read in part on Fable; left: Fable: archive/T12E/reports/T12Emergemain2 (+T12Erepairs).review.md; unread only test files listed in the line** |
| T12E | merge of main, 22 December 2026 | independent review of the merge (frozen contracts, sign-in path) done on Opus at high in place of Fable; second look done on Fable: `autobuild/archive/T12E/reports/T12Emergemain2.review.md`, except the merge commit `5dfd6c665` itself (the frozen files and the sign-in path it left were read in the diff against main `b97228fce`), still open | 5dfd6c665. **Read in part on Fable; left: Fable T12Emergemain2.review.md; merge commit 5dfd6c665 itself unread (frozen files, sign-in path read)** |

## Track T21C: offline use in the app

Owner rule of 9 December 2026 (chain B): no Fable agent until the owner says so. Each review below
runs on Opus at high by an agent that did not see the work; it is also the independent review of
`docs/REQUIREMENTS.md` section 12 (tenant isolation, sign-in, permissions) and, for T21CS09f, of the
frozen-contract change. **Done on Fable at high on 23 December 2026, all 8, open: 0** (`autobuild/archive/T21C/reports/T21CSECURITY.review.md`: one medium finding, repaired). Before that, a Fable second look was owed for each (T21CS09 of the spec was split into T21CS09a, b and c by plan review round 1). Ids as re-planned on 21 December 2026.

| Track | Step | What Fable was to do | Commits |
| --- | --- | --- | --- |
## T05


- T15P T15PS01a: review of the fail-safe provider choice rule (`taxProviderChoice`) and the input checks that must never echo an address, id or key — commits: 4ac70b035, 910066b4b
- T15P T15PS03: review of the Stripe driver's calculations: the secret key in the Authorization header, the Stripe-Account header, no key or address in logs, the error mapping — commits: c7ee2e712, db3a80ff2
- T15P T15PS04: review of transactions and reversals: the key on two more posts and a read, the idempotency keys that decide whether a tax transaction is recorded twice — commits: e0ea62838, 0301033a6
- T15P T15PS05: review of the start-up refusal without `STRIPE_TAX_API_KEY`, the fake refused in production, and the test seam — commits: 7aabbaccd, 6c6f9a3b7
- T15P T15PS06: the security pass and threat-model rows of the adapter, and their review — commits: 718e1dc01, 3a18c9203
- T15P plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — commits: 74f440bb7

## Track T06C: tenant limits

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T06C | T06CS03 (review) | independent review of the change to tenant isolation: the per-tenant database work cap (`packages/db/src/tenant-work.ts` in `inTenantTransaction`, the job runner); reviewed on Opus at high | 87b619c..4457bb10, review 734ed26e. **Read in part on Fable; left: E read tenant-work.ts 1-60,176 of 223, money lens; isolation not stated** |
| T06C | T06CS11a (review) | independent review of the change to tenant isolation on the request path: host-to-tenant cache (2 s), front door per tenant, coalesced usage writes, URL readers in `packages/db/src/env.ts`; reviewed on Opus at high, which fixed the front-door share rule | 5b724118, review 564028b0. **Read in part on Fable; left: E: usage.ts and front-door.ts 1-40, money lens; host cache, env.ts URL readers not read** |
| T06C | merge of main (closing) | independent review of the merge resolution on the request path (host cache and front door beside main's workspace alias and staff gate), the CSV import paths and the merged frozen `docs/contracts/tenancy.md`; reviewed on Opus at high, approved | 593e1450, review b0cbc6a2. **Read in part on Fable; left: E stands, judged for money only; isolation/merged tenancy.md not stated** |
| T06C | merge of main (T09D, T06A) | independent review of the request-path merge (limits on lazy access, `changes.since`, `records.totals` fresh and the public procedures) and the merged frozen `docs/contracts/tenancy.md`; reviewed on Opus at high, approved | 3be393a7, review 44383c38 |
| T06C | merges of main (T19A, T20A) | independent review of the request-path merges (main's shared stages, the portal API under the database cap; fix: TENANT_BUSY answered on the portal API) and the merged frozen `docs/contracts/tenancy.md` with two record lines rewritten; reviewed on Opus at high, approved | 0f918cf7f, e49b539d4, review b3f5bb7cc. **Read in part on Fable; left: E stands, judged for money only; isolation/merged tenancy.md not stated** |
| T06C | merge of main (T13C, T11A) | independent review of the merge in the database work cap (`tenant-db.ts` beside main's database key), the host cache and the merged frozen `docs/contracts/tenancy.md` with one record line rewritten; reviewed on Opus at high, approved | 0ade3736, review 85a49e279 |
| T06C | merge of main (T06B) | independent review of the billing-stage merge in the portal API and the limits (trial offer limits applied; fix: `limits.measure` reads the billing-aware allowance) and the merged frozen `docs/contracts/tenancy.md` and `platform-api.test.ts` with one record line rewritten; reviewed on Opus at high, approved | 3f743bda, review 979a6c44d. **Read in part on Fable; left: E stands, judged for money only; isolation/merged tenancy.md not stated** |
- T15J plan review: completeness and architecture critic of the plan (was fable high, ran on opus high; autobuild/CHAIN_C.md difference 4) — commits: af5f6f0bf
- T18P plan review: completeness and architecture critic, run on opus high instead of fable — no commits (plan)
- TIMPFB plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — no commits (plan)
- TADT TADTS03b: independent review of `accountOf`, which keeps one tenant away from another tenant's account, and of the credential placeholder (was fable high, ran on opus high) — commits: f7bc3a9b7, review commit of TADTS03b
- TADT TADTS06: independent review of campaign creation: stopped explicitly, a budget that cannot raise itself, one creation per request id, end days across clock changes (spending) (was fable high, ran on opus high) — commits: 4e2acffd, review commit of TADTS06
- TADT TADTS07: independent review of ad group creation: end day, bid, targeting that TikTok would silently ignore, restricted categories (spending) (was fable high, ran on opus high) — commits: 628ef282, review commit of TADTS07
- TADT TADTS09: independent review of the changes: a stop TikTok did not make must never read as success (was fable high, ran on opus high) — commits: 6b2faa22, review commit of TADTS09
- TIMPD1 TIMPD1S05: independent review of the matching and field decisions of part 40 (design D5 line by line; a person's value lost; two people as one), run on opus high instead of fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner") — commits: 40c107625, 4ceb2acc5
- TIMPD1 plan review: completeness and architecture critic of the plan (was fable high, ran on opus high; autobuild/CHAIN_C.md difference 4) — commits: (none: plan only)
- TADK TADKS02: independent review of the spending rules in `CAPABILITIES` against the vendors' pages (was fable high, ran on opus high) — commits: 31f708d15, and the review commit (git log --grep '^TADKS02')
- TADK TADKS09: independent review of the cost cases (was fable high, ran on opus high) — commits: 85c067fa1, and the review commit (git log --grep '^TADKS09')
- TADK TADKS09B: independent review of the guard's and the watchdog's cases (was fable high, ran on opus high) — commits: 21db01ac7, and the review commit (git log --grep '^TADKS09B')
- T13F T13FS02b: second look at the AI step's runner (rendering as the principal, model input, injection frame; independent review done on opus high) — commits: 59ac122cd, 47dad7dc1, 5614e5096, 30515c96d
| T14E | T14ES01 | independent review of the three tenant tables and the revoked DELETE (tenant isolation, frozen clause; done on Opus at high) | `git log --oneline --grep '^T14ES01'`: 22a1163ce, 84069bec5 |
| T14E | T14ES02 | independent review of the race-safe create around commitChange (design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES02'`: 8086baf53, c9334c689 |
| T14E | T14ES03 | independent review of the per-tenant default-entity online step run as the migrator (design 5 item 7; done on Opus at high) | `git log --oneline --grep '^T14ES03'`: 719f8a30c, 7e3e97fdb |
| T14E | T14ES04 | independent review of the entity write actions (design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES04'`: fc8b4b2a2, 983c5944d |
| T14E | T14ES05 | independent review of the `money.entities.*` procedures (permissions, design 5 item 6; done on Opus at high) | `git log --oneline --grep '^T14ES05'`: 6c23a5b92, d7a18c93f |
| T14E | T14ES06 | independent review of `money.currencies.*` and `money.rates.*` (isolation, design 5 item 4; done on Opus at high) | `git log --oneline --grep '^T14ES06'`: 1fed96384, 1e007991b |
| T14E | T14ES07a | independent review of the rate source `rateSourceFor(tenantId)` (tenant isolation of rate reads; done on Opus at high) | `git log --oneline --grep '^T14ES07a'`: 47d3dc79d, 010f00b91 |
| T14E | T14ES08 | independent review of the procedure `money.rates.table` (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14ES08'`: 06b6d5999, c9db08c8b |
| T14E | T14ES09 | independent review of the store option `moneyCounts` (record store, hidden fields; done on Opus at high) | `git log --oneline --grep '^T14ES09'`: 65b98917a, a9e7b21e5 |
| T14E | T14ES10 | independent review of totals in one currency: `convert`, `convertedTotals`, K2 case 2 (permissions; done on Opus at high) | `git log --oneline --grep '^T14ES10'`: 3085942bf, 4a7507a03 |
| T14E | T14ES12 | independent review of the hardening of the whole money path, K1 cases 3 to 9, K2 cases 1 and 2, threat model (done on Opus at high) | `git log --oneline --grep '^T14ES12'`: 00d320eaa, 3e0eaceed |
| T14F | plan | completeness and architecture critic of the plan (done on Opus at high; autobuild/PLAN_REVIEW.md of the track) | `git log --oneline --grep '^T14F: plan'` |
| T14F | T14FS02 | independent review of the entity check and the default fill in the save (tenant isolation, permissions; done on Opus at high) | `git log --oneline --grep '^T14FS02'` |
| T14F | T14FS03 | independent review of the company names read for paper and workflow texts (tenant isolation, hidden fields; done on Opus at high) | `git log --oneline --grep '^T14FS03'` |
| T14F | T14FS04 | independent review of the CSV import and export of company codes, K1 case 11 (tenant isolation; done on Opus at high) | `git log --oneline --grep '^T14FS04'` |
| T14F | T14FS05 | independent review of the hardening of the entity field, K2 cases 3 to 5, threat model (permissions, tenant isolation; done on Opus at high) | `git log --oneline --grep '^T14FS05'` |
| T14F | closing | independent review of the split of K1 case 11's job test (tenant isolation, test file only; done on Opus at high) | `git log --oneline --grep '^T14F: K1 case 11'` |
| T14F | merge of main b97228fc | independent review of the merge (imports by a match field, exports from the copy, hidden fields, tenant isolation; done on Opus at high; `autobuild/archive/T14F/reports/T14FmergeMain.review.md`) | `git log --oneline --grep '^T14F: merge main b97228fc'` |
| T14F | merge of main 7e4746361 | independent review of the merge with T14K (isolation and matrix tests of part 14; done on Opus at high; `autobuild/archive/T14F/reports/T14FmergeMain2.review.md`) | `git log --oneline --grep '^T14F: merge main 7e4746361'` |
| TIMPFB | TIMPFBS07 | independent review (section 12) done on Opus at high; Fable second look owed | `git log --oneline --grep '^TIMPFBS07'`; `packages/server/src/kept-files/` |
- TADK TADKS10: independent review of the item cost and `itemAfter` (money): a day on which a platform that keeps its published rule could spend more than the function says (was fable high, ran on opus high) — commits: bc27465a0, and the review commit (git log --grep '^TADKS10')
- TADK TADKS11: independent review of `worstCase`, the funds needed and the conversion (money) (was fable high, ran on opus high) — commits: 05f7484ec, and the review commit (git log --grep '^TADKS11')
- TADK TADKS12: independent review of the guard (money): each rule's order, what counts while judging, and an attempt to get two changes allowed that together pass a limit (was fable high, ran on opus high) — commits: 2524d12a6, and the review commit (git log --grep '^TADKS12')
| TADL | TADLS04 | second look at the address helpers, the credential placeholder and `accountOf` (review done on Opus at high) | `git log --oneline --grep '^TADLS04'`: c104bd50c, 115e16ce4. **Read in part on Fable; left: D: ids.ts, restli.ts not read** |
| TADL | TADLS08 | second look at the upload address check (the token leaves only to LinkedIn) and `createAd` (review done on Opus at high) | `git log --oneline --grep '^TADLS08'`: 2fde5e17f, 506c73391. **Read in part on Fable; left: D: ads.ts (createAd) not read** |
| TADL | TADLS11 | second look at the signature check of `leadHook` and the reading of leads (secrets, personal data) (review done on Opus at high) | `git log --oneline --grep '^TADLS11'`: cd5f75754, 246eae389. **Read in part on Fable; left: D: leads.ts not read, signature only** |
| TADL | TADLS12 | second look at hashing and the proof that no plain personal data leaves (review done on Opus at high) | `git log --oneline --grep '^TADLS12'`: 9a713b765, 63e2e19aa. **Read in part on Fable; left: D: results.ts not read, hashing only** |
| T14N | plan | completeness and architecture critic of the plan (done on Opus at high; autobuild/PLAN_REVIEW.md of the track) | `git log --oneline -- autobuild/archive/T14N/PLAN_REVIEW.md` |


## Track TADF: wire package for Meta

Run on Opus at high by an agent that did not see the work; the track's plan names no Fable at all.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TADF | TADFS04b (review) | independent review of money and time | f7ade1d03, 6156676de. **Read in part on Fable; left: D: time.ts not read** |
| TADF | TADFS10 (review) | independent review of lead forms, leads and the signature check of the lead notification | 3aa4410a7, 09d792146. **Read in part on Fable; left: D: leads.ts not read, signature only** |
| TADF | TADFS11 (review) | independent review of results: nothing plain of e-mail or phone leaves | 6953f99b2, 84d0d05eb. **Read in part on Fable; left: D: results.ts not read, hash only** |
| TADF | TADFS13 (review) | independent review of the harden step over the whole package | f978908f2, 2ab12899f. **Read in part on Fable; left: D: 13 files of the package; ad.ts, targeting.ts, leads, results, objects, figures unread** |
| T14K | T14KS01 | independent review of `tenant.country_pack_entities` and its revoked DELETE (tenant isolation, frozen clause tenancy.md §1.4; done on Opus at high) | 62c499b6f, 1fb89b790 |
| T14K | T14KS02 | independent review of the server module `packages/server/src/packs/` (the gate, and appliers run in the caller's transaction; design P11; done on Opus at high) | da85b4382, 197b40d20 |
| T14K | T14KS03 | independent review of the `money.packs.*` procedures, their isolation inputs and K1 cases (isolation and permissions; done on Opus at high) | 06996ee2f, 1105b64f6 |
| T14K | T14KS04 | independent review of the entity rules and the K2 rows and refusal cases of `money.packs` (permissions; done on Opus at high) | 90b5a20cf, a9982cf78 |
| T14K | T14KS05 | second look at the harden step: applier contract, `publishedSchemaIn(tx)`, races, threat model TK-1 to TK-6 (isolation; done on Opus at high) | 08854a5c3, f5c46a1f0 |
- TADT TADTS11b: independent review of the signature check of TikTok's lead notification (the only thing between an open address and the CRM) (was fable high, ran on opus high) — commits: 07e27148, review commit of TADTS11b
- TADT TADTS12: independent review of personal data: no plain e-mail or phone number in a request, an error or a refusal; consent respected (was fable high, ran on opus high) — commits: e300313c, review commit of TADTS12
- TADT TADTS13: independent review of moving money: direction and amount, a lost answer never sent again, the right account credited (was fable high, ran on opus high) — commits: 927da9b5, review commit of TADTS13
| part 58 | design review | DONE, 23 December 2026: independent review of the design (`docs/design/part-58.md`, the specs `autobuild/specs/TPO*`, `autobuild/tracks/part-58.json`) by an agent that did not see the work, arranged by the coordinator: changes needed first, 25 findings, all taken (design section 18). Second look the same day: all seven points that had to be changed are settled; four last text repairs were made as the reviewer worded them; ready to be cut | branch `claude/part-58-design` |

## T09F

- T09FS01 (review): what a user is given of a data source, who may edit one, and the changed clauses of `docs/contracts/configuration.md` (permissions, frozen contract); run on opus at high. Commits: 51ba20336, fad90f271. **Read in part on Fable; left: C partly: resolve.ts / procedures ranges only**
- T09FS03 (review): `dataSources.rows`: roles, the preview rule, the cache (permissions and isolation); run on opus at high. Commits: a83c4601b, e4ca1e581. **Read in part on Fable; left: C partly: resolve.ts / procedures ranges only**
- T09FS06 (review): the match branch of the job `records.import`, which writes records for a person (permissions); run on opus at high. Commits: 1c0df51ff, 89c6063d0. **Read in part on Fable; left: C not read; F read jobs/records-import.ts outside owed lines, no line verdict**
- T09FS09 (review; the spec's harden step T09FS10): the procedure, the cache, the firing and the match read end to end; run on opus at high. Commits: e483fca7c, 2f3786d55, 79f09567b.
- T09F first merge of main (review): the preview rule of configuration.md §8.3 applied to data sources (permissions, frozen contract); run on opus at high. Commits: 51220d571, 22a820f0a.
| chain D repair | sql-isolation slices | second look at the frozen tenant isolation contract test cut into slices (`packages/db/test/contract/sql-isolation.test.ts`; independent review done on Opus at high); the chain session arranges it | `git log --oneline --grep '^sql-isolation slices:'`; `autobuild/reports/sqlisolationslices.review.md` |
| TIMPK | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPK/PLAN_REVIEW.md` |
- TIMPCB plan review: completeness and architecture critic of the plan, run on opus high instead of fable — no commits (plan)
| T14N | T14NS02 | independent review of the counters, their procedures and the fiscal-year lock (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14NS02'` |
| TIMPP | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPP/PLAN_REVIEW.md` |
- TIMPCB plan review: completeness and architecture critic of the plan, run on opus high instead of fable — no commits (plan)
| T14N | T14NS02 | independent review of the counters, their procedures and the fiscal-year lock (permissions and isolation; done on Opus at high) | `git log --oneline --grep '^T14NS02'` |
| TUI08 | TUI08S14 (page) | sign-up: the page of an offer and the code step; what sign-out and a refused session drop (independent review done on Opus at high) | `apps/client/src/views/signup` (with `account-form.tsx`, the sign-in on the page itself), `apps/client/src/views/root.tsx`, `apps/client/src/api.ts`. **Read in part on Fable; left: the page of an offer, the code step, account-form.tsx (judged through their tests only)** |
| TUI08 | trial limits | money: limits of a trial stored readably, migration 5984 and `pnpm db:repair-5984` (independent review done on Opus at high) | `packages/server-admin/src/procedures/{trials,plans}.ts`, `packages/db/src/repair-5984.ts`. **Read in part on Fable; left: trials.ts, plans.ts and repair-5984.ts (read in parts)** |
| TUI08 | sign-in at signup | sign-in: `/signup` and `/signup/done` ask for the second step and the terms like `/login`, clear what another person fetched, show whose session it is, follow only https addresses; the client's address behind a proxy (`proxiedClientIp`), the strict signup id (independent review done on Opus at high) | `apps/client/src/{outgoing.ts,views/signup}`, `packages/server/src/{middleware/client-ip.ts,auth/signup-code.ts,procedures/signup.ts}`. **Read in part on Fable; left: the second step and the terms at /signup and /signup/done, and that every session has a proven address** |
| T15D | T15DS11 | second look at the whole track, whose reviews were done on Opus at high: the guards (T15DS01, migrations 1510 and 1515), the tables (T15DS02) with the restore change under `packages/server-admin/src/restore`, the registry and schema rule (T15DS04), the store writes (T15DS06, T15DS07), the system writes (T15DS08, T15DS08b), the isolation and permission cases (T15DS10), the dry run and the number rules of T15DS11 | 64456f2ec d6726c82e (S01), cfb0813d3 3b1fec3e1 (S02), ffc633ffa a5e93cce4 (S04), 89ce83e24 bdbe4e508 (S06), cccd4231d 406b51fac 49ef60310 (S07), ccdf08c2b add2dcb3b (S08), a300ef2d5 62a61e0a1 6694df5e0 (S08b), 66a44082b 81414c9e8 (S10), with the commits of T15DS11 |

## Track TS9B: stored totals in the record store

Planned on Opus at high; the commits are filled in at closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |

## Track TIMPV1: the source interface, its test kit, Pipedrive

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPV1 | plan review | completeness and architecture critic of the plan and the nine briefs (runs on Opus at high) | daf554283, 7695e3788; done on Opus, sufficient by the rule of 22 December 2026 |
| TIMPV1 | TIMPV1S04 (review) | independent review of the runner `packages/server/src/intake/sources/run.ts` and the word `import` in `ConnectorCallSource`: which connection, tenant and operation a source can reach, the V lines of the design review (runs on Opus at high) | 1cca0c6ee, 58f89f525 |
| TIMPV1 | TIMPV1S05a (review) | review of the Pipedrive connector: a token with write rights, only GET, only the fixed host (runs on Opus at high) | 30e93cac4, 051083250; done on Opus, sufficient by the rule of 22 December 2026 |
| TIMPV1 | TIMPV1S08 (review) | independent review of the hardening of the runner, the kit and Pipedrive, by an agent that saw neither the build nor the step (runs on Opus at high) | af18fa096, 73f6cced3 |
| TIMPVJ | TIMPVJS08 (review) | independent review of the sign-in entry of jobber (review runs on Opus at high) | passed on 25 December 2026: no fault found in the sign-in entry, the connector or the source; two tests added, 60 planted faults each turn a test red; P1 of the shared code stays open at high; commits: 3583631c6, 3550d6f78 |

## TIMPA

| TIMPA | plan review | completeness and architecture critic of the plan (run on Opus at high) | `autobuild/archive/TIMPA/PLAN_REVIEW.md` |
| part 45 | design review | review of the design of a new part before it is built (`autobuild/COORDINATION.md` section 13, Fable point 4): `docs/design/part-45.md`, the 18 specs `autobuild/specs/TWS*`, first of all the repairs listed in the review page, which nobody has reviewed again, `autobuild/tracks/part-45.json`. Done on Opus at high effort by an agent that did not see the work (`docs/design/part-45-review.md`); the Fable review is owed and arranged by chain D's session | branch `claude/part-45-design` |
| TIMPS1 | TIMPS1S02 | the independent isolation review of the nine tables (migrations 4000 to 4003), done on Opus at high | `git log --oneline --grep '^TIMPS1S02'`: 8fa2cec9d, 100c3010f |
| TIMPS1 | TIMPS1S04 | the independent permissions review of whose project it is (projects, runs, procedures), done on Opus at high | `git log --oneline --grep '^TIMPS1S04'`: ae248e887, b02a93b00 |
| TIMPS1 | TIMPS1S05 | the independent isolation review of the file kind of a source and its uploads, done on Opus at high | `git log --oneline --grep '^TIMPS1S05'`: 77fa5f813, 6d4bc2c31 |
| TIMPS1 | TIMPS1S06d | the independent review of reading a scanned file into staging and showing staging, done on Opus at high | `git log --oneline --grep '^TIMPS1S06d'`: f9a83d1c9, 3268dbc5e |
| TIMPS1 | TIMPS1S07 | the independent permissions review of the targets of a plan and of saving it, done on Opus at high | `git log --oneline --grep '^TIMPS1S07'`: ac11258ba, e6b2a7131 |
| TIMPS1 | TIMPS1S09a | the independent review of the mark: who can write it, what it makes quiet, done on Opus at high | `git log --oneline --grep '^TIMPS1S09a'`: a972a268b, bbedf38c5 |
| TIMPS1 | TIMPS1S09b | the independent review of settling the ledger of a run, done on Opus at high | `git log --oneline --grep '^TIMPS1S09b'`: c85cb389f, 01511729d |
| TIMPS1 | TIMPS1S10b | the independent isolation review of what a restore does with imports, done on Opus at high | `git log --oneline --grep '^TIMPS1S10b'`: 9e7b09ed9, 07dd6a17a |
| TIMPS1 | TIMPS1S11 | the independent review of the whole track (isolation, permissions, the mark) and its repairs, done on Opus at high | `git log --oneline --grep '^TIMPS1S11'`: c238cb8e3 and its review |
| TIMPS1 | all of the above | **Done on Fable on 25 December 2026** by an agent that did not see the work: the whole track at 556afb7fa and the repairs at 27e80fea0, no MUST. It did not read `propose.ts`, the second half of `plan.ts`, nor most isolation cases; those stand on the Opus reviews | `autobuild/archive/TIMPS1/reports/TIMPS1-isolation.review.md` |
- TLFC second repair (part 39): TLFCS23, bounds and grants of migration 3902, clause 1.10 of `docs/contracts/tenancy.md`, the seven questions about the import's bucket key (was fable high, ran on opus high, verdict pass: `autobuild/archive/TLFC/reports/TLFCS23.review.md`) — commits: `TLFCS23: built, not yet reviewed` and `TLFCS23: the independent review and its repairs`


- TADH TADHS03: independent review of the sign-in dialects (state, session, the code's name) (was owed to Fable, ran on opus high) — commits: 9fbb2ea92, 9cd35587f
- TADH TADHS04: independent review of TikTok's token exchange (sign-in, credentials) (was owed to Fable, ran on opus high) — commits: e89d3b571, 8e3d4b389
- TADH TADHS05: independent review of the five connectors, keys and variables (was owed to Fable, ran on opus high) — commits: 04956ec47, a4a832914
- TADH TADHS06: independent review of the pacing and alarm tables and their definer functions (was owed to Fable, ran on opus high) — commits: f394eb283, 4c76ef7e8
- TADH TADHS07: independent review of the manager table and its functions (credentials) (was owed to Fable, ran on opus high) — commits: 34c06bbf2, d958c447f
- TADH TADHS08: independent review of the staff procedures (permissions, credentials) (was owed to Fable, ran on opus high) — commits: 554c34203, d6bb21bed
- TADH TADHS09: independent review of opening, sealing and refreshing manager credentials (was owed to Fable, ran on opus high) — commits: 1bb0e5257, 1653cb948
- TADH TADHS10: independent review of the manager sign-in tool (credentials) (was owed to Fable, ran on opus high) — commits: 0b6710d36, 45b597e16
- TADH TADHS11: independent review of the larger request body in the egress gate (was owed to Fable, ran on opus high) — commits: 9b887f585, 705ca06e1 **Read in part on Fable; left: F read egress/src/request.ts (no fault) outside the owed lines; TADH change not judged by name**
- TADH TADHS12: independent review of the request, account and secret checks (tenant isolation) (was owed to Fable, ran on opus high) — commits: 559ae53a7, 64b526865 **Read in part on Fable; left: D read transport request.ts, accounts.ts; secrets.ts not read**
- TADH TADHS14a: independent review of `sendWire` for connected accounts (isolation, credentials) (was owed to Fable, ran on opus high) — commits: fa2d58c17, f5ad3582d **Read in part on Fable; left: D read transport index.ts; connected.ts not read**
- TADH TADHS14b: independent review of discovery, signed-in accounts and the fake (was owed to Fable, ran on opus high) — commits: 698850498, 903ff0578
- TADH TADHS15: independent review of the managed door, `sendManager` and Page tokens (isolation) (was owed to Fable, ran on opus high) — commits: 576191d80, 783d0a829 **Read in part on Fable; left: D: door index/request/accounts read; managers.ts, managed.ts, page.ts not read**
- TADH TADHS16: independent review of the whole door after the attack step (was owed to Fable, ran on opus high) — commits: 58fba5bf0, e0aa2c335 **Read in part on Fable; left: D judged the door (4 files); managed/connected/managers/pacing/reduces/page/discovery/secrets unread**
- TADH TADHS16b: second look at what the last reviewer changed (was owed to Fable, ran on opus high) — commits: 2c31d414e
- TADH TADHS16c: independent review of the results' pace key, the pause reserve and LinkedIn's `DELETE` (was owed to Fable, ran on opus high) — commits: 25ffe5a91, fc46d3470
- TADH TADHS16d: independent review of what a managed account may ask besides (isolation) (was owed to Fable, ran on opus high) — commits: 05f0172f7, 21376540a **Read in part on Fable; left: D ran staysInAccount/checkAccount attacks; managed.ts not read**
- TADH TADHS16e: independent review of pauses leaving at every billing stage (was owed to Fable, ran on opus high) — commits: 70bcd2be9, c34602a22
- TADH TADH-merge-main: review of the merge of `main`, with the repair of migration 4100's scan (was owed to Fable, ran on opus high) — commits: 2d45ccf3b
- TADH TADH-merge-main-2: independent review of the merge of `main` 21abb65dc, with the repair of the first hop of a sign-in (`routes/oauth-callback.ts`: 503 or 429 while the tenant's database refuses) and the second look at that repair (was owed to Fable, ran on opus high) — commits: f5c4e8d62 and the commit "TADH: review of the second merge of main"
- TADH TADH-merge-main-3: independent review of the second merge of `main` 0f71ee659 (was owed to Fable, ran on opus high) — commits: b57175db7
| TUI17 | TUI17S01 | independent review of inbox.conversations.replyOptions and its rights done on Opus at high; Fable second look owed | 5c13fe7ae, a92529d4f, 50d358352 |
- TADW TADWS10b review: independent review of the AI task ads.text, website text and CRM data as untrusted input, no tool that writes (design part 41, 10.1); was fable high, ran on opus high (autobuild/CHAIN_C.md difference 4) — commits: b48bb269e, 6c9f2dca6

## Track TADB: Microsoft wire

Each ran on Opus at high. Open: 0. The four reviews on Fable of 25 December 2026 have 11 low findings in all
and planted 176 faults, of which 166 turned a test red; the findings are repaired
(`autobuild/archive/TADB/reports/TADB-followup.md`). The two other lines are closed by `autobuild/COORDINATION.md`, section 13.


## Track TADG: Google Ads wire

Written with the plan (22 December 2026): builders may not write here. Each review runs on Opus at high by
an agent that did not see the work (`autobuild/CHAIN_C.md` difference 4); a Fable second look is owed.
The reports are `autobuild/archive/TADG/reports/<step>.review.md` after closing.

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
- TADK TADKS13: independent review of the watchdog (money): what can be spent between two looks and until a pause works, at each platform, over midnight and over the end of a month (was fable high, ran on opus high) — commits: c9a576529, and the review commit (git log --grep '^TADKS13')
- TADK TADKS13A: independent review of the totals (money): can any month of any set of zones still end over the total by a change the guard allowed, and can the watchdog miss one; three results at a month end by hand (was fable high, ran on opus high) — commits: 9d207b816, and the review commit (git log --grep '^TADKS13A')
- TADK TADKS13B: independent review that no answer and no test changed (money): own inputs, the code before the step against the code after it (was fable high, ran on opus high) — commits: 74ff0ae72, and the review commit (git log --grep '^TADKS13B')
- TADK TADKS13C: independent review of the three rules (money): is any later month still dearer than what was judged, is a raise refused that a healthy tenant needs, and is there one more place where "not read" counts as "nothing"; the review also made every change raising that costs more in the real next month (was fable high, ran on opus high) — commits: 3e23d2be6, and the review commit (git log --grep '^TADKS13C')
- TADK TADKS14: independent review of the four functions (money), above all the search in `largestBudget` (was fable high, ran on opus high) — commits: 9a02b522f, and the review commit (git log --grep '^TADKS14')
- TADK TADKS15: independent review of the simulated platform against the vendors' pages: does it spend all that each page allows, as early as it allows (Meta's page could not be read) (was fable high, ran on opus high) — commits: 9f6a7b32d, and the review commit (git log --grep '^TADKS15')
- TADK TADKS15B: independent review of the three rules (money): can a platform still spend more than the worst case on the day of any change, is there a change that lowers it wrongly, and does the test see both (was fable high, ran on opus high) — commits: 40b2bfffa, and the review commit (git log --grep '^TADKS15B')
- TADK TADKS15C: independent review of the four rules (money): can a change that arrives at any minute up to 60 after its verdict cost more than was judged, at any week or month end, is anything lower than before, and does the test see both the old `w` and the old look of the guard (was fable high, ran on opus high) — commits: cdf725330, and the review commit (git log --grep '^TADKS15C')
- TADK TADKS16: independent review of the generator and the stand-in: does the stand-in help the guard anywhere (reads the truth, repairs, waits), and which dangerous story can the generator not make (was fable high, ran on opus high) — commits: cc64d1b5c, and the review commit (git log --grep '^TADKS16')
- TADK TADKS16B: independent review of the watchdog's proof (money): can the stories reach the worst moment between two looks at every platform, and does the test see a watchdog that is too slow (was fable high, ran on opus high) — commits: 09468bc20, and the review commit (git log --grep '^TADKS16B')
- TADK TADKS17: independent review of the checks and of every mended function (money): do the checks compare with the truth, and could a violation go unseen (was fable high, ran on opus high) — commits: 69fdb019a, and the review commit (git log --grep '^TADKS17')
- TADK TADKS17B: independent review of the measurement and of every mended function (money): can the command say "0" when something was not run (was fable high, ran on opus high) — commits: b4a38edee, and the review commit (git log --grep '^TADKS17B')
- TADK TADKS18: the independent proof itself (design 10.1) and the review of every function mended in it (money) (was fable high, ran on opus high) — commits: 3473d654d, and the review commit (git log --grep '^TADKS18')
- TADK TADKS18, second review: the money lines the first review changed itself (`item.ts`, `spend.ts`, `guard.ts` of `packages/ads`), read by a reviewer that saw neither the step nor its review (the plan named fable high for the review of TADKS18, ran on opus high) — commits: e46e6c659, 7b676ef01; report: autobuild/archive/TADK/reports/TADKS18-second.review.md

## Track T15K: tax setup

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| T15K | T15KS02 | independent review of the three tax tables, the revoked UPDATE and DELETE of `tenant.tax_vat_checks` and the frozen clause tenancy.md §1.4 (tenant isolation; done on Opus at high) | 9fc379815, 8ec364d04 |
| T15K | T15KS03a | independent review of the tax settings and the pack applier `tax` (money; done on Opus at high) | 0a437b8c8, 25191ed38 |
| T15K | T15KS04 | independent review of the tax registrations, done twice (order 231; `autobuild/archive/T15K/reports/T15KS04.second-review.md`; done on Opus at high) | 4aa072144, e416371b2 |
| T15K | T15KS05 | independent review of the VAT checks: evidence, cap, the call outside a transaction, done twice; the second found that a newer `invalid` check was passed over, repaired (`autobuild/archive/T15K/reports/T15KS05.second-review.md`; done on Opus at high) | 5cc2dfd3a, f3273a351, 544462225 |
| T15K | T15KS06 | independent review of the nine `finance.*` procedures, their isolation inputs and K1 cases (isolation and permissions; done on Opus at high) | 3f714a17b, 95cbc4aae |
| T15K | merge 5 | independent review of the merge of main b069e2035 with the frozen clause tenancy.md §1.4 (tenant isolation; done on Opus) | d2001516e, 25e9849a2; `autobuild/archive/T15K/reports/T15Kmerge5.review.md` |
| T15K | merge 6 | independent review of the merge of main 3ba862cac (done on Opus) | 1519ac313; `autobuild/archive/T15K/reports/T15Kmerge6.review.md` |
| T15K | merge 7 | independent review of the merge of main fccd63fb6 (done on Opus) | b4bc49393; `autobuild/archive/T15K/reports/T15Kmerge7.review.md` |
| T15K | merge 8 | independent review of the merge of main f4948a84c (done on Opus) | c9743483d; `autobuild/archive/T15K/reports/T15Kmerge8.review.md` |

## Track TIMPL1

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPL1 | TIMPL1S06 | independent review of tenant isolation and permissions of the shelf of learned profiles: definer functions, publishing, what staff see (done on Opus at high) | `git log --oneline --grep '^TIMPL1S06'` |
| part 45 | design review | review of the design of a new part before it is built (`autobuild/COORDINATION.md` section 13, Fable point 4): `docs/design/part-45.md`, the 18 specs `autobuild/specs/TWS*`, first of all the repairs listed in the review page, which nobody has reviewed again, `autobuild/tracks/part-45.json`. Done on Opus at high effort by an agent that did not see the work (`docs/design/part-45-review.md`); the Fable review is owed and arranged by chain D's session | branch `claude/part-45-design` |
- TIMPU1 plan review: completeness and architecture critic of the plan (was fable high, runs on opus high; autobuild/CHAIN_C.md difference 4) — commits: cfdc8ce46; done on Opus, sufficient by the rule of 22 December 2026
- TIMPU1S12 the independent look at `@erp/intake-docs` as the sender of a hostile document, by an agent that did not see the work (was fable high, runs on opus high, build and review; autobuild/SPEC.md of TIMPU1, "Independent review") — commits: cd4e3880a, 4bf6a5830; done on Opus, sufficient by the rule of 22 December 2026
- Keeper repairs 2: independent review of K1's comparison of tenant B and of the reasons for the tables left out (tenant isolation, required on Fable; ran on opus high) — commits: c00f09778, 0e90a8013, report `autobuild/reports/keeper-repairs-2.review.md`
- Keeper repairs 2: independent review of the cuts to K1, K2 and the selftest (tenant isolation, required on Fable; ran on opus high) — commits: b8cdba558, 23b8b06e9, same report

## Track T20C: portal fair use

**Closed on 24 December 2026.** T20CS01, T20CS02 and T20CS03 (the sign-in repair d40810833 included) were read
on Fable at high together with the merge of main dcf8366bc, by an agent that did not see the work: approved
(`autobuild/archive/T20C/reports/T20C-merge-main.review.md`). The plan review is closed as done on Opus,
sufficient by the rule of 22 December 2026 (`autobuild/COORDINATION.md` section 13). On 25 December a second agent
on Fable read `limits/quota.ts`, `fair-use.ts`, `procedures/limits.ts`, `tools/kpi/limits-child.ts`, the ceiling's use and
every later commit at 8bcbf0c96: safe to push, no MUST; a third read the merge with main 9d38f8b31 at d08fa217b: safe to push, no MUST
(`autobuild/archive/T20C/reports/T20C-merge-main.review.md`).

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TWS18 | merge of main | independent review of the merge of main 25691b4a5 (rights of the `door_*` functions, `withinLimit` in place of `answerWithin`, clause 1.7 of docs/contracts/tenancy.md), done on Opus at high because the account's usage was at 74 to 77 %; the door itself was reviewed on Fable (TWS18S14, S14b) | first parent of 1e87863c1; autobuild/archive/TWS18/reports/TWS18mergeMain.review.md |
- TUI06 last merge: second look at the isolation review of the merged browser memory (main's refusal rule and the running imports; `isOutsideFailure`), done on opus high because the week's usage was over 70 percent (order 886) — `autobuild/archive/TUI06/reports/TUI06MERGE2.review.md`, `packages/runtime/src/data/{cache.ts,errors.ts,RuntimeDataProvider.tsx}`
- Bundle E1 last merge: second look at the review of the merge 6d93e2130 (tenant deletion with main's point of no return, quotas, isolation, permissions), done at high effort by an agent that did not see the work, because the week's usage was over 70 percent (order 886) — verdict and repairs in `autobuild/handoff/BUNDLE_E1/BUNDLE.md`
- TUI01 part A, last merges of main (pull requests 244, 246 to 248, 251, 254): the review of permissions and sign-in ran on opus high because the account's Fable usage of the week was over 70 percent (order 886) — `autobuild/archive/TUI01A/reports/TUI01-merge3.review.md`; look at `packages/server/src/procedures/{money,import-schedules,builder,members,me,billing}.ts`, `apps/client/src/{router.tsx,api.ts,own-api.ts,gate.ts,screens}`. **Read in part on Fable; left: the permission half (procedures money, import-schedules, builder, members, me, billing; apps/client/src/router.tsx and screens)**
- TWS9 merge at the head (TWS18's b01011cb8 into 0f94d4f09): the review of the joins ran on Opus on 25 December 2026, still owed on Fable (money, tenant isolation) — commits: 354ec32ef2, 7e160c7bba; reports `autobuild/reports/TWS9head.md`, `autobuild/reports/TWS9head.review.md`

## Track TIMPVG: Google Sheets and Google Contacts

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPVG | TIMPVGS09 (review) | independent review of the hardening of both Google sources, by an agent that saw neither the build nor the step (runs on Opus at high). Read by the chain session on the stronger model with TIMPVGS08a (`git show 80fe906a5:autobuild/handoff/reviews/timpvg-fable-s09.md`); its list is built in TIMPVGS10a and 10b | 39a1f182c, 4f41d90f3 (base b4628d121; from S08a on: bdcaf5422) |
| TIMPVG | TIMPVGS10a, 10c (call.ts) | second reading of the cleaning in `connectors/call.ts` on the stronger model, done by the chain session (`git show d2c0a59bc:autobuild/handoff/reviews/timpvg-fable-s10a.md`); its list is TIMPVGS10c, of which the chain read `cleanOf` and `cleanOutput` itself | 126806750, eef7fe02c; da274de24, a887c02a3 |
| TIMPVG | join 2 (review) | independent review of the joined cleaning of secrets in `connectors/call.ts` and of `sources` of the Google and Microsoft connectors, by an agent that did not see the work (runs on Opus at high): `autobuild/handoff/TIMPVG/JOIN2.review.md` | 9e5bc430b6 |

## Track TIMPVM: Outlook contacts

| Track | Step | What Fable was to do | Commits / where |
| --- | --- | --- | --- |
| TIMPVM | TIMPVMS03 (review) | independent review of the connector `microsoft_contacts`: the sign-in to Microsoft (addresses, scopes, refresh and rotation), only GET, only the fixed host, links cut to their token (runs on Opus at high) | 3e3fb9aa2, 9cfa0ae61 |
| TIMPUR | TIMPURS01B (review) | the last part of the required review of a guard of part 44: limits of time and memory, damaged files, deliberate breaks against the tests (the Fable review ended early after the main part; these run on Opus at high). The review of the next step on the same guard, S01C, covers them again | the commit is named when it is in main |
| TIMPUR | TIMPURS01C (review) | the required review of a guard of part 44, the step after S01B (runs on Opus at high: the Fable review of S01B ended early on this kind of work) | the commit is named when it is in main |
