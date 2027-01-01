# TS6DS11d: review (it covers TS6DS11c as well)

Reviewed: `git diff df992d47ea a095be17f8`, both briefs, and the code around the diff (`archive-drop.ts`,
`archive-moves.ts`, `dated-parts.ts`, `copy/{clean,move,rows,turn,preflight,verify}.ts`, `lifecycle/{archive,retained,writer}.ts`).
I changed code, so the coordinator runs the full verify on this tree and adds its line.

## The two questions of the prompt

**Can an audit row be lost or deleted twice? No, in no order I could build or reason out.**

- A part is dropped only by `dropArchivedPartOn`, which counts under a share lock that it keeps until the drop: it removes
  exactly the rows a run has counted, and a run counts a tenant only from rows it has written to that tenant's file.
- A copy is emptied only by a cleaning (after the switch found both copies equal) or by an abort (the source is untouched),
  and neither while an open run of that database names the tenant.
- The file of a tenant's month has one key for every database. Two runs could only harm each other there if a run of the
  target named the tenant while it was still on its way. `archived_month` at the start of a move excludes that: no move
  begins beside a run of its target, in any state, for a month in which the tenant has rows, and a run made after the start
  is not claimed before the move has ended. This was not tested; it is now (below).
- A run that finds no row of a tenant touches no file, so a later run of the old database cannot replace a whole file by
  an empty one.
- Tried with the real runner, copy and drop: a source part that is dropped just as the move begins to copy (the drop looked
  before, and its count is right). The check of the window removes the copied rows from the target; every row is in the
  retained file once. Kept as a test.

**Is a wait left without an end? None that can be reached.**

- The two circles of the brief end as the brief says; both are proven by the builder's cases with the real deletion.
- The three circles the builder closed besides are real, and the way they are closed is right:
  1. two runs that each hold back the cleaning of a tenant the other does not name: a run that a move waits for goes on
     beside every move that has switched;
  2. an abort whose target has a run that names the tenant: the run goes on beside that move;
  3. a window refused `archived_month` because of the run that the hourly part makes for the parts the move itself made in
     its target, while that run waits for the move.
- **`packages/db/src/copy/preflight.ts`, outside "Owns": the change is needed and safe.** Without it no tenant with audit
  rows older than 13 months could pass its window. At the start of a move the check is as before (every run, any state);
  only a move that has begun ignores runs that have not ended, and those wait for the move.
- One circle is left in the rules and cannot be reached: two moves given up towards each other, each with a run of its
  target that names its tenant (a probe showed both runs answer `waits`, `for: 'move'`, and both aborts
  `archive_run_open`). It needs a run of the target that names a tenant on its way there, which `archived_month` at the
  start excludes. Not changed.

## Problems found and what I changed

1. **Medium, correctness: the gap the builder reported was wider than reported, and is closed for every tenant that has a move.**
   A cleaning asks the run's row alone whether a run counts on the copy. A slice looked at a tenant and named it in the row
   only with its first saved page, or with its count. A run that goes on beside switched moves (the builder's own rule)
   also copies tenants that were switched away, so a cleaning that became due in that moment emptied the copy under the
   count, and the run ended `failed` `unexpected_rows`: the fault this step is there to prevent. No row was lost (the probe
   showed the rows in the target and in the file).
   - `packages/server-admin/src/lifecycle/archive.ts`: before it reads a row of a tenant that has a move that has not
     ended, the slice stores the tenant in the run's row (`cursor.tenant`, with what it has counted and a renewed lease) in
     one transaction that first locks the move's row. The cleaning then finds the name, or the slice finds that the cleaning
     has begun and leaves the tenant out. A tenant without a move costs no write, so "writes to the run once per file" of
     T11FS15ac holds (its test is unchanged and passes).
   - Tests in `packages/db/test/copy/archive-beside-move.test.ts`: the whole move up to its cleaning between the look and
     the first page (the cleaning waits, the part is dropped, the cleaning follows; it fails without the change); a tenant
     whose cleaning began after the tenants were listed is neither named nor counted, and the drop waits until its rows are
     gone; a tenant without a move is not named.
   - `docs/ARCHITECTURE.md` (one sentence), `docs/DECISIONS.md` (one line), the comment of `runNamesSql`.
2. **Low, tests: the changed `archived_month` had no test of its own.** Added: a move ends at its start beside a
   `queued`, `running`, `copied`, `done` or `failed` run of its target for a month of the tenant; a move that has begun is
   held by a `done` or `failed` run and not by a `queued` one.
3. **Test set-up:** the file makes parts 70 months back instead of 50, because each case takes two months of its own and
   there are 25 cases now. Nothing was loosened; the longest case takes 3.6 s.

## Left as it is

- A tenant with no move when the slice looks at it, whose move is planned, run, switched and cleaned while that one tenant
  is copied: the run still ends `failed` `unexpected_rows`, no row is lost. It needs a whole move within one slice.
- A cleaning of a tenant the run does not name that ends between the drop's count and its second look at the moves: the
  run ends `failed` instead of waiting. A window of milliseconds once a day; no row is lost; `--retry-archive` repairs it.
- `database_move_failed` is critical for `archive_run_open` at once, as the table of the brief says ("open with an
  `error`"), though that wait ends by itself. The builder named it; the text says so. If the owner wants it quieter, a day
  after `cleanup_after` is the natural threshold. A question for the plan, not a fault.
- After a run of the source ended beside a switched move, the month is in the retained file and in the live table of the
  target until the target's own run writes the file anew; if the tenant is deleted before that, the month is in the archive
  file and in the deletion's file. Twice kept, never lost.

## TS6DS11c

Both rules match the table of the brief (codes, severity, subject, seconds, keys, params, the closed list with
`window_missed`, `notice_missing`, `verify_failed`, `route_differs`, `not_hosted`). The tests assert each threshold and the
side just before it, the filled text, one mail per address and the three ways the alert ends. `deletion_stuck` counts a
deletion that waits for a move, also with refunds, and not one that waits for refunds alone. No change.

## Rules

- Frozen contract files changed by the step or by me: none.
- Nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row.
- No secret, no hosted database, nothing committed.

## What I ran, after my last change

- `pnpm typecheck`: exit 0. `pnpm lint`: exit 0. `pnpm check`: exit 0.
- `pnpm test packages/db/test/copy/archive-beside-move.test.ts`: exit 0, 25 tests.
- `pnpm test packages/db/test/copy packages/server-admin/test/lifecycle/archive.test.ts packages/db/test/dated/parts-cli.test.ts`:
  exit 0, 26 files, 759 tests (before the last added case, which the run above covers).
- `ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle/archive-drop.slow.test.ts packages/server-admin/test/lifecycle/archive.slow.test.ts`:
  exit 0, 18 tests.
- `pnpm test packages/server-admin/test/databases packages/server-admin/test/fleet packages/server-admin/test/lifecycle packages/db/test/lifecycle tools/db/test/move.test.ts`:
  exit 0, 51 files, 836 tests.
- `ps -ef | grep -c "[v]itest"` prints 0. The probe file I used is removed.

Files I changed: `packages/server-admin/src/lifecycle/archive.ts`, `packages/db/src/archive-moves.ts` (comment),
`packages/db/test/copy/archive-beside-move.test.ts`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

Plan changes needed, besides the builder's: TS6DS16, the runbook: a run names a moving tenant before it reads it, so
`archive_run_open` can also show for a minute while a run is copying that tenant.

## The full verify, run by the coordinator

Verify: exit 0

Verify time: 7434 s

In parts, once on the reviewed code (the review of this step ran first, `docs/DECISIONS.md`, line "TS6D, 30 December 2026"), commit
fc6eed6a42, 30 December 10:18 to 12:22 UTC:

- typecheck exit 0 1 s
- lint exit 0 35 s
- check exit 0 122 s
- shard1 exit 0 1084 s Test Files 435 passed | 6 skipped (441) Tests 17453 passed | 25 skipped (17478)
- shard2 exit 0 1001 s Test Files 434 passed | 7 skipped (441) Tests 21598 passed | 9 skipped (21607)
- shard3 exit 0 856 s Test Files 436 passed | 5 skipped (441) Tests 17655 passed | 14 skipped (17669)
- shard4 exit 0 860 s Test Files 436 passed | 6 skipped (442) Tests 19424 passed | 9 skipped (19433)
- shard5 exit 0 1162 s Test Files 438 passed | 4 skipped (442) Tests 16470 passed | 8 skipped (16478)
- shard6 exit 0 977 s Test Files 439 passed | 3 skipped (442) Tests 17425 passed | 4 skipped (17429)
- shard7 exit 0 775 s Test Files 438 passed | 4 skipped (442) Tests 18318 passed | 11 skipped (18329)
- shard8 exit 0 719 s Test Files 436 passed | 6 skipped (442) Tests 24985 passed | 9 skipped (24994)

The review of this step read commit a095be17f8 and left 'independent review with its repairs' behind it; after it only the two reviewed export
lists of `packages/db/test/write-path/exports.test.ts` took the name `runWaitsForMoveSql` (a first full run, 09:20 UTC, was red there and was stopped
after shard 3). The function itself was part of the reviewed change.
