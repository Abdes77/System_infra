# TDEPS02 · The check `pnpm check:deploy-build`: build like Vercel, scan the metafile, serve with plain node over HTTP, KDEP1

## Outcome

`pnpm verify` (through `pnpm check`) and CI's verify job fail whenever a hosted function would
not start on Vercel: a `.ts` import, an unresolved `@erp/` module, a package left outside the
bundle, or a function that does not answer. The check builds the functions exactly as the
buildCommand does, through `buildFunctions` of `tools/build/functions.mjs` (TDEPS01; read its
`- TDEPS01:` lines in `docs/DECISIONS.md` for the function shape, the launcher and the allowed
externals).

`tools/checks/deploy-build.mjs`, script `check:deploy-build` in the root `package.json`, entry
`"deploy-build"` in `tools/checks/index.json` **before** `"selftest"`. It:

1. **Root:** the first argument that does not start with `--` (as `tools/checks/deploy-config.mjs`
   line 9; pnpm 10 passes a literal `--`), else the repository. Fails when the root has no
   `apps/*/vercel.json`. Ignores `--no-build` and `--dist=…` (the self-test passes them).
2. **Builds** with `buildFunctions({ app, root, functionsOnly: true, outDir: mkdtemp(...) })` per app.
3. **Scans the esbuild metafile, not the text:** fails on any import left external that is not in
   TDEPS01's allowed list, any `.ts`, `.tsx`, `.mts`, `.cts` specifier, any `@erp/` import; turns
   esbuild warnings about an unresolved dynamic import, an unbundled `require` or `__dirname` into
   failures (an allowlist entry only with a `- TDEPS02:` reason line in `docs/DECISIONS.md`). An
   esbuild resolve error of an `@erp/` package is reported as `unresolved @erp/ module <specifier>`.
4. **Serves from a copy outside the repository:** copies the `.func` folder into `os.tmpdir()`
   (`mkdtemp`, removed in `finally`), and spawns `node --no-experimental-strip-types` (Node 22.23
   strips types by default; no tsx, no `--import`) on a harness file of its own that serves the
   function with `http.createServer` on port 0, the way the launcher TDEPS01 named does, and
   prints the port. The child's environment: the variables of `.env.test`, plus `PATH` and `HOME`
   only, `APP_ENV=test`, a random `CRON_SECRET`, without `DISPATCH_TENANT_DATABASE_URL` (no drain
   pass) and, for the admin, without `TENANT_SECRETS_KEYS`. Parent timeout about 30 s per child,
   then kill. A child that exits before it listens fails the app with
   `does not start under plain node: <first error line>`.
5. **Calls over real HTTP, per app** (`Host` header `app.<APP_DOMAIN>` for the client,
   `admin.<APP_DOMAIN>` for the admin): `GET /api/health` → 200 and `{ ok: true }`;
   `GET /api/internal/cron` with `Authorization: Bearer <the CRON_SECRET>` → 200; `GET
   /api/auth/get-session` → any status below 500. Once more for the admin, with
   `TENANT_SECRETS_KEYS` set: `/api/health` → 503. On a failure print status, body and the child's
   stderr; on `database-unavailable` the message names `pg_ctlcluster 16 main start`.
6. **`--kpi`** writes `KDEP1` with `writeReading` of `tools/kpi/lib.mjs`: `value` = apps whose
   calls all passed, `pass` only when that equals the number of apps found and is at least 2,
   `target` as in `autobuild/plan.json`, `detail` per app (bundle size, time to answer, result).
7. Ends with `finish('deploy-build', errors, summary)`; both apps in under 60 s here.

**Fixtures** (`docs/HOWTO.md`, "Add a check"), each with the minimum files (`apps/x/vercel.json`,
`apps/x/server/hosted.ts`) and an `expect.txt` holding exactly the text below:
- `tools/checks/fixtures/deploy-build/unresolved-erp/`: the entry imports `@erp/deploy-build-missing`;
  `expect.txt`: `unresolved @erp/ module @erp/deploy-build-missing`
- `tools/checks/fixtures/deploy-build/ts-import/`: the entry does a top-level
  `await import(new URL('./late.ts', import.meta.url).href)` beside a `late.ts`;
  `expect.txt`: `does not start under plain node`

Rule 14 of `autobuild/RULES.md`: a check of our own build; no search beyond the installed
packages (`esbuild`, `@hono/node-server`). Say so in the report.

## Read

- `tools/build/functions.mjs` (its exports and return value) and the `- TDEPS01:` lines of `docs/DECISIONS.md`
- `tools/checks/deploy-config.mjs` lines 1 to 12, `tools/checks/lib.mjs` (`finish`),
  `tools/checks/selftest.mjs`, `tools/checks/index.json`, `docs/HOWTO.md` "Add a check"
- `tools/kpi/lib.mjs` lines 1 to 45; `.env.test` (names); `packages/server/src/routes/cron.ts` lines 75 to 110

## Owns

- `tools/checks/deploy-build.mjs`, its harness `tools/checks/deploy-build-harness.mjs` (not under
  `tools/build`, which is TDEPS01's), `tools/checks/fixtures/deploy-build/**`, `tools/checks/index.json` (one entry), the root
  `package.json` script; `docs/DECISIONS.md` (`- TDEPS02:` lines, only for allowlist entries or
  choices)

## Do not change

- `tools/build/**`, `apps/**`, `packages/**` (TDEPS01's and the product's); if the build itself is
  wrong, report `STATUS: BLOCKED` with what is wrong.

## Interfaces

- Consumes: `buildFunctions` and the allowed externals of TDEPS01.
- Provides: `pnpm check:deploy-build [-- --kpi]` for TDEPS06; its messages for TDEPS05's runbook.

## Done when

- `pnpm verify` exits 0.
- `pg_ctlcluster 16 main start; pnpm check:deploy-build` exits 0: both apps built, scanned, served
  with plain node over HTTP from a copy outside the repository, every call of item 5 as expected.
- `tools/checks/index.json` lists `deploy-build` before `selftest`.
- Each fixture fails with the text of its `expect.txt`; `pnpm check:selftest` exits 0.
- `pnpm check:deploy-build -- --kpi` writes a passing `KDEP1` (restore `autobuild/kpi.json` from
  git afterwards: TDEPS06 takes the reading).

## Out of scope

- Changes to the build (TDEPS01); host rules (TDEPS03); documents; any deploy or call to Vercel.
