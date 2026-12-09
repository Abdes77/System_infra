STATUS: DONE

Step TSEC1S03: the catalog check of QSEC1.3, written before the repair.

Files (all new, all under "Owns"):
- `packages/db/test/security/definer-rules.ts`: `readCatalog(conn)` (the functions in scope, the schemas with who may create in them, the type names), `catalogFindings(conn)` and the pure `definerFindings(fn, db): string[]`.
- `packages/db/test/security/definer-rules.test.ts`: 45 cases on bad and good bodies. It passes.
- `packages/db/test/security/definer-functions.test.ts`: one case per database (the platform database and each `tenantDatabases()` target), using `expect(findings, findings.join('\n')).toEqual([])`, plus the floor case (at least 23 functions in the platform database, at least 2 in each tenant database). It fails today, as the brief expects.

## Done when

1. `pg_ctlcluster 16 main start`, then `pnpm typecheck && pnpm lint && pnpm check`
   - `pnpm typecheck`: `Tasks: 22 successful, 22 total`, exit 0.
   - `pnpm lint`: `Checked 1370 files ... Found 17 warnings.`, exit 0. None of the warnings is in the new files (`biome check packages/db/test/security/` reports no fixes, no diagnostics).
   - `pnpm check`: `check ok: layout, pins, licences, ... findings, selftest`, exit 0.
   - `pnpm typecheck` does not cover `packages/db/test` (tsconfig `include: ["src", "online"]`). So I also ran `tsc` once on the three files through a temporary tsconfig that extends the package's: exit 0. I deleted the temporary file afterwards.
2. `pnpm test packages/db/test/security/definer-rules.test.ts`: `Tests 45 passed (45)`.
   `pnpm test:collect packages/db/test/security/definer-functions.test.ts`: `Tests 3 skipped (3)`, exit 0.
3. The gate's probe (`node -e '...steps[2].checks[2].cmd' | sh`) exits 0 with nothing printed, in about 25 s. Its last run's `.tmp/tsec1-catalog.json` holds two failed cases and one passed case. The failures hold `rule 2f: column definition "a int4" in tsec1_probe.f()`.
   With nothing planted, the findings for `erp_test` include:
   - `rule 1: search_path "pg_catalog, platform" does not end with pg_temp in platform_api.usage_add(jsonb)`
   - `rule 2a: ::uuid in platform_api.usage_add(jsonb)`
   - `rule 2d: interval before a string literal in platform_api.tenant_runtime(uuid)`
   - `rule 2e: a backslash in '^([a-z0-9]...' in platform_api.domain_request(uuid,text)`
   - `rule 2c: declaration "prior text := ..." in tenant_fn.purge_tenant(uuid)`, and no rule 1 finding for it
   - nothing of `pgboss`
4. Functions in scope and findings today (current migrations):

   | database (env) | functions in scope | findings |
   | --- | --- | --- |
   | `erp_test` (`pnpm test`; platform and tenant `main` are the same database) | 25 | 54 |
   | `erp_test_platform` (`pnpm test:split`) | 23 | 47 |
   | `erp_test_tenant` (split, `main`) | 2 | 7 |
   | `erp_test_tenant_b` (split, `b`) | 2 | 7 |

   - **Platform functions (23):** `platform.signup_insert`, `platform.template_versions_guard` and 21 in `platform_api`: resolve_host, tenant_runtime, template_version, latest_template, signup_create, signup_create_staff, signup_get, signup_mark_paid, provision_tenant, billing_set_past_due, billing_event_once, handoff_create, handoff_redeem, branding_set, usage_add, funnel_track, sweep_tenants, job_cursor_get, job_cursor_set, domain_request, domain_activate. Each has one rule 1 finding.
   - **Platform functions with body findings:**
     - usage_add: 11 (2a ×5, 2c ×5, 2e)
     - handoff_create: 5
     - tenant_runtime: 2
     - domain_request: 2
     - funnel_track: 2
     - provision_tenant: 2
   - **Tenant functions (2):**
     - `tenant_fn.protect(regclass)`: rule 1, and 2a inside the policy string.
     - `tenant_fn.purge_tenant(uuid)`: 2a, and 2c ×4.
5. `git status --short` shows `?? packages/db/test/security/definer-functions.test.ts`, `?? .../definer-rules.test.ts`, `?? .../definer-rules.ts` and this report. It also shows ` M autobuild/state.json`, which is the orchestrator's file. I did not touch it.

## How the rules read a body

- A small lexer splits `prosrc` into code and string literals, and drops `--` and nested `/* */` comments outside literals. It handles single-quoted literals with `''`, E-strings, `$tag$` literals and quoted identifiers.
- Rules 2a, 2b and 2i read the code and the raw text of every literal. A literal's text includes the literals nested inside it.
- Rule 2e reads everything except comments.
- Rules 2c, 2d, 2f, 2g, 2h and 2j read the code.
- Scope comes from `pg_proc` with no list of schemas or owners. A function is in scope when it is `prosecdef`, or when `proconfig` has a `search_path=` entry. Only `pg_catalog`, `information_schema` and `pg_temp_N`/`pg_toast_temp_N` are left out.
- "Who may create in a schema" means two things: the grantees of CREATE in the schema's ACL other than the owner (`PUBLIC` included), and every non-superuser role other than the owner for which `has_schema_privilege(..., 'CREATE')` is true.
- Type names (rule 2d) are the `pg_type` rows with `typtype <> 'c'` that are not some type's `typarray`, plus the SQL spellings the brief lists.

## Deviations

These are tightenings beyond the brief's wording. Each has a case in `definer-rules.test.ts`.

1. **Dynamic SQL is read with all the code rules too.** The text inside each literal is lexed as SQL and checked with 2d, 2f, 2g, 2h and 2j, up to 4 levels deep. The body of a `do` statement inside such a literal is also checked with 2c. The brief limits these rules to code; dynamic SQL runs with the same path. Example: `execute 'select interval ''1 day'''` gives `rule 2d: ... inside a string literal`. Every body of today, and T14R's bodies, produce no extra finding from this.
2. **2d also catches forms with more than one word, or a type modifier, before the literal:**
   - `timestamp with time zone '...'`, `time without time zone '...'`
   - `double precision '...'`, `character varying '...'`
   - `varchar(3) '...'`, `numeric(10,2) '...'`
   - `"date" '...'`, `date $$...$$`

   `at time zone 'utc'` still passes.
3. **2g also flags a bare type** in `xmlserialize(... as <type>)` and in the `returning <type>` clause of the SQL/JSON constructors (`json_object`, `json_array`, `json_objectagg`, `json_arrayagg`, `json_serialize`, `json_scalar`, `json_query`, `json_value`, `json_exists`, `json`). These clauses name types the way `columns` does. A schema-qualified type passes, so TSEC1S04 can still comply.
4. **2i also flags more statements:**
   - `create ... view`, `materialized view`, `sequence`, `aggregate` and `operator`
   - `alter table ... add <col>` without the word `column` (except constraint, primary, unique, check, foreign and exclude)
   - `alter <col> [set data] type` without the word `column`
   - `select ... into temp|unlogged|table`

   `alter table … enable/force row level security`, `add constraint` and `create policy` still pass.
5. **Rule 1 also refuses a temporary schema** (`pg_temp_N`) named in the path. Rule 2a and the declaration check of 2c also refuse `pg_temp.` and `pg_temp_N.` as the schema.
6. **The language finding uses the id `2`.** A function whose language is neither sql nor plpgsql gives `rule 2: a body in language <l>, which the rules cannot read in <fn>`. The brief says it "fails rule 2" but also limits ids to `1` and `2a` to `2j`; no sub-rule fits.
7. **The two decisions above (5 and 6) are recorded here, not in `docs/DECISIONS.md`.** "Done when" requires `git status` to show only the three owned files and this report.
8. **A test I wrote was changed before it ever passed.** The 2i case for `create cast (...)` checks that `2i` is among the ids, not that it is the only one. `cast (` in that statement also matches 2b, and both findings are correct.

Searched for existing code (rule 14): the brief rules out a parser dependency, because the rules must also read SQL inside string literals. I added no dependency, copied no code, and added no `THIRD_PARTY.md` row. The lexer and rules were written for this step.

## Skipped

- `pnpm verify`: the brief says it is not run for this step. The catalog test fails by design until TSEC1S04.
- QSEC1.5 (`TEMP`): the plan gives it to TSEC1S05 (`autobuild/PLAN_REVIEW.md`, deviation 1).
- No live check.

## For the reviewer

- **Rule 2f** decides which `(` opens a column definition list from what comes before it:
  - `as (`
  - `as <alias> (`
  - `) <alias> (`
  - `ordinality [as] <alias> (`

  A keyword list (`NOT_ALIAS`) keeps `over (`, `filter (`, `in (`, `values (` and `conflict (` out. A list whose items are single names is an alias list.
- **Rule 2c** splits each `declare … begin` section at `;`, not at line ends. That is stricter: two declarations on one line are both checked.
