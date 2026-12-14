# TDEPS03 · Test hosting mode DEPLOY_MODE=test: one label under vercel.app, the platform hosts never a workspace, self-signup off, refused in production configuration

## Outcome

The owner can run a free test deployment on Vercel's own domain without weakening production
(QDEP.2). Today, with `VERCEL_ENV=production` (every Hobby production deployment),
`domainSettingsProblem()` (`packages/server/src/domain.ts`) refuses domains that lie one under the
other, the client API serves the platform address only on `app.<APP_DOMAIN>`
(`packages/server/src/middleware/host.ts` line 64), and `pnpm staff:owner` prints
`admin.<APP_DOMAIN>` (`tools/staff/owner.mjs` `adminAddress`). Write each decision as a
`- TDEPS03:` line at the end of `docs/DECISIONS.md`.

1. **One switch, read in one place.** `DEPLOY_MODE=test` (trimmed, lower case), decided by functions
   in `packages/server/src/domain.ts` that every other place uses. Shared platform domains: a fixed
   list in code, `['vercel.app']`, never read from the environment. Export the refusal reason
   `DEPLOY_MODE_INVALID = 'deploy-mode-invalid'`.
2. **Honoured only when all hold:** `DEPLOY_MODE` is `test`; `APP_ENV` is set and not `production`
   (today's normalisation; `VERCEL_ENV=production` alone does not refuse it); `TENANT_DOMAIN` is
   exactly a listed platform domain; `APP_DOMAIN` (the client project's host, e.g.
   `erp-test.vercel.app`) and `ADMIN_HOST` (new variable: the admin project's host, e.g.
   `erp-test-admin.vercel.app`) are each exactly one label under it, not a reserved name
   (`packages/db/src/reserved-subdomains.ts`), and different from each other. The hosted test uses
   `APP_ENV=staging` (never `development` or `test`, which switch on local-only defaults: `LOCAL_ENVS`,
   `packages/server/src/auth/instance.ts` line 66).
3. **Refused in production configuration:** `DEPLOY_MODE` set to anything while a condition of 2
   fails (`APP_ENV=production` in any case or with spaces; a domain outside the list; an unknown
   mode) makes both APIs serve nothing: 503 on every route, `/api/health` with reason
   `deploy-mode-invalid`, one log line naming the problem (client: `settingsRefusal()` used by
   `packages/server/src/app.ts` and `routes/health.ts`; admin: `packages/server-admin/src/app.ts`
   lines 177 to 231). With `DEPLOY_MODE` unset everything is exactly as today; the production
   check is unchanged and its tests stay as they are.
4. **What test mode changes:** the nesting rule is lifted for this shape only; the client's
   platform address is `APP_DOMAIN` itself instead of `app.<APP_DOMAIN>` (`hostStage`; `originOf`
   in `packages/server/src/auth/instance.ts` line 168); the staff sign-in fallback base URL is
   `https://<ADMIN_HOST>` (`packages/server-admin/src/auth/instance.ts` line 138), with
   `allowedHosts`, `trustedOrigins` and the F-08 `foreignOrigin` check unchanged.
5. **The platform hosts never resolve as a workspace, on any path.** `APP_DOMAIN` and `ADMIN_HOST`
   are one label under `TENANT_DOMAIN`, so `resolveTenant` (protected) would look them up. In test
   mode they resolve to no tenant at every caller: `middleware/host.ts` line 43,
   `auth/instance.ts` lines 92 to 94, `jobs/tenant-link.ts` line 54, `connectors/call.ts` line 127,
   `connectors/store.ts` line 294, `procedures/tenants.ts` line 22 (all in `packages/server/src`;
   for example one wrapper they all call). And no workspace can get those labels on any creation
   path (signup, `packages/server/src/provision.ts`, staff provisioning in
   `packages/server-admin/src/procedures`, subdomain changes; find them with
   `grep -rn "tenant_domains\|subdomain" packages/server/src packages/server-admin/src`). A test
   inserts a `tenant_domains` row for the app host directly and shows every caller above still gets
   no tenant and a session made there has none (`docs/contracts/tenancy.md` §6.1, §6.2). If this is
   impossible without changing `resolve-tenant.ts`, report it as high and do not change that file.
6. **Self-signup is off in test mode** (`<name>.vercel.app` is Vercel's global namespace;
   `packages/server/src/procedures/signup.ts` line 148 would hand off there with a token): it
   answers a named refusal; workspaces are created by staff only, after the owner added the
   `<name>.vercel.app` alias to the client project (TDEPS05 documents that order).
7. **`pnpm staff:owner`** prints `https://<ADMIN_HOST>` in test mode, otherwise exactly as today.
8. **The client app recognises its platform host** (`apps/client/src/host.ts` `isAppHost` uses the
   first label `app`) from a value the client API already answers (for example a call that differs
   on a host without a tenant), not a build-time `VITE_` variable; logic only, no new screen.
9. `.env.example` declares `DEPLOY_MODE=` and `ADMIN_HOST=` with comments in the style of the
   `TENANT_DOMAIN` block (lines 33 to 51): what each does, empty in production, when refused.

Leave alone: F-15 (`previewAllowed` stays off under `VERCEL_ENV=production`), custom domains, the
egress gate, email domains; name any smallest change you had to make there in the report.

**Tests, in new files** (the old ones are protected): `packages/server/test/tenant-domain/deploy-mode.test.ts`
(honoured shape serves on the app host and a workspace host; each refusal of 2 and 3, `APP_ENV=Production `
included; `DEPLOY_MODE` unset with nested domains still refused under `VERCEL_ENV=production`; items 5
and 6), `packages/server-admin/test/tenant-domain/deploy-mode.test.ts` (the refusals on the staff API; the
fallback base URL), `tools/staff/test/owner-deploy-mode.test.ts`, `apps/client/test/host.test.ts`.

Rule 14 of `autobuild/RULES.md` does not come into play: platform-specific sign-in code. TDEPS04
reviews this independently: name every changed file under `packages/server/src/auth`,
`packages/server/src/middleware`, `packages/server-admin/src/auth` in the report.

## Read

- `autobuild/SPEC.md` (QDEP.2); `docs/contracts/tenancy.md` §4.2, §6.1 to §6.3 (read only)
- `packages/server/src/domain.ts`, `middleware/host.ts`, `auth/instance.ts` lines 60 to 100 and 160
  to 175, `routes/health.ts`, `procedures/signup.ts` lines 100 to 155; `packages/db/src/resolve-tenant.ts`
- `packages/server-admin/src/app.ts` lines 170 to 235, `packages/server-admin/src/auth/instance.ts` lines 40 to 55, 130 to 145
- `tools/staff/owner.mjs` lines 80 to 95; `apps/client/src/host.ts`; `.env.example` lines 30 to 52
- `packages/server/test/tenant-domain/production.test.ts` (style of the new tests)

## Owns

- In `packages/server/src`: `domain.ts`, `middleware/host.ts`, `auth/instance.ts` (lines named),
  `routes/health.ts`, `app.ts` (wiring), `jobs/tenant-link.ts`, `connectors/call.ts`,
  `connectors/store.ts`, `procedures/tenants.ts`, `procedures/signup.ts`, `provision.ts` (lines of 5 and 6)
- `packages/server-admin/src/app.ts`, `auth/instance.ts`, the staff provisioning procedure (item 5)
- `tools/staff/owner.mjs`; `apps/client/src/host.ts`; `.env.example`; the four new test files;
  `docs/DECISIONS.md` (`- TDEPS03:` lines)

## Do not change

- The protected tests of today's production behaviour (`protect` in `autobuild/plan.json`),
  `packages/db/src/resolve-tenant.ts`, `reserved-subdomains.ts`, every frozen contract file,
  `tools/build/**`, `tools/checks/**`, both `vercel.json`.

## Interfaces

- Provides: `DEPLOY_MODE`, `ADMIN_HOST`, `deploy-mode-invalid`, `APP_ENV=staging` for test hosting
  and the functions of `domain.ts`; TDEPS04 reviews them, TDEPS05 documents them.

## Done when

- `pnpm verify` exits 0.
- The protected tests pass unchanged (the first check of this step in `autobuild/plan.json`).
- The four new test files exist and pass, with a refusal case for each condition of item 2 on both APIs.
- Tests show items 5 and 6: the platform hosts resolve to no tenant at every caller named, and self-signup is refused.
- `node tools/checks/env-example.mjs`, `node tools/checks/frozen.mjs` exit 0; `domain.ts` holds `'deploy-mode-invalid'`.
- `docs/DECISIONS.md` ends with the `- TDEPS03:` lines; the report lists the sensitive files changed.

## Out of scope

- The deploy build and its check (TDEPS01, TDEPS02); documents (TDEPS05); any new screen,
  browser test, deploy or call to Vercel.
