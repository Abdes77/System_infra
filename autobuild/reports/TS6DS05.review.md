# TS6DS05 review

No changes needed.

I changed no code, so I did not run the full `pnpm verify` again (the brief asks a reviewer for it only after a change). The
code under `packages/` is the same as in the reviewed commit. The builder's report has `exit 0` for it.

## What I ran

- `pnpm test packages/db/test/copy/catchup.test.ts packages/db/test/copy/bulk.test.ts`: `Tests 87 passed (87)`, 18.9 s
  for both files.
- A temporary test, removed again, for what the step's own tests do not do: writing at the same moment as the rounds. Four
  writers created, updated and deleted records through the record store, taking the same 60 unique values from each other,
  while the bulk copy and the rounds ran. Then the writers stopped and a `final` round followed. In 5 of 5 tenants every
  copied table was equal on both sides: one with 12 rounds, four with 8 rounds. Each round named 65 to 90 records.
  Three more runs stopped at a mistake in my temporary test, before the comparison, and prove nothing.

## What I read and checked

- **Horizon.** It is read before the ids, in the same transaction, as a `bigint`. A change made after the round began is at
  or above it and comes with the next round. `final` has no upper bound and still answers the horizon as `next`.
- **Changed ids.** They stay on the server in a held cursor and come 1,000 at a time. The type and the record id are never
  null together with a record row (check constraint in migration 0600).
- **Record tables.** Each page deletes on the target first, then writes from the source, in one transaction. When a unique
  value moved to a record of another page, the old holder is removed; it has a change of its own, so this round or the next
  one brings it back.
- **Append tables.** The overlap, the open rows of both sides and the rows that follow a parent are as the brief says.
- **Whole tables.** One snapshot of the source and one transaction on the target per table; unchanged rows are not written.
- **Run again after a stop.** Every part replaces rows by the present ones of the source, so the same `from` and
  `roundStart` give the same result. The kill test covers each commit, before and after.
- **Tenant boundary.** Every statement goes through `readTenant` or `writeTenant`. Values are parameters; the only values
  put into SQL text are a time and an id made from a number, and the conditions of `MOVE_POLICIES`.
- **`bulk.ts`.** The split of `copyTable` keeps its behaviour. The change is outside "Owns", but it avoids a second copy of
  the reading and the throttle. In `bulk.test.ts` no case was removed or loosened; two were added.
- **Restore and erase as SQL in the test.** The record store has no method for either, as the report says.
- **Files.** None of the files the brief forbids was touched, no frozen contract file changed, nothing was copied from
  elsewhere, and there are no stubs.

## For later steps

- An `append` row carries the time its transaction began. If that transaction stays open for more than two minutes across the
  start of a round, the row is missed by the rounds. This follows from the brief's `OVERLAP_MS`; TS6DS06 finds such a row.
- The age limit of a saved horizon, which the builder asks for, is already in the brief of TS6DS07a (12 days).
