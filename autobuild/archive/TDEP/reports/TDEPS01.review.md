# TDEPS01 review

No changes needed.

## What was checked

- **Brief against the diff** (aa6faa9f..fe4d382e). `tools/build/functions.mjs` is plain Node.
  It exports `buildFunctions({ app, root, outDir, functionsOnly, cronMode })`, which returns the
  paths it wrote, the metafile and the warnings. It also exports `FUNCTION_EXTERNALS` (empty),
  `VC_CONFIG`, `CRON_MODES`, `resolveCronMode` and `outputConfig`. It finds every `apps/<name>`
  that has a `vercel.json` and reads each app's own `server/crons.json`, so an app without that
  file (the later `apps/portal`) gets no cron.
- **Hosted entries.** `api/` is gone in both apps, and `functions` and `crons` are gone from
  vercel.json. The admin `hosted.ts` keeps `setDbRole('admin')` and `hostedFetch`, so the
  `TENANT_SECRETS_KEYS` refusal still holds; the gate test proves it over a real `http` server.
  The import and comment lines the brief names are updated.
- **Deviations from the brief.**
  - `config.json` holds only the filesystem handle and the crons. The brief asked for the
    vercel.json headers and rewrites too.
  - The cron moved to `server/crons.json`.

  Both are justified by the cited `mergeRoutes`/`mergeCrons` code of `@vercel/cli-support@68.9.0`,
  and the step's single local `vercel build` run confirms them. The test merges routes with
  Vercel's own `@vercel/routing-utils` and proves each header entry and `fra1` appear once. It
  also proves the cron appears once by default and not at all with `CRON_MODE=external`.
- **deploy-config.** It keeps all the earlier rules: fra1, `deploymentEnabled.main`, both
  rewrites, the three cache rules, and one every-minute cron per app, now taken from the default
  build's config. It adds rules for `hosted.ts`, a leftover `api/` folder, the `functions` key,
  vercel.json crons and the buildCommand. I ran the check on every fixture: each fails with its
  `expect.txt` message, and each new fixture fails for its own reason only.
- **Out-of-Owns edit.** `packages/server/test/email/union.test.ts` now skips `.vercel` like
  `dist`. This does not weaken the test: build output is not source.
- **Frozen files.** `packages/*/src`, contract files, `ci.yml`, package `exports`,
  `tools/checks/index.json` and `deploy-build` are untouched. No frozen contract file changed.
- **Third-party code.** Nothing was copied, so no `THIRD_PARTY.md` row is needed. esbuild 0.28.2
  (MIT) and `@vercel/routing-utils` 6.6.1 (Apache-2.0) are catalog pins with `allowedMajor`
  entries.
- **Commands run:**
  - `pnpm test tools/build packages/server-admin/test/gate`: 3 files, 39 tests passed.
  - `node tools/checks/deploy-config.mjs`, `pnpm check:selftest` (152 fixtures) and
    `node tools/checks/pins.mjs` all passed.
  - The admin buildCommand, run in `apps/admin`, wrote `static/index.html`, `config.json` (with
    the cron) and `functions/api/index.func/{index.mjs,.vc-config.json}` (12.9 MB, 0 warnings).
  - `pnpm verify` exited 0 with that output present: 691 files and 25,582 tests passed,
    `verify: ok`.
  - I then removed the `apps/admin/.vercel` folder I had created.

## Observation, not changed (low)

- **The hosted function now sees `http://` request URLs on Vercel.** Before, the default export
  was `{ fetch }`. Vercel's launcher for that shape (`@vercel/node@39.0.0`,
  `dist/bundling-handler.js` line 121) builds the URL as `x-forwarded-proto || 'https'`.
  `getRequestListener` of `@hono/node-server@2.1.11` (`dist/index.mjs` line 625) instead takes
  the scheme from `socket.encrypted`. Inside the function that socket is plain, so `c.req.url`
  becomes `http://<host>/...`.
- **No current effect found:**
  - The CSRF checks of both APIs compare hostnames only.
  - better-auth with `allowedHosts: ['*'], protocol: 'auto'` trusts `https://*`, so origin
    checks still pass.
  - Cookies set `useSecureCookies` explicitly.
  - Sign-in is email OTP, so no link is built from the base URL.
  - No other code builds an absolute URL from the request origin.

  I made no change for that reason. A later step that builds links from the request origin
  (Stripe return URLs, emailed links) should map `x-forwarded-proto` in `server/hosted.ts`
  first. TDEPS02's harness should know that the request URL scheme is `http` under this launcher.
