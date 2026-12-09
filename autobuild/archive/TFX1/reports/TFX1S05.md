STATUS: DONE
No real isolation hole and no real leak: both causes are in the tests (cross-file interference on the shared cluster), the product code is unchanged.

## isolation-probe.test.ts

**Reproduction (old code).**
`node autobuild/steps/tfx1-proof.mjs proof probe-old --runs 50 --load --exclude isolation-probe.test.ts -- pnpm test packages/db/test/isolation-probe.test.ts`
→ `probe-old: FAILED: ... run 37 of 50: exit code 1` (36 passes, then 1 failure). Messages: `PostgresError: schema "tenant_selftest" already exists` (beforeAll of the planted cases), and for "finds no defect as client/migrator with the defaults" and "probes only the databases it is given": `AssertionError: expected { main: { catalog: ... } } to deeply equal ...` with the snapshot showing 19 relations, 5 `isoprobe_erp_test_*` roles and a `leaky` row that the clean cases' `before` did not have.
Second reproduction (the cause in a plain full run), old code: a loop that runs `create role erp_gone_grantee_restore` / `drop role` as the superuser (what `tools/backup/test/restore.test.ts` does) while `pnpm test packages/db/test/isolation-probe.test.ts` ran 3 times: 3 of 3 failed (7, 5 and 6 failed cases), each time only `expect(await snapshot()).toEqual(before)` with `"app_roles": "erp_admin…,erp_client…,erp_dispatch…,erp_gone_grantee_restorefalsefalse,erp_migrator…"` against the list without it.

**Cause.** The file compares cluster-wide state that other runs change. (1) A second copy of the file ran at the same time: the proof's `--exclude` does not reach vitest `projects`, so the load also runs this file (`vitest list --filesOnly packages/db/test --exclude '**/isolation-probe.test.ts'` still lists it), and so does any second `pnpm test` on the cluster; both use the one `tenant_selftest` schema and PREFIX roles, so one run's planted defects show in the other's "clean" cases, its snapshot and its `create schema`. (2) The snapshot read every `erp_*` role and every row of `pg_db_role_setting` of the cluster, and `tools/backup/test/restore.test.ts` makes and drops `erp_gone_owner_restore` / `erp_gone_grantee_restore` during a full `pnpm test`.

**Change** (`packages/db/test/isolation-probe.test.ts`). (1) The file holds a session advisory lock, `pg_advisory_lock(hashtextextended('packages/db/test/isolation-probe.test.ts', 0))`, as the local superuser from its first hook to its last; a second run waits on the lock until the first has dropped its scratch objects (it waits for the event, nothing else). (2) The snapshot's `app_roles` and `role_settings` are scoped to the roles this run owns: the four app roles of `pnpm db:setup` and the PREFIX scratch roles (and to settings of this database or of all databases). The probe itself is untouched: every case still probes with its defaults (every `tenant*` schema, every `erp_*` role), no schema or role list of a `probeIsolation` call was narrowed, and every case and expect call is kept (the `kept` guard passes). With the fix the role-churn loop gives 3 of 3 passes, and two copies of the file started together both pass.

**Product bug:** no.

**Proof:** `node autobuild/steps/tfx1-proof.mjs proof probe --load --exclude isolation-probe.test.ts -- pnpm test packages/db/test/isolation-probe.test.ts`
→ `probe: 20 runs in a row passed under load (1 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/db/test/isolation-probe.test.ts (65 s)`

For TFX1S08: the probe file failed when another run of itself (a second `pnpm test`, or the proof's load, whose `--exclude` does not reach vitest projects) planted the same scratch schema, or when another file made a temporary `erp_*` role during its snapshot; it now serializes its own runs with a session advisory lock and compares only the roles it owns.

## connectors/leak.test.ts

**Reproduction (old code).**
`node autobuild/steps/tfx1-proof.mjs proof leak-old --runs 50 --load --exclude leak.test.ts -- pnpm test packages/server/test/connectors/leak.test.ts`
→ `leak-old: 50 runs in a row passed under load (3 background runs ...) (413 s)`: the window is too narrow for 50 runs of the foreground file. The failure showed in the load of the proofs on this machine (`.tmp/tfx1-load.out`, the full server and db suites, four times, e.g. line 346): `FAIL packages/server/test/connectors/leak.test.ts > KW2 secret leakage > 0 occurrences in every sink, each encoded form included` / `PostgresError: permission denied for table owned` at `otherSchemas` (leak.test.ts:298, called from :1105).
Forced reproduction on the old code: a schema `tenant_kw2demo` with a table owned by a scratch role `kw2demo_owner` (what the probe plants as `tenant_selftest.owned`), then `pnpm test packages/server/test/connectors/leak.test.ts` → exit 1, `Tests 1 failed | 13 passed`, `PostgresError: permission denied for schema tenant_kw2demo`.

**Cause.** The last case's scan of every table outside `tenant` read as `erp_migrator`. While `isolation-probe.test.ts` runs in the same suite, `tenant_selftest.owned` belongs to its scratch role `isoprobe_*_owner`, which grants the migrator nothing, so the scan's `select` is refused. Not a late asynchronous write: the fake's files are awaited and the reporter is called before the answer.

**Change** (`packages/server/test/connectors/leak.test.ts`). `otherSchemas` reads as the local superuser (`unsafeDbEnv('superuser')` stubbed over the CLIENT_* URLs for the scan, then `withConn('client', …)`, as `request-path.test.ts` does), and asserts it is the superuser (`is_superuser = on`). It still reads every table of every schema but `tenant`, now including the ones owned by other roles and the rows RLS hid from the migrator (wider, not narrower). A table another file drops between the listing and its read (SQLSTATE 42P01 or 3F000) is passed over only once the catalog no longer has its oid; any other error still fails. Every sink, label, table name and expect call of the last case is kept (the `kept` guard passes). With the fix, the forced reproduction passes.

**Product bug:** no.

**Proof:** `node autobuild/steps/tfx1-proof.mjs proof leak --load --exclude leak.test.ts -- pnpm test packages/server/test/connectors/leak.test.ts`
→ `leak: 20 runs in a row passed under load (2 background runs of pnpm test packages/server/test packages/db/test): pnpm test packages/server/test/connectors/leak.test.ts (163 s)`. The load's own copies of both files did not fail during either proof.

For TFX1S08: the leak suite failed when its scan of every table outside `tenant` ran as `erp_migrator` while the isolation probe had planted a table owned by a scratch role; the scan now reads as the local superuser, so it sees more, and it passes over a table only when that table is gone from the catalog.

## Done when

- `pnpm verify` → `verify: ok`, exit 0 (node test run: Duration 295 s).
- Each failure shown on the old code: see the two Reproduction paragraphs above (commands, runs, failures, messages).
- Both proofs print `20 runs in a row passed under load` (summary lines above).
- `node autobuild/steps/tfx1-proof.mjs owned TFX1S05 && … loosen TFX1S05 && … kept TFX1S05` → `owned: every changed file of TFX1S05 is within its paths (4 files)`, `loosen: no added line waits a fixed time, waits longer, retries or skips (TFX1S05)`, `kept: every case, title and expect call of packages/db/test/isolation-probe.test.ts, packages/server/test/connectors/leak.test.ts is still there`; exit 0.
- `pnpm kpi:k1 --gate` → `K1: 0 leaks (565 cases, 0 failed; tenant tables covered 21 of 21; tenant procedures covered 50 of 50; tenant jobs covered 1 of 1)`, exit 0.

Rule 14: no generic code was needed; nothing searched or added, no dependency.

Deviations:
- The leak scan reads as the local superuser rather than the migrator (recorded in docs/DECISIONS.md). It uses only existing seams (`unsafeDbEnv`, `withConn`); `postgres` is not a dependency of packages/server.
- I could not stop a second copy of the probe file by giving it its own scratch schema, because its clean cases must keep reading every `tenant*` schema. Its runs are serialized with an advisory lock instead (recorded in docs/DECISIONS.md).
- A finding for the chain session: the proof's `--exclude` does not take effect because vitest `projects` ignore the CLI exclude, so the load also runs the file under proof. I did not change `tfx1-proof.mjs` (frozen).

Other flaky tests seen in the load (out of scope, named for the chain session): `packages/server/test/security/F-14-logo-only.test.ts` (test timed out in 5000 ms), `packages/server/test/support/support-signin.test.ts` "is audited with the user and the staff member" (timeout), a jobs.overview case "has the shape of jobs.overview and counts a waiting job, an active job, a due pointer and an open failure", and `packages/db/test/ping.test.ts` (TFX1S02's).

Skipped: none.
