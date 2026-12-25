# Hand-over of track TUI02 (chain E), 25 December 2026, 14:45 UTC

Branch `claude/final-build-tui02-e`, chain session `session_01LiNex3EWvEKm6pVDSwp3dq`. Kept current after every closed step.

**PARKED since 25 December 2026, about 14:45 UTC**, by the chain session (weekly limit of the account). It goes on when the chain session writes, after 31 December 21:00 UTC. If another chain takes the track before that, the board says so and this session pushes nothing more.

## State

- Done and reviewed, 8 of 25: TUI02S01, S02a, S02b, S03, S04aa, S04b, S05, S06. `main` was merged in at 3ba862cac and 8a8fd3a7b.
- TUI02S07a is BUILT BUT NOT DONE: `autobuild/handoff/TUI02/S07a.patch` (made on f5851ccb7f, checked: it gives the 15 files byte for byte), with `S07a.md` beside it. Green on it: `pnpm test packages/builder` (2,330 tests), the two role browser specs, typecheck, lint, check. OWED: the full `pnpm verify`, the report `autobuild/reports/TUI02S07a.md`, the gate, the review (Opus, high).
- TUI02-F1 (pull request 243) and TUI02-F2 (248) are in `main`.
- `main` 8a8fd3a7b is merged in. The next merge of `main` meets F1 and F2 again: keep one rule, the track's side holds `access.tags` too.
- TUI02-F3 (platform staff are asked for the feature key at a rollback too) is reviewed on Opus: `f3.patch`, `f3.md`. The keeper carries it into `main` with its repairs 13. Nothing more to do here; this branch gets it by its next merge of `main`.
- No Fable agent before 31 December 21:00 UTC (orders 871, 872). The review of TUI02S17 then: `plan.json`, note "FABLE".

## To continue

0. The run is paused. In this order: a new container is set up (point 1); `node autobuild/ab.mjs takeover --lean` (from another session), `node autobuild/ab.mjs resume`, `watchdog <id of the check-in>`, `start`: it issues TUI02S07a; `git apply autobuild/handoff/TUI02/S07a.patch`; start the builder with the printed prompt and tell it that the work is in the tree and that `autobuild/handoff/TUI02/S07a.md` says what is owed. Merge `main` only after the step is closed (point 2). Delete `S07a.patch` and `S07a.md` when it is.
   The hourly check-in of the session that parked is `trig_01Lmwt8mwE59hSqVmuNFKPs1`, switched off; the same session switches it on again.
1. A new container: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`; `git fetch --unshallow origin main` before `frozen.mjs --reviewed`.
2. After every merge of `main`: `node autobuild/ab.mjs takeover --lean`, `watchdog <id>`, `start`. Without it the issued step keeps a picture of the protected paths from before the merge and blames the builder for main's changes.
3. The review prompt then may name a range that holds the merge: give the reviewer the head from which the step was really built.

## Traps

- Measure the first load of every merged `main` (`autobuild/plan.json`, "SHELL SIZE"). b069e2035 is in `MEASURED`; 3ba862cac measures 320.77 kB, as its record says.
- After tests in a worktree with a newer `main`: drop `erp_test`, `erp_moved_*`, `erp_multi_*` and `erp_tpl_*`, then `pnpm db:setup`. One left over made a full verify red (`tools/db/global-setup.test.ts`).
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
- `tools/kpi/test/totals.test.ts` timed out once at 180 s in a full verify (review of TUI02S06) and passed four times since; cause unknown.
- The builder's shared error line shows raw paths and codes; TUI02S08b gives refusals their place.
