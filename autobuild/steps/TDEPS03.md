# TDEPS03 · Independent review of TDEPS02 (sign-in host rules), by an agent that did not see the work

## Outcome

TDEPS02 added a test hosting mode (`DEPLOY_MODE=test`) to the host rules that sign-in, sessions and
tenant resolution rest on. `docs/REQUIREMENTS.md` section 12 requires that such a change is
reviewed by an agent that did not see the work; you are that agent. When you are done, either
the test mode cannot be switched on, or widened, in a production configuration, and cannot let a
request reach another tenant or the platform's addresses, each such way being closed with a test;
or you found none and the report says what you tried. You did not write this code: judge it from
the brief, the diff and the code around it, not from the step report's claims.

**Find the work.** `git log --format='%H %s' --grep='^TDEPS02'` lists the step's commits (the
step and its review). Read the diff of each (`git show <sha>`), then the files it touched.

**Try, at least, each of these against the code (a test for each one that holds):**

1. Test mode honoured with `APP_ENV=production` written in any case or with spaces; with
   `APP_ENV` unset or blank; with `DEPLOY_MODE` in another case, with spaces, or another value.
2. A domain or `ADMIN_HOST` that only looks like the shared platform domain: `vercel.app.evil.com`,
   `evilvercel.app`, `vercel.app` with a trailing dot or a port, an IP address, a value with a
   scheme or a path, an empty label. The list of shared domains comes from the environment
   anywhere (it must not).
3. With `DEPLOY_MODE` unset: every production refusal of `domainSettingsProblem` still applies
   (the protected `packages/server/test/tenant-domain/production.test.ts` and
   `packages/server-admin/test/tenant-domain/tenant-domain.test.ts` pass unchanged), and
   `VERCEL_ENV=production` still counts as production.
4. In test mode: a workspace whose subdomain equals the first label of `APP_DOMAIN` or
   `ADMIN_HOST` (signup, provisioning, a `tenant_domains` row added directly); a request on the app
   host with a preview tenant (`__tenant`, `x-tenant`) under `VERCEL_ENV=production` (F-15 must
   still refuse it); a session created on the app host used on a workspace host and the other
   way round (`docs/contracts/tenancy.md` §6.1, §6.2); the hand-off from the app host to a
   workspace (§6.3).
5. The staff API: refusal with the reason on every route and on `/api/health`; the sign-in
   instance's fallback base URL; that cookies stay secure on a non-local host; that the staff
   sign-in works only on the hosts it did before plus `ADMIN_HOST` in test mode.
6. `pnpm staff:owner`: the printed address outside test mode is exactly as before.
7. Anything else the diff opens: a place that reads `APP_DOMAIN` (`grep -rn "APP_DOMAIN\|appDomain()" packages/*/src`)
   that test mode left inconsistent (links in emails, the egress gate, custom domains).

**Repair** each real problem in the code with a test that fails before your fix. Keep every test
that already passes as it is; never loosen one. If a fix would need a frozen contract file or
`packages/db/src/resolve-tenant.ts`, do not change it: write the problem in the report as
high severity, with what should change.

Rule 14 of `autobuild/RULES.md` does not come into play (platform-specific code).

## Read

- `autobuild/steps/TDEPS02.md` (what was asked), `autobuild/SPEC.md` (QDEP.2)
- The diff of the TDEPS02 commits (above) and the files it touched
- `docs/contracts/tenancy.md` §4.2, §6.1 to §6.3 (read only)
- `packages/db/src/resolve-tenant.ts`, `packages/server/src/middleware/host.ts`,
  `packages/server/src/domain.ts` (after the change)
- Do not read `autobuild/reports/TDEPS02*.md` before you have formed your own findings; read
  them at the end only to compare.

## Owns

- The files TDEPS02 changed, for repairs only; new test files under
  `packages/server/test/tenant-domain/`, `packages/server/test/auth/`,
  `packages/server-admin/test/tenant-domain/`, `tools/staff/test/`
- `docs/DECISIONS.md`: lines `- TDEPS03: …` at the very end, one per repair
- `autobuild/reports/TDEPS03.md`, which must contain a line starting `Findings:` (then one item per
  finding: what, severity high/medium/low, the test, the fix or why none) and a line starting
  `Changed sensitive files:` (every changed file under `packages/server/src/auth`,
  `packages/server/src/middleware`, `packages/server-admin/src/auth`, or `none`)

## Do not change

- The tests protected in `autobuild/plan.json` for this step (today's production behaviour),
  `packages/db/src/resolve-tenant.ts`, every frozen contract file, `tools/build/**`,
  `tools/checks/**`.

## Interfaces

- Consumes: `DEPLOY_MODE`, `ADMIN_HOST` and the functions TDEPS02 added (names in its
  `- TDEPS02:` lines of `docs/DECISIONS.md`).
- Provides: the review report TDEPS04 and the chain session read (`autobuild/reports/TDEPS03.md`).

## Done when

- `pnpm verify` exits 0.
- `pnpm test packages/server/test/tenant-domain packages/server/test/request-path packages/server/test/security/F-15-preview-vercel-env.test.ts packages/server/test/auth packages/server-admin/test/tenant-domain tools/staff/test` passes, the protected files unchanged.
- Every item 1 to 7 above is answered in the report: tried how, result, and the test that holds it.
- Each repair has a test that failed before it, and a `- TDEPS03:` line in `docs/DECISIONS.md`.
- `autobuild/reports/TDEPS03.md` has the `Findings:` and `Changed sensitive files:` lines.
- `node tools/checks/frozen.mjs` exits 0.

## Out of scope

- The deploy build (TDEPS01), documents (TDEPS05); refactors for taste; new features.
