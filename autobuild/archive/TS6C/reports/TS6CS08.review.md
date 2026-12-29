# Review of TS6CS08: the worker and the drain pass follow the registry

One problem found and fixed, one test gap closed. No frozen contract file changed, by the step or by this review.

## Fixed

1. **Medium: one hung credential read stopped every look for up to 5 minutes.** `queueDatabases` reads the sealed credentials after the list. A read that never answers (a connection that died) stayed cached for the 5 minutes of an opened credential, and every later look shared it. Each look then failed after 30 s although the platform answered again: no new database was opened, and a retired one kept its lane.
   - `packages/db/src/queue.ts`: `queueDatabases` gives up on one credential after 10 s (code `TIMEOUT`) and forgets that read, so the next look asks anew.
   - Test: `dispatch-list-hangs:` in `packages/db/test/registry/dispatch.test.ts`. It fails without the forgetting.
   - One line in `docs/DECISIONS.md`.
2. **Low: nothing tested that the drain pass opens a dedicated database with `oneTenant`.** The code was right. The first `drain-live-worker:` case of `packages/jobs/test/registry-databases.test.ts` now asserts it.

## Checked by reading, no change needed

- **Restored copies.** Neither the worker nor the drain opens anything but `main` before a list has answered. A list that answered leaves copies out, also one the environment names, and a retired one.
- **Stale lists.** While the last look failed, a database that is not open is not tried. A lane reopened after its close passes the same gate. The drain uses the cached list (60 s) or, while the platform fails, the last one it read, as the brief says.
- **A cursor that hides a database.** The worker names a database only while its lane is open, not closing, and its heartbeats land. After a clean stop or a crash the note counts for at most 30 s (up to 90 s with a worker clock 60 s ahead, which the brief allows), about as long as the heartbeat row does.
- **`listDatabases({ maxAgeMs })`.** Shared queries, the replaced list after a failure, and a late answer of an older query.
- **Lanes.** Close and reopen in every order, turns that are left or run out, and `stop()` during an opening.
- **Roles.** Both worker entries set the role that reads the registry; `apps` is unchanged.

## Left as it is

- **Low.** An opening longer than 10 s no longer counts among the 8, so more than 8 can be under way when databases hang. The brief says "at most 8". The builder recorded the choice in `docs/DECISIONS.md` but not under `Deviations:`. Without it, eight hanging databases would keep all others closed.
- **Low.** `registry-retired:` counts the connections of `erp_dispatch` only. Pools of `erp_client` and `erp_admin` to a closed database end after 20 s without use (recorded by the builder).
- **Low.** A list or note given up after its time is not cancelled on the platform. It keeps one of the 4 platform connections of the process until it ends. Cancelling needs a change in `platform-api.ts`, which this step may not touch.

## Commands, run on the final code

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS08`: ok; the new test file takes 8.1 s (limit 15 s).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `packages/db/test` with `packages/server-admin/test/cron`: 3220 passed, 0 failed.
- `pnpm test:split packages/jobs/test`: 189 passed, 0 failed.
- The pinned files, `run.ts`, `dispatch.ts`, `sleep.ts` and `apps` are unchanged since the start of the step.
- Not run: the full `pnpm verify` (section 4 of the common file). The builder's `Load:` figures were not measured again.
