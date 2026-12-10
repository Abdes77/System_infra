STATUS: DONE

# TDEPS01: deploy build (Build Output API v3), hosted entries moved, CRON_MODE

## Done when

- `pnpm verify` exits 0. Ran in full (typecheck, lint, check, test), with the built
  `apps/*/.vercel/output` present: `Test Files 691 passed | 14 skipped (705)`,
  `Tests 25582 passed | 23 skipped`, `verify: ok`, exit 0.
- `pnpm test tools/build packages/server-admin/test/gate` passes: `Test Files 3 passed (3)`,
  `Tests 39 passed (39)`. `tools/build/test/functions.test.ts` exists.
- `node tools/checks/deploy-config.mjs` prints `deploy-config ok: both vercel.json files and their
  builds are complete`. `pnpm check:selftest` prints `selftest ok: 152 fixtures of 27 checks`
  (all six deploy-config fixtures fail as expected).
- Each app's buildCommand, run in its folder (the plan's loop: `rm -rf .vercel`, eval of
  `vercel.json` `buildCommand`), wrote `static/index.html`, `config.json` and
  `functions/api/index.func/.vc-config.json`, plus `static/sw.js` for the client. After that,
  `pnpm check` printed `check ok: layout, pins, … record-tables, selftest` and exited 0.
  Function size: client 12.6 MB, admin 12.9 MB, 0 esbuild warnings.
- `pnpm check:licences` prints `licences ok: 719 packages`. `node tools/checks/pins.mjs` prints
  `pins ok: 75 catalog entries, 26 manifests`. `ls -d apps/*/api` finds nothing (No such file
  or directory).
- `docs/DECISIONS.md` ends with 9 `- TDEPS01:` lines. They cover: static-build v3 detection,
  how `vercel build` merges routes and crons, routing-utils, fs-detectors (`api/` folder and
  `functions` key), the function shape and launcher, the region, the Hobby cron limit, bundling
  and externals, and the local `vercel build` result. Each source is cited as
  package@version, file and lines.
- Extra proof: both bundles start under plain `node` (no tsx) behind `http.createServer`, using
  the `.env.test` environment. Client: `/api/health 200 {"ok":true}`. Admin without the key:
  `/api/health 200`. Admin with `TENANT_SECRETS_KEYS` set: every call answers 503 with the
  reason.

## What was built

- **`tools/build/functions.mjs`** (plain Node).
  - Exports `buildFunctions({ app, root, outDir, functionsOnly, cronMode })`. It returns
    `{ app, outDir, cronMode, files: { function, vcConfig, static?, config? }, metafile, warnings }`.
  - Also exports `hostedApps`, `resolveCronMode`, `appCrons`, `outputConfig`, `FUNCTION_DIR`,
    `HOSTED_ENTRY`, `CRONS_FILE`, `CRON_MODES`, `VC_CONFIG` and `FUNCTION_EXTERNALS` (empty).
  - Bundling: esbuild with `node22`, ESM, metafile, `ignoreAnnotations`, and a banner that
    defines `require`, `__dirname` and `__filename`.
  - It replaces only `functions/api/index.func`, `static/` and `config.json`, because
    `vercel build` may share the folder.
  - CLI: `node ../../tools/build/functions.mjs <app> [--functions-only]`.
- **Function shape:** the default export of `apps/<app>/server/hosted.ts` is
  `getRequestListener(...)` from `@hono/node-server`, a Node `(req, res)` listener.
  `.vc-config.json` is `{ runtime: nodejs22.x, handler: index.mjs, launcherType: Nodejs,
  shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 30 }`. The admin entry
  keeps `setDbRole('admin')` and `hostedFetch`, so the `TENANT_SECRETS_KEYS` refusal still
  applies.
- **`apps/{client,admin}/vercel.json`:**
  - `buildCommand` is `pnpm build && node ../../tools/build/functions.mjs <app>`.
  - `functions` and `crons` are removed.
  - Regions, headers, rewrites and `git.deploymentEnabled` are unchanged.
  - The `build` script stays Vite-only.
  - `apps/*/api/` is removed.
- **Cron:** now in `apps/<app>/server/crons.json`. `config.json` carries it by default and
  leaves it out with `CRON_MODE=external`; any other value fails the build. `CRON_MODE=` is
  declared in `.env.example` with a comment.
- **`tools/checks/deploy-config.mjs`** keeps every earlier rule: fra1, `deploymentEnabled.main`
  false, both rewrites, the three cache rules, and exactly one every-minute
  `/api/internal/cron` cron in the default build of the client and the admin (computed with
  `outputConfig`). New rules:
  - `server/hosted.ts` must exist.
  - No `api/` folder.
  - No `functions` key.
  - No `crons` in vercel.json.
  - The buildCommand must run `functions.mjs <app>`.

  Fixtures:
  - Changed to the new layout: `admin-no-cron`, whose `expect.txt` now has the new message;
    `main-deploys-itself`; `no-region`.
  - New, each failing for its own reason only: `api-folder-left`, `cron-in-vercel-json`,
    `no-function-build`.
- **`.vercel` is ignored** in `.gitignore`, `biome.json`, `skipDirs` of `tools/checks/lib.mjs`
  and `tools/checks/record-tables.mjs`, and `SKIP` of `tools/kpi/k1-selftest.mjs`.
- **New root devDependencies** in the catalog, each with an `allowedMajor` entry: `esbuild`
  0.28.2 (already locked) and `@vercel/routing-utils` 6.6.1 (Apache-2.0, used by the test only).
  The lockfile is updated.
- **Gate fixture and comments:** `hosted-child.mjs` now imports `apps/admin/server/hosted.ts`
  and calls the listener through a real `http` server. The comments in `entry.test.ts` (lines 3
  and 114) and `apps/admin/server/index.ts` (line 39) are updated.

## Rule 14

- Searched the installed packages first. esbuild was installed already and is used.
- Then looked on the npm registry for Vercel's own route format: `@vercel/routing-utils@6.6.1`
  is used in the test to merge routes exactly as `vercel build` does.
- Read through `npm pack` (nothing copied from them): `@vercel/static-build@36.0.0`,
  `@vercel/node@39.0.0`, `@vercel/fs-detectors@7.16.2`, `@vercel/build-utils@15.11.0`,
  `vercel@68.9.0` and its JavaScript `@vercel/cli-support@68.9.0`.
- Nothing was copied, so there is no `THIRD_PARTY.md` row.

## Deviations

- **`config.json` routes are only `{ handle: "filesystem" }`, not the vercel.json headers and
  rewrites.** The brief asked for them, but the sources show `vercel build` already merges the
  vercel.json routes (`mergeRoutes({userRoutes: getTransformedRoutes(localConfig).routes, …})`),
  so writing them again would apply each header twice. The local `vercel build` confirmed that
  each one appears once.
- **The cron moved to `apps/<app>/server/crons.json`.** The brief allowed this if the sources
  showed Vercel merges vercel.json crons itself (`mergeCrons([...localConfig.crons, …])`), and
  they do. This file is outside the brief's Owns list, but it is the "file the build owns" that
  the brief names.
- **`.vc-config.json` has no `regions`.** fra1 comes from vercel.json only: `vercel deploy`
  sends `localConfig.regions`.
- **`packages/server/test/email/union.test.ts` changed (outside Owns).** Its source walker now
  also skips `.vercel`, next to `dist`. After a local deploy build it was reading the bundles as
  sources and failed `pnpm verify`. Bundles are build output, so no rule is weakened.
- **The local `vercel build` used `@vercel/static-build@35.0.0`**, the version CLI 68.9.0 pulls,
  not 36.0.0. Both have the same v3 detection.
- **The Hobby cron limit (no cron more often than daily) is not in any package that was read.**
  Vercel's deployment API enforces it. It is cited from the owner's test deployment
  (`autobuild/SPEC.md` finding 3) and Vercel's plan limits, not checked against a source file.

## Skipped

- No live check. Nothing was deployed, and Vercel was never called; `gh api` read access to
  `vercel/vercel` was refused, so only the npm packages were read. The one local
  `pnpm dlx vercel@68.9.0 build --yes` (scratch copy, no token, telemetry off) succeeded. Its
  merged `config.json` had each header route once, the filesystem handle once, both rewrites,
  and the cron once; `functions/api/index.func` and `static/` (with `sw.js`) were written. The
  scratch copy was deleted. No `docs/HUMAN_TODO.md` entry, since the brief names none.

## UI deferred

- None.
