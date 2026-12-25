# Hand-over of track TUI02 (chain E), 25 December 2026, 07:30 UTC

Branch `claude/final-build-tui02-e`, chain session `session_01LiNex1M42LrVkP4TRdz6q8`. Kept current after every closed step.

## State

- Done and reviewed, 7 of 25: TUI02S01, S02a, S02b, S03, S04aa, S04b, S05. `main` 3ba862cac is merged in.
- TUI02S06 is issued by the script but NOT started: no agent runs for it.
- First: the repair of TUI02-F1 (permissions, medium) goes to `main` alone, as a patch: `autobuild/handoff/TUI02/f1.patch` with the base commit and the tree id beside it. The chain session makes the branch and the pull request from it; this track pushes no other branch. If the patch is not there, it is still being proven in a worktree outside the repository, which is lost with the container: make it again from the TUI02-F1 part of commits a06e849ba..1686c9e66 for the keys `access.rules` and `builder.role_apps`, without `access.tags`.
- Then: merge `main`, then TUI02S06.
- TUI02-F2 (permissions) is open. A ruling was asked of the chain session, which has the details. Proposal: a step of its own before TUI02S17.

## To continue

1. A new container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`; `git fetch --unshallow origin main` before `frozen.mjs --reviewed`.
2. After every merge of `main`: `node autobuild/ab.mjs takeover --lean`, `watchdog <id>`, `start`. Without it the issued step keeps a picture of the protected paths from before the merge and blames the builder for main's changes.
3. The review prompt then may name a range that holds the merge: give the reviewer the head from which the step was really built.

## Traps

- Measure the first load of every merged `main` (`autobuild/plan.json`, "SHELL SIZE"). b069e2035 is in `MEASURED`; 3ba862cac measures 320.77 kB, as its record says.
- The test database is shared by all worktrees and its port is fixed: one vitest run at a time. A worktree with a newer `main` leaves newer tables in `erp_test`; merge that `main` before the next run here.
- At the next merge of `main`: `finance.tax` stands last in the feature list, main's keys first, then `access.tags`; one rule for TUI02-F1 (`packages/server/src/config-edit-rules.ts`), not two.
- `isolation/experiments.test.ts` "TAB1 attack 6" is red by chance (order 741). The gate needs a run that ends in exit 0, so the whole verify is run again.
- Never write how an unrepaired fault works into a file or a pull request (order 685). No `URL.canParse` (679). No new suite in the acceptance core (730). No tenant column named `version` that is not a save counter (810).
- Before TUI02S07b starts, check that the four files of TUI02S07a exist (order 213). The notes in `plan.json` for TUI02S15a and for the gate of TUI02S16 still hold.
- `workflows.check` and draft checks: take `draftPolicy` from TUI05 when it is in main (order 449); no second rule.

## To report at the closing

- No browser test opens `/settings/groups` by its address with `org.units` on.
- A condition that is too deep or too large says "1 line is not finished.", which does not name the reason.
- `autobuild/SPEC.md` line 118 still says 319.73 kB.
- `packages/db/test/ads-pace.test.ts` was red once on 24 December and green ever since; cause unknown.
- When units cannot be loaded, every unit cell of a list shows its own alert (review of TUI02S04b, low).
