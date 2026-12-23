# TS6DS06e · Review

No changes needed.

## Checked

- **The order of the look and the id (the step's deviation from the brief): right.** With the look first, a switch
  between the two gives the new id, which no later comparison can tell from a settled one. With the id first, a
  switch after the id is seen by the look and one after the look by the comparison. This rests on `database_id` and
  `switched_at` being written in one platform transaction, as design 2.21 step 4 has it; the runner that writes them
  is a later step (TS6DS07a, TS6DS07b).
- **The tests prove it.** Two temporary changes in `lifecycle/branch.ts`, both undone (the file is byte for byte the
  step's): without the wait, 12 of the 26 cases of `beside-move.test.ts` fail, 9 of them with the target's row
  missing; with the look before the id, exactly the case "right after platform read 3" fails, with that row missing.
- **The wait itself:** `queued`, no attempt used, no lease, no table listed, `progress.waiting` `move_open`, which
  the first checkpoint after the wait clears. `beginAgain` removes the partial file and leads to `source`, which
  waits, so an export cancelled while it waits leaves no file.
- **The deletion:** `moveWait` runs the same query with the same bound, moved to `switchSettlesAt`; no assertion of
  an existing case was changed.
- **A branch does not wait:** `tenantDb` reads through `snapshotTenantDb` by the id in the cursor; only the `live`
  state reaches `getTenantDb` and its kept route. The id is compared again once the branch is ready.
- **A move there and back between two comparisons** would show the same id. Design 2.21 allows a move back only after
  the source was cleaned, 7 days after the switch by default, so it needs no case.
- `tenants.export` leaves a waiting export to the tick and answers `{ operationId }` as before.
- No frozen contract file, dependency, copied file, screen or duplicate implementation in the diff. The paragraph of
  `docs/ARCHITECTURE.md` and the DECISIONS line match the code.

## Noted, not changed

- `liveSource.open` waits too, but no case runs that path: the cases use `createExportSource`, the default source,
  and only tests use `liveSource`. Its lines are the same call in the same order.

## Run

- `pnpm test packages/server-admin/test/lifecycle packages/server-admin/test/export-delete`: 16 files, 175 of 175.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- The full `pnpm verify` was not run again, because nothing was changed; the step's report has its run.
