# TDEPS01 · Deploy build: the Vercel mechanism confirmed from the sources, `tools/build/functions.mjs`, hosted entries moved, vercel.json buildCommand, CRON_MODE=external, deploy-config migrated

## Outcome

A plain Vercel deploy of the committed repository works for both hosting projects (roots
`apps/client`, `apps/admin`), and so does the CI deploy (`vercel build --prod`, then
`vercel deploy --prebuilt`, job `deploy` of `.github/workflows/ci.yml`). Today it fails with
`FUNCTION_INVOCATION_FAILED`: every `exports` of `packages/*/package.json` points at `./src/*.ts`,
so the compiled function cannot resolve `@erp/*` at run time (QDEP.1). TDEPS02 builds the check
on the interface this step fixes.

**1. Confirm the mechanism first (read only, search, never open a 3 MB `dist` file whole).**
`npm pack` into a scratch folder outside the repository, then `grep -n` with a few lines of
context for `buildOutputVersion`, `.vc-config.json`, `launcherType`, `shouldAddHelpers`,
`detectBuilders`, `getTransformedRoutes`, `crons`, `regions` in: `@vercel/static-build@36.0.0`
(the planner saw it return `buildOutputVersion: 3` when `<root>/.vercel/output/config.json`
exists after the build command, before `outputDirectory`), `@vercel/node`, `@vercel/fs-detectors`,
`@vercel/routing-utils`, and `vercel@68.9.0` (pinned in ci.yml; `commands/build`: how it merges
vercel.json routes, headers, crons and regions with a v3 output, and what an `api/` folder or a
`functions` key adds). `gh api repos/vercel/vercel/contents/<path>` (REST) may be read too.
Network: npm registry and `gh api` only; never call Vercel. Allowed once: `pnpm dlx vercel@68.9.0
build` in a scratch copy with a hand-written `.vercel/project.json`, if it runs without a token
(no deploy, never in verify); put the result in the report and `docs/DECISIONS.md`. Cite each
finding as package@version, file, matched lines, in `- TDEPS01:` lines of `docs/DECISIONS.md`,
together with how region `fra1` reaches the function and Vercel Hobby's cron limit (more often
than daily is refused; confirm it).

**2. Recommended layout (follow the sources where they say otherwise, and record why).**
- `tools/build/functions.mjs` (plain Node, no tsx) exports
  `buildFunctions({ app, root = repoRoot, outDir, functionsOnly = false, cronMode })` and runs as
  `node ../../tools/build/functions.mjs <app>`. It bundles `apps/<app>/server/hosted.ts` with
  esbuild into `functions/api/index.func/index.mjs` (`platform: 'node'`, `target: 'node22'`,
  `format: 'esm'`, `metafile: true`, everything inlined; a banner defining `require`,
  `__dirname`, `__filename`; consider `ignoreAnnotations: true` for packages marked
  `sideEffects: false`; an explicit externals list is allowed, each entry with a reason line in
  `docs/DECISIONS.md`). It returns, per app, the paths it wrote and the esbuild metafile and
  warnings (TDEPS02 scans them). Without `functionsOnly` it also writes `static/` (the app's Vite
  `dist`) and `config.json` (`version: 3`, routes from the app's `vercel.json` `headers` and
  `rewrites` plus the filesystem handle, the crons). It works for every `apps/<name>` with a
  `vercel.json` and reads each app's cron from that app's own source (a later track adds
  `apps/portal`, which has no cron).
- **Function shape:** the default export is a Node `(req, res)` listener (`handle(app)` of
  `@hono/node-server/vercel`, or `getRequestListener`), with the `.vc-config.json` the sources show
  for that shape (`runtime: "nodejs22.x"`, `handler: "index.mjs"`, launcher fields, `maxDuration:
  30`). If you keep `export default { fetch }`, name in DECISIONS the version and file of the
  launcher that supports it; TDEPS02's harness then emulates exactly that launcher.
- The hosted entries move from `apps/<app>/api/index.ts` to `apps/<app>/server/hosted.ts` (the
  admin keeps `hostedFetch` and with it the `TENANT_SECRETS_KEYS` refusal); `api/` is removed and
  `functions` leaves `vercel.json` (an `api/` folder would make Vercel build the old function too).
  Update the import in `packages/server-admin/test/gate/fixtures/hosted-child.mjs`, the comments in
  `packages/server-admin/test/gate/entry.test.ts` (lines 3, 114) and `apps/admin/server/index.ts`
  (line 39).
- **Wiring:** `buildCommand` of each `apps/<app>/vercel.json` is
  `pnpm build && node ../../tools/build/functions.mjs <app>`; the app's `build` script stays
  Vite-only (`tools/checks/markers.mjs` line 49 runs the client build in every verify).
- **Hobby cron (QDEP.3):** with the build variable `CRON_MODE=external` the output has no cron;
  without it the every-minute cron of `/api/internal/cron` is there, as today. If the sources show
  Vercel merges `vercel.json` crons itself, move the cron to a file the build owns and make
  deploy-config check that file. Declare `CRON_MODE=` with a comment in `.env.example`.
- `vercel.json` stays the one source of regions, headers, rewrites and `git.deploymentEnabled`.
- `.vercel/` output is ignored everywhere: `.gitignore`; `skipDirs` in `tools/checks/lib.mjs`
  and `tools/checks/record-tables.mjs` line 14; `SKIP` in `tools/kpi/k1-selftest.mjs` line 63;
  `"!**/.vercel"` in `biome.json`.
- `esbuild` (and `@vercel/routing-utils` if used) become root devDependencies at exact versions in
  the `catalog:` of `pnpm-workspace.yaml` (`esbuild` `0.28.2` is locked already), with their
  `allowedMajor` entries in `tools/checks/pins.mjs`; `pnpm install` updates the lockfile.

**3. `tools/checks/deploy-config.mjs` follows the layout without losing a rule:** region `fra1`,
`git.deploymentEnabled.main` false, the `/api/*` rewrite and `/index.html` fallback, the three
cache rules, exactly one every-minute cron of `/api/internal/cron` in the default build of the
client and the admin; `api/index.ts` replaced by `server/hosted.ts`; the buildCommand runs
`tools/build/functions.mjs`. Its fixtures change only as the layout needs and each still fails.

**4. Tests** in `tools/build/test/functions.test.ts`: `buildFunctions({ functionsOnly: false })` on a
temporary app with a fake `dist` writes `static/index.html`, `config.json`, `.func/index.mjs`,
`.func/.vc-config.json`; for each real `apps/*/vercel.json`, every headers entry (source, key,
value) and the region appear exactly once in the effective result (vercel.json plus `config.json`),
and the cron appears once in the default variant and not at all with `CRON_MODE=external`. No
bundling of the real client in the unit test (TDEPS02's check does it).

**Rule 14 of `autobuild/RULES.md` applies** (bundling, Vercel's route format): installed packages
first, then npm; allowed licences only; nothing from n8n or `docs/SPEC.md` section 4; a copied
file gets its `THIRD_PARTY.md` row. Say in the report what was searched and used.

## Read

- `autobuild/SPEC.md`; both `vercel.json`, `package.json`, `api/index.ts`, `server/index.ts` of
  `apps/client` and `apps/admin`; `tools/checks/deploy-config.mjs` and its fixtures;
  `tools/checks/lib.mjs` lines 1 to 40; `pnpm-workspace.yaml`; `tools/checks/pins.mjs` lines 1 to 40

## Owns

- `tools/build/functions.mjs`, `tools/build/test/**`; `tools/checks/deploy-config.mjs` and its
  fixtures; the `skipDirs`/`SKIP` lines named above; `biome.json`, `.gitignore`, `.env.example`
  (`CRON_MODE`)
- `apps/{client,admin}/vercel.json`, `server/hosted.ts`, removal of `api/`; the named comment and
  import lines; root `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/checks/pins.mjs`
  (`allowedMajor`), `THIRD_PARTY.md` (copied files only); `docs/DECISIONS.md` (`- TDEPS01:` lines)

## Do not change

- `packages/server/src`, `packages/server-admin/src`, `packages/db/src` (if something cannot be
  bundled, report why); frozen contract files; `.github/workflows/ci.yml`; the `exports` of
  `packages/*/package.json`; `tools/checks/index.json` and `deploy-build` (TDEPS02's).

## Interfaces

- Provides to TDEPS02: `buildFunctions(...)` with its return value (paths, metafile, warnings), the
  function shape and launcher, the allowed externals list (exported), `CRON_MODE`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/build packages/server-admin/test/gate` passes; `tools/build/test/functions.test.ts` exists.
- `node tools/checks/deploy-config.mjs` and `pnpm check:selftest` exit 0.
- Each app's buildCommand, run in its folder, writes `.vercel/output` with `static/index.html`
  (client also `static/sw.js`), `config.json`, `functions/api/index.func/.vc-config.json`; then
  `pnpm check` exits 0.
- `pnpm check:licences` and `node tools/checks/pins.mjs` exit 0; `apps/*/api/` no longer exist.
- `docs/DECISIONS.md` ends with the `- TDEPS01:` lines (sources cited, region, Hobby cron, externals).

## Out of scope

- The check `deploy-build` (TDEPS02); host rules (TDEPS03); documents (TDEPS05); any deploy; any
  UI; new browser tests (the suite is at its limit).
