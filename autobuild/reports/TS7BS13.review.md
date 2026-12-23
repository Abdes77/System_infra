# TS7BS13 · review

## Found and fixed

1. **Medium: a regional app could go down for databases that do not answer** (`packages/db/src/role-safety.ts`, `checkClient`). The brief says no app stays down for one. The registry's databases were checked one after the other with 3 seconds to connect each, and no limit on the answer:
   - two that do not answer took 6 seconds, longer than the readiness route's 5, so it answered `unavailable`;
   - one that lets the client in and then stays silent was waited for without end, at start-up and in the health routes.

   Now each gets 3 seconds for connecting and answering together (`REGISTRY_CHECK_MS`), and they are checked side by side, one connection to each. An unsafe role on any of them still refuses; the most serious reason wins. This departs from the brief's "one by one"; the reason is in docs/DECISIONS.md (`- TS7BS13 review: `).
   New test: "several that do not answer take no longer than one, and hide no unsafe role". With the code as it was it hung to its 60 second limit; with the fix it passes.
2. **Low: a stale comment** (`apps/worker/src/main.ts`): it said the worker always refuses to start without the queue's URL. In a regional deployment it waits.

## Left as it is

- One sealed credential of a served region that does not open makes the whole list of that region fall back to the environment's ids (the brief's rule; `tenantDatabaseIds` may not change here). In North America, which names no tenant URL, that means until it is repaired: no feed expiry on any of its databases, and no role check of the others, so an unsafe role on `na1` is not seen while the credential of `ca1` is broken. One line `regions.list_failed` tells it. TS7BS16b or TS7BS19 should decide whether one bad credential may be left out alone.
- With an unreadable list the dispatcher opens every dispatch URL its environment names, unguarded. The brief accepts it, and docs/DECISIONS.md says an environment must not name another region's.
- A dispatch URL whose id has no registry row is left out in a regional deployment without a log line. That matches the guard of TS7BS12; For docs: RUNBOOK should say to register the database first.

## One minute of each cron

- **EU.** Drain: with only `main` named no list is read; with more, `databases_list` on the platform, then only served ids are opened. Sweep: `sweep_region_tenants('eu')`, and every client pool passes the guard. `feed-expire`: `tenantDatabaseIds({ region: 'eu' })`, so no credential of `na` or `ca` is asked for. The only statement that could reach North America is the dispatcher's, when the list is unreadable and the environment names `na1`.
- **North America.** Drain: `databases_list`, then `na1` and `ca1`. Sweep: tenants of `na` and `ca`. Feed: the same two databases. Cursors end in `.na`. It reaches the platform database in the EU (list, credentials, cursors, sweep, billing), by design until TS7E, and nothing of the tenant database `main`. The same exception holds if its environment names a dispatch URL of `main`.

## Also checked

The admin role still gets every id; `assertSafeDbRole('admin')`, `tenantDatabaseIds`, `packages/server-admin` and the existing test files are unchanged; no frozen contract file changed; no file was copied from elsewhere; no second implementation of a list or of the role check was found; log lines hold no URL, password or `APP_REGION` value.

## Commands

- `pnpm test` over `packages/db/test/regions`, `packages/db/test/role-safety`, the exports and queue tests, `region-databases`, `drain` and `worker` of packages/jobs, and `regions`, `isolation/regions`, `feed`, `health` and `background/cron-drain` of packages/server: exit 0, 37 files, 417 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm check:selftest`: exit 0, both new fixtures fail as expected.
- Not run, as the brief says: the full `pnpm verify` and `kpi:*`.
