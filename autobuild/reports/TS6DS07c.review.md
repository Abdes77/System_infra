# TS6DS07c · review

Verify: exit 0
Verify time: 2090 s

(One full `pnpm verify` after the last change: typecheck, lint and check ok; `Test Files 1825 passed | 27 skipped
(1852)`, `Tests 73096 passed | 50 skipped (73146)`, 18 more than the step's run: the cases added below. It contains
`pnpm test packages/db/test/copy/purge.test.ts` and `pnpm test packages/db/test/write-path
packages/server-admin/test/tenant-access`. Before it, `purge.test.ts` alone: 83 of 83, slowest case 2.5 s.
`ps -ef | grep -c "[v]itest"` prints 0; no scratch database is left.)

No way to delete a live row was found. Three small things were changed.

## Found and changed

1. **`lockMs: 0` meant "wait without end"** (low: the option is new in this step and only a caller's mistake reaches
   it). `lockMs` went unchecked into `lock_timeout`, and to the database 0 is no limit: a batch would wait for the
   tenant's lock for ever while it keeps the share lock on the tenant's platform row, which is what the switch of a
   move waits for. A negative value or `NaN` failed only after both connections were open. Changed in
   `packages/db/src/copy/purge.ts`: `emptyTenant` refuses a `lockMs` that is not a whole number of 1 or more with a
   `TypeError`, before it opens anything, as it does for `expect` and `limit`. Tests: three more rows in "refuses %s
   before it opens anything" (0, -1, `NaN`). One line in `docs/DECISIONS.md`.

2. **A lost connection was only tested in the form the driver has not seen yet** (test gap, no code change). The 16
   cases ended the backend and sent the next statement in the same turn, so the statement always went to the dead
   socket and failed with the server's `57P01`. The other form is the dangerous one for "a connection that comes back
   as another backend": the connection is lost while idle, the driver knows, and the next statement is the one that
   could be sent on a new backend, where the delete would run without the lock and the two conditions and commit by
   itself. Added: 14 cases "before, and the driver has seen it," one per statement of a batch (150 ms between the
   end of the backend and the statement). They expect the driver's own refusal `CONNECTION_CLOSED` (measured: the old
   form gives `57P01` at all 14 points, the new one `CONNECTION_CLOSED` at all 14), the same rows left (5, or 3 before
   the platform's commit) and a second call that finishes. All 14 passed without a change of `purge.ts`: a lease of
   postgres 4.2.0 rejects every statement once its connection is closed (`pool.js`, `place`).

3. **Two runners were not tested** (test gap, no code change). Added "two purges at once: each row goes once, and no
   other row": both are held in their first batch by a lock of the test until both wait (`pg_blocking_pids`), then
   run with a limit of 1; per table the two answers add up to the rows counted before, the live copy and the
   neighbour are unchanged, and the database ends empty.

No frozen contract file was changed (by the step or by this review). Nothing was copied from elsewhere; no new
screen. The step changed two sentences in `docs/design/part-11.md`, which a step normally never edits: the brief names
them, and they now agree with `docs/design/part-30.md` 2.21.

## Checked and found right

Read: `purge.ts`, `open.ts`, `session.ts`, `hosting.ts`, `switch.ts`, `registry.ts` (`databaseUrl`), migrations tenant
`1135` and `3001`, platform `3002`, design 2.21, the whole of `purge.test.ts`, the two guard tests, the driver's lease.

Of every delete:

- **Connection.** `tenant_fn.purge_tenant_batch` runs on the one lane `openCopySide(databaseId, env, 1)` opened: a
  reserved connection to the URL of the id it was given. `databaseUrl` has no fallback: an id it does not know is
  `UnknownDatabaseError`. Nothing of `@erp/db`'s purge is named (the scan was read; `tools/db/move.mjs` does not exist
  yet and is scanned once it does).
- **Read in the same transaction.** After `pg_advisory_xact_lock`, in a statement of its own (so read committed sees
  what was committed during the wait): the database's own id and the tenant's hosting row. The key is the one
  `hosting.enter` and `setHosting` use (`'erp:hosting:' || uuid::text`, compared in the migration). `database_id` of
  `platform.tenants` is `not null`, so "not this database" cannot be true for a route that is missing.
- **Locks until the commit.** The exclusive tenant lock keeps the state; `for share` on the platform row keeps the
  route (the switch's `update` takes `for no key update`, which waits). Order: proof on the platform, proof and
  `commit` on the database, `commit` on the platform. I weakened the lock to `for key share`: "the route is about to
  change" and "during a batch" failed, so the tests do hold the lock to its word.

The attacks the brief names:

- **A move back / A to B to A:** the route is this database again: `lives_here`; while it is filled again its state
  is `incoming`: `state_differs` for `expect: 'moved'`. Tested.
- **Two runners:** two purges take turns under the tenant's lock (now tested). A switch beside a purge: `switchOver`
  sets the target `active` with `setHosting` before it changes the route, and the source `moved` after; both wait
  for the batch, and the next batch reads the new state. No cycle: `setHosting` commits before the route is touched.
- **Stopped for a week:** nothing is remembered between batches; both conditions are read again in each.
- **A database under a second id:** route `main`, purge of `c` with the URL of `main`: `own_id_differs` (tested with
  the state `moved` too, where only this check stands between the purge and the live rows).
- **A registry row edited by hand:** needs the hosting state in that database to be wrong as well; one of the two
  alone refuses (the 22 cases of both tables).
- **A connection that comes back as another backend:** see change 2; and the marker `app.tenant_id`, local to each
  transaction, is read on both sides before the database commits, so another backend would be seen even if the driver
  did open one.

Also: the guards (`exports.test.ts`: `copy/purge.ts` is not matched by the scan, so it is rightly not on the list;
`emptyTenant` and `openCopySide` not in the entry; `logged.test.ts`: `DIRECT` and `OPENER`); `MoveSafetyError` carries
ids and states only, no URL; the three sentences in `docs/`; the two `docs/DECISIONS.md` lines of the step. The
report's table "each condition taken away" matches what I saw for the one I tried.

## For the steps that follow (nothing changed for these)

- **TS6DS07d, abort:** the copy engine writes the target as the migrator through `writeTenant`, which does not take
  the tenant's lock. A copy that still runs while the abort empties the target (`expect: 'incoming'`) adds rows behind
  the purge: it would never end, or end with rows left. The abort must know that the copier has stopped first.
- **TS6DS07d:** pass a `signal`: a batch that never gets a lock is tried without an end of its own (the step's
  deviation, recorded). Store `MoveSafetyError.code` in `error`.
- **The window of the design:** between the proof on the platform and the database's `commit` (two statements) a lost
  platform connection frees the route. The tenant's lock is still held there, and a switch has to set the state under
  that lock before it touches the route, so no move can make those rows live in that time. As the brief describes it.
- **A batch longer than 5 s** would let a switch of the same tenant run into its own `lock_timeout` on the route,
  which `changeRoute` (TS6DS07b) reports as `OutcomeUnknownError` although nothing was written. With at most 10,000
  rows a batch and one move per tenant at a time this should not happen; TS6DS12 could measure the longest batch.
- **Replica mode** (the step's decision): no trigger fires while the copy is emptied, the guards of
  `record_type_placements` and `record_type_columns` included. Right for a copy nobody reads; it is one more reason
  why this purge must never be pointed at a live copy.
