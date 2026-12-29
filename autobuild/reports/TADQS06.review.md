# TADQS06 · Review

**Verdict: ready to close.** A first review found one serious problem and repaired it. This final review was made by a reviewer who wrote neither the build nor the repair, and who read both. It found nothing that must change; its own findings are low and are not repaired.

Changed after the full run: none

## Found and repaired (by the first review)

**Serious: a closed tenant could wait so long that its profile passed Google's 30 days.** `packages/server-admin/src/lifecycle/business-profiles.ts` walked all closed tenants in order of id, 200 an hour, so the wait depended on how many had been closed before.

Now a walk in the order of closing (`closed_at`, then id) goes first: at most 500 an hour, with a place of its own in the same cursor, each tenant looked at again every hour for a day. The walk in order of id stays behind it, 200 an hour. This is more than the brief's "at most 200 an hour"; the reason is the last TADQS06 line of `docs/DECISIONS.md`.

Four tests are new in `packages/server-admin/test/lifecycle/business-profiles.test.ts`: the order with ties, a day of hourly looks with a failure, and the wait with one closing and with 5,000. Two older tests of that file, on the walk in order of id, switch the new walk off through a seam; their assertions are unchanged.

## Greatest age of a stored profile

Taken: 5,000 closed tenants, one missed hourly run, a daily job that runs each day and so leaves a row until day 29 at most.

| Way of closing | As built | After the repair |
| --- | --- | --- |
| `tenants.close` | day 29: the first deletion comes before the status | the same |
| `tenants.close`, second deletion fails | only a row written between the two calls is left, just read; gone within 26 hours | gone within 2 hours; 11 when 5,000 close at one moment, 12 for one closed right behind them |
| `billing_advance`, one tenant | **30 days and 2 hours** | **29 days and 2 hours** |
| `billing_advance`, 5,000 at one moment | not worked out; no better than the line above | 29 days and 11 hours |
| `billing_advance`, one closed right behind those 5,000 | not worked out | 29 days and 12 hours: it waits behind all of them once more |
| `billing_advance`, a deletion that fails within those 5,000 | one more round of about 25 hours | about 29 days and 22 hours: tried again a round later |

The tests show the hours 2 and 11 after the closing, with simulated lists and a simulated deletion. The 12 and 22 hours are worked out from the code, not tested. Day 29 is added by arithmetic: no single test measures the age of a row from end to end. The real query and real deletions are shown by the test of the ties and the test of the hourly looks.

### What could still pass 30 days

- The tenant's own database is away for longer than the time that is left.
- **Another tenant's database does not answer** (finding 1 below).
- Ticks so short of time that a run looks at few tenants. The first review measured 1.1 s for 700 looks against a local database; a hosted one was not measured.
- Roughly 11,000 or more tenants closed within 24 hours.
- An open tenant whose daily clean run is lost for a whole day: its row is found at day 30. Decided outside this step, by a correction of the plan right after it: the clean job runs every 12 hours, built in TADQS08. Nothing of that is in the code of this step.

## Other findings, all low, not repaired

1. **A database that does not answer holds up others.** Looks run one after another, and the pools of `packages/db/src/tenant-db.ts` set no `connect_timeout`, so the driver's 30 s apply. When connections hang instead of being refused, one look can use up the 20 s of a tick, and the part runs once an hour: N recently closed tenants on that database delay those closed after them by about N hours, and the walk in order of id gets little or no time meanwhile. The place moves on past a failure, so nobody is skipped for good. The walk as built had the same weakness. A time limit for each look would mend it.
2. **The line in `docs/DECISIONS.md` gives 2 and 11 hours.** That is right for the cases it names; the 12 and 22 hours are in the table above only.
3. **No test has a cursor of the older form** (`after` alone) or a `closing` that cannot be read. By reading, the closing walk then starts from the first closing and `after` is kept.
4. **`closingOf` takes whatever `Date.parse` takes.** A value written by hand that PostgreSQL refuses would make the part fail every hour. Our code writes only valid times.
5. **The lines "For the reviewer" in `TADQS06.md` are out of date:** 200 an hour and 25 hours for a round describe the state before the repair. TADQS14 has to describe two walks.
6. `packages/server-admin/test/tenants/close-business-profile.test.ts` leaves its row in `platform.job_cursors`.

## What ran

**This full run**, on the code as it is now, with the repair:
`node autobuild/steps/tadq-checks.mjs full TADQS06`: exit 0 in 2,829 s, 2,502 test files, 106,724 tests: 106,661 passed, 63 skipped, none failed. Its record is `autobuild/reports/TADQS06.verify.json`. It was started and reported by the coordinator, not by this reviewer.

**The first review**, by its own account:
- `tests TADQS06 packages/server/test/advertising/business-profile packages/server/test/isolation/jobs.test.ts`: exit 0, 415 tests, 14 cases.
- `tests - packages/server-admin`: exit 0, 2,085 tests passed, 8 skipped.
- typecheck, lint, check and `scope TADQS06`: ok.
- The four new tests were red with the new walk switched off.
- **Its full run was red:** exit 1 after 3,016 s, one failed test, "TAB1 attack 6" in `packages/server/test/isolation/experiments.test.ts`: `relation "pgboss_t_1798206486_3bfac927.bam" does not exist`. A queue schema of another test went while it scanned. It is a known chance red of `main` (board, order 741); alone the file passed three times of three. An earlier full run was lost when the container restarted. The green run above is on the same code.

**This final review** ran no test, type check, lint or database command. It only read.

## Read without a finding

- The repair: the place across runs and when time runs out, ties to the microsecond, a last batch of exactly 500, going back by a day, ticks that stood still for days, failed deletions, a null `closed_at`, that both queries ask for closed tenants only, at most 700 looks a run and each tenant once.
- The deletion in every state against the checks of migration 4195; `forgetCopies` when the row goes meanwhile; error texts (`withoutText`); the log line of `tenants.close`.
- `tenants.close` with an unknown tenant, a first and a second call that fails; `readFresh` at the limit; the clean job with the key `core`; the export without the table; what server-admin loads.
- The test of day 29 and its controls; the list of copies against the catalog; tenant B compared as a whole row in the closing tests.
- No frozen contract file and none of the frozen cases was changed.

## Not verified

- That the four new tests are red without the new walk: the first review's statement; from the code it is to be expected.
- How many looks fit into a tick against a hosted database, and how the part behaves while a database hangs.
- The planner's tables (`ads_briefs`, `ads_planner_state`), which do not exist yet, and database backups: not covered by this step, as its report says.
