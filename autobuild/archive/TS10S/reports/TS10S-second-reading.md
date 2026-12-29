# Second reading of `recordTypeMoves.*` (TS10SS04, TS10SS05, design part 33: 2.13, 4.2, 5.2)

Worktree `/tmp/claude-0/s/470935432419/scratchpad/ts10s` at `558c8e25a`. Read only: no test, server or
database command was run, nothing was changed, and no `autobuild/reports/*.review.md` was opened. What
PostgreSQL does after a lock wait is stated from its documented behaviour and from what the existing tests
are built to observe; I did not execute it.

**Result: no MUST. One SHOULD, in the app the seven procedures pass through (it predates the track).**

---

## Finding 1 (SHOULD): a committed change can be answered 503 "try again"

**Where.** `packages/server-admin/src/app.ts:537` (`if (audit.audited && response.ok) await audit.record();`)
together with `app.ts:305-313` (`app.onError`: `isDbUnavailable(error) ? serviceUnavailable(...) : ...`).

**Sequence.**
1. An owner calls `recordTypeMoves.prepare { tenantId, typeId }` (no row yet).
2. The handler's transaction (`procedures/record-type-moves.ts:35-39`, `80-85`) writes the move row and the
   audit row and commits. The oRPC answer is 200.
3. The app writes the audit row once more, outside any transaction, on the pool (`app.ts:537`). The platform
   database is switched or restarted at that moment: the statement ends with `57P01` (FATAL), or the pool has
   to reconnect and gets `ECONNREFUSED`.
4. The error leaves the route handler, reaches `app.onError`, is not marked "in a started transaction"
   (`packages/db/src/connection-failure.ts:61-75`), so the answer is `503 SERVICE_UNAVAILABLE` with
   `retry-after: 60`.
5. The client tries again as told: `prepare` now answers `422 invalid_state` (the row is `requested`), which
   is the wrong reason for a request that went in. For `confirm`, `cancel`, `retry` and `settingsSet` the
   second call succeeds and leaves a second audit row and a later time for one click.

This is against point 8 of the section of 24 December ("answers 500, never 503 ... a database that cannot be
reached answers 503", meaning nothing began) and against the rule at the head of `connection-failure.ts` ("a
write that may be half done or committed is never presented as try again later"). The planned switch of the
database is the very case 503 exists for, so the window is small but it is the expected one.

**Why the present test does not see it.** `procedures.test.ts:572-577` cuts the connection at the first
statement that names `staff_audit`, which is the one inside the transaction. The repeat after the commit is
never reached with a lost database.

**Smallest repair** (`app.ts:537`; the file is the shared app, so every handler that audits in its own
transaction gains it):

```ts
if (audit.audited && response.ok) {
  try {
    await audit.record();
  } catch (cause) {
    // The change has been answered with success and may be stored: never "try again later".
    throw new Error('staff audit: the write after a successful change failed', { cause });
  }
}
```

`isDbUnavailable` looks at the error itself and never at its `cause`, so this is a 500 without `retry-after`,
and the reporter still gets the cause.

**Test that proves it** (in `procedures.test.ts`, beside "a lost connection is 500 inside a change and 503
before it"; `staffAudit` comes from `../../src/audit.ts`; it fails today with 503 and `retry-after: 60`):

```ts
it('a database lost after the commit is never "try again"', async () => {
  const owner = member('owner', {
    rolePermissions: () => ['recordTypeMoves.manage'],
    audit: async (entry, conn) => {
      if (!conn) db.env = await closedPort(); // the app's repeat, after the handler's commit
      return staffAudit(entry, conn);
    },
  });
  const key = await moveIn('ready');
  const res = await owner.fetch('confirm', key);
  db.env = moves.scratch.env;
  expect(res.status).not.toBe(503);
  expect(res.headers.get('retry-after')).toBeNull();
  expect(await moves.rowOf(key)).toMatchObject({ confirmed_by: owner.staffId });
  expect(await owner.audit()).toHaveLength(1);
});
```

---

## Notes that are not findings against this build

Each was looked at as a possible finding and is either as designed, a recorded decision, or in a file the
track must not edit. They are listed so the coordinator can decide, not to be repaired here.

1. **The item is answered to a role that holds `manage` without `read`.** `ask` in
   `procedures/record-type-moves.ts:80-85` answers the whole item (tenant name, type key, counts, error ids).
   A custom role `['recordTypeMoves.manage']` reads an item by changing it, for example `prepare` with a known
   tenant id and a random type id answers the tenant's name and leaves a `requested` row. Design 4.2 gives
   "the item" as the output of all four with permission `manage`, every such read is an audited change, and
   the seeded roles never hold `manage` alone. No other path reads either table without `.read`.
2. **`updated_at` can go backwards through a report, so a walk can repeat a row.** Migration
   `3300_record_type_moves.sql:211` writes `updated_at = excluded.updated_at`, the start of the report's
   transaction. A report that began before a staff request and wrote after it (it waited for the row lock)
   sets the row's time back from the request's `clock_timestamp()`. A list walk whose cursor lies between the
   two times shows the row on two pages. This is TS10A's function (TS10SS04's brief names the same hazard for
   the staff side and avoids it there); a repair is a new platform migration, not this track's. Separately,
   a row changed during a walk moves to the head and is not on a later page: that follows from the order
   Q33.21 asks for.
3. **`settingsSet` is last writer wins on the whole row** (`store.ts:140-155`). A form opened before another
   staff member switched `autoSwitch` off switches it on again when saved. Design 4.2 gives the input no
   version; both writes are audited with their inputs.
4. **A request made just before a tenant is closed stays in the row.** The closing (`procedures/tenants.ts:361-372`)
   clears nothing, so the reason given for point 2 (an old request acts when the tenant is opened again) also
   holds for "confirm, then close within the 10 minutes". No staff procedure opens a closed tenant today, so
   this has no sequence yet; it belongs to whoever builds the opening, or to TS10B's job.
5. **The read that chooses the refusal is not locked** (`store.ts:233-238`). It could name the wrong reason
   only if the tenant's status changed back to `active` between the two statements; nothing does that today,
   and the section of 24 December allows the read.
6. **A vacuous line in a test.** `procedures.test.ts:440` reads the audit rows of `signedOut` by a staff id
   no request ever carried, so that part of the line cannot fail. The rest of the test does not depend on it.
7. `change` (`procedures/record-type-moves.ts:35-39`) relies on READ COMMITTED and does not name it;
   `handoff_staff_allowed` in `platform-api.ts:631-632` does. No setting in the repository changes the default.

---

## What I checked and found right

**Permission per procedure, as found in the code** (`api-contract-admin/src/record-type-moves.ts:78-108`,
`roles.ts`, registration in `contract.ts:2230` and `procedures/index.ts:232-239`):

| Procedure | Permission | Allowed states (`rules.ts:17-25`, `store.ts:180-212`) | Design 4.2 |
| --- | --- | --- | --- |
| `list` | `recordTypeMoves.read` | all | same |
| `settings` | `recordTypeMoves.read` | n/a | same |
| `settingsSet` | `recordTypeMoves.manage` | n/a | same |
| `prepare` | `recordTypeMoves.manage` | no row, `cancelled`, `reverted` | same |
| `confirm` | `recordTypeMoves.manage` | `ready` | same |
| `cancel` | `recordTypeMoves.manage` | `requested`, `flagged`, `planned`, `created`, `copying`, `ready`, `failed` | same |
| `retry` | `recordTypeMoves.manage` | `failed` | same |

`owner` holds both by definition (`staff-roles.ts:36`), `support` holds `read` only (`roles.ts:54-68`,
migration 3310 adds it to an existing row once and never removes a name), which is Q33.20.

- **No change without `manage`, no read without `read`.** The gate (`gate.ts:105-118`) looks the path up in the
  contract and answers 401, 403 or 404 before the body is validated or a handler runs, so a refusal reveals
  nothing of the data. A path the gate matches is matched to the same procedure by oRPC (the gate needs the
  literal path; an encoded one is 404). A change cannot be sent with GET (oRPC 1.17.3 keeps the strict GET rule
  on), and a foreign `origin` is refused. Nothing else in `packages/server-admin/src`, `apps` or
  `blocks-staff` reads or writes the two tables; the handler file and the store have no `getTenantDb`.
- **Change and audit row are one transaction.** `change` opens `authDb('admin').transaction`; the store's write
  and `context.audit.record(tx, ...)` run on `tx` (`record-type-moves.ts:62-69`, `80-85`). A refused write
  throws inside it (`store.ts:231-238`), so the transaction rolls back and the app writes no row (`app.ts:537`
  needs a 2xx). A failing audit write rolls the change back. The repeat write after a success has the same row
  id and `on conflict do nothing` (`audit.ts:132-148`). `list` and `settings` are the only two names in
  `READ_ONLY_PROCEDURES`. Target `tenant:<id as stored>`, `detail.input.typeId` as sent (decision recorded).
- **Lock order.** A request takes the tenant row `for share` in a CTE (`store.ts:173-174`), then the move row.
  The CTE holds a row mark, so PostgreSQL never folds it into the statement, and it runs before any move row
  is locked under either join order. `record_type_move_report` takes the tenant row `for key share`, then the
  move rows (3300 lines 173-211). Closing updates the tenant row only (`tenants.ts:361-372`). Deletion deletes the
  tenant row and the moves go by the cascade after it (`lifecycle/delete.ts:211`), and it needs a closed
  tenant, whose row a request never locks. The migrator's writes take one move row and no tenant row
  (`packages/db/src/generated/apply.ts:1005`, `1016`). Every writer takes the tenant before the move, and the two
  shared modes do not wait for each other: I found no cycle.
- **After a lock wait.** In `prepare`, PostgreSQL locks the conflicting row, then works out the `where` of
  `do update` and the `set` list on the newest version; the `select` that feeds the insert is not run again.
  The active-tenant condition is in that `select`, and it still holds because the share lock taken there is
  kept to the end of the transaction, which keeps out the closing (an update of a non-key column) and the
  deletion. `for key share` would not have kept the closing out; `for share` is the right mode. In `confirm`,
  `cancel`, `retry` the state condition and `clock_timestamp()` are worked out again on the new row version.
  A second `prepare` of a new type waits for the first one's transaction and is then refused by the `where`.
  The waits on the tenant row, the move row and another transaction's insert are all lock waits, so
  `lock_timeout` (3 s) bounds each.
- **Refusals.** A malformed id or cursor is refused before any query, `''` included
  (`record-type-moves.ts:43-49`, `78`). Unknown and closed tenant give the same `NOT_FOUND`. No row for
  `confirm`, `cancel`, `retry` is `invalid_state` (decision recorded). A lock timeout is a plain 500 with no
  text of the database.
- **Paging on a table that does not change.** The page is ordered `updated_at desc, tenant_id, type_id` inside
  and outside (`store.ts:88-93`), the cursor is the last row of the page with its microseconds from the
  database, and the predicate is strict in exactly that order (`store.ts:77-83`): no gap and no repeat. A
  cursor's time is checked to exist before it reaches PostgreSQL (`keyset.ts`), its ids are cast to `uuid`.
- **What an answer shows.** Ids, the type's short key, counts, times, the tenant's name (design 4.2);
  `last_error` is cut down to a code and UUIDs (`rules.ts:111-129`).
- **Tests.** The racing tests wait until the second connection really waits for a lock (`scratch-moves.ts:155-176`)
  and check both commit and rollback of the holder, so they fail without the share lock, with `for key share`,
  with `excluded.*` times, or without `lock_timeout` (the held-row test would run into its own time limit).
  "a failing audit write takes the change back" fails if the audit row were written outside the transaction.
  The contract test pins the permission of each of the seven; the walking tests cannot write the shared
  settings row (`REFUSED_SETTINGS`) or a move (`'x'` ids, a random tenant).
