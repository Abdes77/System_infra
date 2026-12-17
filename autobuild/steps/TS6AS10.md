# TS6AS10 · Isolation cases of the hosting check and the registry

## Outcome

The ten attack cases of design part 30, 5.1 exist, pass, and are counted by K1. Each case has at
least one test whose title starts `hosting: <n>.` (n = 1 to 10, as 5.1 numbers them); the
earlier steps wrote most of them at SQL level (enter.test.ts: 1 to 6; functions.test.ts: 7;
seal.test.ts and no-leak.test.ts: 8; placement.test.ts: 9; identity.test.ts: 10; retry.test.ts:
1). This step adds what goes through the client API in
`packages/server/test/isolation/hosting.test.ts` (the K1 suite folder; titles `hosting: …`) and
fills every gap it finds:

- `hosting: 1.` a tenant with a `moved` row is refused for a read and a write through real
  procedures (`TENANT_MOVING`, 503), and nothing of tenant B is in any answer. The file builds
  **two light tenants of its own** with `seedTenant` and `signInAs` of packages/server/src/testing.ts
  and calls them through `testApp()`, as packages/server/test/request-path/tenant-moving.test.ts
  does; never `createWorld` of world.ts (it builds a whole world per file and would break the
  track's test-time budget). Set hosting rows only for these tenants with `hosting.set_state` as
  the migrator;
- `hosting: 3.` `incoming` and `restored` refuse every procedure of a tenant;
- `hosting: 4.` `read_only` refuses every change procedure and serves the read procedures;
- `hosting: 5.` a read procedure of a tenant without a row inserts none; the first change inserts
  `active`;
- `hosting: 6.` and `hosting: 7.` SQL run as `erp_client` (the attacker of the suite runs SQL as
  `erp_client`, as client-functions.test.ts does) cannot read `hosting.tenants`,
  `hosting.settings`, `platform.database_credentials`, cannot call `hosting.set_state`, and
  `database_endpoint` gives only the client's own row; `hosting.enter` called with tenant B's id
  by A's session changes nothing B can see (a read inserts nothing; a write with a wrong database
  id is refused before any row);
- `hosting: 2.` a routed id that is not the database's own answers the internal error and logs
  `db.mismatch` with ids only (through the test seam of TS6AS07's test, or a registry entry in a
  scratch database);

and maps each of the ten cases to its test titles in the report (a table: case, file, title).
Keep the new file fast (report its wall time; the track's new files have 90 s together, checked
by the gate's `ts6a-checks.mjs testtime`). Where
a case fails, repair the product code (each repair with its test) in the file of the step
that owns it; never loosen a test.

## Read

- docs/design/part-30.md 5.1 (the ten cases and what the reviewer must check)
- packages/server/src/testing.ts (`seedTenant`, `signInAs`, `testApp`), packages/server/test/request-path/tenant-moving.test.ts (TS6AS07), packages/server/test/isolation/client-functions.test.ts lines 1-40 and one case of it
- the tests of the earlier steps: packages/db/test/hosting/*.test.ts, packages/db/test/registry/*.test.ts, packages/db/test/migrate/identity.test.ts, packages/server/test/request-path/tenant-moving.test.ts
- tools/kpi/k1.mjs lines 1-60 (what K1 counts)

## Owns

- packages/server/test/isolation/hosting.test.ts (new)
- added cases in the earlier steps' test files where a case is missing there
- repairs in product files of TS6AS01 to TS6AS08, each named in the report; a SQL repair is a new additive migration numbered 3003 to 3009

## Do not change

- packages/db/test/contract/**, packages/server/test/contract/** (frozen)
- packages/db/test/hosting/round-trips.test.ts (KDB1)
- every existing case of packages/server/test/isolation (only added cases)

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/hosting.test.ts packages/db/test/hosting packages/db/test/registry packages/db/test/migrate/identity.test.ts --reporter=json --outputFile=.tmp/ts6a-cases.json` passes and `node autobuild/steps/ts6a-checks.mjs cases .tmp/ts6a-cases.json` exits 0 (the narrowest run; the gate runs `pnpm verify` and the probe on its report: a case counts only when its test passed, never when skipped or conditional)
- `pnpm kpi:k1 --gate` exits 0 (0 leaks, every tenant table and procedure covered; in the background) and `pnpm kpi:k2 --gate` exits 0 (the gate runs both)
- the report holds the table of the ten cases

## Out of scope

The hardening review of the whole route (TS6AS11); the move tool (TS6D).

## Review (independent, Opus at high; owed a Fable second look)

Check each of the ten cases against 5.1: does its test really attack (another tenant's id, a
stale route, a wrong database id, a role reading another role's row) and would it fail if the
guard were removed? Check that no case was written so that it passes without the guard, that
the shared world is left as found, and that K1 counts the new cases. Run the narrowest tests
yourself and say which. A duplicate of existing code
is a MUST finding.
