# TAB2S04c: review

Two problems found, both repaired.

1. **Medium: a process whose clock is behind hid the verdict it kept, and could keep it again at every tick.**
   `figuresPlan` dated such an event at the same moment as the newest kept one. Of two events at one moment the query
   takes the higher id, and `newId()` carries the clock of the process. So the older verdict stayed "the newest", and
   the next call kept the new one once more. The step's own case missed it: both of its ids came from one process.
   Now an event is dated at least 1 ms after the newest verdict (`packages/server/src/experiments/stored-figures.ts`).
   The filter `v.at <= ended_at` is gone from both homes (`report.ts`, `tenant-report.ts`): with it, a verdict dated just
   after the end would have been passed over. None is kept after the end, as the row is locked and only an open test
   keeps one, so the newest is always the last before the end.
   New case in both homes: "is the newest also after one of a process whose clock is ahead, until the end and after it".
   The case "told by a process whose clock is behind ..." now expects the later date (16 days and 1 ms, not 16 days),
   because the equal date it expected was the fault.

2. **Low: the report of a test that ended over 30 days ago and was never closed could name a wrong `settledUntil`.**
   Its units are deleted slice by slice. While some were left, the report was still worked out from them; once the unit
   that waited was gone, `settledUntil` would name days as settled that are not. `docs/DECISIONS.md` already said that
   the kept verdict speaks from then on; the code did so only after the last unit was gone. Now units are not read any
   more from the moment they may be deleted. "without them closed: the same but for settledUntil" also asks on day 36,
   before the purge.

With the old `stored-figures.ts` the three cases fail in both homes (6 failures); with the new one they pass. Two lines
were added to `docs/DECISIONS.md`. The line of the step's report about a verdict "of the same moment as the end" no
longer applies.

Checked and left as it is:
- `verdictOf`'s contract against the queries: totals, counts, units, events and row come from one statement. The row's
  lock keeps slices, handed-in totals and moves out while a verdict is kept, and what is compared is read after the lock.
- As TAB3: a test that waits, is watched, has just got a stage, or has lost a version. The report says enough. That a
  broken split shows only after `keepVerdict` stands in the step's report under "For later steps".
- Tenant boundary: every statement names the tenant, and a person of the tenant is refused. Nothing that is reported or
  audited holds a figure.
- No row in `platform.staff_audit` for a kept verdict: agreed, it moves nothing and the event is the record.
- No duplicate of existing code, no copied file, no frozen contract file changed.

Commands, after the last change of code:
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: 26 files, 675 tests passed.
- `node autobuild/steps/tab2-checks.mjs named ...` (the step's titles): 675 tests passed, every asked name among them.
- `node autobuild/steps/tab2-checks.mjs types packages/server/test/experiments/report-as-verdict.ts`: the types hold.
- `pnpm test:split packages/server/test/experiments packages/server-admin/test/experiments/report.test.ts`: 354 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run again: `TAB2-common.md` leaves it to the next step's run, so the code now differs
  from what `TAB2S04c.verify.json` saw.
