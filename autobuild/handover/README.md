# Hand-over of track TUI02, 24 December 2026

The account that ran this track pauses from about 08:30 UTC on 24 December until Tuesday 29 December 16:00 UTC (orders 66 and 257). Written at 08:08 UTC.

## State

- Done and reviewed, 5 of 25 steps: TUI02S01, S02a, S02b, S03, S04aa (it replaced S04a).
- Built, gate passed, NOT reviewed: TUI02S04b "The unit field in the app: choose a unit, show its name, filter by it", commit bb608ad6e. No review agent was started.
- Next: the review of TUI02S04b (`git diff 34cdcef1b bb608ad6e`; the files under `autobuild/handover/` in that range are not part of the step), then TUI02S05.

## To continue

From another session: `node autobuild/ab.mjs takeover`. From the same session: `node autobuild/ab.mjs resume`, and the check-in on again. Then the loop of `autobuild/ORCHESTRATOR.md`; `node autobuild/ab.mjs next` prints the review. Delete this folder when TUI02S04b is done. Merge main only between steps.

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
