# TS6DS06b · review

No changes needed.

Nothing was changed, so no second full `pnpm verify` was run; the builder's run is the one that counts.

## What was run

- `pnpm test packages/db/test/copy packages/db/test/write-path packages/db/test/hosting packages/db/test/reporting`:
  exit 0, 409 of 409 tests in 28 files.
- `pnpm test:replica`: exit 0 (the builder had not seen the exit code itself), 7 of 7 tests, `replica: stopped`.
- A probe test in scratch databases, removed afterwards, for what the step's tests do not cover:
  - `plantMove` with the environment of `scratchMulti` works: tenant, move row, worker row in `b`, `setState`,
    `setHosting`, and `reportingCopySees` answers `yes` there.
  - A lane whose backend ends while `setHosting` waits for the lock: it rejects at once with `57P01` and is not
    tried again; `select 1`, `begin` and `commit` sent together afterwards are all refused (`CONNECTION_CLOSED`).
  - A backend that ends with no pause before the next statement: `writeTenant` rejects, the lane stays closed.
  - After `close()` the lane refuses every statement.

## What was read and found right

- **Lanes** (`open.ts`): checked in the source of the installed driver (postgres 4.2.0). A statement of a reserved
  connection only goes to that connection, and is refused once it is closed or released; no path sends it to a new
  one. All lanes open or none stay. The URL parser's own error, which holds the URL, never gets out.
- **Rows** (`rows.ts`): each update writes its own columns and keys; the guards on the state and on
  `abort_requested` are in the update itself, not in a read before it.
- **Hosting state** (`hosting.ts`): same lock key as `hosting.enter`, also for an id in upper case; the lock comes
  before `hosting.set_state` in one transaction and ends with its commit. Only `55P03` is tried again. An abort
  after the lock was taken rolls back. The waits stay under 60 s in all.
- **Reporting copy** (`reporting-copy.ts`): `yes` only for the two refusals with SQLSTATE `P0001`; another
  database's address gives `DATABASE_MISMATCH` and so `behind`. A late answer leaves no connection and no unhandled
  rejection. `endReportingPools` in `tenant-db.ts` does what it did before.
- **Tests**: they assert the outcomes of the brief on real backends and a real standby; none was weakened. The
  line in `exports.test.ts` is the one the brief names.
- No frozen contract file changed, nothing was copied from elsewhere, no stub, no secret, no work of a later step.

## For later steps (no fault of this one)

- TS6DS07a and TS6DS07b: the builder's two findings hold by the code. The platform connection that keeps
  `erp:move:<id>` needs `reserve()` too, and `reportingCopySees` without the client's URLs in `env` always answers
  `behind`, so the window would never open: the runner should check for them at its start.
- TS6DS07a: `openCopySide` takes a sealed credential from the cache of `registry.ts` (5 minutes) and, unlike
  `openTenantPool`, does not read it again after `28P01`. After a rotated password a run may fail to open its lanes
  for that long.
