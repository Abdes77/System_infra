# TS6AS11 review

No changes needed.

I reviewed the diff 0e1124ec..2c700604 and walked the whole route myself, not only the diff: `getTenantDb` → `databaseIdOf` → `openTenantPool` → `databaseUrl` / `credentialOf` → pool (`keepPool`, `provenPool`, `sealedPool`, `poolAfterAuthFailure`) → `inTenantTransaction` / `onDatabase` / `transactionOn` → server `middleware/hosting.ts` and `rpc.ts`. I also read `hosting.enter` / `set_state` (tenant migration 3001), `seal.ts` (`parseKeyRing`, `openSecret`), `databases.mjs` (`set-credential` user check and stdin-only URL) and postgres.js 4.2.0 `pool.end`.

## What I checked

**Repair 1: the key ring is read before the platform call (registry.ts `credentialOf`).**
- If `DATABASE_SECRET_KEYS` is unset or blank, the ring is still an empty list, so a process without the variable behaves as before.
- If the ring is malformed, every sealed lookup now fails with the same `DbEnvError`. Its message holds the entry number only and no key material.
- `cached` does not keep a failed lookup.
- An environment URL is still chosen before `credentialOf` runs, so databases the environment names keep serving.
- `tenantDatabaseIds` now also fails on a malformed ring when a registry row has no credential for the role. Before, the same ring already failed for any row that had one. This is consistent, and its only product callers are the probe tool and `probeIsolation`.

**Repair 2: `forgetCredential` on `DATABASE_MISMATCH` (tenant-db.ts `entering`).**
- It runs only for the refusal of the transaction's own `enter` statement, with the context's `env`, so the cache key (including the ring digest) matches the lookup.
- The refused transaction is still not retried, and `fn` has not run.
- If the URL came from the environment, the call does nothing.
- While a registry row is wrong, it costs at most one platform lookup per refused transaction. That is acceptable.

**Repair 3: `probeIsolation` defaults to `tenantDatabaseIds`.**
- The environment handling is the same as before (`loadDbEnv(role, commandEnv(undefined, env))`).
- In the test environment, the only rows with sealed credentials on the shared platform database belong to `retired` databases (client-functions CF-10, hosting.test case 7), which are not listed. So `isolation-probe.test.ts` cannot pick up a credential it cannot open. I ran it alongside the narrow set and it passed.

**The five points of 5.1.**
- `database_endpoint` uses `session_user`, and `credentialAad` binds the sealed value to its row.
- `hosting.enter` sets and checks only `p_tenant_id`, under forced row-level security. An app role calling it for another tenant can only create the `active` row that the lazy rule would create anyway. It cannot overwrite `moved`, `read_only` or `incoming` rows, and `set_state` has no grant.
- The retry is bounded:
  - only `failure === entered.refusal` of the types Moved / NotHosted is retried;
  - there is one new lookup and a fresh `Entered`;
  - the 28P01 retry happens only while `!attempt.started`.
- No URL or password leaks:
  - registry errors and first-connection errors go through `scrubUrlError`;
  - `DbEnvError` and `SealError` messages carry no value;
  - the log lines carry ids and the role only;
  - `rpc.ts` maps refusals to `TENANT_MOVING` `{ retryAfterSeconds }` and anything else to the generic 500.
- The lazy rule holds as the builder's report describes.

**Pool eviction.** In postgres.js, `end()` refuses a new lease with `CONNECTION_ENDED` before `fn` runs. A pool can be evicted between `openTenantPool` and `begin` only if `TENANT_POOL_MAX` other pools open within the same few microtask turns, because the LRU order keeps the pool just used. It fails closed and never runs `fn` twice. Not a defect.

**Tests.**
- The new `hardening.test.ts` cases each test something real:
  - the mismatch case fails without repair 2;
  - the malformed-ring case gives `UnknownDatabaseError` without repair 1;
  - case 5a gives `['main']` without repair 3;
  - the reseal case really holds the transaction open before commit.
- The keys are built at run time, and scratch databases keep the cases off the shared databases.
- No earlier test was weakened. The only edit to an existing test file is the added case 5a.

**Threat model.**
- The `docs/THREAT_MODEL.md` diff only adds lines: rows HS-1 to HS-6, one per threat the brief names.
- I grepped every test named under "Proof" and each one exists: seal.test "hosting: 8." and rotation cases, registry.test ring and no-leak cases, identity.test "hosting: 10.", and databases.test "the gate of --accepts-new true and --state active" and the reseal cases.
- The `set-credential` user check (`erp_<role>`) and the stdin-only URL that the rows claim are both in `tools/db/databases.mjs`.

**Loops from the TS6AS09 notes.**
- `snapshot.ts`: its deferral to TS6E is the existing DECISIONS line "TS6A plan (review round 1)".
- `records-split.ts`: deferred to TS6B by a new DECISIONS line that gives a sound reason.
- `queue.ts`: deferred to TS6C by a new DECISIONS line, also with a sound reason.
- All DECISIONS lines were appended at the end of the file.

**Open points of earlier reports.** I grepped the TS6AS01 to TS6AS10 builder and review reports for "not changed", "later" and "deferred". Every such point appears in the builder's list with an outcome:
- TS6AS02 review: the missing `platform.tenants(database_id)` index;
- TS6AS04a review, note 2: other tracks keep their own URL scrubbers;
- TS6AS07a review, finding 2: `Retry-After` is matched by request id.

**Scope and rules.**
- No frozen file, applied migration or `round-trips.test.ts` changed.
- Nothing was copied, so no `THIRD_PARTY.md` row is needed.
- There is no duplicate implementation: the repairs reuse `forgetCredential`, `tenantDatabaseIds` and `loadSecretKeys`.
- There is no UI.

## Commands I ran

- `pnpm test packages/db/test/hosting packages/db/test/registry packages/server/test/isolation/hosting.test.ts packages/server/test/request-path/tenant-moving.test.ts tools/db/databases.test.ts packages/db/test/isolation-probe.test.ts`: 18 files and 203 tests passed in 15.4 s. This is the brief's narrow set plus `isolation-probe.test.ts`.
- `pnpm verify`: `Tests 32709 passed | 30 skipped`, `verify: ok in 711.4 s`, exit 0.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (1513 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`, exit 0.
- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 52 frozen files match the manifest and are reviewed`, exit 0.

Frozen contract files changed by the step: none.
