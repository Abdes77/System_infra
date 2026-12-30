STATUS: DONE

Nine faults were found and repaired, each with a case that fails without its repair; none left a version in use that a limit stops while a test was watched by a healthy tick, but four could keep a bad winner in use when something else went wrong (R1 to R4 below). Everything under "Done when" holds but for the full `pnpm verify`, which this step does not start (TAB3-common.md, order 1031): the track session has it made and writes its result into the next line.

Verify: exit 0 in 4639 s

Done when:

- `node autobuild/steps/tab3-checks.mjs attacks 40 50 packages/server-admin/test/experiments/into-use-and-back.test.ts`: "attacks 40 to 50 each have a passed case" (48 cases in the file). `… tab2-files TAB3S14a` can only pass with this report in place; the three lines it asks for stand under "TAB2 file:" below.
- `told platform list,start,arm,touch,apply,watch …`: "46 stories passed for platform". `told tenant start,arm,touch,apply,watch …`: "37 stories passed for tenant".
- `KTB_STEP=TAB3S14a node tools/kpi/experiments.mjs --only KTB7,KTB8 --gate`: exit 0, 441 s. `… --only KTB7 --fault all`: exit 0, "12 of 12 found".
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 1,955 passed, exit 0. The three isolation files: 155 passed, exit 0. Also packages/experiment-rules, server-admin's fleet and tenant-access, tools/kpi and packages/db/test/contract: 3,786 passed.
- `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: 0 of 100,000 broken. `--plant all --gate`: 27 of 27 found.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, after the last change of code.
- No finding of this track is open at high.

KTB7: 0 broken in 1,000 histories of 41,786 steps, seed 2112883747; totals handed in in 710, units measured in 132, a given verdict in 71; 299 kills inside a call; target met
KTB8: 0.9871, the largest part of a target (an answer with a stopped version 9.87 s after a touch without `fresh`, 0.01 s with it; worse figure to the undo 55.32 s on the platform, 64.05 s in a tenant's run); 208 of 208 undos left in use what they must; target met. 9.87 of 10 s is by design: a list that was read just before the touch lives 10 s.

Found: none in this step by the harness of the KPIs. The folder .tmp/experiments-found of earlier steps is not on this machine, so no older finding was played again.

Repaired:

| | What was wrong | What it could do | Repair, and its case |
| --- | --- | --- | --- |
| R1 | A kind that throws `not_found`, `changed_since` or `wrong_state` out of `undo` or `finish`, or the first or last out of `apply`, was taken for a move that lost to somebody else (`hasMovedOn`) | A return that fails was passed by in every tick without a word. In a tenant nobody heard at all, and the winner stayed in use | apply-fns.ts, `kindDoes`: such a code is a failure of the kind. Attack 45, two cases, both homes |
| R2 | A watch ended as `applied` after 14 days although the newest list had not been checked: a kind that calls `tickTenantTest`, or a tick whose check failed | A winner that the newest list stops stayed in use for good, and `finish` closed the old version | New rule `mayFinish` (policy.ts), asked in `lookAtTest`. Attack 47, both homes |
| R3 | The watch reads the figures twice. When the rules refused a figure at the second reading, "no verdict" was taken for "nothing to say" | After 14 days a winner that was already worse ended as `applied`; before that the test was confirmed | `verdictSource.kept` asks again and hears the refusal. Attack 48, both homes |
| R4 | One row of a platform test that a frozen process holds stopped the whole tick at the step `returns` | No return, no confirmation for any test of the platform, for as long as the row was held; after 60 minutes everybody had the old version | `tickTransaction` (store.ts): 2 s for a lock, then that test is reported and the others go on. Attack 49. A tenant's transactions have their limit already |
| R5 | A change of the thing by hand without the lock, between the comparison and the kind's own write, was overwritten; so was the winner of another subject that is the same thing | What staff put there was lost, and an undo brought the wrong thing back | `ApplyFns.apply` is told `replaces`. Attacks 42 and 44, both homes |
| R6 | A stage begun by a clock that ran ahead counted for the winner that came after it | The figures that made it win hid that it had turned worse, for the units of that stage | `stagesThatCount` in reading.ts. Attack 46, both homes, and a case in reading.test.ts |
| R7 | A tenant's test that ends as `changed_since` was told to nobody | Staff did not hear why a winner never came | The same count after that end, and by a later run when it failed. Attack 44; experiment-alerts.test.ts |
| R8 | A closing whose undo is blocked was told to nobody: the job that tells it does not run for a tenant without the feature | The same | `tellIfBlocked` in close.ts. Attack 50 |
| R9 | The judge of KTB 7 asked only the outcome `returned` whether the apply was taken back | An engine that closes a tenant's tests and leaves the winner in use passed KTB 7 | `#standing` in guard-judge.mjs, a case in experiments-guard.test.ts. See Planted |

R1, R2, R4, R6 and R7 were seen red on the code as it was. For R3, R5, R8 and R9 I took the repair out again and saw the case fail, or the fault go unfound.

TAB2 file: packages/server-admin/src/experiments/report.ts: `keepVerdict` waited without end for a row that somebody holds and kept its connection; it now runs in `tickTransaction`
TAB2 file: packages/server-admin/src/experiments/measure.ts: the write of a slice waited without end in the same way; it now runs in `tickTransaction`
TAB2 file: packages/server/src/experiments/reading.ts: the stages of a watched winner took in the one before it when that one's clock ran ahead (R6); `stagesThatCount` leaves it out

Attacks: all on real rows and stored totals, in both homes unless said otherwise.

| No | What was tried | Result |
| --- | --- | --- |
| 40 | a list, and the mode, changed between the verdict and the apply | held |
| 41 | a kind that watches itself: *staff first*, incomplete list, a version its figures drop, an amount without a verdict; a kind, the AI and the watch with a version the verdict does not name | held |
| 42 | an older undo after a newer apply; two subjects that are one thing, at once; an undo that brings back what a newer list refuses | **one succeeded** (R5) |
| 43 | a tick killed after each write of an apply, a return and an end, then two at once | held |
| 44 | thing, mode, list and four decisions of staff in the middle of a return; a change by hand before, in and after the kind's write | **two succeeded** (R5, R7) |
| 45 | a return wanted while switched off, unreadable, with an unknown kind, with an undo that throws; an apply and a finish that throw | **succeeded** (R1) |
| 46 | switch off for 10 of 14 days, a clock an hour back or ahead; in a tenant the account shut and the switch off at once, an account that cannot be read or never answers | **one succeeded** (R6) |
| 47 | a day of silence in a tenant, then yesterday's totals and a newer list; the end of a watch with an unchecked list | **one succeeded** (R2) |
| 48 | totals corrected, withdrawn, worse between look and apply; totals and a slice at once with an apply, a return and an end; a late unit of an old stage; refused and silent figures beside a test that must go back | **one succeeded** (R3) |
| 49 | failed watch, open return, winner stopped at the apply, held row | **one succeeded** (R4, platform) |
| 50 | stops by staff, kind, AI, watch and closing while a return is wanted; outcomes without their row | **one succeeded** (R8, tenant) |

In attack 48 the slice is a transaction that holds the row `for share`, as a slice does; an end is tried there against totals handed in, not against that held row.

Read with care (TAB3S09c): `firstVerdictOf` works out the same reading as everybody else, split counts included, and the apply reads it again; nothing gets in that others would not reach. `UNFLUSHED`: a lost confirmation leaves the one before it, which is shorter, and a later move that is flushed takes the earlier commits with it, so no move is lost. `endingAt`: with slow slices a tick still does eight, and the tests that wait longest come first, so with 200 tests a result waits some 25 ticks (about 13 minutes) at worst. These three are from reading; no crash of the database was played.

Judged:

- **Two ends in a tenant that no staff member hears of.** `changed_since`: repaired (R7) under the code of the blocked undo, for version `a`, because the platform's alert says both too. One tenant's silent watch: a line, TAB3-F3. A rule that counts per tenant belongs to the fleet's alerts. The health of the tenant shows a failing job from one failure on.
- **A change by hand without the lock.** The comment was not enough, because the kind was never told what the test believes is in use. It is told now (`replaces`) and must compare under the lock of its own thing; the stand-in kind of the tests does. A change after the kind's write waits for its row and stays: an undo is then blocked and told.
- **Undoing an old apply that a newer list refuses.** Nothing to repair. The act is refused with that version, so no unit is given it (attack 42), and the refusal is counted for version `a`, which raises `experiment_none_allowed` for all staff.
- **Missing facts as refusals of a `most` limit.** Yes, it can send back a right winner, and the code does not tell which of the two it was. A code of its own is new behaviour of the rules: TAB3-F4.
- **A winner that a limit stops at the apply.** Platform: `experiment_watch_silent` after 60 minutes, critical. Tenant: the job fails in every run and no alert opens below 20 failures: part of TAB3-F3. The brake holds in both.
- **The watch and the account.** While it is not open nothing is applied, dropped, ended or confirmed, by the job or by `tickTenantTest`. The 14 and 30 days stand still, also when the switch is off at the same time, and go on right. When the account cannot be read or never answers nothing is decided, and a wanted return goes first. After 3 hours a unit gets the old version, also when staff decided in that stage: nobody watches that winner, so the brake is right to hold it back; it is given again within the hour after the account opens.
- **Confirmations.** 5,000 tenants with an open test all year write 43.8 million audit rows and as many outbox entries (8,760 each per tenant). The outbox keeps 14 days, 1.7 million. The log of a tenant stays usable by its filter for an action, but these rows cannot be left out: TAB3-F5.
- **The steps commit without `ctx.commit`.** One is enough for a run of the job: `withOwnCommits` now is `commitIn`, so there is one way instead of two. `returns` and `watch` still make their own, for a run of a step without the job. A run begun by an event tells a failure, because no change records it as done. A change that lands after the cut is refused before its commit; one made again finds another `rev` or nothing to do.

Path: three processes of the KTB 7 harness (app, staff, job) on a database of their own, one test in each home, the clock moved by hand.

| Step | Who | What each saw |
| --- | --- | --- |
| draft, start | staff | platform: refused with `limits_missing`, the two codes and the amounts; the same call with them starts. A tenant has no confirmation and starts |
| six people ask | all three | the same version for the same person in each process |
| touch: a `never` limit refuses an act of `c` | app | got `a`; `c` was dropped before the answer came, and all three gave `a` or `b` after it |
| totals, `b` ahead | app, job | the next tick kept the verdict and the winner waited (*staff first*); the AI was refused with `staff_first` |
| decide | staff | `b` in use, `watching`. All three still gave `a` until what they had read was 10 s old, then all three `b` |
| watch, worse | job | noted `worse` and left it, because staff had put it there |
| the winner touches a limit | app | app gave `a` at once; staff and job gave `b` for an ask without `fresh`, within the 10 s of design 5.6 |
| return | job | the next tick: ended as `returned/links_none`, `old` in use, all three gave `a` |

Findings: TAB3-F3 (alerts per tenant), TAB3-F4 (a missing fact looks like a refusal), TAB3-F5 (size of the log), TAB3-F6 (the 14 days go on while the watch is silent), all low and open, in autobuild/FINDINGS.md. F6 is mine: a watch that was silent for long may end as `applied` with few figures; to stop its clock would be a new rule.

Planted: three faults of my own, in the sources of the harness's children, taken out again.

- In the connection of the figures: the report loses its drops on the way to the watch. KTB 7, history 2, rule 2: "version b is shown worse and goes on".
- A refused undo is written down as made. KTB 7, history 2, rule 8.
- The closing ends a watched test and leaves its winner in use. **KTB 7 did not find it** in 150 s with seed 4711 (nor in two runs of about 250 s with other seeds, in which the wished scene ended the test before it was watched). With the judge repaired (R9) it is found with the same seed in history 23, rule 8, after 25 s.

Rule 14: nothing generic; no package or file from outside was needed.

Settled details:

- `replaces` is null without a test: staff then put their version over whatever is there, knowingly.
- `changed_since` out of `apply` stays an answer of the kind; the watch then ends the test when version `a` is really gone.
- R6 is repaired where the stages are read, not where `watch_from` is written: two existing cases say what an apply writes in that situation, and existing cases are closed to this step. When the two moments are the very same millisecond the stage before still counts.
- The wait of 2 s holds for every lock a transaction of the platform's tick takes, those of a kind's own function too. Staff's own requests are as they were.
- No transaction was added, so the table of locks stays. No migration; 4381 is still free.
- New in tests: into-use-homes.ts beside the attacks (both homes behind one face), `stage` in faulty-db.ts, and the names `tellBlocked` and `mayFinish` in the lists of exports. No existing case was changed.
- docs/ARCHITECTURE.md, docs/RUNBOOK.md and docs/DECISIONS.md say the changed behaviour.

Deviations:

- `mayFinish` stands in packages/experiment-rules, which the brief does not name for this step; a condition of a rule may stand nowhere else, and the package's gates ran.
- close.ts and alerts.ts were touched for R7 and R8 (alerts.ts: its comment alone).
- KTB4 was not measured again. Each transaction of the platform's tick has one short statement more.
- While I restarted my own test run I stopped its processes by name (`pkill -f`) and not by their ids. I checked afterwards: only my own run was on the machine, and the runs above were all begun anew after it.

Skipped: nothing; no live check belongs to this step.

For TAB3S14b:

- `experiment_undo_blocked` now also opens for a tenant's `changed_since` (version `a`, `engine.undo_blocked`) and for a blocked closing. Its text was written for an undo: see whether it is right for a winner that never came into use.
- TAB3-F3: whether one tenant's failing job should raise an alert is a question of its part.
- After a decide of staff, processes give the version before for up to 10 s (seen in Path); that is the cache of its part.
- `reading.ts`, `report.ts` and `measure.ts` changed as said above.

For later steps: a kind that registers `apply` compares `replaces` under the lock of its own thing and throws `ExperimentError('changed_since')`; `swapFns` in apply-kinds.ts is the model.

Plan changes needed:

- S14b: its brief names the alerts and closing as they were; the first point under "For TAB3S14b" corrects it.
- S15: none.
- S16: design 7.3 and 10.1 (P9) show `ApplyFns.apply` without `replaces`. The hand-over to TAB5, TAB6 and part 44 must name it, and the test of every fact of every limit (TAB3-F4). KTB4-tick should be read once more before the merge.

## Note of the track's session (30 December 2026)

The step's own work is commit 6d157e53be. After it, and before the full run, `main` came in twice (b7b7de539 as 16e988567b; 5656e4d24a, that is bundle 13, as 72f892c716 and 20ec365e19), with twelve test repairs of the keeper taken as they are and one of the session: `packages/server-admin/test/fleet/asleep.test.ts` waits by the clock and not by 2,000 turns (order 1106). `git show 6d157e53be` therefore shows what this step changed; the diff from its begin shows `main` as well. Resolved by hand in files of this track: packages/server-admin/test/experiments/baseline.test.ts (the keeper's `finally`, without the loop over `undo` that this track no longer has), the counts of the alert rules (22 with those of the fleet, 32 with the data lifecycle) and of the tables a restore keeps (77, of which 72 in the second count). No product file of the test engine was in conflict.

Three earlier full runs did not count: the first was red by one test of `main` (packages/ads-wire-google/test/media.test.ts, repaired there since), the second was stopped after asleep.test.ts had failed, the runs on GitHub were cancelled before their end. The contract records of the track are reviewed in autobuild/reports/TAB3CONTRACT.review.md.
