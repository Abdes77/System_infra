# TSEC1S07 · Documents: the security section, how to add a definer function, the runbook

## Outcome

The documents say what track TSEC1 built, so that the next person who adds a function with the
owner's rights writes it safely the first time. Added sections and lines only. Write from the
code as it is; where it differs from this brief the code wins, and the report says where.
`TEMP` was revoked if `packages/db/migrations/platform/0095_revoke_temp_from_public.sql`
exists (see the line `- TSEC1S05:` of `docs/DECISIONS.md`).

**1. `docs/ARCHITECTURE.md`**

- A new section at the very end, numbered with the next free number (21 when the plan was
  written): `## 21. Definer functions and the caller's session (track TSEC1)`, saying in order:
  - the finding: with `search_path = pg_catalog, platform` PostgreSQL still searched the
    caller's temporary schema first for a type or table name, so a client session could make a
    temporary type named like a built-in one and have its code run inside a `SECURITY DEFINER`
    function as `erp_migrator` (shown for `platform_api.usage_add`);
  - rule 1 and rule 2 (2a to 2j) as `packages/db/test/security/definer-rules.ts` states them,
    for every function that is `SECURITY DEFINER` or sets a `search_path`, in both databases;
  - where it is built: the two files `0090_functions_search_path_pg_temp.sql`, how many
    functions each database has (`autobuild/reports/TSEC1S04.md`), tenancy §3;
  - the guards: `packages/db/test/security/definer-functions.test.ts` (reads the catalog of
    every database, run by `pnpm verify`); the K1 case
    `definer functions ignore the caller's temporary types` in
    `packages/server/test/isolation/definer-temp-types.test.ts`; `withTempObjects` of
    `@erp/db/testing` (tenancy §9) and why its sessions must be short; the registry export
    `definers` in `packages/server/test/isolation-inputs/definer-functions.ts`;
  - `TEMP`: revoked from `PUBLIC` by `0095_revoke_temp_from_public.sql`, tested by
    `packages/db/test/security/temp-privilege.test.ts`, tenancy §1.1; or kept and why;
  - known limits, one sentence each: a hosted database that `erp_migrator` does not own keeps
    `TEMP` for `PUBLIC` until its owner runs the statement of `docs/HUMAN_TODO.md` item 3.1; a
    restored or copied database has it again; `pnpm isolation:probe` does not read it (the open
    finding, if TSEC1S06 wrote one); later tracks' functions are held by the catalog test.
- One sentence added at the end of the first paragraph under the heading
  `### Narrow functions (`platform_api`, `SECURITY DEFINER`, fixed `search_path`)`: "Since track
  TSEC1 the path ends with `pg_temp` and every type name in a body carries its schema
  (section 21)."

**2. `docs/HOWTO.md`**: a new section at the very end, `## How to add a definer function`, as
numbered steps in the form of "How to add a formula function":

1. Prefer no definer function: it runs with the owner's rights for whoever may call it. When
   one is needed, it goes in a new migration of your part's block ("Add a migration"), is
   granted by name (`grant execute on function … to erp_client, erp_admin`), takes arguments
   named `p_<name>`, and schema-qualifies every table.
2. Rule 1: `security definer set search_path = pg_catalog, <its schema>, pg_temp`, `pg_temp`
   last and only there. Without it PostgreSQL searches the caller's temporary schema first.
3. Rule 2: every type name carries its schema, in arguments, return types and the body, by its
   catalog name (`pg_catalog.text`, `pg_catalog.int4`, `pg_catalog.int8`, `pg_catalog.bool`,
   `pg_catalog.timestamptz`, `platform.signups`): after every `::`; in every plpgsql
   declaration, one per line; in a column definition list; never `cast(…)`; never a type
   before a string literal (`'1 day'::pg_catalog.interval`, not `interval '1 day'`); no
   backslash in the body (`[[:digit:]]`, `[.]`). Text inside dynamic SQL counts. The other
   forms the test refuses are listed at the top of `definer-rules.ts`.
4. The same two rules hold for a function that sets a `search_path` without being definer (a
   helper a definer function calls, a trigger function).
5. To change an existing function, add a migration with `create or replace function`, the
   same signature and the grants repeated by name; never edit an applied file.
6. A complete example in a fenced `sql` block: a plpgsql function
   `platform_api.example_usage_total(p_tenant_id pg_catalog.uuid, p_day pg_catalog.date)
   returns pg_catalog.int8` with one declaration, one cast, a qualified table
   (`platform.usage_daily`) and its grant. It must follow every rule above.
7. Tests: `packages/db/test/security/definer-functions.test.ts` reads the catalog and needs no
   entry. Give the function its arguments for the isolation suite: a `platform_api` function
   the client may execute in `functions` of
   `packages/server/test/isolation-inputs/platform-api.ts`, any other in `definers` of
   `packages/server/test/isolation-inputs/definer-functions.ts`; without an entry the suite
   fails. A test that needs temporary objects as an app role uses `withTempObjects` of
   `@erp/db/testing`, in short sessions.
8. Prove it: `pnpm db:migrate`, `pnpm test packages/db/test/security`, `pnpm kpi:k1 --gate`,
   `pnpm verify`. A change to a function the client or the admin role may call needs an
   independent review (`CLAUDE.md`).

**3. `docs/RUNBOOK.md`** (only if `TEMP` was revoked): a new section at the very end,
`## Temporary objects are off for the app roles`: what it is for (one sentence); the check
(`select has_database_privilege(current_user, current_database(), 'TEMP')` as `erp_client`
answers `f`); the repair, connected as the role that owns the database:
`REVOKE TEMPORARY ON DATABASE <database name> FROM PUBLIC;`; when to run it again (after
"Come back at another host from the nightly copy" and after any restore into a new database:
the privilege belongs to the database, not to a copy of its content); the migration does it
by itself only where `erp_migrator` owns the database.

**4. `docs/THREAT_MODEL.md`**: one row at the end of the table under "Boundaries". Boundary:
`Client database role to definer functions (track TSEC1)`. Threat: a caller's temporary type
or table takes the place of a name inside a `SECURITY DEFINER` function and the caller's code
runs as `erp_migrator`. Control: rules 1 and 2, and `TEMP` revoked (if it was). Proof (no `|`
in any cell): full repository paths in backticks, separated by a comma and a space, in order:
`packages/server/test/isolation/definer-temp-types.test.ts`,
`packages/db/test/security/definer-functions.test.ts` (then `temp-privilege.test.ts` with its
full path, if it exists).

## Read

- `autobuild/PLAN_REVIEW.md` ("Deviations"); `autobuild/reports/TSEC1S01.md` to `TSEC1S06.md` and their `.review.md`
  files (deviations); the `0090` files (headers); `packages/db/test/security/definer-rules.ts`;
  `packages/db/src/testing.ts` (`withTempObjects`); `docs/contracts/tenancy.md` §3
- `docs/ARCHITECTURE.md` lines 183 to 192 and the last 40 lines; `docs/HOWTO.md` from
  "## How to add a formula function" on; `docs/RUNBOOK.md`, its headings and last section;
  `docs/THREAT_MODEL.md` lines 48 to 104

Rule 14 of `autobuild/RULES.md` does not come into play: text only, no code, no package.

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`: the
  additions above only; `docs/DECISIONS.md`: a line `- TSEC1S07: …` at the end, if needed

## Do not change

- Any code, test or migration; `docs/contracts/**`; `docs/security/**`; `docs/HUMAN_TODO.md`;
  `docs/BUILD_REPORT.md`. Any line of the four documents that was there: add, never rewrite.

## Done when

- `pnpm verify` exits 0; `node tools/checks/findings.mjs --schema` and
  `node tools/checks/runbook.mjs` exit 0
- `docs/ARCHITECTURE.md` has a heading that ends `(track TSEC1)` with every file and name of
  item 1 below it, and the sentence with `(section 21)` (or your number) under "Narrow functions"
- `docs/HOWTO.md` ends with the section `## How to add a definer function`, holding `pg_temp`,
  `pg_catalog.int4`, `create or replace function`, `definer-functions.test.ts`,
  `isolation-inputs/definer-functions.ts`, `withTempObjects` and `pnpm kpi:k1 --gate`
- If `TEMP` was revoked: `docs/RUNBOOK.md` ends with the section
  `## Temporary objects are off for the app roles`, holding `REVOKE TEMPORARY ON DATABASE`
- `docs/THREAT_MODEL.md` has one row that starts
  `| Client database role to definer functions (track TSEC1) |`, with the proof cell as above
- `git diff --numstat HEAD -- docs` shows no removed line; `git status --short` shows only
  paths under "Owns" and your report

## For the reviewer

Run the recipe's example: as the local superuser create it in `erp_test` in a schema of your
own (`tsec1_doc` instead of `platform_api`), run
`pnpm test packages/db/test/security/definer-functions.test.ts` (it must pass), drop the
schema. Then read each added sentence against the code it names.

## Out of scope

- `docs/BUILD_REPORT.md` (TSEC1S08). Other tracks' out-of-date text: list it for the chain session.
