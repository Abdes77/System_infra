# KEEPERROLE review: independent tenant-isolation review of 2d9b4ac9f7 (order 1187)

Verdict: approve. The check fails closed in every case tried: no path tells an unsafe role as "safe".
One gap of the order's aim is left (M1); it is no regression and need not block.

## Problems found (nothing changed; this review only reports)

- M1, medium, `packages/db/src/role-safety.ts:35` (and 75) with `packages/server/src/health/facts.ts:99-101`:
  a database that hangs instead of refusing still hides an unsafe role. The named URLs are checked
  without a limit, and `Promise.allSettled` waits for the slowest. Measured: `unsafeReason` against a
  port that accepts and never answers rejects after 30,013 ms (`CONNECT_TIMEOUT`). The readiness
  route's 5 s limit therefore answers `unavailable`, never `role-unsafe`, for as long as the other
  database hangs (every evaluation, the shared running check included); `/api/health` answers the
  reason only after 30 s. One that hangs after sign-in (no answer to the query) has no limit at all.
  The same held before the commit. Repair: give the named URLs a limit below the caller's 5 s (as
  `REGISTRY_CHECK_MS` does for the registry's), or refuse as soon as one answer is unsafe. No test
  covers a hanging database beside an unsafe one.
- L1, low, `packages/db/src/role-safety.ts:35`: slower failure than before. A refused database
  first and a hanging one after it used to fail at once; now start-up exits and `/api/health`
  answers `database-unavailable` only after 30 s. M1's limit repairs it too.
- L2, low, `packages/db/src/role-safety.ts:35`: no cap on connections opened at once: one per
  database, per process, at start-up, every 60 s on `/api/health` and every 15 s on
  `/api/health/ready`. With many tenant databases on one PostgreSQL server and several instances
  this can reach `max_connections`; the answer is then `database-unavailable` or a refused start
  (closed, never "safe"). A cap of a few at a time would do.
- Info, not of this commit: `apps/client/server/index.ts:68-69` and `apps/admin/server/index.ts:35-36`
  log `String(error)` of the driver, which can name host and port (`connect ECONNREFUSED host:port`)
  and a role name (`password authentication failed for user "..."`). No password, no URL. The
  commit changes only which error is chosen (the first in the order of the URLs).

## What was checked and holds

- Unsafe beside unreachable, in either order, client and admin, and the sealed credential of a
  regional deployment with the platform shut: told as the role's reason. An error is told only when
  no role is unsafe; the most serious reason wins across named and listed databases.
- Unfit `APP_REGION`: every named URL is checked (`own` keeps all). Unreadable list: control plane
  keeps the undecided ids; a regional deployment whose list cannot be read has no sealed
  credential to check and answers the platform's error, as before.
- One URL twice: de-duplicated by text among the named ones; a listed one equal to a named one is
  checked twice, harmless.
- Shared running check: key and clean-up unchanged; no unhandled rejection (`allSettled`,
  `checkNamed` catches all); every connection is ended in `unsafeReason`'s `finally`, also after
  the caller's limit passed.
- Answers of both health routes carry only fixed reasons; `db.role_unchecked` stays scrubbed.
- The new tests are honest: on the previous `role-safety.ts` (loaded in place of the new one, tree
  untouched) 5 of the 6 new cases fail with `other: Error: connect ECONNREFUSED`; "the first of them
  is said" passes on both and guards the order. On HEAD 20 of 20 pass. `tsc --noEmit` of
  `packages/db` exits 0.
- No frozen contract file changed (`docs/contracts/tenancy.md` 4.3 untouched; the DECISIONS line is
  there). Nothing copied from elsewhere.

Commands: `pnpm exec vitest run packages/db/test/regions/role-safety.test.ts` (HEAD, and with the
previous source substituted by a scratch config outside the tree).

## Second look: af101f1e2c (`lookAll`, two seconds for the rest, AbortSignal)

Verdict: approve. M1 and L1 are repaired; nothing found that tells an unsafe role as "safe", and
no healthy start is turned into a refusal (the two seconds start only after an unsafe role or an
error of a named database; all healthy, however slow, waits as before; a registry database that
fails is logged and starts no clock). Nothing changed by this review.

- L3, low, `packages/db/src/role-safety.ts:112-114` with `packages/server/src/health/facts.ts:99`:
  the registry look-up before `lookAll` has no short limit (`listDatabases`, the driver's 30 s).
  A platform database that hangs while the list is not cached (60 s), in a regional deployment or
  with a named id other than `main`, keeps the role check from starting within the caller's 5 s:
  readiness says `unavailable`, not `role-unsafe`. As before the commit.
- L4, low, `packages/db/src/role-safety.ts:35,52`: an unsafe role that answers more than two
  seconds after another named database failed is dropped and the error is told
  (`database-unavailable`, not cached, asked again); one that answers between 2.5 s and 5 s beside a
  hanging one passes the readiness limit (answer + 2 s + 0.5 s). Softer, never "safe".
- L5, low, `packages/db/src/role-check.ts:65` with `packages/server/src/routes/health.ts:90-93`:
  a dropped connection that was still opening stays with the driver for 30 s. `database-unavailable`
  is not cached, so `/api/health` calls one after another leave up to about 12 such sockets per
  hanging database and process (30 s / 2.5 s), where the shared 30 s check left one. Bounded.
- Nit, `packages/db/src/role-safety.ts:123-124`: a registry look whose `databaseUrl` answers after
  the abort still opens a connection (an aborted signal fires no event); it ends by its own 3 s.
- Holds: `failed` is chosen before the abort, so no abort error is told; a late answer inside the
  last half second still counts; `all` and every look catch, so no rejection is left unhandled;
  both timers are cleared and `hurry` sets none after the race; the listener is removed.
- Tests: 25 of 25 on HEAD; on 2d9b4ac9f7's `role-safety.ts` (substituted outside the tree) the five
  new cases fail by time-out, so they are red on the version read before.
