# TDEPS03 review

## Problems found

1. **Client start ran the device start before the kind of the address was known (low).**
   `apps/client/src/main.tsx` started `learnHostKind()` in parallel with `startDevice()`.
   `startDevice` reads `isAppHost()` synchronously as its first step. On the first visit to the
   test-hosting shared address (`erp-test.vercel.app`, whose first label says nothing), it saw
   "workspace". It then set up a workspace device start on the shared address: a `device.open`
   call that answers 404 there, and a `me` subscription that could open a copy in the background.
   Item 8 asks that the client recognise its platform host. Its recognition came too late for
   the first code that reads it.
   - Changed: `apps/client/src/main.tsx` now chains `learnHostKind()`, then `startDevice()`, then
     `preloadStartScreen()`. This costs one bounded round trip, and only on the first start per
     hostname, because the answer is stored after that.
   - Test: new file `apps/client/test/main-host-kind.test.ts`. It loads `main.tsx` with every
     module it uses replaced by a fake, holds the `learnHostKind` answer open, and shows that
     `startDevice` does not run until the answer comes. With the old ordering the test fails.

## Checked, no change needed

- `domain.ts`:
  - The single switch: `DEPLOY_MODE` is trimmed and read in lower case.
  - `PLATFORM_DOMAINS` is frozen in code.
  - `DEPLOY_MODE_INVALID = 'deploy-mode-invalid'`.
  - Every condition of item 2 is checked, including `APP_ENV` `Production ` and the local
    environments refused.
  - The nesting rule is lifted only for the honoured shape. With `DEPLOY_MODE` unset,
    `domainSettingsProblem` runs as before.
- Both APIs answer 503 on every route with `deploy-mode-invalid`, which comes before
  `tenant-domain-invalid`. Each logs one line.
- Item 5, `resolveWorkspace`:
  - It is used at every caller the brief names, and no `resolveTenant` or `resolve_host` caller
    is left in `packages/server/src` or `packages/server-admin/src`.
  - The preview-name path uses the same rule as `resolveTenant`.
  - `resolve-tenant.ts` is unchanged.
  - Creation paths: self-signup is refused; `provision` refuses `platform_host` before it writes
    anything; staff `tenants.create` answers `reserved_subdomain`.
  - Custom domains already refuse names under `TENANT_DOMAIN`.
- Item 6: `signup.start` and `signup.status` answer `VALIDATION` with `self_signup_off`.
- Item 4: `originOf` keeps the old port-less semantics. The staff fallback is
  `https://<ADMIN_HOST>`. `allowedHosts`, `trustedOrigins` and F-08 are unchanged.
- Item 7: `owner.mjs` reads the command's own environment.
- `.env.example` declares `DEPLOY_MODE` and `ADMIN_HOST`.
- Tests: the four new files are honest. They use a real database, real `tenant_domains` rows,
  every named caller, and a session row with no tenant. Both APIs have a refusal case for each
  condition of item 2. The protected tests are unchanged.
- No frozen contract file changed (`node tools/checks/frozen.mjs`: ok).
- Nothing was copied; no `THIRD_PARTY.md` row is needed.
- Security: refusal fails closed. The platform hosts never resolve while `DEPLOY_MODE` is set at
  all. No secret is logged.

## Note for `autobuild/UI_DEFERRED.md`

- TDEPS03: the `/signup` page on the shared address should say that self-signup is off in test
  hosting. Today it shows its generic problem for `signup:self_signup_off`. It calls
  `signup.start` and `signup.status`. This is UI work and was not built.

## Sensitive files changed (for TDEPS04)

- packages/server/src/auth/instance.ts
- packages/server/src/middleware/host.ts
- packages/server-admin/src/auth/instance.ts

## Commands run

- `pnpm vitest run packages/server/test/tenant-domain packages/server-admin/test/tenant-domain tools/staff/test apps/client/test/host.test.ts`: 8 files, 169 tests passed.
- `pnpm vitest run apps/client/test/main-host-kind.test.ts apps/client/test/host.test.ts`: 10 passed.
- `node tools/checks/env-example.mjs`: ok. `node tools/checks/frozen.mjs`: ok.
- `pnpm verify`: `verify: ok`, exit 0 (696 files passed, 14 skipped).
