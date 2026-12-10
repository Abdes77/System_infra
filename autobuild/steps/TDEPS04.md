# TDEPS04 · Independent review of TDEPS03 (sign-in host rules), by an agent that did not see the work

## Outcome

TDEPS03 added a test hosting mode (`DEPLOY_MODE=test`) to the host rules that sign-in, sessions
and tenant resolution rest on. `docs/REQUIREMENTS.md` section 12 requires that such a change is
reviewed by an agent that did not see the work; you are that agent. When you are done, the test
mode cannot be switched on or widened in a production configuration and cannot let a request reach
another tenant or the platform's addresses, each way closed with a test; or you found none and the
report says what you tried. Judge from the brief, the diff and the code, not from the step report.

**Find the work.** `git log --format='%H %s' --grep='^TDEPS03'` lists the step's commits (the step
and its review). Read each diff (`git show <sha>`), then the files it touched.

**Answer each item in the report as a line `Item <n>: tried how, result, the test that holds it`:**

1. Test mode with `APP_ENV=production` in any case or with spaces; `APP_ENV` unset or blank;
   `DEPLOY_MODE` in another case, with spaces, or another value.
2. Look-alike domains: `vercel.app.evil.com`, `evilvercel.app`, a trailing dot or a port, an IP
   address, a scheme or a path, an empty label; `APP_DOMAIN` or `ADMIN_HOST` two labels deep, equal
   to each other, a reserved name, or equal to `vercel.app`. The list of shared domains read from
   the environment anywhere (it must not be).
3. With `DEPLOY_MODE` unset: every production refusal still applies (the protected
   `production.test.ts` and the staff `tenant-domain.test.ts` pass unchanged), and
   `VERCEL_ENV=production` still counts as production.
4. A preview tenant (`__tenant`, `x-tenant`) on the app host under `VERCEL_ENV=production` (F-15 must
   still refuse it); a session made on the app host used on a workspace host and the other way round
   (tenancy.md §6.1, §6.2); the hand-off from the app host to a workspace (§6.3).
5. The staff API: refusal with `deploy-mode-invalid` on every route and on `/api/health`. Staff
   sign-in uses `allowedHosts: ['*']` and `trustedOrigins` = the request's origin
   (`packages/server-admin/src/auth/instance.ts` lines 135 to 141): check that test mode does not
   widen `allowedHosts`, `trustedOrigins` or the F-08 `foreignOrigin` check
   (`packages/server-admin/src/app.ts`), and that the fallback base URL is `https://<ADMIN_HOST>`
   only in test mode; cookies stay secure on a non-local host.
6. `pnpm staff:owner`: outside test mode the printed address is exactly as before.
7. Every other reader of `APP_DOMAIN` (`grep -rn "APP_DOMAIN\|appDomain()" packages/*/src`) that
   test mode left inconsistent (links in emails, the egress gate, custom domains).
8. Item 5 of TDEPS03: a `tenant_domains` row for the app host or `ADMIN_HOST` inserted directly; each
   caller of `resolveTenant` in `packages/server/src` (host middleware, auth instance, tenant-link
   job, connectors call and store, the tenants procedure) still gets no tenant; every creation path
   (signup, provision, staff provisioning, subdomain change) refuses those labels.
9. Item 6 of TDEPS03: self-signup is refused in test mode on every signup route, and nothing hands
   off to a `<name>.vercel.app` host the platform does not hold.
10. Anything else the diff opens.

**Repair** each real problem with a test that fails before your fix. Keep every passing test as it
is. If a fix would need a frozen contract file or `packages/db/src/resolve-tenant.ts`, do not change
it: report it as high severity with what should change.

Rule 14 of `autobuild/RULES.md` does not come into play (platform-specific code).

## Read

- `autobuild/steps/TDEPS03.md`, `autobuild/SPEC.md` (QDEP.2); the diff of the TDEPS03 commits
- `docs/contracts/tenancy.md` §4.2, §6.1 to §6.3 (read only); `packages/db/src/resolve-tenant.ts`
- Read `autobuild/reports/TDEPS03*.md` only at the end, after your own findings, to compare.

## Owns

- The files TDEPS03 changed, for repairs only; new test files under
  `packages/server/test/tenant-domain/`, `packages/server/test/auth/`,
  `packages/server-admin/test/tenant-domain/`, `tools/staff/test/`
- `docs/DECISIONS.md`: `- TDEPS04:` lines at the end, one per repair
- `autobuild/reports/TDEPS04.md`: lines `Item 1:` to `Item 10:`, a line starting `Findings:` (one
  entry per finding: what, severity high/medium/low, the test, the fix or why none) and a line
  starting `Changed sensitive files:` (every changed file under `packages/server/src/auth`,
  `packages/server/src/middleware`, `packages/server-admin/src/auth`, or `none`). Your own repairs
  are reviewed after you by an Opus reviewer, which reads that line.

## Do not change

- The files under `protect` for this step in `autobuild/plan.json` (today's production tests,
  `resolve-tenant.ts`, `reserved-subdomains.ts`, frozen contract files, `tools/build`,
  `tools/checks`, both `vercel.json`).

## Interfaces

- Consumes: what TDEPS03 added (its `- TDEPS03:` lines in `docs/DECISIONS.md`).
- Provides: `autobuild/reports/TDEPS04.md` for TDEPS05, TDEPS06 and the chain session.

## Done when

- `pnpm verify` exits 0.
- The first check of this step in `autobuild/plan.json` passes (the host, auth, staff tenant-domain,
  staff:owner and `isAppHost` tests), the protected files unchanged.
- The report has `Item 1:` to `Item 10:`, `Findings:` and `Changed sensitive files:`.
- Each repair has a test that failed before it and a `- TDEPS04:` line; `node tools/checks/frozen.mjs` exits 0.

## Out of scope

- The deploy build (TDEPS01, TDEPS02); documents (TDEPS05); refactors for taste; new features.
