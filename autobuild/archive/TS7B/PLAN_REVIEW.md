# Plan review of track TS7B

The planning agent (opus, high) wrote the plan from `autobuild/SPEC.md`, `docs/design/part-31.md`, the branches of TS6A and TS7A and TS6B's plan (none of the three in `main` yet). Three read-only critics (opus, high) reviewed it on 22 December 2026: completeness and architecture (A), step design (S), model, effort and cost (C). Two rounds; the orchestrator settled the open points (C1, C2, C9, C13, C15, A2, A7).
The first plan had 19 steps, this one has 20: TS7BS03 was split into TS7BS03 and TS7BS03b. Each finding was checked against the code first.

## A. Completeness and architecture

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| A1 | MUST | The sign-in options route reads another region's sign-in policy | Applied, TS7BS03b: `handoffPolicyFor` there too, `workspaceMethods: null`, test, and the reviewer greps every `policyOf(` and `handoffPolicy(` |
| A2 | MUST | A founder cannot enter their own new workspace in another region | Applied, TS7BS03b, as one narrow rule at the redeem: regional deployment only, after a refusal only, the signup named in the URL must be this tenant's and this user's, policy version 0, verified address. Seven refusal cases. It needs a sentence in tenancy §6.3 (record line). In the Fable prompt, question 6. The missing `SIGNIN_REQUIRED` reasons for a member are a written limit |
| A3 | MUST | The opening procedure leaves jobs and copies out | Applied as a precondition, nothing built: RUNBOOK and HUMAN_TODO start with "not before track TS6C serves this database" (TS7BS19), `regions:set` prints it (TS7BS11). TS6C brings staff jobs, client jobs and copies for registry databases |
| A4 | MUST | The pool guard makes EU traffic depend on a fresh list | Applied, TS7BS12: a database's region never changes (`db:databases set` has no `--region`), so it is remembered without expiry; fail closed only for an id never seen; test with an expired and unreadable list |
| A5 | SHOULD | `servedDatabaseIds` opens every region's credential | Applied, TS7BS13: once per served region; test with a broken `na1` credential |
| A6 | SHOULD | Provider calls without a timeout | Applied, TS7BS05: 10 s per request, `regions.host_unverified`, both tested |
| A7 | SHOULD | The trigger guesses the signup | Applied, TS7BS09: `provision_tenant` is re-created in 3111 from its newest body (2004) with one changed value; no trigger, no ambiguous case. Checked: no branch of the build adds another body, TS6A places a tenant whatever the body is; a test reads the body in the catalog, so a later replacement cannot lose the rule unseen. Deviates from design 2.16; §3 wording changed to match |
| A8 | SHOULD | A regional deployment never checks its role on tenant databases | Applied, TS7BS13: `assertSafeDbRole` also checks the served credentials there; unreachable is logged only |
| A9 | SHOULD | An optional target can be forgotten in a disaster | Applied, TS7BS14: `standby:check` fails, the switch's summary repeats it, RUNBOOK line |
| A10 | SHOULD | A database in a region nobody serves | Applied: `addDatabase` refuses it (TS7BS11, covers `db:databases add` and `db:create`), TS7BS08 lists such rows, RUNBOOK query |
| A11 | SHOULD | An interrupted 3112 blocks releases | Applied, TS7BS01 adds the recovery to the RUNBOOK |
| A12 | SHOULD | EXECUTE stays with PUBLIC | Applied, TS7BS01 (`platform.serving_region`) with a grants test. The trigger function no longer exists |
| A13 | SHOULD | A wrongly set process may provision elsewhere | Applied, TS7BS12: `provision` refuses first (`not_control_plane`), `withCrossRegion` too |

## S. Step design

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| S1 | MUST | The pool guard breaks tests of earlier steps | Applied: TS7BS12 owns those files, moves their `na` cases to `twoRegions()`, runs both folders, the reviewer compares the assertions |
| S2 | MUST | Placement breaks TS7BS06's staff test | Applied: TS7BS09 owns the two region tests for that expectation and runs them |
| S3 | MUST | The merge record line is planned too late | Applied: written with the merge (notes, stop 1, item 4); TS7BS08 no longer touches docs/contracts |
| S4 | MUST | TS7BS08's main repair has no test | Applied: `registry-env.test.ts`, one case per function, its own check |
| S5 | MUST | The sign-in tests are not protected | Applied: `protect` in TS7BS03 and TS7BS03b; also the SHOULD parts for TS7BS02, TS7BS04, TS7BS06. The redeem route is not protected in TS7BS03b, because A2 changes it |
| S6 | SHOULD | TS7BS08 cannot repair a migration conflict | Applied: existing files protected by name, 3113 allowed |
| S7 | SHOULD | One blocked side tool cancels the track | Applied: TS7BS08 depends on TS7BS01 to TS7BS04; the router test moved to TS7BS15 |
| S8 | SHOULD | Stop 1 is tied to one step id | Applied in the notes, with the way back |
| S9 | SHOULD | A restarted session does not find the notes | Applied: the reason of every pause names the file and items |
| S10 | SHOULD | The comparison stops at TS7BS16 | Applied: TS7BS09 to TS7BS19 and the review prompt |
| S11 | SHOULD | matrix.test.ts must change | Applied, TS7BS06: one name in one list |
| S12 | SHOULD | `jobs:rebuild` silently does one region | Applied, TS7BS04 prints the region; RUNBOOK line |
| S13 | SHOULD | The edited mocks are not reviewed | Applied, TS7BS04 |
| S14 | SHOULD | TS7BS03 is two steps | Applied: TS7BS03 and TS7BS03b |
| S15 | SHOULD | Files missing in the header | Applied in the header of every early brief, and in TS7BS04 for expire-job.ts |

## C. Model, effort and cost

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| C1 | MUST | Repairs after the Fable review get only Opus | Applied: stop 3, one Fable agent on the repair diff, only when it touches the packages of the isolation path; the same after a later repair |
| C2 | MUST | The Fable review can silently become Opus | Applied: section 13 quoted in the notes, over the two older passages; unknown usage is looked up or asked once first |
| C3 | MUST | Lowering extras makes no core room | Applied, TS7BS18: both sums, core candidates, computed on the merged list |
| C4 | MUST | Nothing checks timeouts and KPIs | Applied: two computed checks in TS7BS18 (tried on this branch). `kpi:k1` may rise, because this track adds cases to it and it already runs 219 of 240 s |
| C5 | MUST | BLOCKED is the planned answer | Applied: one repeat alone, then BLOCKED, with the rescue named in the notes |
| C6 | SHOULD | K3 is cut off by `accept:run` | Applied: run directly |
| C7 | SHOULD | K4 too often | Applied: only the gate of TS7BS09 and the strict run |
| C8 | SHOULD | K1 too often | Applied: TS7BS01, 06, 16, 17; reviewers run no `kpi:*` |
| C9 | SHOULD | Fable on the expensive agent type | Applied: `autobuild-reviewer`, with the added sentence |
| C10 | SHOULD | Fable is asked for Opus work | Applied: the switch-over and CI left the prompt |
| C11 | SHOULD | The name comparison is Sonnet work | Applied: `TS7B-name-check.prompt.md` at stop 1; TS7BS08 judges the list |
| C12 | SHOULD | TS7BS14 on Sonnet | Refused: with A9 it changes the release job, its check, the disaster switch and a check that reads the database, and a wrong line shows only in a disaster. Section 13 gives work across parts and on the database to Opus; splitting costs one more full verify for little |
| C13 | SHOULD | A failed Sonnet step is retried on Sonnet | Applied through the plan, as TS6D: `max_attempts` 2 and the rule that a rescue replans the same step on opus, high. One second try on Sonnet remains, because `ab.mjs` decides it. TS7BS11 is on opus from the start, since A10 made it registry work across packages |
| C14 | SHOULD | TS7BS16 writes proofs twice | Applied: TS7BS01, 06, 12 and 13 write their cases into the isolation file; TS7BS16 adds two, and proves each case by taking its rule out; TS7BS18 reports the added test time |
| C15 | SHOULD | Context nobody needs | First half applied: three collecting lines in every report, TS7BS19 greps them. Second half as the orchestrator decided: no new session; a check-in during the wait runs one command and ends in one line |

## For a second look

A2 (a new rule at the redeem, with a contract sentence), A7 (`provision_tenant` re-created, against the design's trigger) and A4 (a region remembered without expiry) changed the design, not only the wording.

## Round two (the last one)

One critic (opus, high) read the three changes under "For a second look". The migration itself (3111's `provision_tenant`) and the founder's rule were found right.

| # | Mark | Finding | Outcome |
| --- | --- | --- | --- |
| F1 | MUST | The pool guard contradicts tests that must pass unchanged | Applied, TS7BS12: it owns pools, hardening and env-urls.test.ts for named edits only (fixtures registered, `admin` in place of `client`), the other registry tests stay protected, the reviewer compares the assertions. An unreadable list rejects with its own error. Settled with it: a running EU deployment is not refused, because `platform.tenants.database_id` references `platform.databases` and `main` has region `eu` since 0002; TS6A registers nothing else. A database only the environment names serves nobody and counts as `eu` in the EU deployment while a readable list has no row. A query before the release looks for other region words |
| F2 | SHOULD | Some founders are still locked out | Applied, TS7BS03b: `&signup` for every workspace of another region; test with Google missing on the `na` side; `SIGNIN_METHODS` and keys in the RUNBOOK list |
| F3 | SHOULD | The contract sentence says more than the code | Applied: "no stored sign-in policy of the tenant is in force (policy version 0, §6.5)", with a case |
| F4 | SHOULD | "A region never changes" is only a habit | Applied, TS7BS09: trigger `databases_region_fixed` in 3111, tested; TS7BS12 cites it |
| F5 | SHOULD | People can pay for a region without a database | Applied, TS7BS09: `regionsOffered` also asks for an accepting database; `region_closed` before a signup exists, for staff too |
| F6 | SHOULD | `resetRegistryCaches()` does not know the new memory | Applied, TS7BS12, with the case of a failed first read |

## The validator's warnings

- "the last step should be kind accept": the documents come last by `autobuild/CHAIN.md` (step 3, "The last steps"), because they quote the readings of the acceptance step.
- "milestone M1 has 8 steps but no integrate step": TS7BS08 is that step; it stands in M2 because it can only run after the merge.
