# Hand-over of track TUI02, 24 December 2026

The account that ran this track pauses from about 08:30 UTC on 24 December until Tuesday 29 December 16:00 UTC (orders 66 and 257). Written at 10:36 UTC; the track went on for an hour after a first pause at 08:08.

## State

- Done and reviewed, 5 of 25 steps: TUI02S01, S02a, S02b, S03, S04aa (it replaced S04a).
- Built, gate passed, review NOT finished: TUI02S04b "The unit field in the app: choose a unit, show its name, filter by it", commit bb608ad6e.
- The review ran from 09:35 to 10:34 UTC and was stopped for the pause. It wrote no report. Its changes so far are in `TUI02S04b-review-wip.patch` (UnitPicker.tsx, its test, one line in docs/DECISIONS.md): the open list starts on the stored unit, so Enter alone never replaces it; "Clear unit" puts the focus on the input; the line with the name stays while the list is open. They are NOT proven: no full `pnpm verify` with them has ended green.
- Its first full verify was red (2,136 s): 74,065 tests passed, one file failed while its test world was seeded, `packages/server/test/isolation/access-scopes.test.ts`: `world: schedule.book answered 422 ... schedule_slot_unavailable`. No isolation assertion failed, and nothing in the patch touches the server, but the cause was NOT examined; the second verify was stopped before it ended. Find out whether it depends on the time of day before calling it flaky.
- Next: finish the review of TUI02S04b, then merge main (measure its first load first, see Traps), then TUI02S05.

## To continue

From another session: `node autobuild/ab.mjs takeover`. From the same session: `node autobuild/ab.mjs resume`. `node autobuild/ab.mjs next` prints the review again; no agent is running for it. In the container of the old session the review's changes are still in the working tree. In a fresh checkout run `git apply autobuild/handover/TUI02S04b-review-wip.patch` before the review starts. Tell the reviewer that these changes come from a review that was stopped, and that they are to be checked too. The files under `autobuild/handover/` are not part of the step. Delete this folder when TUI02S04b is done.

## Traps

- The gate names EVERY protected path when one changed. Causes so far: `pnpm-lock.yaml` (a new workspace dependency) and `apps/client/tailwind.ts` (the app build does not scan `packages/builder`, so use only classes that scanned sources already use).
- `tui02-checks.mjs shell` uses the measured first load of merge base 84d043c3e. After a merge of main, measure the merged main commit and add it to `MEASURED` before going on (plan.json, note "SHELL SIZE"): main's K6 reading (331.26 kB) is older than its code (318.8 kB at 6eb2b25d1).
- The S04b work sets `"sideEffects": false` in `packages/blocks/package.json`. The review must check that nothing in the package is imported only for its side effect.
- TUI05 also changes `tools/seed`; the second of the two to merge may meet a conflict there. The org-units specs of order 225 are already at 37 s.
- Before TUI02S07b starts, check that the four files of TUI02S07a exist (order 213).
- The notes in `plan.json` for TUI02S15a and for the gate of TUI02S16 still hold.

## To report at the closing

- No browser test opens `/settings/groups` by its address with `org.units` on.
- A condition that is too deep or too large says "1 line is not finished.", which does not name the reason.
- `autobuild/SPEC.md` line 118 still says 319.73 kB.
