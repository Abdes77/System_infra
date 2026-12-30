STATUS: DONE

# TUP5S08a: Measuring: KUP4, KUP7, KUP8, KUP13 and the quiet list

The five lines are the readings of one run of all five with `--gate`, alone (5 min 35 s, exit 0), as they stand in autobuild/kpi.json, sources 6b9f12cf2e9d2338.

KUP4: met. `config.resolved` 1.6 ms more at p95 with the features on (13.2 ms off, 14.8 ms on, 2,000 calls each in turn; at most 3). Statements, features off: `config.resolved` 20 and `me.get` 20, as at aaffa6cca. On: 28; `me.get` 20, and 21 for the 2 calls in 11 s that read the stop. The requests of the browser are proven by apps/client/test/shell-personal.test.tsx, not measured.
KUP7: met. 14 kill points, SIGKILL right after each commit, one more run each: 14 of 14 end as the undisturbed run. 250 users (25 gone for 40 days) on the real queue `bulk`: 2 runs, the longest 2.1 s (at most 60), nobody left over, 9.8 ms a user (gate 17).
KUP8: met. Server measured, the worst of 3 each: the stop for all 4.51 s (at most 10), a feature of one tenant 29.76 s (at most 30), the tenant's setting 0.02 s (at most 30). Browser proven by test in fake time: 13 of 13 cases of shell-personal.test.tsx.
KUP13: met. 500 jobs of 500 tenants (50 with 40 users) took one worker 14.7 s, times 10 is 147 s for 5,000 (at most 900). Other jobs meanwhile, 294 probes each: `interactive` p95 1.1 s (at most 3), `automation` 1.2 s (at most 5); `bulk` 13.9 s (at most 5): missed, not in the verdict.
QUIET: met. p95 22 ms, slowest 28.7 ms, over 200 readings of the first page of `audit.list` behind 10,000 hidden rows (at most 200).

For the chain session: on the queue `bulk` a job of another tenant waits behind the daily sweep: p95 13.9 s with 500 tenants (11.7 to 14.7 s in four readings), against the 5 s of KJ3. The queue works in order, two jobs at a time, so with 5,000 tenants the wait is up to the whole sweep, about 2.5 minutes. No setting of the queue was changed.

## Done when

- `node autobuild/steps/tup5-checks.mjs cases tools/kpi/test/personal-measures.test.ts 'measure=10'`: `16 cases of tools/kpi/test/personal-measures.test.ts passed; measure=10`.
- `node tools/kpi/personal.mjs --only KUP4,KUP7,KUP8,KUP13,QUIET --gate`: exit 0 in 5 min 35 s; the five lines are above.
- `node autobuild/steps/tup5-checks.mjs readings KUP4 KUP7 KUP8 KUP13 QUIET`: `pass on these sources (sources 6b9f12cf2e9d2338)`.
- `pnpm test tools/kpi/test/personal.test.ts`: 7 passed.
- `node autobuild/steps/tup5-checks.mjs surface`: `179 path(s) changed by this track since 640ee88df: none it must not touch`.
- Also `node tools/verify.mjs --only check`: ok. `pnpm test packages/server/test/personal`: 171 passed. `pnpm test packages/server/test/isolation`: 3,843 passed (after the change of load.ts).

Rule 14: no search was needed, the step has nothing generic. Reused: `p95`, `jobsDbEnv` and the limits of KJ2 and KJ3 (tools/kpi/jobs.mjs), `psql`, `countStatements`, `crmWorkspace`, the helpers of the sweep's tests, `storePersonalSwitch`, the real runner and worker. No load tool and no dependency was added.

## KUP4 missed once, so load.ts was changed

Before the change ten readings gave 2.2 to 3.0 ms; one of them missed (3.0). No reading was repeated to get a pass: a miss is a miss, so the time was looked for. Of about 2.5 ms at p95 the settings take 2.1 (the tenant's rows 1.5, the preset 0.8 beside them) and the user's row 1.1: two read transactions of the tenant, one after the other.

`loadPersonal` now reads both in one transaction (`oneTransaction` in load.ts), opened by the first read and ended with the call; with the features off none is opened. A warm `config.resolved` went from 32 statements to 28. Three readings after it: 1.8, 1.9 and 2.0 ms, then 1.6 in the gate's run. **This is a change beside permissions: the reviewer should read it.** While the transaction is open it may wait for the platform database (the preset, the stop), which is another pool.

## What the measures see

Planted by me before the change of load.ts, each restored after (`git diff --stat` as before); they were not planted again after it:

- `pg_sleep(0.01)` in `loadPersonal`: KUP4 red, 13.3 ms more.
- The switch's cache at 30 s: KUP8 red (29.46 s for all), and KUP4 gives no reading.
- A sweep that stamps a user before their part ran: KUP7 red, 3 of 17 kill points end otherwise.
- `reader: 'tenant'` filtered after the page was read: QUIET gives no reading, exit 1 (the pages are not 50 ordinary rows).
- The final lock of `forgetPersonal` left out: **KUP7 does not see it.** Nobody writes beside the sweep there; packages/server/test/personal/forget.test.ts is the place for it.
- The measure itself killed with SIGKILL while its worker ran: 0 processes left after 3 s.

Narrow places, so that a later miss is not a surprise:

- KUP8, a feature of one tenant, is 29.76 s of 30 by design: the API keeps a tenant's features for exactly 30 s, and the change is made right after they were read, the longest wait there is.
- The gate of KUP7 is 17 ms, twice the first reading (8.6). Later readings were 9.8 to 10.3 ms.
- KUP4's statements are counted first, in a process younger than a minute. A first version counted later and once met the refresh of the roles, which a process keeps for 30 s with or without this track (25 statements in one `me.get`). A process too old for this gives no reading.

Deviations:

- load.ts: the brief names a memory of the tenant's settings of at most 5 s as the allowed way out. One transaction was taken instead. A memory could answer the browser that the change feed calls right after an admin's change with the old setting, and nothing would call it again, against the 60 s of KUP8; and it speeds up only a second start within 5 s. A memory of the preset alone was tried and taken out again: it gained nothing (2.4, 2.4, 2.7 ms).
- packages/server/test/personal/load.test.ts, outside "Owns", is the case beside the change: one new case (one transaction, ended also after an error, none with the features off). The case "the app opens when the row or the settings cannot be read" let the second transaction fail; there is one now, so it lets the first or the second statement fail, and as a third situation the transaction itself. Its expectations are unchanged.
- KUP8: `me.get` is not asked after the tenant's setting, because by design it tells only the features and the stop. `personalCaller` is asked through a procedure of the harness, since no part has one of its own yet.
- KUP13: the worker knows the sweep and the probes, not the product's other jobs. The probes come from five tenants whose plan lacks `core`, so that the schedule makes no sweep for them.
- KUP7: the killed process sends SIGKILL to itself in the statement after the commit, so nothing can run between the two; the harness checks the signal, that no answer came, and in the log of the database that exactly so many commits landed.

- packages/records/test/owner/callers.test.ts, outside "Owns": `packages/db/src/personal.ts` was added to the list `NAMES_OWNER_ID`, with its reason in the comment and in docs/DECISIONS.md. The first full verify failed on it (below). The list came with a merge of main after TUP5S01 wrote the file, so no step's own tests had met it. `owner_id` there is the column of `personal_page_shares` (who shared a page), not the owner of a record. The scan that guards the rule, "only store/owner.ts assigns owner_id", is unchanged and passes. **This is an entry in a list a reviewer is meant to read.**
- Not mine: autobuild/state.json and autobuild/handoff/TUP5/HANDOVER.md show as changed in the working tree; I wrote to neither.

Skipped: none.

## The full verify

First run: `exit 1 in 2781 s`, 1 failed of 106,525 tests: `only the files of the list name owner_id`, a real failure of this track and not of a busy machine. Repaired as above; `pnpm test packages/records/test/owner`: 252 passed. Second run:


Verify: exit 0 in 2699 s
