# Hand-over of track TUI02, 24 December 2026

The account that ran this track pauses from about 08:30 UTC on 24 December until Tuesday 29 December 16:00 UTC (orders 66 and 257). Written at 08:00 UTC.

## State

- Done and reviewed, 5 of 25 steps: TUI02S01, S02a, S02b, S03, S04aa (it replaced S04a).
- Built, not reviewed: nothing committed. TUI02S04b "The unit field in the app" was being built; its full `pnpm verify` was still running at 08:00.
- `TUI02S04b-wip.patch` in this folder is that work as it was at 08:00: unfinished, unreviewed, never through a gate. It applies to this branch with `git apply`; `autobuild/state.json` is left out. If a later commit "TUI02S04b: ..." exists on the branch, the patch is outdated: ignore it.
- Next: the gate and then the review of TUI02S04b, then TUI02S05.

## To continue

`node autobuild/ab.mjs takeover` from another session (or `resume` from the same one), then `start` and the loop of `autobuild/ORCHESTRATOR.md`. If the working tree is empty, apply the patch before the builder of TUI02S04b starts. Delete this folder when TUI02S04b is done, and merge main only between steps.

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
