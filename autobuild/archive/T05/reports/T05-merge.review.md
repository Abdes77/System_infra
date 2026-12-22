REVIEW: CHANGES MADE

# T05: independent review of the two merges of main (95a1a974, da8d534e)

Reviewer: Claude Opus 5.5, did not take part in T05 or in either merge. Scope: how the merges
resolved sign-in, tenant isolation and permissions code (CLAUDE.md, docs/REQUIREMENTS.md
section 12), read with `git show --remerge-diff` of both merges and `git diff` against each parent.

## Findings

1. **Low (defence in depth), fixed.** `packages/server/src/auth/signin-hooks.ts`
   (`guardSecondFactor`, `guardPasskey`) and `packages/server/src/auth/instance.ts`. On the workspace
   instance (T19W), main's rule is that the instance shows, takes invitations in and is signed in to
   by sessions issued on the workspace host only (`get-session` filter, `refuseForeignInvitation`,
   `authenticate`). The merge passed the instance's resolver into T05's guards, so they compared only
   the tenant. A session of the alias tenant's own host (same tenant, other host) was then accepted on
   the workspace host's authenticator routes: `POST /two-factor/enable` answered 200 with it, even
   though `get-session` on that instance calls it "no session". This gave no one more rights (same
   person, same tenant, same policy, and the cookie is host-only), but it was the one place where
   main's host binding did not reach T05's routes. **Fix:** both guards take an optional `aliasHost`
   (default null, so an instance of every hostname behaves as before). The instance passes
   `alias?.host`, and a session whose `host` differs is refused with 401 ("the session was issued for
   another address"). Test: `packages/server/test/auth/signin-workspace.test.ts`, "a session of A's
   own host is refused with 401 there" (fails without the fix: 200), plus a `guardPasskey` unit case.
   Recorded in docs/DECISIONS.md ("T05 merge review").
2. **Merge resolution confirmed and now pinned by tests (no change to code).** The same new file proves
   what the merge claimed:
   - `authRouter`'s policy check uses `tenantOfHostFor(auth)`: on the workspace host a method the alias
     tenant does not accept answers 404, while on the platform address it reaches the library;
   - `guardSecondFactor` and `secondFactorAfter` use the resolver: a workspace-host session can add an
     authenticator there, and its `authenticator-added` notice carries A's tenant id.
   With the resolver taken out again (tried temporarily, then put back), both cases fail (401 instead
   of 404, 401 instead of 200).
3. **Checked, no problem found:**
   - `sessionCreateHooks`: main's §6.1 rule (the request host wins, a server call gives its own,
     normalised host) is intact. T05's replacing branch keeps the old row's tenant and host. A
     replacement on the workspace host made from a foreign session keeps its foreign host, so that
     instance never shows it.
   - The after hook runs main's `/get-session` filter first. None of T05's after hooks act on
     `/get-session`.
   - `refuseForeignInvitation` keeps main's `alias` host test. The code email and notices use
     `tenantOf`. `getSession` keeps `host` and T05's R-A, total-limit and support-cap checks.
     `touchIfDue` runs only on a session the instance shows.
   - `middleware/session.ts`: the workspace host check comes before the tenant check, which comes
     before the R-B `SIGNIN_REQUIRED`. `rpc.ts`: `signinSwitchedOff` on both host kinds, with main's
     lazy access.
   - Without a workspace host, every new resolver argument defaults to `tenantOfHost`, and
     `tenantOfHostFor` of an instance without an alias is `tenantOfHost`.
   - `policyOf` reads `tenant.signin_policy` through `getTenantDb` only.
   - Unions are complete in: procedures (tenant and staff), routes, emails, feature keys (`signin.*`
     after `tenant_restore`), `TENANT_TABLES` (`signin_policy: keep`; counts 29, then 32 in all and
     30 without the feed tables), `tenant-rows.ts`, `client-role.extras.json`, `base-tables.test.ts`
     (`ADMIN_READ_ONLY` holds both sides), the test plans in `testing.ts` and `billing/support.ts`
     (both leave out `signin.*` and `changes.feed`), the billing-stage read list, isolation inputs
     and `client-functions.test.ts` (CF-10 rows and main's CF-8 rows all present), egress
     allow-list and acceptance suites.
   - No assertion was dropped or loosened. Counts went up by exactly `signin_policy`.
4. **Info, not changed:** the workspace resolver (`tenantResolver`) does not check the tenant's
   status, but the workspace app's host stage, which fronts `/api/auth/*`, refuses a closed tenant
   first. This is main's code, unchanged by the merges.

## Frozen files the merges changed

- 95a1a974 (first merge). Hand-resolved conflicts: `docs/contracts/tenancy.md` (§6.1 and §7 keep
  both sides' sentences) and `tools/contract-frozen.json`. Changed against main by T05's own work:
  `docs/contracts/tenancy.md`, `packages/db/test/contract/client-role.allow.json`,
  `packages/server/test/contract/auth-routes.test.ts`, `tools/contract-frozen.json`. Brought in from
  main: `docs/contracts/configuration.md`, `docs/contracts/permissions.md`,
  `docs/contracts/records.md`, `packages/permissions/test/contract/system-importers.allow.json`,
  `packages/permissions/test/contract/system-importers.test.ts`.
- da8d534e (second merge). Hand-resolved conflict: `tools/contract-frozen.json` (tenancy.md hash
  dd9eb88e…). `docs/contracts/tenancy.md` merged without conflict. Brought in from main:
  `docs/contracts/permissions.md`, `packages/db/test/contract/write-path.test.ts`.
- Record lines: the first merge's tenancy.md line was replaced by a change line (27ae694c…), and a
  merge line (dd9eb88e… of 27ae694c… and c87a38a0…) was added. Both are correct under docs/HOWTO.md
  item 3, the same repair T19A made. The text of `docs/contracts/tenancy.md` that differs from main is
  only T05's reviewed sentences.
- This review changed no frozen file.

## Commands run

- `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 52 frozen files match the manifest and are
  reviewed` (before and after the fix).
- `pnpm test packages/server/test/auth/signin-workspace.test.ts`: before the fix, 1 failed (expected
  401, got 200); after the fix, 4 passed.
- `pnpm test packages/server/test/auth packages/server-admin/test/auth packages/server/test/workspace`:
  42 files, 457 tests passed.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (2094 cases, 0 failed; tenant tables covered 85 of 85; tenant
  procedures covered 187 of 187; tenant jobs covered 44 of 44)`, exit 0.
- `pnpm verify`: `verify: ok in 979.5 s`, exit 0. A first run was killed by a container restart (a
  SIGTERM, not a failure) and was run again in full.
