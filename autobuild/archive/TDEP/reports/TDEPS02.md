STATUS: DONE

# TDEPS02 · pnpm check:deploy-build

Built: `tools/checks/deploy-build.mjs`, `tools/checks/deploy-build-harness.mjs`, fixtures
`tools/checks/fixtures/deploy-build/{unresolved-erp,ts-import}/` (each `apps/x/vercel.json`,
`apps/x/server/hosted.ts`, `expect.txt`; ts-import also `late.ts`), the `check:deploy-build`
script in `package.json`, the `"deploy-build"` entry before `"selftest"` in
`tools/checks/index.json`, and two `- TDEPS02:` lines in `docs/DECISIONS.md`.

## Done when

- `pnpm verify` exits 0: ran in full (background, about 20 min here): `verify: ok`, exit 0
  (`check ok: ... record-tables, deploy-build, selftest`; Test Files 691 passed | 14 skipped).
- `pg_ctlcluster 16 main start; pnpm check:deploy-build` exits 0:
  `deploy-build ok: 2 function(s) built, scanned and served under plain node from a copy outside the repository (admin 12.9 MB, client 12.6 MB; 7.0 s)`.
  Per app: build via `buildFunctions({ functionsOnly: true, outDir: mkdtemp })`, metafile scan,
  copy of the `.func` folder plus the harness into `os.tmpdir()` (removed in `finally`), child
  `node --no-experimental-strip-types` with cwd in that copy and env = `.env.test` + PATH, HOME,
  APP_ENV=test, random CRON_SECRET, minus DISPATCH_TENANT_DATABASE_URL (and TENANT_SECRETS_KEYS
  for the admin); `/api/health` 200 `{ok:true}`, `/api/internal/cron` with Bearer 200,
  `/api/auth/get-session` < 500; admin again with TENANT_SECRETS_KEYS → `/api/health` 503.
- `tools/checks/index.json` lists `deploy-build` before `selftest`: tail is
  `"record-tables", "deploy-build", "selftest"`.
- Each fixture fails with its `expect.txt`; `pnpm check:selftest` exits 0:
  `selftest: deploy-build/ts-import fails as expected`, `selftest: deploy-build/unresolved-erp fails as expected`,
  `selftest ok: 154 fixtures of 28 checks`. Direct outputs:
  `apps/x: unresolved @erp/ module @erp/deploy-build-missing` and
  `apps/x: does not start under plain node: Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/tmp/erp-deploy-build-x-.../run/functions/api/index.func/late.ts' ...`.
  Also checked by hand with a scratch fixture: an unresolved `require` left external is reported
  as `external outside the allowed list: not-a-real-pkg-xyz`.
- `pnpm check:deploy-build -- --kpi` writes a passing KDEP1:
  `deploy-build: KDEP1 pass (2/2)`; entry `{"value":2,"target":"<plan.json target>","pass":true,"detail":{"admin":{"bundleBytes":13533357,"msToAnswer":907,"result":"passed","seconds":2.9},"client":{"bundleBytes":13232350,"msToAnswer":891,"result":"passed","seconds":4.6}}}`.
  `autobuild/kpi.json` restored from git afterwards.

## Rule 14

A check of our own build: no search beyond the installed packages; it uses `esbuild` (through
`buildFunctions`) and Node built-ins only. Nothing copied, no THIRD_PARTY.md row.

Deviations:
- Allowed externals = Node built-ins (`isBuiltin`) + TDEPS01's `FUNCTION_EXTERNALS` (empty) +
  `pg-native` (esbuild leaves it external because `pg` requires it inside `try`; reason line
  `- TDEPS02: allowlist` in docs/DECISIONS.md) + esbuild's inlined `<runtime>` helper entry.
- The harness is copied beside the function into the temporary folder and run from there (cwd
  there too), so nothing in the child resolves from the repository.
- `.env.test` is always read from the repository, also for a fixture root.

Skipped: none.
