# TDEPS02 · Test hosting mode DEPLOY_MODE=test: shared platform domain, the admin app's own host, refused in production configuration

## Outcome

The owner can run a free test deployment on Vercel's own domain without weakening production
(QDEP.2, `autobuild/SPEC.md`). Today a test on `*.vercel.app` fails: with `VERCEL_ENV=production`
(every Hobby production deployment) `domainSettingsProblem()` (`packages/server/src/domain.ts`)
refuses `APP_DOMAIN` and `TENANT_DOMAIN` that lie one under the other, the client API serves the
platform address only on `app.<APP_DOMAIN>` (`packages/server/src/middleware/host.ts` line 64),
and `pnpm staff:owner` prints `admin.<APP_DOMAIN>` (`tools/staff/owner.mjs` `adminAddress`),
which does not exist there.

**The expected shape** (decide the details; write each decision as a `- TDEPS02:` line at the
end of `docs/DECISIONS.md`; a different shape is allowed only with its reason there):

1. **One named switch, read in one place.** `DEPLOY_MODE=test` (trimmed, lower case). Add to
   `packages/server/src/domain.ts` a function (for example `deployModeProblem()` and
   `testHosting()`) that every other place uses. Shared platform domains are a fixed list in
   code, `['vercel.app']`, never read from the environment.
2. **Honoured only when all hold:** `DEPLOY_MODE` is `test`; `APP_ENV` is set and is not
   `production` (same normalisation as today); `APP_DOMAIN`, `TENANT_DOMAIN` and `ADMIN_HOST`
   (new variable: the admin project's own host, for example `erp-admin.vercel.app`) are all
   plain hostnames that are a shared platform domain or lie under one (label boundary:
   `x.vercel.app` yes, `evilvercel.app`, `vercel.app.example.com` no). `VERCEL_ENV=production`
   alone does not refuse it (Hobby test deployments are production deployments). Choose the
   `APP_ENV` value a hosted test uses (for example `staging`): never `development` or `test`,
   which switch on local-only defaults (`LOCAL_ENVS`, `packages/server/src/auth/instance.ts` line 66).
3. **Refused in production configuration:** `DEPLOY_MODE` set to anything while one condition of
   2 fails (for example `APP_ENV=production`, any case or spaces; a domain outside the list; an
   unknown mode) makes both APIs serve nothing: 503 on every route, `/api/health` with a new
   reason (for example `deploy-mode-invalid`), one log line with the problem, as
   `domainSettingsProblem` does now (client: `packages/server/src/app.ts` and `routes/health.ts`
   through `settingsRefusal()`; admin: `packages/server-admin/src/app.ts` lines 177 to 231).
   With `DEPLOY_MODE` unset everything behaves exactly as today; the production check (domains
   set, hostnames, different, not nested) is unchanged and its tests stay as they are.
4. **What test mode changes, and nothing more:** the nesting rule of `domainSettingsProblem` is
   lifted for the shared platform domain; the client API's platform address is `APP_DOMAIN`
   itself (the client project's own host, for example `erp-test.vercel.app`) in place of
   `app.<APP_DOMAIN>` (`hostStage`, and `originOf` in `packages/server/src/auth/instance.ts`
   line 168); the admin sign-in instance's fallback base URL is `https://<ADMIN_HOST>`
   (`packages/server-admin/src/auth/instance.ts` line 138); workspaces stay
   `<name>.<TENANT_DOMAIN>` through `resolveTenant`, which does not change.
5. **The platform hosts are never a workspace.** With `TENANT_DOMAIN=vercel.app` the client's own
   host (`erp-test.vercel.app`) is also one label under the tenant domain. In test mode the app
   host is decided before any tenant lookup, or a workspace may never be created with the first
   label of `APP_DOMAIN` or `ADMIN_HOST` (signup and provisioning,
   `packages/server/src/procedures/signup.ts`, `packages/server/src/provision.ts`); a session made
   on the app host carries no tenant (`docs/contracts/tenancy.md` §6.1, §6.2). Prove it with a test
   whatever the route.
6. **`pnpm staff:owner` prints the admin host actually used:** in test mode `https://<ADMIN_HOST>`;
   otherwise exactly as today (`adminAddress` keeps its current results).
7. **The client app knows its platform host.** `apps/client/src/host.ts` `isAppHost` decides by the
   first label `app`; in test mode the login page must treat the app host as the app host. Change
   only that logic (for example a value the client API already answers, or a build-time
   `import.meta.env` value declared in `.env.example`); no new screen, no visual change.
8. `.env.example` declares `DEPLOY_MODE=` and `ADMIN_HOST=` with comment lines in the style of the
   `TENANT_DOMAIN` block (lines 33 to 51): what each does, that both stay empty in production, and
   that test mode is refused with `APP_ENV=production` or a domain outside `vercel.app`.

Leave alone: the preview tenant rule of F-15 (`previewAllowed` stays off under
`VERCEL_ENV=production`), custom domains, the egress gate (`packages/egress/src/request.ts`), the
email sending domains. If one of them needs a change for test mode to work, make the smallest
one and name it in the report.

**Tests, in new files** (the old ones are protected):
`packages/server/test/tenant-domain/deploy-mode.test.ts` (honoured case serves on the app host
and on a workspace host under `vercel.app`; each refusal of 2 and 3 answers 503 with the reason,
`APP_ENV=Production ` included; `DEPLOY_MODE` unset with nested domains still refused under
`VERCEL_ENV=production`; the app host is never resolved as a workspace and a session made there has
no tenant), `packages/server-admin/test/tenant-domain/deploy-mode.test.ts` (the same refusals on the
staff API; the fallback base URL), `tools/staff/test/owner-deploy-mode.test.ts` (`adminAddress`
in test mode and outside it). Plus a unit test for `isAppHost` under `apps/client/test/`.

Rule 14 of `autobuild/RULES.md` does not come into play: host rules of sign-in are
platform-specific code; no search, no dependency.

This change touches sign-in host rules: TDEPS03 reviews it independently. Name every changed file
under `packages/server/src/auth`, `packages/server/src/middleware`, `packages/server-admin/src/auth`
in the report.

## Read

- `autobuild/SPEC.md` (QDEP.2); `docs/contracts/tenancy.md` §4.2, §6.1, §6.2 (read only)
- `packages/server/src/domain.ts`, `packages/server/src/middleware/host.ts`,
  `packages/server/src/auth/instance.ts` lines 60 to 100 and 160 to 175,
  `packages/server/src/routes/health.ts`, `packages/server-admin/src/app.ts` lines 1 to 40 and 170
  to 235, `packages/server-admin/src/auth/instance.ts` lines 40 to 55 and 130 to 145
- `packages/db/src/resolve-tenant.ts` (read only)
- `tools/staff/owner.mjs` lines 60 to 95 and 210 to 222; `apps/client/src/host.ts`
- `packages/server/test/tenant-domain/production.test.ts` (the style of the new tests),
  `packages/server/test/request-path/support.ts`, `packages/server-admin/test/tenant-domain/tenant-domain.test.ts` lines 1 to 40
- `.env.example` lines 30 to 52

## Owns

- `packages/server/src/domain.ts`, `packages/server/src/middleware/host.ts`,
  `packages/server/src/auth/instance.ts` (the base URL and app-host lines only),
  `packages/server/src/routes/health.ts`, `packages/server/src/app.ts` (wiring only),
  `packages/server/src/procedures/signup.ts`, `packages/server/src/provision.ts` (only for item 5)
- `packages/server-admin/src/app.ts`, `packages/server-admin/src/auth/instance.ts`
- `tools/staff/owner.mjs`; `apps/client/src/host.ts`; `.env.example`
- the new test files named above; `docs/DECISIONS.md` (`- TDEPS02:` lines at the end)

## Do not change

- The tests that pin today's production behaviour (listed under `protect` in `autobuild/plan.json`:
  `production.test.ts`, `hosts.test.ts`, `app-domain.test.ts`, `request-path.test.ts`,
  `F-15-preview-vercel-env.test.ts`, `session-host.test.ts`, the staff `tenant-domain.test.ts`,
  `tools/staff/test/owner.test.ts`): they must pass unchanged.
- `packages/db/src/resolve-tenant.ts`, `packages/db/src/reserved-subdomains.ts`, every frozen
  contract file (`docs/contracts/**`, `packages/*/test/contract/**`): resolution keeps the
  meaning of tenancy.md §4.2.
- `tools/build/**`, `tools/checks/**`, the `vercel.json` files (TDEPS01's).

## Interfaces

- Provides: `DEPLOY_MODE`, `ADMIN_HOST`, the refusal reason name and the functions in
  `packages/server/src/domain.ts`; TDEPS03 reviews them, TDEPS05 documents them in
  `docs/RUNBOOK.md` with the exact names you chose.

## Done when

- `pnpm verify` exits 0.
- The protected tests pass unchanged: `pnpm test packages/server/test/tenant-domain packages/server/test/request-path packages/server/test/security/F-15-preview-vercel-env.test.ts packages/server/test/auth/session-host.test.ts packages/server-admin/test/tenant-domain tools/staff/test`.
- `pnpm test packages/server/test/tenant-domain/deploy-mode.test.ts packages/server-admin/test/tenant-domain/deploy-mode.test.ts tools/staff/test/owner-deploy-mode.test.ts` passes, with a refusal case for each condition of item 2 on both APIs.
- A test shows the app host is not a workspace and a session made there has no tenant (item 5).
- `node tools/checks/env-example.mjs` and `node tools/checks/frozen.mjs` exit 0.
- `docs/DECISIONS.md` ends with the `- TDEPS02:` lines; the report lists the sensitive files changed.

## Out of scope

- The deploy build and its check (TDEPS01); the runbook (TDEPS05).
- Any new screen, page or browser test; any deploy or call to Vercel.
