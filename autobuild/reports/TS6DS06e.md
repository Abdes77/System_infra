STATUS: DONE

# TS6DS06e · An export of the live database waits until a switch has settled

Verify: exit 0
Verify time: 1975 s

(One full run after the last change: `Test Files 1820 passed | 27 skipped (1847)`, `Tests 72811 passed | 50
skipped (72861)`; typecheck, lint, check and test ok. This step adds no skip.)

## Done when

- **The case written first, red on the code before this step.** In
  `packages/server-admin/test/lifecycle/beside-move.test.ts`, on `multi`: this process keeps its route to
  `erp_multi_a`; the platform's transaction of a switch is played (`tenants.database_id` and `switched_at`), the
  source not yet `moved`; a row is written to the target only; an export is started. Before:

  ```
  × waits while a process may keep the old route, and then has the rows of the target 872ms
  AssertionError: expected [ …(3) ] to deeply equal [ …(4) ]
      "01a2a512-88b0-7361-8118-dcdc653bcfb5",
      "01a2a512-88b0-7362-819f-cd80327bfc1d",
      "01a2a512-88b0-7363-b7a6-67c677bc88f0",
  -   "01a2a512-88cc-70a9-a68c-47be2892f973",      (the row of the target: missing)
  ```

  The assertion before it, that the operation is `done`, had passed. Now the export is `queued` until 120 s after
  the switch, with no attempt used, no lease, no table listed and `progress.waiting` `move_open`; still so at
  119.999 s; at 120 s it ends `done` with the row. The test moves the tick's clock and `Date.now`; nothing really
  waits.
- **The other cases** (15 new cases in all; the first run had 12 red, the three "does not wait" cases green):
  - an export that begins again after a switch waits too, its partial file gone, `restarted` kept;
  - beside a move in `copying`, and for a tenant that never moved: `done` in the first run;
  - a second switch 60 s into the wait: at 120 s it waits again, until 180 s, then it reads the database of the
    second switch;
  - the switch right after each of the first 8 platform reads of an export: no row is missing (see Deviations);
  - an export from a branch right after a switch does not wait and has the target's rows;
  - `tenants.export` answers `{ operationId }` as before, and the operation is left `queued`.
- **`pnpm test packages/server-admin/test/lifecycle packages/server-admin/test/export-delete`**: run together with
  `test/tenant-access`, 17 files, 207 of 207. In the verify run the two folders are 16 files, 175 of 175, none over
  5 s. No assertion of an existing case was changed; the helper `plantMove` moved to the top of its file.
- **Typecheck, lint and check pass** (in the verify run: 26.5 s, 8.1 s, 129.1 s).

## A Neon branch: does it wait?

No. Its first reads cannot use a kept route: `tenantDb` in `lifecycle/branch.ts` reads through
`snapshotTenantDb(tenantId, state.databaseId, override)`, which picks the database by the id in the cursor and the
branch's own endpoint and never asks the routes `tenant-db.ts` keeps. That id is read from the platform, and is
compared with the platform again once the branch is ready (TS6DS06c). The stand-in's branch is the same local
database, so the case proves which database is read, not a copy of a moment.

## What was built

`lifecycle/move-settle.ts` holds `MOVE_SETTLE_MS`, `WAITING_FOR_MOVE` and `switchSettlesAt`, taken out of
`delete.ts`, which now calls it and still exports the two constants. `ExportSource.open` may answer `wait`; both
live sources do (`liveSource`, and `exportSource` when it chooses `live`).

## Deviations:

- **The order of the look and the id is the other way round.** The brief wants the look at the switch before the
  source's database id is read. That order leaves a gap: a switch between the two gives the new id, so no later
  comparison shows a difference, and the look came too early to see it. I built it that way first, and the case for
  a switch right after the look was red (`1 failed | 25 passed`), the export `done` without the target's row:

  ```
  × misses no row when the switch comes right after platform read 3 of the export 791ms
  AssertionError: expected [ …(3) ] to deeply equal [ …(4) ]
  -   "01a2a514-1894-77c5-98bc-16d18eda4633",
  ```

  The id is now read first. A switch writes the id and `switched_at` in one transaction (design 2.21 step 4), so one
  after the id is seen by the look, and one after the look by the comparison. A line in `docs/DECISIONS.md`.

## Findings:

- This rests on the runner of a move (TS6DS07a, TS6DS07b) writing `database_id` and `switched_at` in one
  transaction, as the design says. If `switched_at` came later, the gap would be open again.
- The request case leaves its `platform.staff_audit` row in `erp_multi_platform`, as the deletions of this file do:
  that table has no tenant column to clean by.

## Skipped:

None by this step. No account or key was needed.

Reuse (rule 14): platform-specific code, so no search was made. No screen was left out. No process of this step is
left (`ps -ef | grep -c "[v]itest"` prints 0).
