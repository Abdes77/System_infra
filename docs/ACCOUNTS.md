# Accounts and keys already connected

Read this before you write anything that asks the owner for an account, a key or a sign-up. What is
listed here exists: do not ask the owner for it again, and do not list it in `docs/HUMAN_TODO.md` as
work for the owner. Where an item of `docs/HUMAN_TODO.md` says "create an account" for a service
below, Claude does that item with the stored key at go-live.

Owner's decision (9 December 2026): the owner gives each key once; Claude keeps it and does the
rest of the setup itself. Values are never written in this repository (it is public).

## Where the keys are

- **Vercel**: one account, the team "Vanyre AI" (`vanyre-ai`, `team_sC4VY19aB6xJm6xvObLrFXL2`,
  plan Pro), connected to the owner's cloud environment: a session in it can call
  `api.vercel.com` without a key of its own. It holds the projects `vanyre-erp-client` and
  `vanyre-erp-admin` and the domain `vanyre.app` (bought 25 December 2026).
- **Every other key**: a Vercel team shared environment variable (encrypted), read with the Vercel
  API (`GET /v1/env?teamId=…`, then `GET /v1/env/<id>?teamId=…`). On 26 December 2026 this team
  holds none of the keys of Resend, Stripe, Render, Sentry and Better Stack named below: they are
  still to be stored here before go-live.

| Service | Stored as | State |
| --- | --- | --- |
| Neon (database) | `NEON_API_KEY` | Project `vanyre-erp` (`rough-pine-19978355`), org VANYRE AI, Frankfurt (`aws-eu-central-1`), PostgreSQL 16, Scale plan. `console.neon.tech` answers a session of the cloud environment `system_infra` without a key of its own (an organization key, `org-quiet-sun-13603773`, so `GET /users/me` answers 404). The organization also holds an empty `my-neon-project`, which nothing uses. A merge into `main` does **not** migrate it (see the rules below) |
| Resend (email) | `RESEND_API_KEY` | Full access; no sending domain yet |
| Stripe (payments) | `STRIPE_SECRET_KEY` | Test-mode key stored. Account `Vanyre Group LLC`, registered in the **US** (not Sweden: tax settings follow the account's country); already verified by Stripe (charges and payouts enabled), so no identity step is left |
| Render (job workers, PDF renderer) | `RENDER_API_KEY` | Workspace "Vanyre Group's workspace"; nothing created yet (paid services need the owner's yes) |
| Sentry (errors) | `SENTRY_DSN` | Project `vanyre-group/vanyre-server`, EU region; a test error arrived. Also in the cloud environment as `VANYRE_SENTRY_DSN` |
| Better Stack (uptime) | `BETTERSTACK_API_TOKEN` | Created, all **paused** until go-live: monitors `client-api-health` and `admin-api-health` (every 30 s), heartbeats `nightly-copy` and `restore-check`, status page `vanyre-status.betteruptime.com`. Free plan: email alerts, no phone push |
| GitHub | the session's GitHub access | Repository `Abdes77/System_infra`, public |

## Still missing from the owner

- **AWS** (nightly backup copies): access keys not given yet. When given they are stored as
  `VANYRE_AWS_ACCESS_KEY_ID` and `VANYRE_AWS_SECRET_ACCESS_KEY`.
- **Spending approval**: nothing is bought without the owner's yes in chat. The main domain
  `vanyre.ai` is registered at Namecheap and carries the owner's e-mail (`admin@vanyre.ai`): connect
  it with single records, never by changing its nameservers. The owner said yes on 26 December 2026
  to `vanyresites.com`, `vanyremail.com` and `vanyrefiles.com` (35.70 US dollars a year together).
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
