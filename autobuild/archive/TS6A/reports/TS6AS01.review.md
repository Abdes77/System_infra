# TS6AS01 review

No changes needed.

## Changed frozen files

- /home/user/System_infra/docs/contracts/tenancy.md (§1.7 appended sentence; §3 `platform.databases` sentence and two table rows)
- /home/user/System_infra/tools/contract-frozen.json (manifest hash of tenancy.md, by `pnpm contract:record`)

No file under `packages/*/test/contract/**` changed.

## What was checked

- `database_endpoint` maps `session_user` (not `current_user`): `left(session_user, 4) = 'erp_'`
  and `role = substr(session_user, 5)`. With the table check `role ~ '^[a-z]{2,16}$'`, no login
  name reaches another role's row (`erp_a_b` maps to `a_b`, which no row can hold); a non-`erp_`
  login (`local_superuser`) gets null, tested. Only a superuser can change `session_user`, and
  `set role` changes `current_user` only.
- `databases_list` returns only the seven listed columns of non-retired rows, nothing of the
  credentials table; tested as `erp_client`, `erp_admin` and through `platformApi`.
- `erp_admin` holds nothing on `platform.database_credentials` (`revoke all`, which takes back
  the default privileges of 0001); `erp_client` has none on schema `platform`. 42501 for select,
  insert, update, delete as both roles, in the shared and a scratch database ("hosting: 7.").
- Grants: `revoke all … from public`, `execute` to `erp_client`, `erp_admin`, a static `do` block
  for `erp_ops`/`erp_backup` if they exist; nothing to `erp_dispatch` (tenancy §1.8,
  jobs-roles.test.ts passes). Extras file has exactly the two EXECUTE lines. The grants test lists
  login roles `erp_%` (no test creates a login role with that prefix, so no flakiness).
- Both functions: `security definer`, `set search_path = pg_catalog, platform, pg_temp` (`pg_temp`
  last), every type qualified, no dynamic SQL, not overloaded, owned by the migrator; SQL
  functions with `security definer`/`set` are never inlined.
- Columns, defaults and checks equal design 3.1; the credentials table equals 3.1 verbatim. Drizzle
  description matches the catalog (tested). `main` reads shared/postgres/active/accepting.
- Frozen clause wording of §1.7 and §3 equals design 6.1; the `provision_tenant` row is left for
  TS6AS02; the `- CONTRACT` line is at the end of docs/DECISIONS.md with clause, reason and this
  review. The §3 sentence points to the columns in ARCHITECTURE section 3, which TS6AS13 adds.
- `PlatformErrorCode` and `CODES` gain the three codes; `DatabaseKind/Host/State/Entry` and both
  methods match the brief (SQL names, DECISIONS line of the plan).
- Tests write non-retired rows only in a scratch copy of the template; the CF-10 case writes one
  retired row in the shared platform database and removes it in `finally`. Ids are unique per
  run. The change to packages/server/test/isolation/platform-api.test.ts only exempts entries
  without arguments from the "swaps an id" rule and adds a case of its own for them; nothing is
  loosened for functions with arguments (recorded in DECISIONS).
- No duplicate implementation: the scratch-database helper in functions.test.ts is test glue
  that packages/db cannot import from server-admin's tests; it reuses `createFromScratchTemplate`.
- No file copied from elsewhere; THREAT_MODEL row CF-10 added as the brief says.

## Commands run

- `pnpm verify`: `verify: ok in 708.3 s`, exit 0.
- `pnpm db:migrate`: `0 file(s) applied`; `pnpm db:migrate --target split`: ok.
- `pnpm check:migrations`: `migrations ok: 94 migration files`.
- `pnpm test packages/db/test/registry packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts packages/db/test/jobs-roles.test.ts packages/db/test/security packages/server/test/isolation/platform-api.test.ts`: 11 files, 474 tests passed.
- `pnpm test:contract packages/db/test/contract`: 7 files, 1501 tests passed.
- `node autobuild/steps/ts6a-checks.mjs contract TS6AS01`: `ts6a-checks contract: ok`.
