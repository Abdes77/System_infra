# TFX1S05 review

## Problem found

1. **Moderate (the same kind of cross-run interference this step was meant to remove).** In
   `packages/db/test/isolation-probe.test.ts`, `afterAll` always ran `dropScratch()` and
   `pg_advisory_unlock`, even when this run never got the file lock. If a second run's
   `beforeAll` gave up waiting for the lock (vitest's 10 s hook limit, for example under load
   beside a slow first run), its `afterAll` dropped the `tenant_selftest` schema and the PREFIX
   roles of the run that held the lock, so that run failed too. It also queued an unlock behind
   the pending lock call, which led to a second hook timeout.
   Shown: a psql session held the lock (`pg_advisory_lock(hashtextextended('packages/db/test/isolation-probe.test.ts', 0))`)
   plus a `tenant_selftest` schema for 25 s while `pnpm test packages/db/test/isolation-probe.test.ts` ran.
   Builder's version: 2 hook timeouts, and the holder's schema was gone (`schema still there: 0`).
   Fixed version: 1 hook timeout, 9 tests skipped, and the schema was kept (`schema still there: 1`).
   **Change:** a `locked` flag is set after the lock is taken. `afterAll` drops the scratch objects
   and unlocks only when the flag is set, and it always closes the connection. No vitest case
   can cover a test file's own hooks, so the check above, run by hand, is the proof. No case,
   expect call, sink or probed schema changed.

## Checked, no change needed

- **Reproductions on the old code (the brief's reviewer steps).**
  - leak: I restored the old `leak.test.ts`, as the superuser planted `tenant_kw2rev.owned`
    owned by a scratch role, and ran the file. Result: `Tests 1 failed | 13 passed`,
    `PostgresError: permission denied for schema tenant_kw2rev`, as the report says. With the
    new file it gave `Tests 14 passed`.
  - probe: I restored the old `isolation-probe.test.ts` and ran it while an `erp_rev_churn` role
    was created and dropped in a loop. It failed 2 of 2 (7 and 6 failed cases), with `app_roles`
    showing the extra role. The new file passed 2 of 2.
  - I then restored both files to the step's versions (plus the fix above).
- **Proof run again:** `node autobuild/steps/tfx1-proof.mjs proof probe --load --exclude isolation-probe.test.ts -- pnpm test packages/db/test/isolation-probe.test.ts`
  printed `probe: 20 runs in a row passed under load (1 background runs ...) (56 s)`.
- **Nothing was narrowed.** Every `probeIsolation` call keeps its defaults, so it still reads
  every `tenant*` schema and every `erp_*` role. Only the before/after snapshot is limited, to
  the setup app roles and the PREFIX roles. The leak scan now reads every table outside
  `tenant` as the superuser, which is wider: RLS and ownership no longer hide rows. It also
  asserts `is_superuser = on`. A table is passed over only on 42P01 or 3F000, and only when its
  oid is gone from `pg_class`. Every sink, label and expect call is kept (`kept` guard).
- **Env stubbing.** `vi.unstubAllEnvs()` in `otherSchemas` removes no other stub: the file stubs
  nothing at file level. `withConn` builds a new connection on each call, so no superuser
  connection stays in use after the scan.
- **Product code** is unchanged, and I agree with "product bug: no". No frozen contract file
  changed. No file was copied (`THIRD_PARTY.md` is not affected). The two `docs/DECISIONS.md`
  lines are added at the end.
- **Commands:** `owned`, `loosen` and `kept TFX1S05` exit 0. `pnpm kpi:k1 --gate` gives
  `K1: 0 leaks (565 cases, 0 failed; ...)` and exits 0. `pnpm verify` ends with `verify: ok`
  and exits 0.
