# Accounts and keys already connected

Read this before you write anything that asks the owner for an account, a key or a sign-up. What is
listed here exists: do not ask the owner for it again, and do not list it in `docs/HUMAN_TODO.md` as
work for the owner. Where an item of `docs/HUMAN_TODO.md` says "create an account" for a service
below, Claude does that item with the stored key at go-live.

Owner's decision (9 December 2026): the owner gives each key once; Claude keeps it and does the
rest of the setup itself. Values are never written in this repository (it is public).

## Where the keys are

- **Vercel, for go-live** (owner, 25 December 2026): the new team `vanyre-ai` ("Vanyre AI",
  `team_sC4VY19aB6xJm6xvObLrFXL2`), plan Pro. Its token is a network secret of the owner's cloud
  environment `system_infra`: any session in it can call `api.vercel.com` without a key of its own
  (no variable holds the token). Checked on 25 December 2026 with read-only calls: no projects,
  domains or shared variables in it yet. Everything for go-live is set up in this team.
- **Vercel, the old account**: connected to the cloud environment `Default` in the same way
  (account `abdes77`, team `team_cgwb0KFup5UnDOAKOCe6Fife`, plan Hobby). It holds the free test
  deployment and, until they are copied, the other keys below. Not used for go-live.
- **Every other key**: a shared environment variable (encrypted) of the **old** Vercel team, read
  with the Vercel API (`GET /v1/env?teamId=…`, then `GET /v1/env/<id>?teamId=…`) from a session in
  `Default`; a session in `system_infra` cannot read them. Before go-live they are needed in the
  new team too.

| Service | Stored as | State on 9 December 2026 |
| --- | --- | --- |
| Neon (database) | `NEON_API_KEY` | Project `vanyre-erp` (`restless-cell-39913324`), org Vanyre Group, Frankfurt (`aws-eu-central-1`), PostgreSQL 16, free plan. Holds the free test deployment since 11 December 2026 (`docs/HUMAN_TODO.md` 11.TDEP-1). A merge into `main` does **not** migrate it (see the rules below) |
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
  Vercel). Vercel Pro needs no approval any more: the go-live team is on it. Nothing is bought
  without the owner's yes in chat.
- **Stripe live key** (`sk_live_…`): only when the first real customer is to pay; the account is
  already verified.

## Rules for build sessions

- Knowing these accounts exist does not mean using them: build steps keep using mocks and fakes,
  and nothing touches the hosted services (no deploys, migrations or data on Neon, no real emails,
  no Stripe calls) unless the owner asked for that step. GitHub's jobs `migrate` and
  `deploy` after a merge into `main` end green but skip themselves: the repository has no
  `MIGRATOR_PLATFORM_DATABASE_URL` and no Vercel secrets (read in their logs on 23 December 2026).
  The hosted test is updated by hand when the owner asks (`docs/DECISIONS.md`, "Release of main").
- Never print, log or commit a key's value.
