# TOAUS01 review

No changes needed.

This was an independent review. I formed my findings from the brief and the diff `17351f74..b71b0259` before I read the builder's report.

## What I checked

- **Tenant table `tenant.integration_oauth` (3740):** the primary key is `(tenant_id, connection_id)`, with `tenant_id` first. There is no foreign key, and the table goes through `tenant_fn.protect` (RLS enabled and forced, which the test asserts). Every check in the brief is present: flow, `cardinality(scopes) <= 100`, the failed-code pattern when not null, and `version >= 1`. The `(tenant_id, expires_at)` index is there. `connected_at` is nullable with no default, so a row that holds only a lease cannot read as connected. A case asserts that a new row has null `connected_at`. No column holds a token. The Drizzle schema matches the migration.
- **Platform table `platform.oauth_states` (3741):** it stores only `state_hash`, which the check limits to 64 lower-case hex, and the sealed `code_verifier_box`, which the check limits to a jsonb object of at most 2048 bytes. No column holds a state or a verifier in clear. The database cannot prove a box is sealed; the server-side sealing comes in TOAUS04/05.
- **Definer rules:** all three functions are `security definer`, owned by erp_migrator, with `search_path = pg_catalog, platform, pg_temp`. Every type in the bodies is schema-qualified, including `'10 minutes'::pg_catalog.interval` and `pg_catalog.int4`. Execute is revoked from public and granted by name to `erp_client, erp_admin`. The test checks owner, config, grants and that public holds no grant. erp_client gets 42501 on the table for every verb.
- **put:** it locks the tenant row with `for no key update` and requires `status = 'active'`, else `TENANT_NOT_FOUND`. Its delete and count are both limited to `p_tenant_id`. Because the lock covers the tenant row, two puts for one tenant run one after the other, so the 20-row limit holds under concurrency. A repeated hash raises 23505, which rolls back the expiry delete in the same call. That means the K1 swapped call (B's tenant id with A's hash) changes nothing of B, even after B's state expires.
- **take:** a single `delete ... returning` is joined to `platform.tenants` with status `active`, with `created_at > now() - 10 minutes`. A concurrent second take waits on the row lock, re-checks, and finds no row, so only one take gets the row. The test covers this both with a held transaction and with six parallel connections. An expired row, or one whose tenant is not active, is deleted and nothing is returned. The 10-minute boundary is consistent with put (`<=` deletes, `>` answers), and a case tests exactly 10 minutes.
- **peek:** it is a `stable` select with the same join and the same age rule. It does no delete or update, and a test shows the rows are unchanged after it.
- **Restore and deletion:** `integration_oauth` is `keep` in `TENANT_TABLES`, and the keep count goes from 21 to 22. That count change is an update for the new table, not a weakened test. `platform.oauth_states` is `keep` with the brief's reason. `deleteTenant` removes the tenant's states before the tenant row (the foreign key has no cascade), and an export-delete case proves B's states are unchanged.
- **K1 and CF-8:** each of the three functions has an entry in the K1 test inputs and in `SURFACE` under CF-8. `world.ts` stores one state per tenant, with the sentinel in its box, and fingerprints the table. Peek and take receive the text `k1-state-<id>` rather than a hash. That is the only sound choice: the hash is a bearer value, so a swap that produced B's real hash would leak by design. DECISIONS records this. Peek, take and expiry for a tenant's own hash are covered in `oauth-tables.test.ts`. The CF-8 row of `docs/THREAT_MODEL.md` changed by added words only (checked with a word diff), and its reasoning holds. The "impact" text admits that erp_client can fill another tenant's 20 slots for ten minutes, the same trust in the tenant id as `inbox_route_claim`.
- **Reuse (rule 15):** main has no other OAuth state table or code. Both DECISIONS lines the brief requires are at the end. Nothing was copied, so `THIRD_PARTY.md` needs no row.
- **Files outside "Owns":** `packages/db/src/contract.ts` gets the `PlatformApi` methods, `OAuthState` and the `OAUTH_STATE_LIMIT` code, which the brief's interface requires to live there. `packages/server/test/isolation/world.ts` gets the planted state and the fingerprint, which the K1 entries need. Both are wiring, and both are declared as deviations.
- **Frozen contract files:** none changed.

## Commands run

- `pnpm db:migrate` twice, and twice with `--target test`: ok. `pnpm check:migrations`: 95 files ok.
- `pnpm test` on oauth-tables, db/security, tenant-tables, client-functions, isolation/platform-api, restore/outside, export-delete and isolation/tables: 12 files, 768 tests passed.
- `pnpm test:contract` on client-role and platform-api: 1018 passed.
- `pnpm verify`: exit 0 (`verify: ok in 854.1 s`, 32457 tests passed).

## Other

- As the brief asked, I appended the TOAUS01 row to `autobuild/FABLE_OWED.md`.
