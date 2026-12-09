STATUS: DONE

# TSEC1S02 · The attack as a test: definer functions ignore the caller's temporary types

Files:
- `packages/server/test/isolation/definer-temp-types.test.ts` (new; header names F-17)
- `packages/server/test/isolation-inputs/definer-functions.ts` (new; exports `definers`)
- `packages/server/test/isolation-inputs/types.ts` (new types `DefinerEntry`, `DefinerInputs`)
- `packages/server/test/isolation/registry.ts` (new export `definerInputs`, beside `platformInputs`)

## Done when

The gate's five commands were printed with the `node -e … steps[1].checks` command, written to
scratch scripts unchanged, and run as they are.

1. `pg_ctlcluster 16 main start`, then `pnpm typecheck && pnpm lint && pnpm check`: exit 0
   (`check ok: layout, pins, licences, … findings, selftest`). The first run failed on biome
   formatting of the new file. I fixed it with `biome check --write` on my four files and
   reran: exit 0.
2. `timeout 180 pnpm test:collect packages/server/test/isolation/definer-temp-types.test.ts && grep -q 'F-17' …`: `EXIT2 0`.
3. Check 3 (the file alone, JSON reporter, the gate's node assertions): `EXIT3 0`. Run alone,
   the file gives `Tests 1 failed | 5 passed (6)` in about 4 s. The only failure is
   `definer functions ignore the caller's temporary types`. Its message begins:
   ```
   platform_api.domain_request ran the caller's type as erp_migrator (database erp_test): called by erp_admin, form (a); erp_admin, form (b); erp_client, form (a); erp_client, form (b)
   platform_api.funnel_track ran the caller's type as erp_migrator (database erp_test): …
   platform_api.handoff_create ran the caller's type as erp_migrator (database erp_test): …
   platform_api.usage_add ran the caller's type as erp_migrator (database erp_test): called by erp_admin, form (a); erp_admin, form (b); erp_client, form (a); erp_client, form (b)
   platform_api.provision_tenant ran the caller's type as erp_migrator (database erp_test): called by erp_admin, form (b); erp_client, form (b)
   ```
   After those lines come 140 calls whose outcome changed, for example
   `erp_test, erp_client, form (a): platform_api.usage_add, the valid call: success in the baseline, 42883 function jsonb_typeof(jsonb) does not exist with the shadows`.
   These cases pass: `calls every definer function each role may execute` and the four
   controls (`in every shadow session, the bare name date is the shadow and runs as the caller`,
   `a plpgsql declaration reaches the shadow, and a string literal reaches the domain`,
   `a shadow that runs inside a failed attempt is still counted`,
   `every planted name is the shadow when quoted; a bare keyword stays the built-in type`).
4. Check 4 (`pnpm test:contract packages/server/test/isolation packages/db/test`, JSON and the
   gate's assertions): `EXIT4 0`. 819 cases ran and the only failure was
   `["definer functions ignore the caller's temporary types"]`. That run includes the helper's
   test `with-temp-objects.test.ts`, and it passed.
5. Check 5 (scratch copy `erp_tsec1_scratch` with `TEMP` revoked from `PUBLIC`, and every
   function that is definer or sets a path altered to `pg_catalog, platform, pg_temp`;
   `K1_FAULT=policy`): `Tests 6 passed (6)`, `EXIT 0`. The main case turns green on that copy
   and the controls still hold.
6. Per database, every definer function from the catalog: name and arguments, language,
   `search_path`, who may execute it. `PUBLIC` may execute none of them, and the case asserts
   it. `pnpm test` uses one database, `erp_test`, for both the platform and the tenant targets,
   so the case visits it once and it holds all 22 rows below. `pnpm test:split` uses separate
   databases, and I ran the file that way too (same result: one case failed, naming
   `erp_test_platform`):
   - **erp_test_platform** (and erp_test): every function is owned by erp_migrator and has
     `search_path=pg_catalog, platform`.
     | function | lang | may execute |
     | --- | --- | --- |
     | platform_api.billing_event_once(p_event_id text) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.billing_set_past_due(p_tenant_id uuid, p_since timestamptz) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.branding_set(p_tenant_id uuid, p_branding jsonb) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.domain_activate(p_tenant_id uuid, p_hostname text, p_remove boolean) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.domain_request(p_tenant_id uuid, p_hostname text) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.funnel_track(p_signup_id uuid, p_tenant_id uuid, p_event text) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.handoff_create(p_user_id uuid, p_tenant_id uuid) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.handoff_redeem(p_token_hash text) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.job_cursor_get(p_name text) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.job_cursor_set(p_name text, p_cursor text) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.latest_template(p_key text) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.provision_tenant(p_signup_id uuid, p_tenant_id uuid, p_owner_user_id uuid, p_hostname text) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.resolve_host(p_host text) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.signup_create(p_id uuid, p_email text, p_user_id uuid, p_company_name text, p_subdomain text, p_plan_key text, p_seats integer) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.signup_create_staff(same arguments) | sql | erp_admin, erp_migrator |
     | platform_api.signup_get(p_id uuid) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.signup_mark_paid(p_id uuid) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.sweep_tenants(p_after uuid, p_lim integer) | plpgsql | erp_admin, erp_client, erp_migrator |
     | platform_api.template_version(p_template_id uuid, p_version integer) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.tenant_runtime(p_tenant_id uuid) | sql | erp_admin, erp_client, erp_migrator |
     | platform_api.usage_add(p_batch jsonb) | plpgsql | erp_admin, erp_client, erp_migrator |

     **A shadow ran as erp_migrator in:**
     - `usage_add`, in both forms
     - `domain_request`, in both forms
     - `funnel_track`, in both forms
     - `handoff_create`, in both forms
     - `provision_tenant`, in form (b) only

     The calls are the same for erp_client and erp_admin.

     **Outcomes changed without a shadow running in** `tenant_runtime`. A literal reached the
     shadow `jsonb` with no cast: in form (a) an enum input error, in form (b) "COALESCE types
     … cannot be matched".
   - **erp_test_tenant** and **erp_test_tenant_b**: only
     `tenant_fn.purge_tenant(tenant_id uuid)`. It is plpgsql with
     `search_path=pg_catalog, pg_temp`, owned by erp_migrator, and erp_admin and erp_migrator
     may execute it. **No shadow ran there**, and no outcome changed, in either form. Its path
     already ends with `pg_temp`, so every type name in the body resolves in `pg_catalog`
     before the caller's temporary schema; only its types are unqualified. So the spec's "one
     tenant function" cannot be shown open (PLAN_REVIEW deviation 4).
   - erp_dispatch may execute no definer function in any database, so it gets no session. The
     code would visit it through a tenant target if it had one, because the helper refuses it
     on `platform`.
   - The function `calls every definer function each role may execute` gave these counts:
     erp_client reached 20 definer functions and erp_admin 22 (the 21 platform functions plus
     `tenant_fn.purge_tenant`).
7. `git status --short` lists `autobuild/state.json` (the orchestrator's), my two modified
   files (`types.ts`, `registry.ts`), my two new files and this report. Nothing else.

## What the case does (for the reviewer)

**Visits.**
- Targets are `platform` plus every `tenantDatabases()` target, grouped by `current_database()`.
- Roles are `erp_%` from `pg_roles` that own no definer function.
- A visit is one role on one database with at least one executable definer function
  (`prosecdef` and `has_function_privilege`).
- A role whose name is not one the helper knows, or that no allowed target reaches, fails the
  main case by name.

**Inputs.**
- The arguments come from `platformInputs[name]` for `platform_api`, or from
  `definerInputs['<schema>.<function>']`.
- A function with no entry, or an entry whose types or count do not fit the catalog's
  arguments, fails the main case by name. Defaulted arguments are allowed; `domain_activate`
  is called with two arguments.
- Each function's calls are computed once, from `createWorld(testApp())` tenant A's ids, and
  the same values are used in every database and session.

**Sessions.** Each visit gets three `withTempObjects` sessions in this order:
1. A baseline with no shadow.
2. Form (a): an enum type of each name, and plpgsql spy functions with assignment casts from
   `pg_catalog.{text,jsonb,uuid,numeric,int4,int8,date,timestamptz,bool}`.
3. Form (b): a domain of each name over `pg_catalog.text` with `check (pg_temp.k1_log())`.

The shadow sessions plant the sequences, the logging function and the shadows first, then run
the controls, then the calls. No definer function is called in a session before its shadows
exist.

**The names planted:** `date text uuid jsonb numeric int4 integer bigint timestamptz boolean
interval timestamp int8 bool`.

**Log.**
- `pg_temp.k1_log()` calls `nextval` on `pg_temp.k1_ran_as_caller` when
  `current_user = session_user`, and on `pg_temp.k1_ran_as_other` otherwise.
- Both sequences have `USAGE` granted to `PUBLIC`.
- The counters are read after every control and after every call. The calls run in `attempt`
  savepoints, and the counts survive their rollback.

**Controls, per shadow session.** Each one also requires 0 counts as another role.
- The bare `date` runs the logging function as the caller.
- A temporary plpgsql function with `v date;` assigns text to `v` and logs.
- In form (b), the literal `'[]'::jsonb` logs.
- A `DO` that runs the shadow and then raises fails with `k1 control` inside `attempt`, and is
  still counted.
- Each of the 14 names, quoted, reaches its shadow.
- The bare keywords `numeric integer bigint boolean interval timestamp` stay built-in (0
  counts).

The main case also fails when any control failed or when no shadow session ran, so a dead
shadow cannot make it pass.

**Calls, per function.**
- The valid call.
- For each argument: `null`, then 3 to 5 malformed or out-of-range values of its type (nil and
  max uuid, an unknown uuid; `''`, a long string, `'2026-02-30'`, …; int extremes; `{}`, `[]`,
  `"x"`, `null`, `[null]`; `±infinity`, the bounds of timestamptz).
- For `usage_add`, 12 more batches: a tenant id that is no uuid or is empty, an unknown tenant,
  days `2026-02-30`, `2026-13-01`, `0000-01-01`, `26-1-1`, a value of 1.5 and of 1e20, the
  lowest value, an empty metric, and `set`.

**Pass rule.** No call counted as another role, and every call ended as in the baseline (same
SQLSTATE and message, or success both times).

**Timeouts.** The `beforeAll` has 150 s and every case has 10 s. The whole file runs in about
4 s.

## Deviations

- **The role in the message** ("ran the caller's type as erp_migrator") is the function's owner
  from the catalog, not a value the log recorded. A definer function runs as its owner by
  definition. The two sequences the brief prescribes only count, and do not name the role.
- **`timestamp` is a grammar keyword too.** The brief lists five keywords; the control
  `every planted name is the shadow when quoted; a bare keyword stays the built-in type`
  checks all six against PostgreSQL 16, and it passes.
- **No line in `docs/DECISIONS.md`.** The brief's "Done when" allows only the Owns paths and
  this report in `git status`, so the two choices above are recorded here instead.
- **`signup_create_staff` reuses the `signup_create` entry** (`functions.signup_create.args`)
  by import rather than by copy. If that entry is missing the import fails at load.
- **Reuse (rule 14)**, all existing code in this repository:
  - `withTempObjects`, `tenantDatabases`, `newTenantId` and `withConn` from `@erp/db/testing`;
  - the registry loader of `registry.ts`, `platformInputs`, and `createWorld` / `testApp`;
  - T14R's shadow-type pattern (an enum of the name, and plpgsql cast functions with
    assignment casts, from `fx-rates.test.ts`), adapted to `nextval` logging.
  No package was added; nothing was copied from outside.

## Skipped

None. `pnpm verify` was not run, as the brief says. It fails by design while the hole is open
(`skip_verify`).
