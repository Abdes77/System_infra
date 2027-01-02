**Code outside autobuild/ and docs/ was changed, so a new GitHub run is needed:**
`packages/server/src/sites/entries/tell.ts`, `packages/server/test/sites/entries/waiting-run.test.ts`, `packages/server/test/sites/entries/joined.test.ts`. In docs: `docs/RUNBOOK.md` (one paragraph), `docs/DECISIONS.md` (two lines at its end). No protected path and no frozen contract file was changed.

## Found and repaired

1. **SHOULD: on a day over its limit a lead given to somebody else waited up to an hour.** The brief names this case under Interface 2 ("another person is responsible who was told nothing yet"), and before this step the next lead had it told at once. Interface 3 was kept: nobody was told too often. Now a run that finds another one waiting reads everything when nobody did for five minutes (`read` in the event of the waiting run). That covers all three delays left open. New test: "on a day over its limit the person it was given to is told after five minutes, not after the hour". Without a further lead it is still told when the waiting run comes, as before the step.
   - The price: at most 11 more full readings in such an hour, however many leads there are. Interface 5 says "as many as the notices, give or take a few", so this is a choice between two sentences of the brief.
   - **Expectations of the builder's count test were changed for it.** Full readings are 12 (50 leads) and 14 (200 leads), exact numbers, where it said 3. "All rows at most four times as many" is now held for the runs that do not read everything, and a full reading may get at most 220 rows with 200 leads. The equal highest cost of a run with 50 and with 200 is unchanged.
2. **MINOR: a waiting run that came before its own time found itself waiting, and ended.** Its entries then stayed untold until the next lead or the daily run. It needs a database clock that is set back, for instance at a failover. A run no longer counts itself. New test: "the waiting run does all there is to do, also when it comes before its time".
3. **SHOULD: `joined.test.ts` was still red by chance** (21 statements against 22, once in my run of all website tests). The builder's repair held one clock; the day's limit in `day.ts` is kept for 20 seconds by another. Moving that clock by 21 seconds gave the same 21 against 22, and with the repair that message did not come again. The test now forgets the limit before each sending; what it compares is the same. That probe left its clock moved, so other tests of the file were red in it; it is taken out.

## Measured after the repair

| Leads in the hour | Runs | read everything | notices | most waiting | statements | rows | together |
|---|---|---|---|---|---|---|---|
| 200 | 201 | 14 | 2 | 1 | 1,809 | 2,523 | 5.6 s |
| 1,000 | 1,001 | 14 | 2 | 1 | 9,061 | 12,571 | 27.8 s |
| 4,000 | 4,001 | 14 | 2 | 1 | 36,259 | 50,170 | 105.5 s |

A run that does not read everything costs at most 9 statements and 6 rows at each size. Counted the same way as in the builder's report.

- **300 leads through the real queue, two processes:** 301 runs, 3 changes, 2 notices (30 and 270), none left open.
- **Notices switched off, told entries without an index:** nobody is ever "told a short while ago" then, so each lead reads what is untold. With 20,000 told entries that reading takes 4.6 ms of a run of 34 ms; with 100,000 it takes 23 of 56 ms. I made the state by deleting the notices before each run, not by the setting. It does not matter now; no index, 4511 stays unused.

## The waiting run as a row of the outbox

- **Allowed:** yes. It is written by `events` of `commitChange` and settled inside the same change, as `cancelJob` of `@erp/jobs` does; workflows and import schedules do the same. Nothing is deleted or moved: the old row is marked done and a new one written. Contract 5.5 (a): a pointer to a processed row does nothing.
- **Cleaning (read):** the sweep takes only processed or failed rows older than 14 days; the run waits an hour at most.
- **Restore (read):** open events made after the restore point are set aside, the lead's own run like the waiting one. Entries untold then wait for the next lead or the daily run, as before the step.
- **Paused workspace:** the run is passed by. After opening, the next lead or the daily run tells, as before (the builder's test).
- **Dispatcher that just took the row, two dispatchers (read):** the runner reads the row first and skips a processed one. One that is at work already goes on beside its successor; the lock and `told_at` keep it from telling twice.
- **An order that leaves entries untold until the daily run:** besides 2 above, one is left: the last try fails and the `failed` hook cannot write either, because the database is away. The next lead ends it. `packages/jobs` says so of every such hook.

## Tried

- **Eleven guards broken one at a time,** each turned a test red: itself not counted, five minutes, limit and administrators, daily run, both locks, never later, the day handed on, the `failed` hook, settling, who waits.
- **Six random histories in two processes** (leads, leads given away, time passing, doubtful entries made and discarded, runs killed at their end): 156 leads, each told once, never more than one run waiting, and the figure of waiting entries right at the end.
- All scratch files and mutations are out.

## erase-race.test.ts (9ca952ac93)

It tests what it did and no expectation is weaker. 160 of 200 rounds still start at once; 40 stand in line, half in each order, and for those the order itself is now expected. The withdrawal test only moved its lines into a helper. What it gives up: "both orders came up" is now made by the 40 rounds, so it no longer says that the free race had both.

## The plan

**Not right yet.** A wrong run can pass. Tried on a copy with made-up answers of GitHub:

1. **The base of the pull request is not asked.** The workflow runs for a pull request onto any branch, and then tests the head merged with that branch. The script passes it. It should ask that `event` is `pull_request` and the base is `main` (or a push to `main`).
2. **Tests that read documents are covered by no run once a document changes after it.** The hash leaves out docs/, but at least these read it: `packages/server/test/billing/meter-runbook.test.ts`, `packages/server-admin/test/fleet/alerts-resolve.test.ts` (RUNBOOK), `packages/server/test/billing/subscription-events.test.ts` (HUMAN_TODO), `packages/api-contract/test/contract.test.ts` (ARCHITECTURE), `tools/kpi/test/personal.test.ts` (KPI_LOG). A changed RUNBOOK passed. This matters most for S08n, which writes these files and has no package tests: run those five in its checks, or ask for a run on its last commit.
3. **Small:** a changed file marked `assume-unchanged`, and a new file named in `.git/info/exclude`, pass unseen. Neither happens by accident.

Refused as it should be: a run still going, a green run of older code (53305916746), a red part, changed code, a new file, a changed contract. The closing gate never leaves `run-check.sh` out as "not repeated". The line of DECISIONS says what the script does, except for point 2. Apart from the tests of point 2 I found no check that is gone and covered by no run.

## Ran

- `pnpm test packages/server/test/sites/entries` on the final code: 25 files, 346 tests, exit 0.
- `typecheck` and `lint` on the final code: exit 0.
- `check`: exit 0, before the last change of `joined.test.ts`; not run again.
- The step's list of tests and `meter-runbook.test.ts`: 1,701 passed, 1 failed (`joined.test.ts`, point 3). Not run again as a whole.
- `node tools/kpi/sites.mjs --only KWS8 --seed 7 --histories 100`: exit 0, with the repaired `tell.ts`.

## Not tried (for S07n)

- A real restore, a move of a tenant and a failover with a waiting run; only the restore and the sweep were read, the move was not.
- Real dispatchers and workers; the tests use the queue's test harness.
- Random histories with a kill at `read` or `told` (the builder's tests have those one at a time), and with changing administrators or limits.
- A failure of the platform's database in the middle of writing the figures.
- A workspace without any administrator: no run waits there, so each lead reads all untold ones. Read only.
- An erasure or a discarding on a day over its limit, as tests of their own: the same five minutes cover them, but only the lead given away is tested.
