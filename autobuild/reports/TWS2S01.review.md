# TWS2S01 · Review

Changed outside autobuild/ and docs/:
- `packages/server/src/sites/booking/routes.ts` (one fault repaired)
- `packages/server/test/sites/booking/routes.test.ts`, `packages/server/test/sites/booking/support.ts`
- `packages/server/test/limits/record-room.test.ts` (new)

No frozen contract file was changed, by the step or by this review. No file was copied from elsewhere.

## Problems found

1. **Small, repaired.** `POST /_s/book/times` with `from=0000-01-01` ended in an error of the server instead of ignoring the day: `startOfLocalDay` throws for the year 0. Any visitor could cause it; nothing was written and nothing was told. A day that is over in every time zone is now ignored before the zone is asked. Cases for the years 0 and 1 and for the last day that is searched (`8999-12-31`) were added.
2. **Missing test, added.** That times are not offered when the numbers a day cannot be counted though the door let the sending through. With the count made to pass on an error no test of the step was written to go red; the new one does.
3. **Missing test, added.** That the number a day of a website is kept a company: two companies may have a site of the same id.
4. **A test that depended on the order, repaired.** `visitorsOffered` counted offers that had run out, and every write of an offer deletes some of those. When an earlier case stopped half way, "are 12 of the next 31 days" failed too (13 instead of 29). It counts only offers that can still be booked now.

## The limit of records (`limits/record-room.ts`)

**No company's record limit changes.**

Read: both readers are `runtimeReaderWith` with `allowanceIn`, the same 30 seconds and the same two questions to the platform (`tenant_runtime`, which has plan and staff override together, and `billing_state`). The old one differs in three things, none of which touches `records.count`, `limits.enforce` or `limits.enforce_quotas`: `limitsWithSeats` sets `seats`; `applyTrial` lowers `seats` to those bought; `end` says what a cancelled workspace is. `quota.ts`, `mode.ts`, `fair-use.ts` and `record-room.ts` read neither `seats` nor `end`. Billing stages change features alone. A company that does not exist is null in both, so without a limit.

Callers:

| Caller | Asks | Limits from |
| --- | --- | --- |
| `inbox/ingest.ts` (3 places), `inbox/outbound.ts`, `inbox/sweep.ts`, `inbox/ai/reply/job.ts`, `inbox/ai/reply/generate.ts` | `roomForRecords`, `askForRecords` | this reader |
| `schedule/book.ts`, `schedule/calendly-events.ts` (2 places) | `askForRecords`, `needRecordRoom` | this reader |
| `jobs/records-import.ts` | `needImportRoom` | this reader |
| `procedures/csv.ts` | `needImportRoom` | the request (`ctx.limits`), as before |
| `procedures/limits.ts`, `intake/preview-read.ts` | `recordsNow` | the request, as before |
| `schedule/booking-callers.ts` | `isRecordsFull` | none |

Tests: there was one for a limit that staff gave (`exact-count.test.ts`), none that held this reader against the request path for a plan or an offer. `record-room.test.ts` is new, with 15 cases: the plan; the plan with fewer users bought; the staff override; a trial with less and with more than the plan; a trial over an override; a trial with a card and bought users; an offer without an end; an offer that names no records; a trial that is over; read-only under a policy that keeps few features; shut; closed; a company nobody knows; and each of the four questions at a full company, by plan and by offer. Each of the first 13 compares with `runtimeReader()` and then asks for exactly the limit and for one more.
With the old reader put back in the file the same 15 pass; with `allowanceIn` left out 6 are red.

## The 22nd statement in `entries/joined.test.ts`

**It is the way of counting, not this step's code. The test is left as it is.**

The statement is the queue library's reading of all its queues: `SELECT q.name, q.policy, q.retry_limit as "retryLimit", q.retry_delay as "retryDelay", ...` (`getQueues` of pg-boss).

Evidence, with the texts of the statements recorded in `test/support/statements.ts` for the time of the experiment (taken out again):
- The file was run again and again beside other tests. Runs 1 and 2 were red, runs 3 to 6 green. In the two red runs 3 of 20 sendings had 22 statements, and each time this one was the extra; the other 21 were the same.
- It went over a socket of its own (`s17`, `s15`), not over the two that the sending uses, and at another place each time: after the commit, after the second count of the door, after the first.
- It is sent once a second, whether or not anything is sent to the website (distances 997 to 1003 ms, twice 971 and 1029).
- The cause: `work()` of this test opens the test harness's queue (`packages/db/src/testing.ts`, line 1083, `superviseIntervalSeconds: 1`), whose timer reads the queues in the same process. `countStatements` counts every socket of the process. Both are older than the step, which changes nothing in `packages/jobs`, `packages/db` or `test/support`.

That the timer is `supervise` and not the library's other one (queue cache, 60 seconds) follows from the second between two of them; the call stack ends at the connection pool and does not show it.

A sender learns nothing from it: it goes by the clock and not by who is known, and the website's process has no queue library at all (`tools/checks/deploy-build.mjs`, green). The test will now and then be red for this reason. What would end that without loosening it: `closeJobsHarness()` after the last `work(side)` and before the counting. For the track session; not done here.

## Faults planted, each taken out again

12, all red: cancelling without an id; the token without the site; cancelling that does not go on; the mode not asked; the site's number counted first; the site's number without the company (red only with the new assertion of point 3); an uncountable day let through (red only with point 2); a cookie also without times; times for a script from any place; `nextTicket` for any site; the limits without the offer; a past day asked of the zone.

## Ran

- `autobuild/handoff/TWS2/static.sh`: lint, typecheck and check exit 0, on the final code.
- `packages/server/test/sites`, `limits` and `schedule` whole, and `packages/site/test`, alone: 155 files, 3768 tests passed.
- Not run: the whole `pnpm verify` (TWS2-COMMON.md forbids it in a step), the browser suites, the size of the bundle again.

## Only read

The brief's interfaces against the code, the door's `nextTicket`, the move of the form's pieces to `sending.tsx` and `no-answer.ts` (same text, the form's tests unchanged), the part and its answers, the drivers.

## For S04

A person without script who sends `from` is asked to press once more, and that page does not carry `from` on. No page sends it yet; the form S04 makes has to.
