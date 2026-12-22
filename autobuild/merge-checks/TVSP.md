VERDICT: OK TO MERGE

Independent review of `git diff origin/main...origin/claude/final-build-tvsp` (head a4125877), by reading the code. The reviewer did not write this work. No full suite was run: node_modules is not installed in the review checkout. Line numbers are on the branch head.

## MUST

None.

## Q1: tests, assertions, checks and time limits

- NOTE packages/server/test/custom-domains-safety.test.ts:460: `readFakeInbox` becomes `readFakeInboxSince(to, since)` (already on main). Each count is taken before and after the action in the same window, so every assertion still checks the same thing, including "nobody else got mail" and "not sent again".
- NOTE packages/server-admin/test/boundary/startup.test.ts:60: the two entry starts now run in parallel in `beforeAll`. Each case still asserts a non-zero status, the stderr message and no "listening". The 60 s limit on the child process is the same value as before.
- NOTE packages/permissions/test/service.test.ts:378: `allows(service, row, null)` is now computed once per round instead of once per user. It does not depend on the user, so the checked pairs and counters are the same.
- NOTE: dozens of files switch from `process.env.X = …` / `delete` to `vi.stubEnv`, and add a top-level `afterAll(vi.unstubAllEnvs / restoreAllMocks / useRealTimers / unstubAllGlobals)`. The values and assertions are unchanged.
- NOTE packages/server-admin/test/overrides/support.ts:41: `ensureFeatures` inserts the `workflows.core` feature row the way `pnpm seed:platform` does. This removes a dependence on file order and loosens nothing.
- No `it`/`describe`/`expect` lines were removed. No `.skip`, `skipIf`, `runIf`, `.todo`, `retry`, `testTimeout` or `hookTimeout` was added. No existing per-test timeout was raised; the only new timeouts are on new tool tests (tools/checks/test/licences.test.ts, tools/test/verify-runner.test.ts). vitest.config.ts sets no test or hook timeout, so the 5 s default stands. No file under a frozen contract test directory was changed.

## Q2: isolation, permission and security helpers

- NOTE packages/server/test/isolation/world.ts:1209-1320: `fingerprint` and `refresh` now use one held migrator connection (packages/db/test/held-conn.ts). The per-table and per-platform-entry reads are folded into one `union all` statement each.
  - The set of tables (read from the catalog inside the same transaction), the per-table count and md5, and the platform entries and their filters are unchanged.
  - `$1`/`$2` are renumbered per entry and every value is passed as a parameter.
  - `app.tenant_id` is set with `is_local=true` and the transaction ends in `finally`.
  - `heldConn` closes the connection on any error, so no tenant setting can leak to the next run.
  - The fingerprint is still per tenant, and the tests still create separate tenants A and B.
- NOTE packages/permissions/test/matrix/part-03.test.ts: `asOwner` uses a held admin connection per describe, with the same begin / `set_config(…, true)` / commit sequence. Each describe still has its own tenant.
- NOTE packages/server/test/permissions/support.ts:106: the helper `draft()` reads `getDraft(ws.db)` instead of calling `builder.draftGet` as the admin. This is the same `draft` the procedure returns, minus `limits`, which no caller reads.
  - The permission assertions on `builder.draftGet` itself are untouched (builder-grants.test.ts:236, published-grants.test.ts:118, preview-conditions.test.ts:267).
  - Small loss: `draft()` no longer implicitly proves that the admin can read the draft.
- SHOULD vitest.config.ts:675: the new `node` project runs with `isolate: false`, so test files share a worker's module state.
  - The isolation and permission suites are forced isolated (ISOLATED_DIRS: packages/server/test/isolation, packages/server/test/permissions, packages/permissions/test). sql-isolation.test.ts runs alone and isolated.
  - Other files, including packages/server/test/security/F-03, F-09 and F-12 and the db contract tests, now share modules when they undo their own env, spy and timer changes.
  - Risk: a product module that reads env once at import could make a later file's `vi.stubEnv` ineffective. That would usually fail a test rather than pass one, but it could mask one.
  - The pattern-based classifier (ISOLATION_PATTERNS / UNDOABLE_REASONS) is a reasonable guard, not a proof. Consider adding packages/server/test/security to ISOLATED_DIRS in a follow-up.
- NOTE scratch databases (server-admin/test/restore/scratch.ts, staff-roles/scratch.ts, tools/perf/test/resplit.test.ts, tools/rehearse/test/hosted-restore.test.ts) are now copies of a migrated template.
  - Each test still gets its own database.
  - Database-level ACLs, including migration 0095's revoke of TEMP, are copied explicitly through `datacl` (packages/db/src/testing.ts:270).
  - The migrations set no per-database GUCs (`alter database … set`) that a copy would miss.
  - The template name hashes every migration file plus migrate.ts, which imports nothing else that shapes the SQL. A changed migration therefore gets a new template.
  - If the template is missing, the helpers fall back to migrating the database themselves.

## Q3: packages/db/src/testing.ts

- NOTE packages/db/src/testing.ts:208-275: this only adds exports (`SCRATCH_TEMPLATE_PREFIX`, `scratchTemplateName`, `createFromScratchTemplate`).
  - The module is the `@erp/db/testing` entry. In product code it is imported only by other `src/testing.ts` seams (jobs, server), and the check suite's egress-only fixtures still refuse a testing import in src.
  - Import has no side effect beyond computing a path; the hash is computed lazily.
  - No change to `getTenantDb`, the roles, RLS or connection code. No production behaviour change.

## Q4: pnpm verify (tools/verify.mjs, tools/verify-run.mjs)

- NOTE tools/verify-run.mjs: `plan()` throws unless the lanes name typecheck, lint, check and test exactly once each. Ensure runs first, and the lanes run only if it passes.
  - A failure in any phase, in either lane, sets `firstFailure` (`code || 1`), stops the other phases, and returns that status (line 306).
  - A phase killed by a signal maps to 128 (line 249). A spawn error maps to 127.
  - A phase that exits 0 after being stopped is reported as stopped, never ok. An interrupt returns 130.
  - Nothing can make verify return 0 while a phase failed or was skipped.
- NOTE: `pnpm verify --only <phase>` runs a single phase and can exit 0. This is opt-in only: the package.json `verify` script and CI call it with no arguments. The test phase only adds reporter flags to `vitest run`.

## Q5: licence check (tools/checks/licences.mjs)

- NOTE: there is no cache. license-checker is replaced by one `pnpm ls -r --depth Infinity --parseable` pass, which reads each package's package.json.
  - Production deps are found by walking `dependencies`, `optionalDependencies` and peers from every workspace project. An optional peer counts only when the project installs it. An unnamed licence falls back to `pnpm licenses list`.
  - `verdict()` keeps the old rule text exactly. Private packages are still excluded, as before.
  - Now fails, and did not before: a pnpm failure, an unreadable manifest, no workspace project found, or no installed package while package.json has dependencies (new fixture not-installed/).
  - NODE_ENV and npm_config_production are cleared so dev packages are still listed. The THIRD_PARTY.md checks are unchanged.
  - Every package is reused fresh on each run, so a new or changed dependency cannot be hidden.
  - Residual: equivalence with license-checker's production walk is argued in docs/DECISIONS.md (TVSPS03), not proven by a test against the real tree. That is acceptable.

## Other

- NOTE tools/db/prune-test-tenants.mjs and tools/db/global-setup.mjs: upkeep now runs in parallel under advisory locks (TEST_LOCKS). This touches only closed test tenants older than the cutoffs, not assertions.
- NOTE: there is no automatic gate that runs tools/test/count.mjs against tools/test/count-baseline.json inside verify or CI; it is a manual or acceptance tool. Consider wiring it into CI if the baseline should guard future changes.
