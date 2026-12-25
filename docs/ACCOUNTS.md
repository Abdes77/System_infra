# Accounts and keys already connected

Read this before you write anything that asks the owner for an account, a key or a sign-up. What is
listed here exists: do not ask the owner for it again, and do not list it in `docs/HUMAN_TODO.md` as
work for the owner. Where an item of `docs/HUMAN_TODO.md` says "create an account" for a service
below, Claude does that item with the stored key at go-live.

Owner's decision (9 December 2026): the owner gives each key once; Claude keeps it and does the
rest of the setup itself. Values are never written in this repository (it is public).

## Where the keys are

The go-live accounts (the owner's decision of 25 December 2026; order 957) are reached from the
cloud environment `system_infra`, whose network secrets the proxy adds to every call:

- **Vercel**: team `vanyre-ai` (`team_sC4VY19aB6xJm6xvObLrFXL2`, Pro plan, user `admin-70423503`).
  Any session in `system_infra` calls `api.vercel.com` without a key of its own.
- **Neon**: organization `VANYRE AI` (`org-quiet-sun-13603773`, Scale plan). Any session in
  `system_infra` calls `console.neon.tech` without a key of its own (an organization API key).
- **Every other key**: a Vercel team shared environment variable (encrypted) of `vanyre-ai`, read
  with the Vercel API (`GET /v1/env?teamId=…`, then `GET /v1/env/<id>?teamId=…`). The keys of the
  table below still have to be moved there from the retired team (none is there yet).

The accounts used before 25 December 2026 (a Vercel Hobby team and a Neon free organization,
which held the free hosted test of 11 December 2026) are retired: nothing deploys there any more,
their ids appear nowhere else in the live documents, and their secrets are to be removed from the
cloud environments (`Default` still holds the old Vercel token, named "Vercel token"; only the
owner can delete it, in the environment's settings).

### What exists on the go-live accounts (set up 25 December 2026)

| Where | What | Id |
| --- | --- | --- |
| Vercel | project of the client app, root `apps/client`, Node 22, functions in `fra1`, no git link | `prj_BxqVgneRU6Jiv3c4WrHy7GBfOW7f` (`vanyre-erp-client`) |
| Vercel | project of the admin app, root `apps/admin`, Node 22, functions in `fra1`, no git link | `prj_wGWwOvhg5bFFYD5bIu6gWDBEBRWI` (`vanyre-erp-admin`) |
| Vercel | team shared variables (encrypted, production, no project): `RELEASE_VERCEL_TOKEN` (an auth token named `github-actions-release`, no expiry, for the CI job `deploy`) and `MIGRATOR_PLATFORM_DATABASE_URL` (the direct URL of `erp_migrator`, for the CI job `migrate`) | |
| Vercel | production variables of each project: `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` (pooled URL of the project's own role), `DISPATCH_TENANT_DATABASE_URL` (pooled `erp_dispatch`); the admin project also `NEON_PROJECT_ID`. The rest of `docs/HUMAN_TODO.md` section 5 (domain, `APP_ENV`, `AUTH_SECRET`, `CRON_SECRET`, the service keys) is not set yet | |
| Neon | project `vanyre-erp`, Frankfurt (`aws-eu-central-1`), PostgreSQL 16, compute 0.25 to 2 CU, never suspends; branch `main`; database `erp` owned by `neondb_owner`; roles `erp_migrator`, `erp_client`, `erp_admin`, `erp_dispatch` (plain login roles; nothing migrated yet) | `rough-pine-19978355`, branch `br-curly-snow-bha1h399` |

The CI secrets GitHub needs (`docs/HUMAN_TODO.md` 10.2) cannot be set from a session: the proxy
refuses the Actions secrets API. The owner copies them once from the Vercel team's shared
variables (Team settings, Environment Variables) into the repository's Actions secrets:
`RELEASE_VERCEL_TOKEN` and `MIGRATOR_PLATFORM_DATABASE_URL` as stored, `VERCEL_ORG_ID` =
`team_sC4VY19aB6xJm6xvObLrFXL2`, `VERCEL_CLIENT_PROJECT_ID` and `VERCEL_ADMIN_PROJECT_ID` = the
two project ids above.

| Service | Stored as | State on 25 December 2026 |
| --- | --- | --- |
| Neon (database) | the environment's network secret for `console.neon.tech` | Project `vanyre-erp` (`rough-pine-19978355`), org `VANYRE AI`, Frankfurt, PostgreSQL 16, Scale plan; roles and the database `erp` exist, no migration yet. A merge into `main` migrates it only once the GitHub secrets are set (see the rules below) |
| Resend (email) | `RESEND_API_KEY` | Full access; no sending domain yet (waits for the domains) |
| Stripe (payments) | `STRIPE_SECRET_KEY` | Test-mode key stored. Account `Vanyre Group LLC`, registered in the **US** (not Sweden: tax settings follow the account's country); already verified by Stripe (charges and payouts enabled), so no identity step is left |
| Render (job workers, PDF renderer) | `RENDER_API_KEY` | Workspace "Vanyre Group's workspace"; nothing created yet (paid services need the owner's yes) |
| Sentry (errors) | `SENTRY_DSN` | Project `vanyre-group/vanyre-server`, EU region; a test error arrived. Also in the cloud environment as `VANYRE_SENTRY_DSN` |
| Better Stack (uptime) | `BETTERSTACK_API_TOKEN` | Created, all **paused** until go-live: monitors `client-api-health` and `admin-api-health` (every 30 s), heartbeats `nightly-copy` and `restore-check`, status page `vanyre-status.betteruptime.com`. Free plan: email alerts, no phone push |
| GitHub | the session's GitHub access | Repository `Abdes77/System_infra`, public |

## Still missing from the owner

- **AWS** (nightly backup copies): access keys not given yet. When given they are stored as
  `VANYRE_AWS_ACCESS_KEY_ID` and `VANYRE_AWS_SECRET_ACCESS_KEY`.
- **Spending approval**: the domains `vanyretechnologies.com` and `vanyreapp.com` (bought through
  Vercel). Vercel Pro and Neon Scale are paid for since 25 December 2026. Nothing else is bought
  without the owner's yes in chat.
- **Stripe live key** (`sk_live_…`): only when the first real customer is to pay; the account is
  already verified.

## Rules for build sessions

- Knowing these accounts exist does not mean using them: build steps keep using mocks and fakes,
  and nothing touches the hosted services (no deploys, migrations or data on Neon, no real emails,
  no Stripe calls) unless the owner asked for that step. GitHub's jobs `migrate` and
  `deploy` after a merge into `main` end green but skip themselves until the owner has set the
  five Actions secrets named above; from then on every merge into `main` migrates and deploys.
- Never print, log or commit a key's value.
