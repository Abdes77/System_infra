# Review of TIMPVWS04 · Stopping, waiting, going on

One fault in the behaviour, repaired with tests; six checks that `stops.test.ts` did not prove, of which five now have a test there.

## Problems found

### 1. A wait the vendor asked for was dropped with a page that is not kept (medium, repaired)

A vendor may ask for a wait with a page of rows that came. The place keeps it when the page is saved, and also when saving fails for no known reason. It was lost in these cases, and the vendor was then asked again after the pace alone:

- the table was emptied beside the read (erasure of a person): the object was started again at once. The same happened at the end of an object, where the wait was already saved and was overwritten;
- somebody signed in again or edited the connection meanwhile: the account was asked for at once;
- the run then paused: the pause set `notBefore` to null, so a person who went on asked before the time.

CW24 says that no slice asks before a wait is over.

Changed:
- `packages/server/src/intake/connected/save.ts`: `kept` notes the wait that came with the page (`slice.owed`), `owing` answers the later of two times, and `pause` leaves `notBefore` as it is. Every question waits for `notBefore` first, so one that is still ahead at a pause is a wait that still holds.
- `packages/server/src/intake/connected/object.ts` (`judge`) and `packages/server/src/intake/connected/collector.ts` (`run.doubt`) use it.
- Tests: `CW24: a page that is not kept, since …` (three cases) and `CW24: a table that is emptied each time: the pause after it keeps that wait too`. Each of the four lines of the repair was taken out once, and a test failed each time.
- One line in `docs/DECISIONS.md`, section of the track.

### 2. Checks that could be taken out with `stops.test.ts` still green (low, tests added)

- `ConnectionChanged`, `PageRefused` and an emptied table among the known reasons of `kept`: without them such a page was counted as one that could not be saved, which the brief forbids. Now `CW18: <reason>: no failed page is counted` (three cases) reads the audit entries; the CW17 test of three failures shows that the same count does find them.
- `fromVendor` of a new start, for rows (`object.ts`) and for lists (`lists.ts`): a place refused to somebody who signed in meanwhile must not count as a restart. Now `CW16: a place of rows / fields lost to somebody who signed in meanwhile: no new start`.
- The count of rows in `refuseEmptied`: not noticed by `stops.test.ts`, but by `CW38` of `read.test.ts`. No test added.

## Seen and left

- **Rows of a table that is out of date count against the limits until the daily sweep** (`stagePage` of `stage.ts`, whose answers this step has to take as given). So a large object that is left out can make a later one end the run as `too_many_rows`, and after such an end a person who chooses a smaller object may be refused again until the sweep has run. Worth a line in `docs/RUNBOOK.md` (Q40.346), or a change in the core; for the planner.
- The third failure in a row ends the run as `internal` without an error report of its own. The first two are logged by the runner with their message.
- A lost answer is noted in the audit as `run.not_saved` although the page was saved. The place in the entry is right.
- The deviations of the builder's report are sound: the error of a failed page is thrown on (the queue `bulk` has five attempts, so the count of three comes first), `rate_limited` is `ours`, and a limit puts every table of the project out of date.

## Checked

- The brief, every changed source file, and around them `readSlice`, `askSource`, `nextWait`, `stagePage`, `beginObject`, `endObject`, `touchStaging`, `workOnRun`, `intake-collect.ts` and the runner (`packages/jobs/src/run.ts`).
- Each row of the table of verdicts, the order in which reasons are told apart, the lost answer, going on after a pause, `confirm`, and the signatures of `lists.ts` against the brief.
- Tenant boundary: every new statement is bound to `tenant_id`, all of them go through `getTenantDb`. Audit entries hold numbers and codes, no word of the vendor.
- 34 checks taken out one at a time, each put back (compared with a copy). 27 were noticed at the first try; the other seven were the six of point 2 and one line of my own repair in a pause, and all were noticed after the tests above, the count of rows by `read.test.ts`.
- Rule 14: no file copied and no package added, so nothing is due in `THIRD_PARTY.md`. No frozen contract file changed. No path under "Do not change" changed.

## Commands, on the files as they stand

- `timpvw-gate.mjs static`: typecheck, lint and check each `exit 0`.
- `timpvw-gate.mjs tests` with the files and titles of the plan: `680 tests passed`, exit 0.
- `timpvw-gate.mjs tests --slow … stops.slow.test.ts`: `1 tests passed`, exit 0; `figures KIMP20-stops`: ok (25,000 of 25,000 rows, 0 repeated, 100 stops, 20 at each place, 8.1 s).
- `timpvw-gate.mjs tests packages/server/test/intake,packages/server/test/isolation 1`: `12618 tests passed`, exit 0.
- `pnpm verify` was not run: the brief leaves it to the track session.

## Files changed

- `packages/server/src/intake/connected/save.ts`
- `packages/server/src/intake/connected/object.ts`
- `packages/server/src/intake/connected/collector.ts`
- `packages/server/test/intake/connected/stops.test.ts`
- `docs/DECISIONS.md`
- `autobuild/reports/TIMPVWS04.review.md`

`autobuild/state.json` was already changed when I began; I did not touch it.
