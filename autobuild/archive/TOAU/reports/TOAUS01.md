STATUS: DONE

TOAUS01: tenant table `tenant.integration_oauth` (migration 3740) and platform table `platform.oauth_states` (migration 3741). The migration also adds the definer functions `platform_api.oauth_state_put`, `oauth_state_peek` and `oauth_state_take`. All three are granted by name to `erp_client` and `erp_admin`. They are wired into Drizzle, `platformApi()`, the restore manifest, tenant deletion, the K1 isolation registry and the CF-8 row of the threat model.

Attempt 2: I kept the code from attempt 1. Attempt 1 failed only because protected paths had changed, and the orchestrator has restored them. In this attempt I edited no protected file. `git status --short` over every protected path (`packages/*/test/contract`, `docs/contracts`, `tools`, `CLAUDE.md`, `docs/REQUIREMENTS.md`, `docs/OPEN_QUESTIONS.md`, `docs/README.md`, `docs/plan`, `docs/design`, `autobuild/archive`, `autobuild/specs`, `e2e`, `playwright*.ts`, `apps`) prints nothing. I ran every check again on this tree.

## Done when

- `pnpm verify` exits 0. Full run: `Test Files 889 passed | 17 skipped (906)`, `Tests 32457 passed | 30 skipped`, `verify: ok in 901.8 s`, exit 0.
- `pnpm db:migrate && pnpm db:migrate`, and the same with `--target test`: every run printed `migrate: ok, 0 file(s) applied` (3740 and 3741 were already applied to both databases). `pnpm check:migrations` printed `migrations ok: 95 migration files`.
- `pnpm test packages/db/test/oauth-tables.test.ts` passes. It was part of the combined run below (12 files, 768 tests passed). It has a case for each item in the brief:
  - the checks refuse each bad value: flow unknown or empty, failed code with capitals, a dash, empty or 61 characters, 101 scopes, version 0, a state hash that is not 64 lower-case hex, a box that is not an object or is over 2048 bytes
  - `TENANT_NOT_FOUND` for an unknown or closed tenant
  - a 21st live state raises `OAUTH_STATE_LIMIT`; other tenants' states are not counted
  - put removes only its own tenant's states older than 10 minutes
  - peek answers a fresh row (tenant, connection, box) and leaves it in place
  - take answers a row once, then nothing
  - a row with `created_at` set back 11 minutes (as the migrator, no sleep): peek answers nothing; take deletes it and answers nothing
  - peek and take answer nothing once the tenant's status is no longer active (status set as the migrator)
  - two parallel takes: exactly one gets the row
  - a null `connected_at` is accepted, and a new row is not connected
  - the primary key starts with `tenant_id`; no foreign key; the expiry index exists; the table is protected
  - tenant B can neither see nor write tenant A's rows
  - the functions are security definer with `pg_temp` last; `erp_client` gets 42501 on `platform.oauth_states` for every verb
- `pnpm test packages/db/test/security packages/db/test/tenant-tables.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete/export-delete.test.ts` passes. I ran it in one command together with `oauth-tables.test.ts` and `tables.test.ts`: `Test Files 12 passed (12)`, `Tests 768 passed (768)`.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts` passes: `Test Files 2 passed (2)`, `Tests 1018 passed (1018)`.
- `pnpm test packages/server/test/isolation/tables.test.ts` passes (it was in the 12-file run above). I did not run `pnpm kpi:k1 --gate` or `pnpm kpi:k4 --gate`; the gate runs them, as the brief says.
- The two DECISIONS lines are at the end of `docs/DECISIONS.md`: "reuse existing hashed one-time token pattern of platform.handoffs" and "reuse existing secret box (… sealSecrets)". A third TOAUS01 line explains the K1 inputs.

## Deviations

- `packages/db/src/contract.ts` is not under Owns. `PlatformApi` and the `PlatformErrorCode` union are declared there, so I added the three methods, the `OAuthState` type and the error code `OAUTH_STATE_LIMIT` in that file. It is source, not a frozen contract test.
- `packages/server/test/isolation/world.ts` is not under Owns either. Without it the K1 registry entries prove nothing, so it now does two things:
  - stores one state per tenant under SHA-256 of `k1-state-<tenant id>`, with the sentinel in its verifier box;
  - fingerprints `platform.oauth_states` per tenant.
- `packages/db/test/tenant-tables.test.ts`: the count of keep tables goes from 21 to 22 for the new keep table, and it now also asserts `integration_oauth` is keep. This updates the test for the new table; it does not loosen it.
- K1 inputs for peek and take: a state hash (64 hex digits) cannot carry a swapped id. Their K1 argument is therefore the text `k1-state-<id>`, which matches no stored hash and so proves nothing is answered or consumed. The own-hash cases are in `oauth-tables.test.ts`. The third DECISIONS line records this.

## Skipped

- None. This step has no live check.

## Rule 14/15 search

No search was needed: these are platform tables and definer functions. The step reuses the existing hand-off hashed-token pattern and the existing secret box, as the DECISIONS lines say. Nothing was ported or copied.

## UI deferred

- None.
