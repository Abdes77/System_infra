STATUS: DONE

# TDEPS03 · Test hosting mode DEPLOY_MODE=test

## Done when

- `pnpm verify` exits 0.
  Ran `pnpm verify` in full (in the background, about 12 minutes): `deploy-build ok: 2 function(s) built ... (4.9 s)`,
  `Test Files  695 passed | 14 skipped (709)`, `Tests  25684 passed | 23 skipped (25707)`, `verify: ok`, exit 0.
- The protected tests pass unchanged (first check in `autobuild/plan.json`).
  `pnpm test packages/server/test/tenant-domain packages/server/test/request-path packages/server/test/security/F-15-preview-vercel-env.test.ts packages/server/test/auth packages/server-admin/test/tenant-domain tools/staff/test apps/client/test/host.test.ts`
  gave `Test Files  28 passed (28)`, `Tests  320 passed (320)`. `git status` shows no change to any protected path
  (resolve-tenant.ts, reserved-subdomains.ts, production/hosts/app-domain/request-path/F-15/session-host/tenant-domain/owner tests,
  contracts, tools/checks, tools/build, both vercel.json).
- The four new test files exist and pass, with a refusal case for each condition of item 2 on both APIs.
  `npx vitest run packages/server/test/tenant-domain packages/server-admin/test/tenant-domain apps/client/test/host.test.ts tools/staff/test/owner-deploy-mode.test.ts`
  gave `Test Files  7 passed (7)`, `Tests  157 passed (157)`. Both API test files hold a `REFUSED` table (unknown mode;
  APP_ENV unset, `production`, `Production `, `development`, `test`; TENANT_DOMAIN unset, outside the list, under it;
  APP_DOMAIN / ADMIN_HOST unset, two labels under, outside, not a hostname, reserved; ADMIN_HOST equal to APP_DOMAIN),
  each answering 503 `deploy-mode-invalid` on every route; plus "DEPLOY_MODE unset with nested domains: still refused under VERCEL_ENV=production".
- Tests show items 5 and 6.
  `packages/server/test/tenant-domain/deploy-mode.test.ts` inserts a `tenant_domains` row for the app host and shows the
  host middleware, the auth instance (session made there has no tenant), `jobs/tenant-link`, `connectors/call`,
  `connectors/store` and `procedures/tenants` all get no tenant; "self-signup is off: start and status answer a named refusal";
  "provisioning never gives a workspace the name of a platform host". The staff file shows staff provisioning refuses it as `reserved_subdomain`.
- `node tools/checks/env-example.mjs` → `env-example ok: 106 variables declared, 1544 source files read`;
  `node tools/checks/frozen.mjs` → `frozen ok: 52 frozen files match the manifest`;
  `grep -q "'deploy-mode-invalid'" packages/server/src/domain.ts` → match.
- `docs/DECISIONS.md` ends with the `- TDEPS03:` lines (one switch, APP_ENV, reserved names, the platform hosts,
  self-signup off, client platform host, import path).

## Sensitive files changed (for the TDEPS04 review)

- `packages/server/src/auth/instance.ts` (origin of the platform address in test mode; tenant of a session through `resolveWorkspace`)
- `packages/server/src/middleware/host.ts` (`hostStage` platform address = `APP_DOMAIN` in test mode; tenant lookup through `resolveWorkspace`)
- `packages/server-admin/src/auth/instance.ts` (`staffFallbackBaseUrl`: `https://<ADMIN_HOST>` in test mode; allowedHosts, trustedOrigins unchanged)
- No file under `packages/server/src/auth` or `packages/server/src/middleware` other than these two; `packages/db/src/resolve-tenant.ts` unchanged.

Other changed files: `packages/server/src/{domain.ts,app.ts,routes/health.ts,jobs/tenant-link.ts,connectors/call.ts,connectors/store.ts,procedures/tenants.ts,procedures/signup.ts,provision.ts,index.ts}`,
`packages/server/package.json` (new subpath export `./domain`), `packages/db/src/index.ts` (exports `RESERVED_SUBDOMAINS`),
`packages/server-admin/src/{app.ts,procedures/tenants.ts}`, `tools/staff/owner.mjs`, `apps/client/src/host.ts`,
`apps/client/src/main.tsx` (calls `learnHostKind` at start, no new screen), `.env.example`, `docs/DECISIONS.md`, the four new test files.

## Attempt 2 fixes

- Attempt 1 failed `pnpm test`: `packages/server-admin/src/auth/instance.ts` imported from the `@erp/server` root, which loads
  the Stripe SDK; under an agent environment (`CLAUDECODE` set) Stripe writes a `<claude-code-hint .../>` line to stderr,
  breaking the protected `staff:owner` child-process tests (owner.test, owner-commit, owner-lock) that expect empty stderr.
  Fixed by importing from a new narrow subpath `@erp/server/domain` (`domain.ts` loads only `@erp/db` and the hosting adapter).
- The second failure (`deploy-build`: cron gave no answer within 15 s) came from the test database left full by the
  failed first run (daily email sweeps over many test tenants); on a fresh run it passes in under 5 s, and nothing of this
  step touches the cron route. No change to the check.

## Deviations

- `packages/server/package.json` gains the export `./domain` and `packages/db/src/index.ts` re-exports `RESERVED_SUBDOMAINS`
  (wiring only; the reserved list and resolve-tenant.ts are unchanged).
- Test mode also refuses `APP_ENV` `development` and `test` (brief item 2 says the hosted test uses `staging`; these two switch on local-only defaults).
- While `DEPLOY_MODE` is set at all (honoured or refused), `APP_DOMAIN` and `ADMIN_HOST` never resolve to a workspace (fail closed).
- `apps/client/src/main.tsx` changed (one call to `learnHostKind`) to wire item 8; logic only.
- Leave-alone areas (F-15, custom domains, egress gate, email domains): not changed.

## Skipped

- None. No live check: no Vercel call or deploy (out of scope).

## Rule 14

Not searched: platform-specific sign-in and tenancy code, as the brief says.

## UI deferred

- None: item 8 is logic only; no screen was built or left out.
