# Spec of track TDEP: the committed repository deploys as it is

A go-live repair track of priority 1, part 0 (10 December 2026, from the owner-approved free test
deployment reported by the owner's conversation). It needs no other track. Step ids `TDEP S01`… are
written `TDEPS01`…; requirement ids `QDEP.<n>`. No hosted deploy, DNS change or hosted migration is
run by this track (CHAIN.md rules); everything is proven locally.

## What was found (test deployment on Vercel Hobby, main 8f3c6e6)

1. A plain Vercel deploy of the committed code fails with `FUNCTION_INVOCATION_FAILED`: Vercel
   compiles workspace `.ts` to `.js`, but the `exports` of the workspace packages' `package.json`
   still point at `.ts` files, so the API function cannot resolve `@erp/*` packages at run time. The
   test deploy only works through a local `vercel build`, a single-file esbuild bundle of the API
   function and `--prebuilt`.
2. `APP_DOMAIN` and `TENANT_DOMAIN` may not sit one under the other, so a test on `*.vercel.app`
   cannot have both apps on `vercel.app` (APP_DOMAIN had to be set to an unowned real domain;
   `staff:owner` prints `admin.<APP_DOMAIN>`).
3. Vercel Hobby has no every-minute cron: the test uses Better Stack monitors calling
   `/api/internal/cron` every 15/30 minutes (drain mode).

## Requirements

- **QDEP.1 The committed repository deploys as it is.** Each Vercel function (client API, admin
  API, cron routes) is built so that it does not import `.ts` at run time, e.g. by bundling each API
  entry at build time (esbuild is already a dependency; check its licence row) or by exports that
  point at built `.js`. The build is the one Vercel runs (`vercel.json`/build command in the repo).
  A new check (`pnpm check:deploy-build` or a test) builds the functions the same way and starts the
  built output with plain `node` (no tsx/loader), calls a health route, and fails on any `.ts`
  import or unresolved `@erp/*` module. It runs in `pnpm verify` or in CI.
- **QDEP.2 Test/preview hosting without weakening production.** Allow an explicit, named test mode
  (e.g. `DEPLOY_MODE=test`, refused when `NODE_ENV=production` and a production marker is set, or
  only for `*.vercel.app` hosts) in which the admin app's own host is accepted and APP_DOMAIN /
  TENANT_DOMAIN may both be under a shared platform domain such as `vercel.app`; `staff:owner`
  prints the admin host actually used. The production check (domains not nested, admin only on
  `admin.<APP_DOMAIN>`) is unchanged and its tests stay; new tests prove the test mode is refused
  in production configuration. This touches sign-in host rules: independent Opus-high review.
- **QDEP.3 Cron on plans without every-minute cron.** Document in docs/RUNBOOK.md the drain mode
  used by the test (external monitor calling `/api/internal/cron`, its secret header, interval) and
  what it changes (latency of background work); nothing in code is weakened.
- **QDEP.4 Documents.** docs/RUNBOOK.md (how to deploy, test mode), docs/HUMAN_TODO.md go-live
  notes (Hobby limits), docs/DECISIONS.md lines.

## KPIs

| KPI | Target | Command |
| --- | --- | --- |
| Built functions start with plain node | yes, health route answers | the new check |
| `pnpm verify`, `pnpm test:e2e` | exit 0 | the commands |

## Step outline

1. `TDEPS01` (opus, medium): build each function without run-time `.ts` imports, and the start check (QDEP.1).
2. `TDEPS02` (opus, high): the test hosting mode with refusal in production, tests (QDEP.2).
3. `TDEPS03` (opus, high): independent review of TDEPS02 (sign-in host rules).
4. `TDEPS04` (sonnet, medium): documents and acceptance (QDEP.3, QDEP.4).
