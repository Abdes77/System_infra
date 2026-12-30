STATUS: DONE

# TS6DS11d: archive runs beside a move, and (TS6DS11c) two alert rules

This report covers both briefs. The full verify was not run here; the coordinator runs it and adds its line.

## Built

- `packages/db/src/archive-moves.ts` (new): the conditions of both sides as SQL, used by the copy, the drop and the cleaning.
- `packages/server-admin/src/lifecycle/archive.ts`: a run is not claimed while a move holds it; a running slice asks again before each
  tenant (`stopped: 'move'`).
- `packages/db/src/archive-drop.ts`: `waits`, `for: 'move'`, before the mark and after `unexpected_rows`; a mark that was found stays.
- `packages/db/src/copy/clean.ts`: a cleaning and an abort ask before they begin and before each table. They answer
  `archive_run_open` with `at` in a minute, and `error` is cleared when a cleaning goes on.
- `tools/db/parts.mjs`: the text of the wait.
- `packages/server-admin/src/databases/alert-rules.ts` (new), `fleet/tick.ts`, `fleet/locales/en.json`: `database_move_failed`,
  `database_capacity`; `deletion_stuck` counts a deletion that waits for a move, also with a wait for refunds.

## The circles

A run that a cleaning or an abort waits for is called "needed" here: its `expected`, or the file it has open, names the tenant.

- **First circle** (run, move, cleaning): the brief's order holds. A needed run ends from `switched` on, then the cleaning follows.
- **Second circle** (with the deletion): the brief's order holds. A deletion before its line does not hold back a run that its
  tenant's move needs.
- **Found besides, and the brief's rule does not end them:**
  1. Two runs, each needed by the move of a tenant the other one does not name (one database, or two tenants switched past each other).
     So a needed run waits only for moves before their switch. It also copies tenants that were switched away and whose old copy is
     whole, so its part holds nothing uncounted.
  2. An abort whose target has a run naming the tenant. That run goes on beside the move. Its count decides: dropped, or `failed`.
  3. A window and the hourly run of its own target. The move makes old parts there, the hourly part makes a run for them, that run
     waits for the move, and the check `archived_month` refused the window because of the run. See Deviations.
- **Why it ends:** a needed run waits for no move after its switch, and no move before its switch waits for a run, except one that is
  given up, which the run does not wait for. A run that is not needed holds nobody up.
- **What is not closed:** a slice that is copying one tenant while that tenant's whole move goes through to its cleaning can still
  count rows that go. No row is lost; the run ends `failed` `unexpected_rows` and staff run it again.

## Done when

TS6DS11d

- `pnpm test packages/db/test/copy packages/server-admin/test/lifecycle/archive.test.ts packages/db/test/dated/parts-cli.test.ts`:
  exit 0, 26 files, 750 tests passed.
- `ERP_SLOW_TESTS=1 pnpm test packages/db/test/lifecycle/archive-drop.slow.test.ts`: exit 0, 13 tests passed.
- `packages/db/test/copy/archive-beside-move.test.ts` (15 cases, the longest 3.0 s alone) uses the real runner, copy, drop and deletion,
  and parts are really dropped:
  - runs of source and target wait, the switch and the cleaning end the wait, both parts are dropped, each audit row is in one place;
  - the same with runs copied before the move, ended by an abort, with a mark that stays;
  - a copied run holds the cleaning back; both circles end, the second with the deletion `done`; both two-run circles end;
  - a run named in the middle of a cleaning stops it before the next table; a run that lost rows is refused and the move ends.
- `archive.test.ts`: not claimed for a move from or to the database, a slice stops when a move begins, claimed again when it is over.
- `parts-cli.test.ts`: the text of the wait, and a run without a URL keeps its own line beside an open move.
- `tools/db/test/move.test.ts`: `run --watch` comes back to a held cleaning by itself and works on another move meanwhile.
- Taken out in the working tree and put back, each made cases fail: the change of `archived_month` (2 cases), all exemptions of a needed
  run (11), the one for the deletion (1), the walk over switched tenants (1).

TS6DS11c

- `pnpm test packages/server-admin/test/databases packages/server-admin/test/fleet packages/server-admin/test/lifecycle
  packages/db/test/lifecycle tools/db/test/move.test.ts`: exit 0, 51 files, 836 tests passed. It holds the three paths of the brief and
  `refunds.test.ts`, which is unchanged.
- `databases/alert-rules.test.ts` (21 cases): each condition at its threshold and just before it, key, params, text, one mail per
  address, and its end by a new time, a cancel and going on. One case compares the list of codes with the engine's sources.
- `lifecycle/alert-rules.test.ts`: waiting for a move, and for both, raises `deletion_stuck`; for refunds alone it does not.

Both

- After the last change: `pnpm typecheck` exit 0, `pnpm lint` exit 0, `pnpm check` exit 0. After the test runs above nothing was changed.
- Also run: `ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/lifecycle/archive.slow.test.ts`, exit 0, 5 tests.
- `ps -ef | grep -c "[v]itest"` prints 0.

Existing code: all of it is platform-specific (tenant isolation, the move engine, alerts). Nothing was searched for or copied.

## Deviations

- **`packages/db/src/copy/preflight.ts` is changed**, though it is not under "Owns" and the brief says `archived_month` stays. It is as
  before at the start of a move. Once a move has begun, only runs that are `done` or `failed` count. Without it the first "Done when"
  case cannot pass.
- "Not claimed" and "waits" do not hold for a needed run beside moves after their switch (above).
- A needed run whose part lost counted rows ends `failed` and does not wait, for the move waits for it.
- The cases that drop a part are in the fast file; `archive-drop.slow.test.ts` has no new case and was run as it is.
- `finishArchiveRuns` answers nothing on a platform database without `platform.tenant_moves`.
- The rule count in `lifecycle/alert-rules.test.ts` was 25, not 24; it is 27 now.
- `database_move_failed` leaves out a failed move whose tenant has a later one: a failed move cannot get a new time.
- Small changes outside "Owns": `packages/db/src/index.ts` (one export), a comment in `copy/move.ts`, `fleet/text.test.ts`,
  `tools/db/test/move.test.ts`, `docs/ARCHITECTURE.md` (added text), `docs/DECISIONS.md` (nine lines).

For the reviewer:

- By the brief's table every open move with an `error` raises the critical alert, so a cleaning that waits for an archive run raises it
  too, for up to a day until the next `pnpm db:parts`. Its text says that the move goes on by itself.
- A needed run is held for as long as a move of its database before its switch needs a person (`verify_failed`, say), and the cleaning
  with it. The alert names both moves.

Skipped: none. Nothing ran against a hosted database; no `docs/HUMAN_TODO.md` entry is needed.

Plan changes needed:

- TS6DS14: add `packages/db/src/archive-moves.ts` to "Read"; for "archive beside a move" the proofs are in
  `packages/db/test/copy/archive-beside-move.test.ts`. Its point on `setState` stays right: no state of a move is written here.
- TS6DS16: the runbook also names `archive_run_open` (goes on by itself; look at the daily `pnpm db:parts` after a day), the line "waits
  for the move of a tenant from or to this database", and both alerts. The architecture section points to the paragraph "An archive run
  beside the move of a tenant", which is there.
- TS6DS12, TS6DS13a, TS6DS13b, TS6DS13c, TS6DS15: none. The suite `copy` of TS6DS13c takes the new file by its path.

Repair after the full verify: `runWaitsForMoveSql` stays exported from `@erp/db` (`lifecycle/archive.ts` of `@erp/server-admin` uses it) and is now in both reviewed lists of `packages/db/test/write-path/exports.test.ts`, with a line in `docs/DECISIONS.md`.
It was read for that: it only builds the text of a condition, opens nothing, and its one argument is an alias that every caller writes as the fixed `'r'`.
No other list was missed: the suites that hold lists of exports, alert rules, texts, gates, tables and checks pass (write-path, contract, gate, i18n, `tools/checks`, `tools/test`, fleet, databases, the archive and alert rule tests); the full verify was not run again here.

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
