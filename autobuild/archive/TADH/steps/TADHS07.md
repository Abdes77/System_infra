# TADHS07 · Manager table, its functions, the two staff permissions (migration 4101)

## Outcome

One row per platform can hold our manager credential, sealed or on its way in; a lease lets one process at a
time work on it, and a new credential always beats an old refresh. The staff permissions
`advertising.read` and `advertising.money` exist in code, catalog and the `support` row.

## Read

- packages/db/migrations/platform/4100_ads_pace.sql and TADHS06's lines in platform-api.ts, contract.ts,
  schema/platform.ts, client-role.extras.json, isolation-inputs/platform-api.ts (follow them)
- docs/HOWTO.md: "How to add a definer function", "Add a staff permission"
- packages/db/migrations/platform/1205_fleet_staff_permissions.sql; packages/api-contract-admin/src/roles.ts
- packages/db/test/platform/staff-roles.test.ts lines 1 to 60 and 137 to 245;
  packages/api-contract-admin/test/contract.test.ts, "staff roles"; apps/admin/test/staff-catalog.test.ts
- autobuild/SPEC.md: Q41.410 and Q41.411 (who writes and reads the row)

## Owns

- packages/db/migrations/platform/4101_ads_managers.sql, packages/db/test/ads-managers.test.ts,
  packages/db/test/ads-managers-lock.ts (new)
- added lines in the same shared files as TADHS06 (without outside.ts and delete.ts: no tenant column)
- packages/api-contract-admin/src/roles.ts and test/contract.test.ts; packages/i18n/locales/en.json and
  ar-XB.json; packages/db/test/platform/staff-roles.test.ts
- docs/DECISIONS.md: one line per choice, `- TADHS07: <choice and why>`, at the very end under `## Final build, track TADH`
  (add the heading if missing); older lines are not touched

## Do not change

- packages/db/test/contract/** and 4100_ads_pace.sql.
- oauth-golden.json, oauth-golden.test.ts and body-limit.test.ts in packages/server/test/connectors/, and
  packages/egress/test/body-limit.test.ts (TADHS02): the specification of "nothing changed".
- `connectors/registry.ts`, `connectors/call.ts`, `inbox/**`, `routes/inbox-*.ts` and `billing/` of packages/server/src,
  `templates/crm/**`, `tools/checks/no-crm-code.mjs`, `packages/ads*` (other tracks work there).

## The contract (autobuild/SPEC.md, word for word)

**Q41.408 Manager table, migration `4101_ads_managers.sql`.** `platform.ads_managers (platform
text primary key, external_id text, billing_id text, box jsonb, inbox text, expires_at,
lease_until, state text, last_error text, set_by uuid, verified_at, check_requested_at)`, plus
`created_at`, `updated_at`. `inbox`, `verified_at` and `check_requested_at` are additions
(Q41.410, Q41.411). `state` is `received`, `ready` or `failed`. `last_error` holds a code of a
closed list. Functions, client role only: `ads_manager_get(p_platform)` returns the row with the
sealed `box` and the encrypted `inbox`, never a plain value;
`ads_manager_lease(p_platform, p_seconds)` returns the new `lease_until`, or null while another
holds it;
`ads_manager_store(p_platform, p_lease_until, p_box, p_expires_at, p_state, p_last_error)` writes
only while `lease_until` is still the given one, empties `inbox` and ends the lease. Setting a new
credential ends any lease, so a refresh of the old one can never overwrite the new one.

**Q41.413 Staff permissions.** `advertising.read` and `advertising.money` in `STAFF_PERMISSIONS`,
at the end, in this order. `owner` has all; `support` gets `advertising.read`, idempotently, in
`4101`, as `1205_fleet_staff_permissions.sql` does. TADY adds the same two, with the same labels
and the same grant (its `4106`); the later merged keeps one line each, and both grants may run.
Labels, unless TADY is merged first (then TADY's stand): `advertising.read` "Read advertising",
"See manager accounts, advertising funds and fees."; `advertising.money` "Manage advertising
money", "Set manager credentials, fees and refunds." `advertising.manage` is not added: no
procedure of this track names it, so TADS adds it.

Settled here:

- **The permissions are added in this step, not in TADHS08**: the grant to `support` in 4101 and
  `STAFF_ROLES.support` must agree in one commit (docs/HOWTO.md, "Add a staff permission", 2;
  `staff-roles.test.ts` compares row and code). Only `support` gets a grant; `owner` holds every name by
  definition, so both names join `OWNER_BY_DEFINITION` there. The case "brings the rows migration 1200
  inserted to the lists of the code" also applies the `update staff.roles` statement of 4101, cut out of the
  file by the test, and counts one name more. If the labels already stand in `en.json` (TADY merged first),
  keep them.
- **A random lease id instead of the lease's time** (a DECISIONS line: the spec's parameter names change). A
  `timestamptz` reaches JavaScript as a `Date` of milliseconds, so comparing `lease_until` would fail nearly
  always and throw a rotated refresh token away. Column `lease_id uuid`;
  `ads_manager_lease(p_platform, p_lease_id, p_seconds)` answers the new `lease_until`, or null while another
  holds it; `ads_manager_store(p_platform, p_lease_id, p_box, p_expires_at, p_state, p_last_error, p_verified)`
  writes only while the row holds that id; `ads_manager_release(p_platform, p_lease_id)` ends the lease and
  touches nothing else (a temporary failure must keep the inbox and not block others for the rest of the lease).
- One more column than the spec: `set_at timestamptz`. `advertisingManagers.list` answers `setAt`, and
  `updated_at` moves with every refresh.
- `ads_manager_store` sets `verified_at = now()` only when `p_verified` is true (a token was just issued; sealing
  again for a new key is not that), and clears `check_requested_at`. For Meta and TikTok `verified_at` is
  "set by the first accepted request", which no function of the spec can write: one more function,
  `ads_manager_verified(p_platform)`, sets it when the state is `ready` and it is null.
- **A migration applied once refuses a changed file** (`MigrationChangedError`). While the track is unmerged
  4100 and 4101 stay the only files: correct them in place (builder and reviewer), then rebuild the local
  databases: drop every database that `tools/db/lib.mjs` lists under `databases`, `pnpm db:setup`,
  `pnpm db:migrate`, `pnpm db:migrate --target test`, then `pnpm test tools/seed/platform.test.ts` once before any
  other test (it puts back plan rows other tests need). Local throwaway data only.
- `ads_manager_store` answers whether it wrote. `last_error`: `inbox_mismatch`, `inbox_unreadable`,
  `sign_in_again`, `bad_shape`, `secrets_unavailable`, or null; `state` as in the spec; a lease of 1 to 120
  seconds; `box` an object of at most 65,536 bytes, `inbox` at most 32,768 characters, `external_id` 1 to
  100, `billing_id` 1 to 100 or null. `p_platform` outside the six keys answers nothing or false.
- Client only means: `revoke all on function ... from public, erp_admin`, then `grant execute ... to erp_client`. The
  default privileges of 0001 give `erp_admin` every new function of `platform_api` otherwise. A test asks
  `has_function_privilege` for each function and both roles. The admin role writes the table itself.
- **The table has one row per platform for the whole test database, and test files run side by side.**
  `ads-managers-lock.ts` exports `withManagerRows()`: it takes a session advisory lock on a migrator
  connection of its own, empties the table, and on release empties it again and unlocks. Every later test
  file that writes a manager row uses it, in `beforeAll` with a timeout of 120 s and `afterAll`.

Attack cases, each with a test: two leases at once (one wins); a store and a release with an old lease
id, with a lease that ran out and was taken by another, and after a new credential was set during the refresh (nothing
written, the new inbox stays); lease, store and release **through `platformApi()`**, not raw SQL; a release keeps the
inbox; a store by `erp_admin` (refused); a direct read or write of the table by
`erp_client` (refused); each `check`; the answer of `ads_manager_get` never holds a plain value.

## Verify on this machine

`pg_ctlcluster 16 main start` first. The gate does not run `pnpm verify` (about 20 minutes on these 4
CPUs, over its 1,000 s limit; `autobuild/CHAIN_C.md`, difference 8). **You run it once, in full, when your
work is complete**, as a background command with a timeout of 3,600,000 ms:
`mkdir -p .tmp; pnpm verify > .tmp/verify-TADHS07.log 2>&1; echo "exit $?" >> .tmp/verify-TADHS07.log`.
Wait with foreground commands under ten minutes until the log's last line starts with `exit`. Only when it
is `exit 0`, write the line `Verify: exit 0` (alone on its line) into your report; the gate reads both.
A failing test this step can have caused is repaired in the code. One in a file this step cannot
touch, which passes when run alone, is named in the report and the full run is repeated.
Known cause: `packages/server/test/limits/import-start.test.ts` fails on a fresh `erp_test` (the plan row
`records.csv` is missing). After a rebuild run `pnpm test tools/seed/platform.test.ts` once before any other test; when that file fails
for this reason, seed and repeat the run. No limit raised, no test loosened, no skip, no retry. Leave no
process of yours running.

**For the reviewer** (independent review: you must not have seen the work; this review was owed to Fable and runs on Opus at high). Read the step's diff against this brief. If you changed something, run
every command of "Done when" and `pnpm test` for the packages you touched, and write
`Verify: not run, <the commands you ran>` into `autobuild/reports/TADHS07.review.md`. **If you changed
`packages/egress`, `packages/db` or `packages/config`**, or `.tmp/verify-TADHS07.log` does not end with
`exit 0` (a replaced machine), run the full `pnpm verify` as above into the same log and write
`Verify: exit 0`. If you changed nothing: `Verify: not run, nothing changed`. The golden JSON never changes.
List each changed file under `packages/*/test/contract/` or `docs/contracts/` by full path.

## Done when

- `pnpm db:migrate` exits 0, twice
- `pnpm test packages/db packages/api-contract-admin apps/admin/test/staff-catalog.test.ts packages/server-admin/test/staff-roles packages/server/test/connectors/oauth-golden.test.ts` passes
- `pnpm kpi:k1 --gate` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `Verify: exit 0` in the report

## Out of scope

- The procedures and the encryption (TADHS08); opening and sealing (TADHS09).
