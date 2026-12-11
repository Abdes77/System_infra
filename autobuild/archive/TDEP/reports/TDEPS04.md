STATUS: DONE

# TDEPS04: independent review of TDEPS03 (test hosting mode, sign-in host rules)

I judged the work from the brief, the diffs of `b163b873` (TDEPS03) and `4bedf017` (TDEPS03 review), and the files they touched. I read the TDEPS03 reports only at the end, to compare. Earlier attempts of this step left four review test files in the tree. I kept them and extended them. They had made no source change. Attempt 2 failed only on the 900 s verify limit (see Deviations).

## Items

Item 1: I tried test mode with `APP_ENV` set to `production`, `PrOdUcTiOn`, `\tproduction\n`, ` production`, `Production `, unset and blank. I tried `DEPLOY_MODE` as `te st`, `test,prod`, `production`, `demo`, `Test2`; ` TEST ` is read trimmed and in lower case on purpose. All of these were already refused. One gap was real: `"production"` in quotes, `'Production'`, `production` plus a zero-width space, `pro duction` and `production.` all switched the mode on, because only `trim()` and lower case were applied. Switching the mode on also lifts the VERCEL_ENV=production nesting refusal. I fixed it (finding 1). Tests: `packages/server/test/tenant-domain/deploy-mode-review.test.ts` (the `REFUSED` table, "APP_ENV names that stay honoured", the 503 route cases), `packages/server-admin/test/tenant-domain/deploy-mode-review.test.ts` (every route answers 503) and `tools/staff/test/owner-deploy-mode-review.test.ts`.

Item 2: I tried `TENANT_DOMAIN` as `vercel.app.evil.com`, `evilvercel.app`, `https://vercel.app`, `vercel.app/x`, `.vercel.app`, `vercel.app..`, `app` and `76.76.21.21`. I tried `APP_DOMAIN` and `ADMIN_HOST` as an IP address, under a look-alike domain, with an empty label, with two dots, with a path, with user info, with a scheme, two labels deep, as a reserved name (`admin.vercel.app`, `app.vercel.app`), equal to `vercel.app` (also with a trailing dot) and equal to each other (`ADMIN_HOST=<APP_DOMAIN>.:443`). Every case is refused with `deploy-mode-invalid`. A single trailing dot and a port are read as for the other domain settings, and nothing more. The list of shared domains is `PLATFORM_DOMAINS`, frozen in `domain.ts`. I grepped for `vercel.app`, `PLATFORM_DOMAINS` and `VERCEL_*URL` in `packages/*/src`, `apps/*/src` and `tools/staff`: nothing reads it from the environment. Setting `PLATFORM_DOMAINS`, `SHARED_DOMAINS`, `DEPLOY_DOMAINS` or `PLATFORM_DOMAIN` changes nothing. The frozen array cannot be pushed to. Result: no hole. Tests: `deploy-mode-review.test.ts` ("the shared domains are never read from the environment", "a port and a single trailing dot ..."), plus TDEPS03's `deploy-mode.test.ts`.

Item 3: With `DEPLOY_MODE` unset, `domainSettingsProblem` runs unchanged. Its only new line returns early when `deployModeTest()` is true, which needs `DEPLOY_MODE=test`. The protected `production.test.ts`, `hosts.test.ts`, `app-domain.test.ts`, `request-path.test.ts`, `F-15-preview-vercel-env.test.ts`, `session-host.test.ts`, staff `tenant-domain.test.ts` and `owner.test.ts` are untouched (`git status` shows no change to them) and pass. `VERCEL_ENV=production` with APP_ENV unset, `staging` or `Production ` still refuses nested domains or a missing TENANT_DOMAIN. Result: no hole. Test: `deploy-mode-review.test.ts` ("DEPLOY_MODE unset: VERCEL_ENV=production still counts as production").

Item 4: I sent `__tenant` and `x-tenant` on the app host `<label>.vercel.app` under `VERCEL_ENV=production` with a signed-in app session. It is ignored: `tenants.mine` gives 200, `branding.get` and `me.get` give 404 (F-15 holds). A session made on the app host carries no tenant and gets 401 on both workspaces (§6.1). A session made on a workspace gets 401 on the app host (`tenants.mine`, `tenants.handoff`) and on another workspace (§6.2). The admin host serves nothing of the client API (404). The hand-off from the app host goes to `https://<workspace host>`. It gives a session of that workspace only, which is refused on the other workspace and on the app host. A fresh token redeemed on the app host, the admin host or another workspace gives a 4xx and no cookie (§6.3). Result: no hole. Test: `packages/server/test/auth/deploy-mode-session.test.ts` (real database, real sessions).

Item 5: Under every refused shape I tried, the staff API answers 503 `{ ok: false, reason: 'deploy-mode-invalid' }` on `/api/health`, `/api/rpc/tenants/create`, `/api/auth/sign-in/email-otp` and `/api/internal/cron`. The shapes were look-alike domains, an IP, a scheme, `vercel.app`, `\tPRODUCTION`, `"production"` and production plus a zero-width space. `allowedHosts` stays `['*']`, `protocol` stays `auto`, and `trustedOrigins` is the request's own origin only (`[]` without a request) both in and out of the mode. F-08 still refuses POSTs on the admin host whose origin is the app host, a workspace or `vercel.app` (403); `foreignOrigin` was not changed. The fallback base URL is `https://<ADMIN_HOST>` only while the mode is honoured. Refused or unset, it is `https://admin.<APP_DOMAIN>` as before. Cookies are secure (`useSecureCookies` true) and never cross-subdomain. Result: no hole. Test: `packages/server-admin/test/tenant-domain/deploy-mode-review.test.ts`.

Item 6: `adminAddress` is compared with the pre-TDEPS03 function, copied from `b163b873^`, for 14 environments: refused modes, unset modes, ADMIN_HOST set without the mode, local domains with ports, mixed case, APP_DOMAIN unset, quoted production and production plus a zero-width space. The printed address is identical in every case and never names ADMIN_HOST. Result: no hole. Test: `tools/staff/test/owner-deploy-mode-review.test.ts`.

Item 7: These are the other readers of `APP_DOMAIN` (grep of `packages/*/src`):
- The egress gate (`egressFromEnv`) takes APP_DOMAIN and TENANT_DOMAIN as self domains. In test mode it therefore blocks all of `vercel.app`, which is stricter and consistent.
- Custom domains (`requestDomain`) refuse any name at or under `vercel.app`, so the app and admin hosts are covered.
- Email domains (`reservedEmailDomains`) reserve `vercel.app`.
- `tenant-link.ts` takes its port from APP_DOMAIN; none in test mode.
- The staff `workspaceOrigin` gives `https`.
- The client `secureCookies` gives secure cookies.
- `originOf` uses `platformAppHost('localhost')`, which is identical to before outside the mode.
- Mailed links go to workspace hosts (`tenantLink`), never to `app.<APP_DOMAIN>`.

Nothing is left inconsistent. Result: no hole; no test needed beyond TDEPS03's.

Item 8: Every caller of `resolveTenant` in `packages/server/src` now goes through `resolveWorkspace`: host stage, `tenantOfHost`, `tenantLink`, both connector checks and `tenants.*`. A grep finds no direct `resolveTenant` or `resolve_host` caller left in `packages/server/src` or `packages/server-admin/src`. TDEPS03's `deploy-mode.test.ts` inserts `tenant_domains` rows for the app host and the admin host directly, both a look-alike and a plain label, and shows that each of those callers gets no tenant, by hostname and by preview name, including on a VERCEL_ENV=preview deployment. I re-ran it and it passes. These creation paths refuse the labels: staff `tenants.create` (`reserved_subdomain`), `provision` (`platform_host`, before anything is written) and self-signup (refused in the mode). No subdomain-change path exists: a grep of `packages/server*/src` for subdomain set/change/rename finds none. Result: no hole.

Item 9: `signup.start` and `signup.status`, the only signup procedures, answer `VALIDATION` with `self_signup_off` while `DEPLOY_MODE` is set (TDEPS03 test, re-run). `resumeProvision`, the hand-off after payment, is reached only through `signup.status`. `tenants.handoff` hands off only to hosts confirmed by `resolve_host`, and the staff support hand-off only to existing tenant hosts. One remaining automatic path is the Stripe webhook `checkout.session.completed` → `onPaid` → `provision`, which would still provision a signup row created before the mode was switched on (finding 2, low). Result: no hand-off to an unheld `<name>.vercel.app` through any route the API serves.

Item 10: Other things I checked:
- The client `isAppHost` / `learnHostKind`: the answer is stored per origin in localStorage, and only that origin's script can write it.
- `resolveWorkspace` reads the preview name with the same rule as `resolveTenant`.
- The cron, Stripe webhook, email-events and auth routes that run before the host stage all answer 503 under a refused mode (test in `deploy-mode-review.test.ts`).
- Vercel preview deployment hosts of the owner's project (`<project>-git-*.vercel.app`) are not in `platformHosts`, so staff could name a workspace like one. That project is the owner's own and staff-only, so I made no change (noted, not a finding).

Nothing else was found.

Findings:
1. `APP_ENV` disguised production switched test mode on. Severity: medium. `"production"`, `'Production'`, production plus a zero-width space, `pro duction` and `production.` were honoured, because only `trim()` and lower case were applied. The mode then lifted the VERCEL_ENV=production domain refusal. Fix: in `packages/server/src/domain.ts` `deployModeProblem`, a value that is `production` once every character other than a letter or digit is removed is refused as production, and any other value must be a plain name (`/^[a-z0-9][a-z0-9_-]*$/`). `staging`, ` Staging `, `preview`, `qa-1` and `pre_prod` stay honoured; TDEPS03's own test honours `preview`. Tests: the new cases in `packages/server/test/tenant-domain/deploy-mode-review.test.ts`, `packages/server-admin/test/tenant-domain/deploy-mode-review.test.ts` and `tools/staff/test/owner-deploy-mode-review.test.ts`. Against the HEAD `domain.ts`, 12 tests failed. With the fix, all pass. Recorded in the `- TDEPS04: APP_ENV in test hosting.` line of `docs/DECISIONS.md`.
2. Stripe webhook provisioning in test mode. Severity: low. A signed `checkout.session.completed` for a signup row created before `DEPLOY_MODE` was set would still provision `<name>.vercel.app` through `billing/hooks.ts` `onPaid`. It needs a stale signup row and a validly signed Stripe event, and `signup.start` cannot create new rows in the mode. No fix: `billing/hooks.ts` is not a file TDEPS03 changed, so it is outside this step's owned files. A one-line guard there (`if (deployMode() !== '') return` with a log line) would close it. Suggested for TDEPS05/TDEPS06 or a later step; no test.

Changed sensitive files: none

## Done when

- `pnpm verify` exits 0. I ran it in full after the last change: "Test Files 700 passed | 14 skipped (714)", "Tests 25753 passed | 23 skipped", "verify: ok", exit 0, `real 14m3.321s`.
- The first check of the plan:
  - `pnpm test packages/server/test/tenant-domain packages/server/test/request-path packages/server/test/security/F-15-preview-vercel-env.test.ts packages/server/test/auth packages/server-admin/test/tenant-domain tools/staff/test apps/client/test/host.test.ts` gives "Test Files 32 passed (32)", "Tests 388 passed (388)". I ran it again after the final database reset, with the same result.
  - The protected files are unchanged. `git status --short` shows only `autobuild/state.json` (orchestrator), `docs/DECISIONS.md`, `packages/server/src/domain.ts` and the four new test files.
- The report has `Item 1:` to `Item 10:`, `Findings:` and `Changed sensitive files:` (this file).
- The one repair has a test that failed before it: 12 failing tests against `git show HEAD:packages/server/src/domain.ts`, run by temporarily swapping the file and swapping it back. It has a `- TDEPS04:` line in `docs/DECISIONS.md`. `node tools/checks/frozen.mjs` gives "frozen ok: 52 frozen files match the manifest".

Deviations:
- TDEPS03's brief said "today's normalisation" for `APP_ENV`. The repair is stricter than that: it refuses disguised `production` and non-name values. Everything refused before is still refused.
- Verify time. Attempt 2 failed on the orchestrator's 900 s limit. The local test database `erp_test` had grown to 23,178 tenants (1.3 GB). That made the deploy-build check's `GET /api/internal/cron` miss its 15 s answer (it failed once in this attempt too), and it slowed the suite. I dropped the local `erp_test` and recreated it with `pnpm db:setup` and `pnpm db:migrate --target test`. Nothing else uses this local, disposable database, and CI starts from an empty one. After that, the full verify passed in 843 s. I reset it once more after that run so the orchestrator starts clean. With roughly 670 s of tests, the margin under 900 s is small, and this step can do nothing about that (`tools/checks` and the suite size are not its to change).

Skipped: none (no live check in this step).

Searched (rule 14): not applicable (platform-specific code, as the brief says).
