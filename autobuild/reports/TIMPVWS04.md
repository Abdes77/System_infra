STATUS: DONE

# TIMPVWS04 · Stopping, waiting, going on

A read of a connected project now ends or pauses whatever stops it, keeps each row once, and says what was left out and why. New: `connected/outcome.ts` (the table of verdicts) and `connected/lists.ts` (the seam for S05a and S05b).

## Done when

All commands ran on the files as they stand now, except the wider run named at the end of this section.

1. **`stops.test.ts`, and the tests of S01 and S03.** The plan's `tests` command: `stops`, `read`, `state`, `ask`, `airtable-harden`, `run`, `notion-harden` and `google-harden`, with every text the plan names (`CW14:` to `CW24:`, `CW40:`, `CW17:>=2`, `CW19:>=3`, `verdict:>=13`, `list hook:>=3`, `asked wait:>=3`).
   Output: `671 tests passed`, `timpvw-gate tests ok`, exit 0.
2. **`stops.slow.test.ts` and its figures.** `tests --slow … 'CW13:' 'KIMP20: 100 stops'`: `1 tests passed`, exit 0. `figures KIMP20-stops`: ok, exit 0.
3. **Clocks.** CW15 and CW24 use the kit's clock; no test waits. "The run moves" is read from the database after its times were set back by hand. Tests that count requests use the sample source and count one path by name.
4. **The tests of S01 and S03 are unchanged**, but for the one the brief names in `airtable-harden.test.ts`: it asks for four starts of the object in each turn (one and three new ones), where it asked for one.
5. **`static`**: typecheck, lint and check each `exit 0`.
6. **The plan's `paths` and both `lines` checks**: ok.

Beside the plan I ran `tests packages/server/test/intake,packages/server/test/isolation 1`: `12609 tests passed`, exit 0. After it I changed one test of `stops.test.ts` (see "Protections taken out") and no product code; the commands above ran after that change.

KIMP20: 25,000 rows expected, 25,000 kept, 0 missing, 0 repeated; 100 stops, 20 each before the call, after the page, in the commit, after the commit and between two objects; seed 13100; 8.3 seconds.
How a stop is made: the first two abort the slice's signal, as the runner does when it cuts a slice off; the third throws inside the commit, which is rolled back; the last two throw at the first thing the job does after the commit. No operating-system process is killed.

## Protections taken out

I took 29 checks and rules out one at a time, ran `stops.test.ts` (mostly only the titles concerned), and put each back; a comparison with a copy showed the files as before.

- 22 were noticed at once. Five were not, and I wrote or corrected a test for each, after which it was: the refusals of a list and of the rows set to 0 by a pause, the new starts of a list set to 0 by a pause, the pace before an object is started again, and the count of failures set to 0 by a saved page of a list. The one for the rows had passed for a wrong reason: it changed the connection, which reads the object anew anyway.
- Two are not noticed by `stops.test.ts`:
  - `run_ended` among the known reasons of `kept` (save.ts). Without it the counting commit is refused with the same `run_ended`, so the outcome is the same.
  - Giving the place on the connection back when nothing is left to read (`finish`, collector.ts). `CW1` of `read.test.ts` asks for `claimedAt: null` at the end; I did not run that file with the line taken out.

Rule 14: nothing outside the repository was searched (platform-specific code), no package added, no file copied. Used from here: `readSlice`, `askPage`, `askSource`, `nextWait`, `commitInSlice`, `touchStaging`, `saveProgress`, `saveCursor`, `beginObject`, `stagePage`, `endObject`, `addSourceInfo`, `stateOf`/`jsonOf`, `noticed`, the `confirm` of S03, and in the tests `runIntakeSweep`, `markStagingStale`, `cancelRun`, the source kit and the way `long.ts` plans its stops.

Deviations:
- **A page that failed is counted and its error is then thrown on**; the brief does not say what the slice answers. The runner so leaves a while before the next try, and the S03 test `rows hook` stays as it was. The third failure in a row ends the run as `internal`.
- **The table has 12 codes, `SliceCode` has 13.** The thirteenth, `rate_limited`, is `ours`: no read stops with it. Its `verdict:` test shows it is waited for and pauses as `quota_spent`.
- **`too_many_rows` and `too_many_bytes` put every table of the project out of date**, those of finished objects too: CW22 says that what was staged is in no plan.
- **`maxItems` does not hold for `fields`**: no count of them is saved. They are bounded by 2,000 pages and 500 columns.
- **`slice.told`**, a member of `ConnectedSlice`: a list's hook answers only a number, so what the fields have to say beside it (`too_many_fields`) goes there and is saved in the same commit.
- **`lists`, an option of the collector** beside `onRows`: the tests bring their made-up list through it, since `nextList` is null for every source.
- Single files and titles were also run with `gate.mjs locked pnpm exec vitest run …`, to see messages that `tests` does not print.
- Nine lines in `docs/DECISIONS.md`, section of the track.

Limits that stay:
- The refusals of the account and those of the rows have a count of 24 hours each. A vendor that is down altogether is therefore given up a little later than 24 hours after its first refusal.
- `nextList` answers null and `onListPage` throws for every kind, as the brief fixes it; S05a fills them in. A place on the list `objects` is refused by the collector until S05b wires it.

For the next steps:
- `kit.ts` has `withLimits`, `moves(runId)` and `sweep(runId, ms)`.
- `kept` (save.ts) is the way to save a page: it tells a lost answer, a failure and another job apart.
- `autobuild/state.json` was already changed when I began; I did not touch it.

Skipped: none. Only fakes were used; there was no live check to run. `pnpm verify` was not run: the brief leaves it to the track session.
