# Plan review of track TS7E

Written by the planner on 24 December 2026, before the build. Four independent readings: the design's security, and three critics of the plan. "Settled before" means that the plan held it when the reading was made. The plan now has 23 steps; ids are today's: 02, 03, 07 and 08 were split again, so the critics' 02b is 02c, their 03b is 03c, their 07b is 07c. Numbers after a colon are lines of the brief in `autobuild/steps/`. No test was run for this; every verdict was checked by reading the code.

## Security reading of the design

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 High: the copy of a session drops the rules of sign-in | Holds for the design. Settled before (C3): fields 02b:26, the same functions decide 08a:20, all refusals compared in the parity table. Added: `session_touch` refuses more than the idle limit from now 03a:43; tests of a shortened idle limit and of `me.get` in 02c, 08a | 01, 02b, 02c, 03a, 08a |
| 2 High: an ended session or removed member comes back | Holds. Order and versions settled before (C4). Added: a marker also for an id that has no copy yet 03a:34, `removed` as a floor for every kind 03a:32, no exemption by a time from a body 03a:33, nothing cleaned that the push still owes 03b:26, sign-out while the EU is away with a whole round before the push 08b:22 | 03a, 03b, 08b, 09 |
| 3 High: parts without one version | Settled before (C4a): 02b:22, 03a:33. Added: 4,500 members with one removed between two parts | 02b, 03a |
| 4 High: revocations deleted without being sent | Holds, was open. `done` deletes exactly the ids sent, late commits stay 02a:26, tests 02a:51 | 01, 02a |
| 5 High: tables that decide access are not marked | Mostly settled before (C1). Added: `plan_features` 01:35, events checked one by one and nested functions followed 01:59, `removed` with the region of the old row 01:33. Rejected: a trigger that refuses `TRUNCATE`; only the owner of the tables could run one, and the hourly round repairs it. `serving_region` changes with TS7F | 01 |
| 6 Medium: time alone changes the state | Settled before (C2): dates in the body 02b:23, 03c:21, 07a:23. Added: the state is kept 5 s in copies mode, and measured at a process that did not take the delivery 07a:38, 10a | 07a, 10a |
| 7 Medium: removals wait behind the round | Holds, was open. Order 02a:24, age from the first mark 02a:28, round pauses for fresh changes 04:31, KRG4 with a round running. Running beside the drain was settled before (C12) | 01, 02a, 04, 10a |
| 8 Medium: `app.tenant_id` leaks, and loops see nothing | Holds, was open. The caller's tenant is put back 03a:30, `directory` for loops 03a:26, forbidden ways out 03a:28, only `regionStore` calls the schema 03c:34 | 03a, 03b, 03c |
| 9 Medium: the client role can do more than the design says | Partly settled before (`session_put` is gone, C11; 02c caps extensions). Added: a version far ahead is refused 03a:32, no answer about EU tenants 02b:21, no grant for staff in the region 03a:30, the functions named in the threat model 11:41. Rejected: refusing support sessions in `apply`; a signature cannot be checked in SQL, and SQL as the client role writes audit rows with any actor today. Rejected: a hash of each template; the copies are read again daily instead 07b:20 | 02a, 02b, 03a, 07b, 11 |
| 10 Medium: an envelope is not bound to its sender | `expectFrom` settled before (C14). Added: format per region, a key id under one region only 04:27 and 09:20, foreign kinds refused 05:24, a `200` counts only with a known result 04:30, one key pair per environment 13:18 | 04, 05, 09, 13 |
| 11 Medium: usage lost, overwritten, no quota | Difference and exact settling settled before (C7, C11). Added: one report in one transaction under a lock 02c:19, one push at a time 09:19, the rule for quota 03b:20, a full quota refuses with the platform cut (07a) | 02b, 02c, 03b, 07a, 09 |
| 12 Medium: a copy, a key or the platform is missing | Addresses settled before (C5; 07c:19). Added: a tenant without a copy is unknown 07a:23, no switch written means platform 07a:22 and the command refuses too early a switch 07b:22, a whole round after a restore 07b:24, alarm in the region 09:21. By choice no limit of age (C27), written into the threat model | 07a, 07b, 09, 11, 13 |
| 13 Medium: triggers or variables stop the EU | Holds. Marks are plain inserts without a lock 01:24, own rights and quick return 01:28, variables never refuse a start 04:28, each row in its own `try` 04:29. Rejected: catching every error in the trigger; a mark lost in silence keeps a removed person in the region, and an EU tenant returns before anything is written | 01, 04, 05 |
| 14 Low: five smaller points | Copies of a deleted tenant go after a day 03b:26; Canadian tenants are named to the owner 13:20; search path 03a:30; fixed codes 02a:27, columns by a list 02b:23; an address is given out only when setup is done 03a:40. Rejected: a signed list of tenants; `removed` waits until it is delivered, and `region:status` names tenants only one side has | 02a, 02b, 03a, 03b, 10a, 13 |

## Critic: completeness and architecture

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 MUST: a fresh change waits behind the round | Settled: column `round`, order 02a:24, KRG4 while a round runs | 01, 02a, 10a |
| 2 MUST: revocations deleted unsent | Settled, as security 4 | 02a |
| 3 MUST: `usage_now` counts twice, month change | Settled: day rows with `seen` 02b:24, one rule 03b:20, tests before and after a report and at a month change | 02b, 03b |
| 4 MUST: away is only tested as refused | Settled: `stall()` 08c:19, limits 08c:20, tests in 08c and 09, KRG5 half and half 10a:22 | 08c, 09, 10a |
| 5 MUST: 30 s wait in a function of 30 s | Settled: one limit of 15 s 06b:22 | 06b |
| 6 MUST: sign-in fails while copies are empty | Settled: fails only where copies are read 08b:21; `tenant` is pulled first | 08b |
| 7 MUST: the alarm stays silent | Settled: first age 02a:28, failures kept, heartbeat 04:32; a dead region stops no other one's round 04:31 | 01, 02a, 04 |
| 8 MUST: KRG11 cannot fail | Settled: numbers fixed before the first migration 01:21, a fault for KRG10 and KRG11 in 10a | 01, 10a |
| 9 SHOULD: `plan_features` | Settled 01:35 | 01 |
| 10 SHOULD: `region_mark` needs the region | Settled: third argument, own rights 01:28; `regionSyncNow` has the region from the mark 02a:25 | 01, 02a, 04 |
| 11 SHOULD: the round without daily load | Settled: 500 deliveries in a pass with 100 fresh marks beside it 04:49, 10a:24 | 04, 10a |
| 12 SHOULD: shared cursors move to the region | Settled, decided by the cursor's name, so the two callers stay unchanged 07a:20 | 07a |
| 13 SHOULD: a long outage signs people out | Settled: a session with a touch still owed is left out 03a:33; the report extends a row whose time ran out 02c:22 | 02c, 03a |
| 14 SHOULD: at most 2 statements | Settled: 0 without `REGION_ENDPOINTS`, at most 5 with it | 04 |
| 15 SHOULD: the switch takes 60 s | Settled: 5 s for the switch, 5 s for the state, tested through the client API 07a:22 | 07a |

## Critic: step design

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 MUST: the tree is red (12,854 of 12,600 s) | True for c49ba4da3 (sum taken again). Repaired in the merge, not in a step; a condition before TS7ES01 in the notes. TS7ES12 names no fixed figures any more | merge, 12 |
| 2 MUST: 10b turns the browser check red | Settled as the coordinator decided: the check grows by `regions/**` and holds the new configuration 10b:19. Rejected: a file name that the check does not see | 10b |
| 3 MUST: `regionSyncNow` lacks a function | Settled: `region_pending_claim_tenant` 02a:25, delete.ts named in 04 | 02a, 04 |
| 4 MUST: `region_mark` cannot write three marks | Settled 01:28 | 01 |
| 5 MUST: a reported sign-out is sent back | Settled: the whole report is quiet 02c:19, the trigger writes neither row 01:40 | 01, 02c |
| 6 MUST: `set` metrics count twice | Settled 03b:20 with that test | 03b |
| 7 MUST: the home database breaks sign-in | Settled 08b:21 | 08b |
| 8 MUST: more than 2,000 ended sessions | Settled by exact ids and a mark that stays, instead of paging: it also covers late commits, which paging does not | 02a |
| 9 MUST: KRG10 can pass at five hours | Settled: deliveries of one pass 04:49, minutes from passes 10a:24 | 04, 10a |
| 10 MUST: the region of a key is undefined | Settled: format 04:27, used in 06b, 09, 10a, 13. The region comes from the key id in the signature, not from the unread body | 04, 09 |
| 11 SHOULD: `plan_features` | Settled 01:35 | 01 |
| 12 SHOULD: nobody cleans the new tables | Settled in the trigger of the tenant's row 01:33, not in delete.ts: staff have no right on these tables | 01 |
| 13 SHOULD: the count passes with cases missing | Settled: titles `case 1` to `case 15`, each looked for by the gate | 11 |
| 14 SHOULD: missing `depends_on` | Settled: 07c on 05, 07b (the command) on 04 | plan.json |
| 15 SHOULD: the source is chosen too early | Settled: decided at each call 07a:20, with that test | 07a |

## Critic: model, effort, cost and time

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 MUST: over the cap | As step design 1 | merge |
| 2 MUST: the seven suites have no room | Settled: the rule and the figures of the day, no list 12:6 | 12 |
| 3 MUST: the browser check | As step design 2 | 10b |
| 4 MUST: 06a reviewed on fable | Settled | 06a |
| 5 SHOULD: K1 in 11 gates | Settled: 02b (for 02a), 03b (for 03a), 03c, 06b, 08b, 11 and the strict run | plan.json |
| 6 SHOULD: the same test twice in a gate | Settled for the build steps: single files that their folder covers, `region-sweeps.mjs`, `e2e-gate.mjs` beside `--only check` | plan.json |
| 7 SHOULD: functions without a test | Settled: split in 03a and 03b, "a case for each" in both | 03a, 03b |
| 8 SHOULD: no waiting for the chain session | Settled in the notes and 12:6 | 12 |
| 9 SHOULD: the rule for flaky tests has no end | Settled: once more, then stop and report | every brief |
| 10 SHOULD: rules a step cannot use | Settled: each brief has only its own; no line numbers of auth/instance.ts | every brief |

## Names read side by side

Compared after the edits: the envelope kinds, each function signature with its callers, the columns of the bodies, the formats of the key variables, the version rules, the keys of `region.state`. Corrected on the way: `region_reconcile_mark` takes a region (07b asks for one), `region.parts` keeps the last complete version (07b reads it), the order of the queue puts `tenant` before `members` (a region refuses members of a tenant it does not know), `databaseIdOf` follows a tenant that is switched off, and `setup` holds back the address in the copy only. Every path the briefs name exists at c49ba4da3 or is made by an earlier or the same step.

## Check of the migration briefs

A fresh reader compared briefs 01 to 03c with the migrations. All ten hold and are corrected in the text; for number 5 its reason does not.

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 MUST: each signup marks every tenant of its offer | Holds (0642, 0643, 3111 count up `uses`; `auth_user_update` and `auth_session_update` write every column). An update marks only when a column a region gets is distinct 01:43, with cases for each such column and for 0 marks | 01 |
| 2 MUST: `marked_at` loses its microseconds | Holds (4101 says the same of its lease). Text in both directions 02a:36, one row settled through `PlatformApi`. The same fault was in the push of touches: items go back unchanged 03b:22 | 02a, 03b, 03c |
| 3 MUST: staff code gets the client's credentials | Holds (tenancy §1.7, HS-2). The clause stays, the route changes: only a client login reads `databases` 02b:29; the staff project never asks for them 04:34, 06b:22; a setup that needs a new entry waits for the client's cron | 02b, 04, 06b |
| 4 MUST: `sharedRefresh` cannot find what is old | Holds. `shared_due` 03b:25, used in 07b:20 | 03b, 07b |
| 5 SHOULD: the registry functions do not fit | Holds: `database_region` and the two missing columns 03b:24. The reason "nothing in a region reads them" is wrong: `regionsOffered` reads `accepts_new`, and a copy has only its own region's databases. It asks the platform 07c:21 | 03b, 07c |
| 6 SHOULD: a server clock ahead signs people out | Holds. The time is cut by the database's clock, not refused 03a:43, 02c:22, 08a:21 | 02c, 03a, 08a |
| 7 SHOULD: `removed` while the region serves the tenant | Holds. Only a change of the serving region marks 01:33, the snapshot is null and nothing is sent 02b:21, 04:29. Added: a late `removed` after a newer `tenant` body is `stale` 03a:38. No session ends | 01, 02b, 03a, 04 |
| 8 SHOULD: two claims can deadlock | Holds. A tenant's claim folds only its own marks 02a:23, one order everywhere 02a:29, a case with two connections | 02a |
| 9 SHOULD: definer-functions.ts is owned by nobody | Holds (definer-temp-types.test.ts runs every definer function of every tenant database). In "Owns" of both | 03a, 03b |
| 10 SHOULD: wrong age, kept failures | Holds. A row of the round takes the mark's time 02a:23, `attempts` 0 after a good delivery 02a:26 | 02a |

## Server briefs read against the code

A reader compared briefs 04 to 07c with the code. All 15 hold; three get another repair than the one proposed (3, 4, 6). Lines are today's.

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 MUST: `DELIVERIES` cannot hold the apply route | Holds. The fixed list beside the cron, with a case of its own 05:40; the same for the report route 09:36 | 05, 09 |
| 2 MUST: the limiter has no owner and no number | Holds. 6,000 a minute 05:21, both files owned, calls 601 and 6,001 with a client address 05:39 | 05 |
| 3 MUST: a hanging region starves the others | Holds. 3 s a send; the region counts as down after **two** sends in a row without an answer, not after the first: one tenant with a large body would else stop its region in every pass 04:29 | 04 |
| 4 MUST: `region_waiting` loses the subscription | Holds (`billing_event_once` comes first). `onPaid` takes it as done; and any other error of `onPaid`, such as the hosting provider's, no longer skips the subscription 06b:23 | 06b |
| 5 MUST: `tenants.create` answers 500 after the tenant exists | Holds. The summary of the tenant made 06b:27 | 06b |
| 6 MUST: the refusal without variables does not exist | Holds. Built into `regionsOffered` itself 06b:28, so for customers too: nobody pays for a region that cannot be set up. The four tests that open `na` get the variables | 06b |
| 7 MUST: `records.create` cannot pass in 07a | Holds. `quotaRefusal` directly 07a:35; over HTTP 08c:33 | 07a, 08c |
| 8 MUST: the home database waits on itself | Holds. Without its URL in the environment `readsCopies` is false 07a:21, 07c:23, a case 07c:35 | 03c, 07a, 07c |
| 9 MUST: health hangs with a silent platform | Holds (the driver's 30 s). The platform apart, 3 s 07c:24, a socket that never answers 07c:37 | 07c |
| 10 MUST: the deletion call is not reached for a regional tenant | Holds. At the end of `deleteTenant` 04:16, 04:34; `other_region` stays, its test is under "Do not change" | 04 |
| 11 SHOULD: webhooks lose their pass | Holds (12 of the 20 s). Started beside the drain, awaited before the answer 04:29, 04:48; the push the same 09:19 | 04, 09 |
| 12 SHOULD: the runtime cache is out of reach | Holds. `noteBillingChange` after `applied` 05:26; a counter in packages/db 07a:22 | 05, 07a |
| 13 SHOULD: "entry not yet in the region" proves nothing in 06b | Holds. Moved 07c:36 | 06b, 07c |
| 14 SHOULD: the check before `--all` cannot see its rows | Holds (the migrator is bound by the policies) 07b:22. `pnpm region:status` had the same fault 10a:28 | 07b, 10a |
| 15 SHOULD: 15 s on top of the hosting calls | Holds. The smaller of 15 s and what is left of 25 06b:22 | 06b |

## Session briefs read against the code

A reader compared briefs 08a, 08b, 08c, 09, 11 and the store with the sign-in code. All 13 hold; two get another repair (3, 4).

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 MUST: a report changes sessions of any tenant | Holds. Found by id and tenant 02c:20, cases 02c:40, 09:34, 11:22 | 02c, 09, 11 |
| 2 MUST: a signed-out session works on the library's routes | Holds. `session_ended` 03a:42, the router and `getSession` refuse it 08b:23, cases 08b:37 | 03a, 08b |
| 3 SHOULD: the cookie helper does not exist | Holds. Better than repeating its algorithm: the library's own `getSignedCookie` through a server-only endpoint 08a:20. Tried by the planner against six cookies: signed, forged, two of one name in both orders, wrong name, no signature | 08a |
| 4 SHOULD: `session_touch` is not `signin_session_touch` | Holds. It takes no time from the caller any more and follows 0501 on the database's clock 03a:43; a limit set without a move is reported too, else the next body would empty it 03a:36, 02c:22 | 02c, 03a, 08a |
| 5 SHOULD: a set crossing a report ends a session in use | Holds. A pushed touch counts 10 minutes more 03a:33, 03a:36, 03b:22 | 03a, 03b, 09 |
| 6 SHOULD: places missing in the list of "at once" | Holds. All in the list 08b:20; a person's sessions in other tenants end within a minute, written down 11:41 | 08b, 11 |
| 7 SHOULD: `stale` must not fail a sign-in | Holds 08b:21, case 08b:34 | 08b |
| 8 SHOULD: the home database away | Holds. `503` 08a:21, 03c:20, case 08a:35 | 03c, 08a |
| 9 SHOULD: sign-out with the platform away | Holds. auth/unavailable.ts owned, only where a copy was ended 08b:22, 08b:36 | 08b |
| 10 SHOULD: the report route has no limits | Holds. 600 a minute, 1 MiB, before any database work 09:20, 09:34 | 09 |
| 11 SHOULD: cases that pass with a guard out | Holds. One line of the table per layer 11:23, 11:36 | 11 |
| 12 SHOULD: a policy tightened while the EU is away | Holds. In the threat model's list 11:41, the answer 08c:33 | 08c, 11 |
| 13 SHOULD: `getSession` has no tenant | Holds. An optional third argument, given by its three callers 08a:22, both files owned | 08a |

## Second reading of TS7ES01 (migration 3120)

Five points about 3120 as written, which stays as it is. All hold; each repair lies in a later migration.

| Point | Verdict | Step |
| --- | --- | --- |
| 1: rows of the old region stay after a move | Holds; not repaired by three deletions. Revocations deleted at the move would let a session that ended just before live on when the tenant comes back before the delivery: `done` with null ids clears them 02a:26. `region_usage_seen` deleted would count the day twice when the tenant comes back the same day: it is kept per region 02a:32, 02c:21. A setup that waits goes along 02a:31, since a missing one counts as done (06b). Case 02a:52 | 02a, 02b, 02c |
| 2: columns of five tables never compared, tables without an alias | Holds. Both are issues of the test 02a:53 | 02a |
| 3: a region that gets another serving region | Holds. A guard trigger, for tenants and databases 02a:33, 02a:52 | 02a |
| 4: the fold must move `marked_at` on | Holds 02a:23, case "late commits" 02a:50 | 02a |
| 5: the report's locks against `deleteTenant` | Holds. The order of `deleteTenant` 02c:19; two sessions can still cross, so the repeat is tested as well 02c:39 | 02c, 09 |

Names of 02a to 02c compared with 3120: columns and functions agree. Corrected: a definer function may not lie in schema `platform` (CF-1), so shared helpers there are plain ones 02a:34, 02c:20; the fold's order includes the region 02a:23; `database_endpoint` is in 3000, not 3113 02b:8. marks.test.ts counts ten functions named `region_mark…` or `region_of_tenant`: new ones take other names.

## Compared with main 8a8fd3a7b

Read on 25 December 2026 against 1e510a2c65 (main merged) and 49632d1a57, with TS7ES01 as built, and the uncommitted repair of the merge review in the working tree (`regions-guard` back in the core list, `check:selftest` an extra). For every step from TS7ES02a to TS7ES13: each path, function, signature, test, list, command, variable and migration number. No test was run; the two changed gate lines of TS7ES12 were tried in a copy, right and wrong cases. TS7ES01's brief and entry are untouched.

| Difference in the code | Change | Step |
| --- | --- | --- |
| `deleteTenant` locks the tenant's row first (`lockTenant`, packages/server-admin/src/tenant-lock.ts), and a new `usage_daily` row asks for that row by its foreign key: the order "events, touches, ended, usage" alone now deadlocks | The report locks the rows of its tenants first (`for key share`, order of the id). The case has a usage day without a row and is red without that lock; the crossing that is left (sessions of another tenant whose active organization is the deleted one) keeps the repeat after `40P01`. TS7ES09's rule stays true as written | 02c, SPEC C39 |
| `deleteTenant` can throw `SHELF_BUSY` and undo everything | Such a deletion calls no delivery | 04 |
| Four new methods `intake_profile_*` on `PlatformApi` (finding TS7E-F6 of the merge review) | Named among what stays on the platform, never a regional copy | 07a, SPEC known limit |
| The reading of a quota has its own limit of 5 s with a plain error (`QUOTA_READ_LIMIT_MS`) | For a tenant switched back to the platform it must end as `503`, not `500`; quota.ts owned for it, a case | 08c |
| `pnpm test:e2e`: 199 tests, slowest recorded run 2,264 s | The figure (was 2,141) | 10b |
| The isolation fingerprint's catalog check (whole.ts) finds tables of `tenant`, `platform` and `auth`, none of schema `region` | The report names what covers them | 11 |
| TS7ES01's report: any SQL of the application roles can set `erp.region_quiet` | In the list for docs/THREAT_MODEL.md, with the question whether the hourly round is enough for an ended session; TS7ES13 checks that it stands there | 11, 13 |
| TS7ES01's report, `For docs` | The rule for a new table or column under a trigger (HOWTO), the six tables and triggers (ARCHITECTURE) | 13 |
| Acceptance limits: core 12,590 of 12,600 s, all 15,915 of 16,200 s; the keeper's table says the whole does not fit | The rule is 1.5 times the slowest recorded run, not the last. What does not fit stands outside the core list with its command and reading, said openly, and never an isolation suite while another fits (`workflow-format`, then `blocks:chat`). accept.test.ts may get that step's name in its list of extras, nothing else | 12, notes, SPEC C18 |
| The gate of TS7ES12 compared with the last reading only and refused every change of `extras` | It takes the slowest reading of every version of docs/acceptance/suites.json, allows only the two suites named, and only when the report says so; a new line refuses any other change in tools/accept/test, which is no longer in `protect` | plan.json, TS7ES12 |
| CACC-1 (docs/OPEN_QUESTIONS.md): K1 and K2 that are only too slow are "not met on time" | What the orchestrator does then. The gate still asks for `pass` | notes |
| 3120 exists, 3121 to 3129 are free | Said beside "prints nothing" | notes |

Compared and the same: every other path (those missing are made by a step), function and signature; the migration numbers; `billing_state` (0641), `usage_now` (0620), `signin_session_touch` (0501), `database_endpoint` (3000); the lists `SURFACE`, `ACROSS_TENANTS` and the extras; the headings named in HOWTO, RUNBOOK and CHAIN; the commands and variables; regions-stack.mjs, which sets `TENANT_SECRETS_KEYS` itself and is not touched by main's `secretsEnv`. No change was needed in 02a, 02b, 03a, 03b, 03c, 05, 06a, 06b, 07b, 07c, 08a, 08b, 09 and 10a.

## One full verify for up to four steps

Built in on 25 December 2026 after the chain session's ruling of that day (09:56 UTC, with its correction; text in steps/ORCHESTRATOR_NOTES.md, "For docs/DECISIONS.md"). The plan has 28 steps now: TS7ESVB to TS7ESVF are new, each after its four steps. What is required of a step did not change, only when the full run is made.

| Point | How |
| --- | --- |
| Borders | As ordered; every dependency lies in the same or an earlier batch, so none was moved. Each step also depends on the proof before it |
| A step's gate | No full verify; one command for the test folders of what it changes and all folders `test/contract`, one for isolation (or K1, which runs the same files), then typecheck, lint, check; its new test files must exist, since a folder is green without them. Timeouts are three times the time on this machine, reckoned from the last full run's log |
| A batch's gate | `autobuild/steps/ts7e-batch.mjs check`: exit code 0, vitest report with success and 0 failed, the whole suite, the same files as now, the exact line in every report, every run told, a review when code was repaired |
| Reds that are only time | No pass: fresh database, nothing beside it, repair, else BLOCKED and another machine. The first "Done when" line of every step in a batch, TS7ESVB to VF and the notes say the same |
| Against the ruling's words | "the test folders of the packages it changes": for packages/server the folders of the changed code, not all of packages/server/test. `pnpm test:contract` with the contract folders: without a path it is a whole run |

## Check of batch B against 3120 as built, 25 December 2026

Two readings: briefs 02a, 02b, 02c and 03a against 3120 and the code (3 MUST, 12 SHOULD), and the forecast of the merge of main 6dac108cf, section 3. Each point was checked in the code again; no test was run. All 15 hold; 7, 8 and 13 get another repair than the one proposed. Line numbers of the briefs did not move.

| Finding | Verdict | Step |
| --- | --- | --- |
| 1 MUST: `hosts` does not say "active only" | Holds (0090, tenancy §3) 02b:23, case 02b:44 | 02b |
| 2 MUST: `removed` for a tenant without a row | Holds. It leaves a marked row, columns nullable 03a:22, 03a:38, case 03a:58 | 03a |
| 3 MUST: `presetName` breaks a new database | Holds (3791 runs after 3123) 02b:23, 02b:44 | 02b |
| 4 SHOULD: the snapshot must be volatile | Holds; and the version is taken in a statement of its own 02b:21, 02b:44 | 02b |
| 5 SHOULD: revocations are not bound to `p_region` | Holds 02b:28, 02a:26, cases 02a:52, 02b:44 | 02a, 02b |
| 6 SHOULD: databases served, not named | Holds 02b:29, case with `ca1` 02b:44. Followed through: `region_reconcile_mark` marks serving regions only, else a row for `ca` would wait for ever 02a:29; 02a:25 | 02a, 02b |
| 7 SHOULD: sweep against `claim_tenant` | Holds. Not by locking the tenant's waiting rows first: a row the sweep has just inserted is not visible, and the two cross again. One advisory lock for both claims and the round 02a:23, case 02a:49 | 02a |
| 8 SHOULD: "one crossing is left" is not so | Holds (0501). Not by a `lock_timeout` of 500 ms: it counts for each wait anew, while the other side's second may have begun earlier. The report never waits for a session or usage row (`nowait`) and gives way 02c:20, case 02c:40; its answer 09:20, 09:33 | 02c, 09, SPEC C39 |
| 9 SHOULD: `erp.region_quiet` stays on | Holds 02c:20, case 02c:42 | 02c |
| 10 SHOULD: `p_region` of the control plane | Holds 02c:20, case 02c:42 | 02c |
| 11 SHOULD: a negative `value` | Holds 02c:22, 02c:39. The region's `usage_add` refuses it too, else one such row would block every report 03b:19 | 02c, 03b |
| 12 SHOULD: "stopped after each statement" cannot be done | Holds 02c:40 | 02c |
| 13 SHOULD: a finished setup stays finished | Holds. But "a body without `setup` counts as done" is rejected: the tenant is committed before `region_setup_put`, so such a body may come first, and the workspace would open empty and never be set up. Only `setup_done` writes it 03a:41, both cases 03a:59 | 03a |
| 14 SHOULD: triggers.test.ts does not know the new function | Holds 02b:13, 02b:47, and a gate line | 02b, plan.json |
| 15 SHOULD: the contract says staff may execute every function | Holds (§1.7, head of §3) 02a:55, 02c:43 | 02a, 02c |
| Pointer: `funnel_track` | Holds: 0643 02c:8 | 02c |
| Forecast: `database_tenants` | Holds 03b:24, 07a:20, cases 03b:41, 07a:35. Not in 03a: one place is enough, `directory` has what it needs | 03b, 07a |
| Forecast: cursors `jobs.serves:*`, `jobs.sleep`, `jobs.sleep:*` | The region's own 07a:20, 07a:35; `database_touch` stays on the platform 07a:42 | 07a |
| Forecast: `touched_at` is empty in a copy | Decided by the orchestrator: activity unknown, so such a database never sleeps; no touch of its own. The rule 07c:19, case 07c:35, pointer 03b:24 | 07c, 03b, SPEC C40 |
| Forecast: `dispatch_endpoint` | Stays on the platform; the copy holds the `client` credential only. Regional queues run on the dispatch URL of the environment, and one unanswered read no longer spoils the list 07c:19, 07c:35 | 07c, SPEC C40 |
| Forecast: `localDispatchIds` in the test | Holds: `queueDatabases` too 07c:35 | 07c |
| Forecast: `NOT_SENT` | Holds 02a:53 | 02a |
| Forecast: files to read | Holds 09:8; the drain's waits 09:22 | 09 |

## Check of batch C against the code, 25 December 2026

Briefs 03b, 03c, 04, 05 and TS7ESVC (5 MUST, 14 SHOULD), checked in the code again; no test was run. All 19 hold; S1 and S4 get another repair.

| Finding | Verdict | Step |
| --- | --- | --- |
| M1: `@erp/server` lacks `@erp/regions` | Holds 04:15 | 04 |
| M2: the heartbeat fails `egress-only` | Holds. A file of its own, so that the exception covers one call 04:15, 04:32, case 04:46; used by 09:21 | 04, 09 |
| M3: a region without an address stops everybody's round | Holds 04:29, case 04:45 | 04 |
| M4: no case fails without `expectFrom` | Holds (`unknown_key` comes first) 05:38 | 05 |
| M5: a repair by migration is taken away by `protect` | Holds. A step TS7ESV<X> makes none: BLOCKED, then a step of its own; line 15 of all five, 11:12, notes:39. `protect` as it was | VB to VF, 11 |
| S1: a lease has no holder | Holds, for money. A time taken before `push_take` is not enough: a pass with the later time can have read earlier. The lease gives the time by the home database's clock, `push_take` wants a running lease of the holder 03b:22, 03b:23, 09:19; and the platform takes no smaller total 02c:22. Cases 03b:40, 09:33, 02c:39. After `stale` the rows are taken anew 09:20 | 02c, 03b, 09, SPEC C7 |
| S2: cleaning drops unreported usage | Holds 03b:26, case 03b:41 | 03b |
| S3: `parts` grows for ever | Holds 03b:26, case 03b:41 | 03b |
| S4: the pool cannot be made as described | Holds. No unguarded pool is exported: it would be a second way to tenant rows. tenant-db.ts exports one call that runs functions of `region` from a fixed list 03c:12, 03c:16, 03c:20, cases 03c:33, 03c:34 | 03c |
| S5: the wrong home database | Holds 03c:19, 03c:20, case 03c:33 | 03c |
| S6: "at most 5" at the start of a round | Holds 04:48 | 04 |
| S7: the fixture makes fresh changes | Holds (3120) 04:49 | 04 |
| S8: a pass that fails early | Holds (routes/cron.ts can throw before the answer) 04:29, case 04:48 | 04 |
| S9: what `REGION_ENDPOINTS` holds | Holds (design 2.24) 04:24, 04:45 | 04 |
| S10: one key for two regions | Holds 04:27, 04:45 | 04 |
| S11: `off` and `regionSyncNow` | It sends nothing 04:34, case 04:45 | 04 |
| S12: a body that is too large | Holds: `413` 05:23 | 05 |
| S13: call 6,001 needs a standing clock | Holds 05:39 | 05 |
| S14: the dropped caches have no test | Holds 05:38 | 05 |

## Independent review of the corrected briefs, 25 December 2026

`REVIEW: CHANGES`, 2 MUST and 13 SHOULD on batches B and C. Checked in the code again; no test was run. All 15 hold; M1, M2, S2, S3, S4 and S5 get another repair than the one proposed (marked *).

| Finding | Verdict | Step |
| --- | --- | --- |
| M1 *: a workspace can open empty, or stay empty | Holds. The setup is announced in the tenant's own transaction, by `provision_tenant` and not by a trigger on `platform.tenants`: every regional tenant is made there (signup and staff), while a trigger would also announce those that tests and measuring tools insert by hand, which nobody finishes, and break three cases of marks.test.ts. It carries the signup's id, so the cron can take up a stopped run 02b:30, cases 02b:44; 03a:40, 03a:59; 06b:24, 06b:26, 06b:41. EU: no row, no mark. Rolled back: nothing. A tenant that moves takes it along, or loses it in the EU, where the tenant's own database decides (02a:31, unchanged). The operator: heartbeat and 10a:28, 13:18 | 02b, 03a, 06b, 10a, 13, SPEC C10 |
| M2 *: the pass that begins a round has no bound | Holds. 12, as proposed, and the same number with 2 and with 200 tenants of the EU; with regional tenants only what the rows need comes on top 04:48 | 04 |
| S1: a report refused for ever is seen by nobody | Holds 09:19, 09:21, case 09:35; 10a:28, 10a:41 | 09, 10a |
| S2 *: when the hour of usage begins | Holds 09:19, case 09:33. The second try after a second is for `busy` only and sends the same envelope; another fault does not heal in a second | 09 |
| S3 *: usage after a restore | Holds. Rule 9 of `apply` 03a:39, 03b:19, cases 03b:39. Differs: a region that lost the whole row, a body without the row, and `set` metrics are in it, and `pushed` is set with `value`. Not settled in SQL: what is counted between a restore of the home database and the next body; `seen` wins (never billed twice), the operator orders the round before traffic returns 03a:39, 07b:24, 13:18 | 03a, 03b, 07b, 13, SPEC C7 |
| S4 *: usage of a tenant that left | Latent; written as a known limit, with the setup that must be done before a move | SPEC |
| S5 *: the home database's id is not proven | Holds, both cases. The own id by the refusal's detail, as proposed. The region of the id not once an hour from the registry but by the platform's signed list: `apply` of the store writes nothing until a `databases` body holds this id, so the first hour is covered too, for the route and for `pullCopies` 03c:20, 03c:33, 05:25, 05:38 | 03c, 05, SPEC C38 |
| S6: the fold has no limit | Holds 02a:23, case 02a:49 | 02a |
| S7: what `timeoutMs` covers | Holds 04:34, case 04:47 | 04 |
| S8: one log line for each unsent row | Holds 04:30, case 04:45 | 04 |
| S9: new rows of `usage_daily` | Holds 02c:20, case 02c:40 | 02c |
| S10: `protect` is looser than the briefs | Holds: `packages/db/migrations` in TS7ES11, VB and VF | plan.json |
| S11: which rows the `nowait` locks take | Holds 02c:20, case 02c:40 | 02c |
| S12: a row in use is not a fault | Holds: `503`, `busy` 09:20, 09:33 | 09 |
| S13: the flag is lost in the worker | Holds (worker.ts of main builds an entry of its own). The field is required; existing cases get it and nothing else 07c:12, 07c:16, 07c:19, case 07c:35 | 07c |

## Check of batch D against the code, 25 December 2026

Briefs 06a, 06b, 07a and 07b (6 MUST, 9 SHOULD), checked in the code again; no test was run. All 15 hold but for one half of M5 and the change of S5; M1, M5 and S5 get another repair.

| Finding | Verdict | Step |
| --- | --- | --- |
| M1 *: a run killed half-way counts as done | Holds, settled by M1 above: a signup of this track always has a row, so `none` keeps its meaning and no rule about owners is needed 06b:24, case 06b:41 | 06b |
| M2: the address is lost with the hosting down | Holds 06b:22, case 06b:41. The follow-on does not: the announced setup keeps the address shut from the first body on, so the case "killed after each part" stays whole | 06b |
| M3: a late body makes a workspace for a deleted tenant | Holds. The setup of the copy, never the body's 06b:26, case 06b:41 | 06b |
| M4: seats of the copy would decide about money | Holds 07a:12, 07a:20, case 07a:38 | 07a, SPEC C41 |
| M5 *: `isOwnHost` knows this region's hosts only | Holds. An unknown answer refuses, also at delivery (the reading let it go on): a webhook waits and is not counted, a connector call is `transient` 07a:12, 07a:20, case 07a:38; 09:35. The check of email channels (inbox/channels/store.ts) asked `resolveTenant` directly and is in it. The alias of host.ts is rejected: it is the operator's own setting for one deployment, no tenant can choose it, and a question to the platform on each request would end KRG5 and KRG6 | 07a, 09, 11, SPEC C41 |
| M6: switching off a tenant without a copy | Holds 07a:22, case 07a:36 | 07a |
| S1: `payment_completed` is lost | Holds 06b:22, 06b:41 | 06b |
| S2: an existing assertion says the opposite | Holds: that one changes, said so 06b:41; 06a keeps today's order 06a:21 | 06a, 06b |
| S3: the summary has no tenant | Holds 06b:22 | 06b |
| S4: finished without its members | Accepted, at most a minute 06b:22 | 06b |
| S5 *: `jobs.sleep` has no writer in the region | True, but reading it from the platform is rejected: databases on copies never sleep (07c), and a drain would wait for a silent platform to learn that. Said in the text 07a:20 | 07a |
| S6: the rates job would read old ones | Holds 07b:13, 07b:16, 07b:19, case 07b:35 | 07b |
| S7: `shared` only grows | Holds; in `shared_due` 03b:25, 03b:41, 07b:20 | 03b, 07b |
| S8: an empty answer | Holds; `shared_get` returns a row, since a stored null and none look alike in the driver 07b:19, 07b:35, 03b:25 | 03b, 07b |
| S9: a playbook counts later | Said 07b:20 | 07b |
| Unchecked: tools/seed | Settled: `signup_create` without a region, and nothing there names one, so EU tenants only. No change | none |
| Unchecked: two runs of 06a at once | Settled: they need a lock. The log is asked and then written; two processes can do that at once today. The other parts have a lock or a conflict 06a:19, case 06a:32 | 06a |
| Unchecked: briefs-sessions.md, s01-reading.md | Read in full. What touches these four briefs is in the text: the home database away is `503` (07a:36, unchanged), an ended session after a switch back (08b, SPEC C33); s01's points lie in 02a to 02c (SPEC C39) | none |

## Check of batch E against the code, 25 December 2026

Briefs 07c, 08a, 08b, 08c and TS7ESVE (4 MUST, 9 SHOULD), checked in the code and in the libraries again; no test was run. All 13 hold; M1, M4, S1, S7 and S8 get another repair than the one proposed (marked *).

| Finding | Verdict | Step |
| --- | --- | --- |
| M1 *: sign-out with the platform away stays `503` | Holds (better-auth runs the limiter in `onRequest`, rate-limit.ts counts only with `x-forwarded-for`). The router answers for `POST /sign-out` alone, after the library threw a connection failure and only where a copy was ended. Added: the limiter's `429` stands and no other route goes on uncounted, with cases for both. auth/unavailable.ts is no longer changed for it 08b:12, 08b:22, cases 08b:36, 08c:34; 11:41 | 08b, 08c, 11, SPEC C33 |
| M2: the second cookie of the name | Holds 08b:23, case 08b:37 | 08b |
| M3: the stored `all` is left out | Holds. One function, `tenantReadsCopies`, in 07a:21; 08a:22, 08b:21, 08b:22, case 08a:36 | 07a, 08a, 08b, SPEC C25 |
| M4 *: what runs out has no owner, and a write is unknown | Holds (the four codes of postgres 4.2.0). An error alone does not say whether it was a write, so the runner decides by the statement and a list held against the catalog; unknown is a write. Never sent is safe for a write too. Two exceptions: the limiter's counts, else every sign-in would be `500` in a stall, and the deletion of a sign-out that ended no copy. Only on the pool with limits, so the EU's answers stay 08c:12, 08c:21, 08c:22, case 08c:34 | 08c, SPEC C29 |
| S1 *: which clock, many calls at once | Holds. `queue_timeout` 3 beside `query_timeout` 5, so that a call never sent is known as such; `cancel_timeout` 2 08c:21, case 08c:34 | 08c |
| S2: the pool is made once | Holds 08c:21 | 08c |
| S3: not every sign-in reaches the hook's end | Holds 08b:12, 08b:20 | 08b |
| S4: a first single sign-on makes a member | Holds 08b:12, 08b:20, case 08b:34 | 08b |
| S5: the home database away, a tenant on the platform | Holds; refusing is the choice 08b:23, case 08b:37 | 08b |
| S6: `/api/health/ready` | Holds, as recommended 07c:12, 07c:24, case 07c:37 | 07c |
| S7 *: the field is lost on the way | Settled with S13 of the independent review: the field is required. lane.ts is added 07c:12. The case is that of a note in the region's own store: a note from before the switch lies on the platform and is not read any more | 07c |
| S8 *: the test sets a switch nobody reads | Does not arise: S5 of batch D was not taken, the region's store is where `jobs.sleep` is read on copies (07a:20). The case sets it there and proves that the lane stays open all the same (07c:35, unchanged) | none |
| S9: `dispatchConfigured` after the merge | Holds; it belongs to the merge: ORCHESTRATOR_NOTES, "Before TS7ES03b" | notes |

## Check of batch F against the code, 25 December 2026

Briefs 09, 10a, 10b, 11, 12 and 13 (5 MUST, 19 SHOULD), checked in the code again; no product test was run. All 24 hold; those marked * get another repair than the one proposed. The three changed gates (12, two lines; 13) were tried in a throw-away clone, with cases that must pass and cases that must fail.

| Finding | Verdict | Step |
| --- | --- | --- |
| F1 *: the gate of 12 cannot pass a second time | Holds (ab.mjs runs all checks again after the build commit; verify-run.mjs empties the folder). The copy 12:16, 12:36. "The last commit" is the last one that changed more than the step's own files, wider than the paths proposed. It proves more than before: the date of the verify run is now checked too | 12, plan.json |
| F2 *: red before the step begins | Holds. Compared with the state before the step's own commit, not with `HEAD`, so that the gate after the review still looks at the whole step; and every line of `main` that stood there when the track began must still be there, which keeps what the old comparison was for 13:31 | 13, plan.json |
| F3 *: "added only" against report.mjs | Holds. Narrower than proposed: only the first row of a suite or KPI, the one report.mjs reads, may be rewritten, never dropped, and the line `- Security:` 13:11 | 13, plan.json |
| F4: the big tables never run on copies | Holds. Case 16 11:22, 11:36 | 11, plan.json |
| F5: KRG7 without the sender | Holds. One sentence for every KPI 10a:17 | 10a |
| F6: two variables without a reader | Holds 09:12, 09:19, case 09:35 | 09 |
| F7: nothing due | Holds 09:21, case 09:35 | 09 |
| F8: an alarm for usage that waits | Holds; the time of the last usage push gets a key 09:19, 10a:28, case 10a:41 | 09, 10a |
| F9: the key ids | Holds; dropped 10a:28 | 10a |
| F10 *: limits of `--quick` | Holds. A tenant closed by SQL gets 15 s, not 10: a process keeps its state 5 s; the full limit stays 65 s 10a:21, 10a:23 | 10a |
| F11, F12, F13: what is measured | Hold 10a:21, 10a:25, 10a:40 | 10a |
| F14: the stack cannot do it | Holds 10a:11, 10a:17; 10b keeps the option for the web app only 10b:12 | 10a, 10b |
| F15, F16, F17: device copy, helper, texts | Hold 10b:12, 10b:21, 10b:34; the browser rule is named 10b:19 | 10b |
| F18, F19, F20: deleted tenant, forged session, restore | Hold. Cases 14, 8 and 17 11:22, 11:23, 11:41; 17 is the test of design finding 12.5 | 11 |
| F21: findings at high | Holds 11:37 and a gate | 11, plan.json |
| F22 *: K1 cut off | Holds. The gate goes on asking for `pass`; the brief says what to do and names the note by which the orchestrator replans that one line 12:4, 12:11 | 12 |
| F23: opening misses the variables | Holds 13:18 | 13 |
| F24 *: a deleted tenant comes back | Holds. The mark by hand 13:18, tried once 13:32; besides, `region:status` ends with 1 for a tenant only the region has, the test of design finding 14.1 10a:28, 10a:41. After a restore of the **platform** the same mark would end a workspace made since the backup: the runbook forbids it there | 10a, 13 |
| Two headings missing in the gate | Holds | plan.json |
| Design 10.2 and 14.2 | Text only, by choice; the reports of 11 and 13 say so 11:37, 13:20 | 11, 13 |

**Is a deleted tenant back after a restore on main today?** Yes, when the platform database is put back: its row returns, its certificate with it is gone, and neither "Restore a backup or a point in time" nor "Come back at another host" of docs/RUNBOOK.md says to delete it again. That is a finding for the keeper, not of this track. When only a tenant database is put back, main refuses, since the platform decides; with copies the region would serve it. That part is ours: F24.

## Second independent review, 25 December 2026

1 MUST, 9 SHOULD on 02a to 09, checked in the code. All hold.

| Finding | Verdict | Step |
| --- | --- | --- |
| M1 *: an older count over a newer one | Holds 03a:39. "Left to the next count" alone would not heal: an equal count leaves `value` = `pushed` and is never sent, so after a restore of the platform the old number stands until somebody joins or leaves. Each count of a `set` metric therefore empties `pushed` 03b:19, cases 03b:39. What stays: a count not yet pushed when a tenant is switched to the platform can still arrive over a newer one there, until the next count, at most a day | 03a, 03b, SPEC C7 |
| S1: order of the settlements | Holds 04:30, case 04:45 | 04 |
| S2: a held webhook uses up its attempts | Holds (deliver claims, then sendWebhook asks) 07a:12, 07a:20, case 07a:38; 09:35 | 07a, 09, SPEC |
| S3: closed, setup only announced | Holds 10a:28, 10a:41 | 10a |
| S4: a pass that is not configured | Holds 09:21, 09:35 | 09 |
| S5: the test of the list cannot go red | Holds. It reads the body of each function 08c:21; `execute` is looked for too | 08c |
| S6: the limiter's counts | Holds; by the function 08c:21, case 08c:34 | 08c |
| S7: `begin` without an answer | Holds 08c:21, case 08c:34 | 08c |
| S8: the pool's key | Holds 08c:21, case 08c:34 | 08c |
| S9 *: every cookie of the name | Holds 08b:22, case 08b:36. `200` only when each validly signed one is ended in the region; one without a copy is `503` too, since it may be live on the platform | 08b |

## Third independent review, 25 December 2026

1 MUST, 4 SHOULD, checked in the code. All hold; M1 goes further than proposed, S2 gets another repair (marked *).

| Finding | Verdict | Step |
| --- | --- | --- |
| M1 *: a revoked session in use survives a restore | Holds. The order 13:18, the refusal 07b:22, cases 07b:36 and 17 11:22. An open touch alone is not enough to refuse on: 10 minutes after a round made too early it is closed, while the session that round left out is still live. The switch therefore also refuses while a live session is older than its tenant's last complete set | 07b, 11, 13 |
| M1, roles | Holds: a member's copy is `userId, email, name` (02b:25, unchanged). Taken out of case 17; roles are read in the tenant's own database, proven by F3-05 of packages/server/test/datasources/procedure.test.ts; the runbook says how old they are | 11, 13 |
| S1: case 16 green without the copies | Holds 11:22 | 11 |
| S2 *: 65 s for a tenant closed by SQL | The sum is right (60 + 5 + 5 = 70), the target is that of part-31 and SPEC and stays. The product closes a tenant only by `tenants.close` (server-admin/src/procedures/tenants.ts:400), so that is what the gate measures, 10 s. By SQL is a line of its own, `not met` above 65, red above 70 10a:23 | 10a |
| S3: a dead end after a restore of the platform | Holds 13:18, 10a:28 | 10a, 13 |
| S4: the older count of a `set` metric | Holds 07b:22, case 07b:36. It closes what M1 of the second round left open | 07b |

**Closing look (PASS), two SHOULD and one clause, put in as proposed:**

| Finding | Verdict | Step |
| --- | --- | --- |
| C1: whose touches count | Holds: tenants already on copies always have open touches 07b:22, case 07b:36 | 07b |
| C2: reach of case 16 | Holds: webhooks, sweep and cron ask the platform rightly 11:22 | 11 |
| Clause on `tenants.close` | Put in 10a:23 | 10a |
