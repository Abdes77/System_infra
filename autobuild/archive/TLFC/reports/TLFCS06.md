STATUS: DONE

# TLFCS06: migration 3901, the platform's record of changes, and undo

Verify: exit 0
1853 s (`pnpm verify`, `.tmp/tlfc/verify-TLFCS06.log`, ends `VERIFY-END exit 0 in 1853 s`). The only full run. `Test Files 1587 passed | 26 skipped (1613)`, `Tests 62536 passed | 48 skipped (62584)`, none failed. The skipped ones are not of this step. Its typecheck (0.9 s) came from the turbo cache of my own `--only typecheck` a little earlier, on the same files. Only this report was written after it.

## Built

- `packages/db/migrations/platform/3901_finder_changes.sql`: the table, its index, the rights, and the grant of the two staff permissions.
- `packages/server-admin/src/finder/`: `note.ts`, `changes.ts` (undo, list), `kinds.ts`, `catalogue.ts` (switch and its undo), `types.ts`, `index.ts`.
- `advertising.read` and `advertising.manage` in `roles.ts`, with labels in `en` and `ar-XB`; the table in `schema/platform.ts`; `holdFinderCatalogue` also saves and restores `finder_changes`.
- Tests: `finder/changes.test.ts` (23 cases), `finder-changes.test.ts` (8), two cases in `staff-roles.test.ts`, one in `contract.test.ts`. Three lines in `docs/DECISIONS.md`.

It started from another agent's draft that had never run against a database. I read it against the brief and ran everything myself. The migration was applied once, as it stood, and no code or test of the draft had to be changed. Mine are the lines in `docs/DECISIONS.md` (taken from the draft's note) and this report.

## Done when

`pnpm db:migrate --target test`: `applied platform/3901_finder_changes.sql to erp_test`, the second run `0 file(s) applied`. The brief's `pnpm test ...` line: `Test Files 28 passed (28)`, `Tests 786 passed (786)`. The cases named below are in it, in `packages/server-admin/test/finder/changes.test.ts` unless another file is named.

- **Noted and undone in one transaction each.** "a failure after the note leaves neither the switch nor its row, nor does a refused note"; "a failure of `recorded` or a refused reason leaves nothing, and the change can still be undone". Both compare the whole content of both tables before and after; the refused reasons are the empty one and 501 characters.
- **Each answer of `UndoResult` has a case.** `not_found`, `forbidden` (also with every permission but `advertising.manage`), `not_undoable` (unknown kind, malformed row, files removed), `changed_since`, `already_undone` (a second undo later). "the first activation of all is undone to none, and that undo is undone".
- **At once.** "20 undos of one change": one `ok`, 19 `already_undone`, one row with `undo_of`. An undo while a switch is open: `changed_since` when the switch commits, `undone` when it is given up. A switch that starts while an undo is open hears `CATALOGUE_CHANGED`. A second undo waits for the first: `already_undone`, or it undoes the change when the first fails.
- **Rights.** `finder-changes.test.ts`: as `erp_admin`, update, delete, truncate and `on conflict do update` give 42501; as `erp_client`, those and insert and select too. The rights held are exactly `erp_admin INSERT` and `erp_admin SELECT`.
- **Permissions.** `apps/admin/test/staff-catalog.test.ts` passes (44 cases) with both names in `en` and `ar-XB`. `staff-roles.test.ts`: the grant run twice gives the same rows, versions and times as once, keeps a `support` role edited by staff and leaves a custom role alone; the seeded rows equal `STAFF_ROLES`.
- **Phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:migrations`: `migrations ok: 148 migration files`. Biome on the changed files: no fixes.
- **Lock time.** The slowest case takes 152 ms, so the shared lock is held far below 1 s.

## A red run outside this step

`pnpm test packages/db packages/server-admin/test packages/server/test/isolation`, before the full verify, ended with exit 1: `Tests 2 failed | 6775 passed | 7 skipped (6784)`. Both are in `packages/server-admin/test/restore/procedures.test.ts`:

- "the job ends a run failed feature_off when the tenant feature is off": timed out at 5000 ms.
- "the job given a run of another tenant fails wrong_tenant and leaves that run unchanged", the next case: `skipped` instead of `failed`.

I had started typecheck and lint beside that run, and another tree was running tests on the same database server. The file then passed twice without them (`Tests 10 passed (10)`) and again in the full verify. So load is the likely cause, and the second failure probably follows from the first; I did not prove either. I did not repeat the wide run as one command; the full verify contains all of it. The test was not touched.

## Deviations:

1. `noteFinderChange` is in `finder/note.ts` and exported from `changes.ts`. In `changes.ts` itself, `changes`, `kinds` and `catalogue` would import each other in a circle. TLFG and TLFM import it from `note.ts` in the file of their kind.
2. The undo's insert is `on conflict (undo_of) do nothing` instead of a caught unique violation. It waits at the index in the same way; no row written means `already_undone`.
3. Two checks more than the design: `before` and `after` never hold the JSON value null (no value is SQL null). `created_at` defaults to `clock_timestamp()`, not `now()`.
4. `activateCatalogue` for the release already in use answers `{ previous }` with that release and notes nothing.
5. Cases the brief leaves open: a catalogue row that names no release, or one that is not there, is `not_undoable`; a malformed change id is `not_found`. A reason the table refuses is thrown (23514), as `UndoResult` has no answer for it, so TLFCS15 must check its length.
6. `listFinderChanges` takes the id of the last row as cursor. A malformed cursor throws `FinderCursorError`, a limit outside 1 to 100 a `TypeError`.
7. `staff-roles.test.ts` has more than added lines: the case that replays 1200, 1201 and 1205 now also runs this grant, so its two expected lengths and two versions (3 to 4) changed. The tests run only the end of 3901, from `update staff.roles` on, because `create table` cannot run twice.
8. `savedRows` in `finder-catalogue.ts` saves the catalogue alone unless told otherwise. A TLFCS05 case rewrites the saved tables without the shared lock, and with `finder_changes` among them it could deadlock with an undo in another test file. `holdFinderCatalogue` saves both.
9. The comment of `STAFF_ROLES` in `roles.ts` names `advertising.read`.

## Reuse

`storableText` and `storableJson` (`packages/server-admin/src/audit.ts`), `newId`, `authDb('admin')`, `finder_catalogue_activate` and `finder_catalogue_active`, `holdFinderCatalogue`. No package added and no search made: nothing in this step is generic (rule 14).

## Skipped:

None. No `docs/HUMAN_TODO.md` entry, no screen left out.
