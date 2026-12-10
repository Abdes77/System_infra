# TDEPS01 · Deploy build: each Vercel function bundled at build time without run-time .ts, and `pnpm check:deploy-build` in verify

## Outcome

A plain Vercel deploy of the committed repository works for both hosting projects (root
`apps/client` and root `apps/admin`), and so does the CI deploy (`vercel build --prod` then
`vercel deploy --prebuilt`, `.github/workflows/ci.yml` job `deploy`). Today it fails with
`FUNCTION_INVOCATION_FAILED`: Vercel compiles `api/index.ts` and the workspace `.ts` it reaches,
but every `exports` entry of `packages/*/package.json` points at `./src/*.ts`, so the function
cannot resolve `@erp/*` at run time (QDEP.1, `autobuild/SPEC.md`). After this step:

1. **One build script owns the hosted output.** `tools/build/functions.mjs` (plain Node, no tsx)
   exports `buildFunctions({ app, root = repoRoot, outDir, functionsOnly = false })` and runs as
   `node ../../tools/build/functions.mjs <app>` from the app's build. It bundles the app's hosted
   entry with esbuild into one ESM file (`platform: 'node'`, `target: 'node22'`, `format: 'esm'`,
   every `@erp/*` and every npm dependency inlined, a `createRequire` banner for CommonJS code,
   JSON imports inlined) so that the function needs no `node_modules` and no `.ts` at run time.
   It works for every `apps/<name>` that has a `vercel.json` (a later track adds `apps/portal`).
2. **Recommended mechanism, to be confirmed first (see "Confirm before building"):** the build
   writes the Vercel Build Output API v3 tree `apps/<app>/.vercel/output/`: `static/` (the Vite
   `dist`), `functions/api/index.func/` (the bundle as `index.mjs` and a `.vc-config.json` with
   `runtime: "nodejs22.x"`, `handler: "index.mjs"`, the launcher settings `@vercel/node` itself
   writes for a web-handler entry, and `maxDuration: 30` as today), and `config.json` (`version: 3`,
   routes derived from the app's `vercel.json` `headers` and `rewrites` plus the filesystem
   handle, and its `crons`). `vercel.json` stays the one source of regions, headers, rewrites,
   crons and `git.deploymentEnabled`; the build derives `config.json` from it, never a second
   hand-written copy. Because a zero-config `api/` folder would make Vercel also build the old
   function (and the `functions` pattern `api/index.ts` would then match nothing), the hosted
   entry moves from `apps/<app>/api/index.ts` to `apps/<app>/server/hosted.ts` (same content;
   `server/` is already in each app's `tsconfig.json`, so it is now typechecked), `api/` is
   removed, and `functions` leaves `vercel.json` (its `maxDuration` moves into `.vc-config.json`).
   Update the import path in `packages/server-admin/test/gate/fixtures/hosted-child.mjs` and the
   comment naming `api/index.ts` (`apps/admin/server/index.ts` line 39).
3. **Wiring:** each app's build runs the script after `vite build` (either `buildCommand` in
   `apps/<app>/vercel.json` or the app's `build` script; both apps the same way). `.vercel/` is
   git-ignored. `esbuild` becomes a root devDependency, `0.28.2` in the `catalog:` of
   `pnpm-workspace.yaml` (already locked through tsx and vite; MIT); `pnpm install` updates the lockfile.
4. **The check.** `tools/checks/deploy-build.mjs` (script `check:deploy-build`, entry `"deploy-build"`
   in `tools/checks/index.json`, so `pnpm check`, `pnpm verify` and CI's verify job run it) calls
   `buildFunctions({ functionsOnly: true, outDir: <temporary folder> })` for every
   `apps/*/vercel.json`, then per function: (a) fails on any `.ts` specifier or bare `@erp/` import
   left in the bundle (static scan), naming file and specifier; (b) copies the `.func` folder to
   `os.tmpdir()` (outside the repository, so no workspace `node_modules` is found) and starts
   `node --no-experimental-strip-types` (Node 22.23 strips types by default; no tsx, no `--import`,
   `NODE_OPTIONS` cleared) on a separate harness file that imports the bundle's default export and
   calls its `fetch` with `GET http://app.<APP_DOMAIN>/api/health` (admin: `admin.<APP_DOMAIN>`) —
   importing the bundle must not run `start()`; the child gets `.env.test`'s variables, the admin
   one without `TENANT_SECRETS_KEYS` (`hostedFetch` refuses while it is set); it requires 200 and
   `{ ok: true }` and prints status, body and stderr otherwise; (c) checks `.vc-config.json`
   (`runtime`, `handler`, `maxDuration` 30) and that `config.json` sends `/api/*` to the function,
   falls back to `/index.html` and has the one every-minute cron of `/api/internal/cron`; (d) with
   `--kpi` writes `KDEP1` through `writeReading` of `tools/kpi/lib.mjs` (`value`: functions that
   answered 200; `target` as in `autobuild/plan.json`; `pass`; `detail`: per app bundle size, time
   to answer, result). It takes an optional root folder as first argument, ignores `--no-build` and
   `--dist=…` (the self-test passes them), ends with `finish('deploy-build', errors, summary)`, and
   builds functions only (no Vite), both apps in under 60 s. Fixtures (`docs/HOWTO.md`, "Add a
   check"), each with the minimum files and an `expect.txt`:
   `tools/checks/fixtures/deploy-build/unresolved-erp/` (an entry importing an `@erp/` package that
   does not exist) and `tools/checks/fixtures/deploy-build/ts-import/` (a bundle that keeps a
   run-time import of a `.ts` file, for example a computed `await import('./late' + '.ts')`).
5. **`tools/checks/deploy-config.mjs` follows the new layout without losing a rule**: it still
   requires region `fra1`, `git.deploymentEnabled.main` false, the `/api/*` rewrite and the
   `/index.html` fallback, the three cache rules and exactly one every-minute cron of
   `/api/internal/cron` in each `vercel.json`; `apps/<app>/api/index.ts` is replaced by
   `apps/<app>/server/hosted.ts`, and it also requires that the app's build runs
   `tools/build/functions.mjs`. Update its three fixtures only as far as the layout change needs
   (each must still fail for its own reason). Never remove a rule.
6. Unit tests in `tools/build/test/functions.test.ts`: the `config.json` derived from a small
   `vercel.json` (rewrites, headers, crons); the client bundle has no `.ts` or `@erp/` specifier.

**Confirm before building (one short look, read only).** Download into a scratch folder outside
the repository with `npm pack` and read: `@vercel/static-build@36.0.0` `dist/index.js` (the
planner saw that after the build command it returns `buildOutputVersion: 3` when
`<root>/.vercel/output` holds a `config.json`, before looking at `outputDirectory`), `@vercel/node`
(the `.vc-config.json` it writes for an entry whose default export is `{ fetch }`),
`@vercel/fs-detectors` (`detectBuilders`: what an `api/` folder or a `functions` key adds beside
the static build), and `@vercel/routing-utils` (`getTransformedRoutes`: vercel.json `headers`,
`rewrites` to Build Output routes). `gh api repos/vercel/vercel/contents/<path>` (REST) may be
used for the Build Output API v3 spec. Network: npm registry and `gh api` only; never call Vercel.
If the sources show that a different layout is needed (for example that vercel.json crons are
merged by Vercel itself, or that an `api/` folder is harmless), follow the sources, keep the
outcome above, and write what you found and chose in `docs/DECISIONS.md`.

**Rule 14 of `autobuild/RULES.md` (existing code first) applies**: bundling and Vercel's route
format are generic. Use installed packages first (`esbuild`), then the npm registry
(`@vercel/routing-utils`, Apache-2.0, as a devDependency at an exact catalog version, if it fits);
nothing from n8n or the projects of `docs/SPEC.md` section 4; a copied file gets its row in
`THIRD_PARTY.md`. Say in the report what was searched and used.

## Read

- `autobuild/SPEC.md` (QDEP.1); both `vercel.json`, `package.json` and `api/index.ts` of `apps/client`
  and `apps/admin`; `apps/*/server/index.ts` (entry guards, `hostedFetch`)
- `tools/checks/deploy-config.mjs`, `lib.mjs`, `selftest.mjs`, `index.json`; `docs/HOWTO.md` "Add a check"
- `tools/kpi/lib.mjs` lines 1 to 45; `.env.test` (names); `packages/server-admin/test/gate/fixtures/hosted-child.mjs`
- `.github/workflows/ci.yml` job `deploy` (read only); `pnpm-workspace.yaml`; `tools/checks/pins.mjs` head

## Owns

- `tools/build/functions.mjs`, `tools/build/test/**`, `tools/checks/deploy-build.mjs` and its
  fixtures, `tools/checks/index.json` (one entry), `tools/checks/deploy-config.mjs` and its fixtures
- `apps/{client,admin}/vercel.json`, `package.json` (build script), `server/hosted.ts` (moved from
  `api/index.ts`, `api/` removed); the comment in `apps/admin/server/index.ts`; the import path in
  `packages/server-admin/test/gate/fixtures/hosted-child.mjs`
- root `package.json`, `pnpm-workspace.yaml` (catalog line), `pnpm-lock.yaml`, `.gitignore`,
  `THIRD_PARTY.md` (only for a copied file); `docs/DECISIONS.md`: `- TDEPS01: …` lines at the end
  (the mechanism and why, what the Vercel sources showed, the esbuild settings, what the check runs)

## Do not change

- `packages/server/src/**`, `packages/server-admin/src/**`, `packages/db/src/**` (if something
  cannot be bundled, report why); frozen contract files; `.github/workflows/ci.yml` (its
  `vercel build` runs the same build); the `exports` of `packages/*/package.json` (tests, tsx
  and Vite keep reading the sources).

## Interfaces

- Provides: `buildFunctions(...)`, `node tools/build/functions.mjs <app>`, `pnpm check:deploy-build`
  (`--kpi` for KDEP1, TDEPS04), the hosted entries `apps/<app>/server/hosted.ts` (TDEPS05 documents them).

## Done when

- `pnpm verify` exits 0, and `tools/checks/index.json` lists `deploy-build`.
- `pg_ctlcluster 16 main start; pnpm check:deploy-build` exits 0: both functions built, scanned,
  started from a copy outside the repository with plain node, `/api/health` 200 each; under 60 s.
- `node tools/checks/deploy-build.mjs tools/checks/fixtures/deploy-build/unresolved-erp` and
  `… /ts-import` each exit non-zero with the expected text; `pnpm check:selftest` exits 0.
- `node tools/checks/deploy-config.mjs` exits 0; each earlier rule still fails its fixture.
- The build of each app (its `buildCommand`) writes the complete `.vercel/output` tree, whose
  `config.json` holds the headers, rewrites and cron of the app's `vercel.json`.
- `pnpm test tools/build packages/server-admin/test/gate` passes; `pnpm check:licences` and
  `node tools/checks/pins.mjs` pass.
- `docs/DECISIONS.md` ends with the `- TDEPS01:` lines; the report says what the Vercel sources
  showed and what rule 14 search found.

## Out of scope

- Host rules and test hosting mode (TDEPS02); documents (TDEPS05); any deploy, call to Vercel or
  `vercel build` (it needs a linked project); any UI; new browser tests (the suite is at its limit).
