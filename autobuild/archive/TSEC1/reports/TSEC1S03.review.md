# Review of TSEC1S03: catalog check for the two rules

I read the brief, the diff `8dda554..eb8daa4`, `withConn` and `tenantDatabases` in `packages/db/src/testing.ts`, and the gate probe (`plan.json` step 2, check 2). I also ran the catalog reader against `erp_test` directly.

## Problems found and fixed

Every fix has a case in `packages/db/test/security/definer-rules.test.ts`. Before the change I ran the original `definer-rules.ts` on each new body and confirmed that it let the breach through.

1. **Rule 2d missed `date U&'2026-01-02'` (medium).** The lexer stripped the `E` prefix of a literal but not `U&`. With `U&` left in the code, no word stood directly before the literal, so the bare `date` passed. PostgreSQL accepts this form; I checked it on the server.
   - Fix: the lexer now drops the `U&` prefix the same way it drops `E`.
   - Case: `date U&'…'`, `date u&'…'`.
2. **Rule 2d missed the SQL spellings `float`, `dec` and `nchar` (low).** All three are accepted before a literal (checked on the server), but they were not in the word list.
   - Fix: added them to `SQL_TYPE_WORDS`.
   - Cases: `float '1.5'`, `float(53) '1.5'`, `dec '2'`, `nchar 'x'`.
3. **Rule 2f missed a keyword used as the alias (medium).** `… as first(a int4)` and `with ordinality as key(…)` passed. These are valid SQL (checked on the server), but the alias word was in the `NOT_ALIAS` keyword list, so the check was skipped.
   - Fix: after `as` or `ordinality`, the word before `(` now always opens a column definition list. After `)`, the keyword list still applies, so `over (` and `filter (` stay out.
   - Cases: the two forms above, and `with ordinality range(a int4, n int8)`.
4. **Rule 2f refused a correct body (medium; TSEC1S04 must be able to comply).** A window definition such as `window w as (partition by y order by z)` was read as a column definition list and gave a false 2f finding.
   - Fix: content that starts with an optional window name and then `partition by`, `order by`, or a frame clause (`rows`, `range` or `groups` followed by `between`, `unbounded` or `current`) is not a column list.
   - Case: two windows with no finding.
5. **Rules 2b and 2i could be hidden by a comment inside dynamic SQL (medium).** Inside a literal, these rules read only the raw text, so `execute 'select cast/**/(1 as text)'` and `execute 'create/**/table …'` passed.
   - Fix: 2a, 2b and 2i now also read each literal's SQL with its comments removed. The raw-text reading is unchanged.
   - Cases: both forms.
6. **Rule 2i missed some type-bearing statements (low).** It did not catch `alter type … add attribute`, `alter attribute … type`, `create foreign table` or `prepare p(<types>)`.
   - Fix: added the four patterns.
   - Cases: four more statements in the existing loop, each tested both in code and in a dynamic SQL string.

## What I checked and found right

- **Scope.** The scope query lists no schemas or owners. It excludes only `pg_catalog`, `information_schema` and the temporary schemas.
- **Non-definer functions with a path.** These are in scope: run directly, `platform.signup_insert` and `tenant_fn.protect` appear with their rule 1 finding.
- **Every database is read.** The test covers the platform database and every `tenantDatabases()` target.
- **Each connection is new.** `withConn` opens a new connection each time, so the `set search_path` in `readCatalog` reaches no other test.
- **Rule 1.** It handles a missing path, `pg_temp` first and twice, `"$user"`, a missing schema, a temporary schema, and creators through the ACL or through membership. In this database the only schema with a creator is `public` (`erp_migrator` may create there). No function path uses `public`, so TSEC1S04 can comply.
- **`pg_catalog.record`.** It is accepted in a plpgsql declaration (checked on the server), so 2c does not block TSEC1S04.
- **Bodies TSEC1S04 must satisfy.** T14R's two 1401 bodies and the passing cases stay without findings.
- **Today's findings.** They are the ones the report lists: 54 on `erp_test`, plus one rule 1 finding per function. I saw no false positive in them.
- **Honest tests.** The test assertions are exact, and the catalog case prints every finding. Nothing is mocked away. The report's deviation 8 (`toContain` for the `create cast` statement, which also matches 2b) is sound.
- **Copied code and frozen files.** No file is copied and no dependency was added, so `THIRD_PARTY.md` needs no row. No frozen contract file changed (`docs/contracts/**` and `packages/*/test/contract/**` are untouched).

## Commands run after the fixes

- `pnpm typecheck`, `pnpm lint` and `pnpm check` all exit 0.
- `tsc` on the three files through a scratch tsconfig exits 0. The package tsconfig does not include `test`.
- `pnpm test packages/db/test/security/definer-rules.test.ts`: 48 passed.
- `pnpm test:collect packages/db/test/security/definer-functions.test.ts`: exit 0.
- The gate probe (`steps[2].checks[2].cmd`) exits 0 and prints nothing.
- `pnpm verify` was not run. The brief says the catalog test fails by design until TSEC1S04, so verify cannot pass for this step.
- `git status --short` shows only the two changed owned files, the reports and the orchestrator's `autobuild/state.json`.
