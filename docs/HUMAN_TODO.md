# Launch checklist

One ordered list for the owner. Work through it from top to bottom: each item says what to do,
where, and how to see that it worked. Items marked "Claude Code", and every command shown below,
are run by Claude Code in a copy of this repository (the owner decided that no human developer is
involved, `docs/REQUIREMENTS.md` section 1). The rest is the owner's own work: answers, accounts,
payments and settings in a web browser. Nothing has been deployed or bought by the build. `docs/BUILD_REPORT.md` says what was built and measured;
`docs/RUNBOOK.md` covers day-to-day operations after launch.

Words used below: `<domain>` is your main domain, `vanyretechnologies.com`, and
`<tenant-domain>` is the domain of the customers' workspaces, `vanyreapp.com`
(`docs/REQUIREMENTS.md` section 3). The "client project" is the hosting project of the app your
customers use; the "admin project" is the one for your staff app at `admin.<domain>`.

Each entry an earlier build step added is kept here, marked "(from S0xx)".

## 1. Work from the owner's decisions (first: the R30 fix)

The owner answered the decisions behind items 1.1 to 1.7 on 7 December 2026; the answers are the
`OWNER:` lines at the end of `docs/DECISIONS.md`. Items 1.8 to 1.13 follow from
`docs/REQUIREMENTS.md`. What follows is the work, done by Claude Code before launch, in this
order. Several items change frozen contract files: the owner gave standing consent (D11, the
`OWNER:` lines), so the work never stops to ask; each such change is recorded in
`docs/DECISIONS.md` and gets an independent Claude review.

1.1 **R30: close the sign-in library's direct table access (F-01, high).** Replace the client
   role's table grants on schema `auth` with narrow `platform_api` functions for exactly what the
   sign-in adapter does (fix of F-01 in `docs/security/findings.json`), update
   `packages/db/test/contract/client-role.allow.json` and `docs/contracts/tenancy.md` §1.3, and
   change the R30 row of `docs/BUILD_REPORT.md` from "met with exception" to "met" together with
   the check in `tools/checks/report.mjs` that expects the old wording.
   - Confirm: `pnpm test packages/db/test/contract/client-role.test.ts`, `pnpm kpi:k1` and
     `pnpm test:e2e e2e/signin.spec.ts` pass.
1.2 **F-02: take the branding function away from the client role.** A new migration
   `revoke execute on function platform_api.branding_set(uuid, jsonb) from erp_client`; remove
   the entry from `packages/db/test/contract/client-role.allow.json`; name it in
   `docs/contracts/tenancy.md` §1.4.
   - Confirm: `pnpm test packages/db/test/contract/client-role.test.ts` passes and `pnpm seed`
     (local) still sets the acme logo.
1.3 **K3: add the shared index table for filtered fields** that SPEC section 3 names, so a
   filtered, sorted list of one record type with 2,000,000 records answers within 300 ms at p95
   (it was 570 ms). Also make `pnpm kpi:k3` record a reading on every run (it did three times on
   7 December 2026; `docs/plan/BUILD_ORDER.md`).
   - Confirm: `pnpm kpi:k3` prints a list p95 at or below 300 ms.
   - Done in track T01B (T01BS09): pnpm kpi:k3 read list p95 26.9 ms, grouped total 722.2 ms.
1.4 **Accessibility scans fail after the extras (R27).** Four scans of the client app fail
   `pnpm test:a11y`; WCAG 2.2 AA is a requirement (`docs/REQUIREMENTS.md` section 8).
   - Confirm: `pnpm test:a11y` passes.
   - Done in track T00 (P00S05): the search box was the cause; `pnpm test:a11y` passes.
1.5 **The `staff` entitlement of tenant number one.** Add the feature key `staff` (off by
   default); it is switched on for tenant number one only in item 8.2.
   - Confirm: `pnpm check` passes (it runs the feature-key check).
   - (from T01C) Built in step T01CS01: the key `staff` is last in `packages/config/src/features.ts`,
     off and in no plan, and no code reads it yet. Confirm with `pnpm check`; what is left for you is item 8.2.
1.6 **The six tenant extras belong to the paid plan.** Add `editor.visual`, `records.csv`,
   `ai.chat`, `domains.custom`, `records.pdf` and `records.search` to the features of plan
   `standard` in the platform seed (`tools/seed/platform.mjs`, run by `pnpm seed:platform` in
   item 6.2). `admin.core` is not one of them: it is the staff API's key, and no tenant ever has
   it. `ai.chat` and `domains.custom` only work once their variables are set (item 5.5).
   - Confirm: a new tenant created in item 8.1 shows CSV import, PDF and search without any
     override.
   - (from T01C) Built in step T01CS01: `STANDARD_PLAN` in `tools/seed/platform.mjs` holds `core`,
     `builder` and the six extras, and `pnpm seed:platform` adds any that are missing. Confirm with
     `pnpm test tools/seed` and `pnpm test:e2e e2e/extras`; what is left for you is item 8.1.
1.7 **Nothing to do for F-06 and F-13** (the one-time support link): accepted as they are.
1.8 **A read-only stage before the full lock when a customer has not paid**
   (`docs/REQUIREMENTS.md` section 9). Today a workspace locks completely 14 days after a failed
   payment, except the payment page (SPEC R19). Add a second date per tenant: from day 14
   (default) everyone can still open, read, search and export their data, and every change is
   refused; from day 30 (default) the workspace is shut except the payment page for the person
   responsible for payment. Both dates follow the existing per-tenant grace setting and staff
   extension. Data is kept throughout.
   - Confirm: a browser test shows a tenant past day 14 reading but not saving, and past day 30
     seeing only the payment page.
1.9 **Stripe Tax on your own sales.** Your company is in Sweden and sells the subscriptions itself,
   so VAT is due from the first sale, but the built Checkout does not ask Stripe to calculate tax
   (`packages/server/src/billing/checkout.ts`). Turn on automatic tax in Checkout, collect
   business VAT numbers so reverse charge applies to EU businesses, and set the price's tax
   behaviour. The settings in Stripe itself are item 12.2.
   - Confirm: a test Checkout shows the expected VAT line (item 12.2).
   - (from T01C) Built in step T01CS02: every Checkout session asks Stripe for automatic tax,
     collects the business tax id and requires a billing address; there is no switch. Confirm with
     `pnpm test packages/server/test/billing`. What is left for you is the Stripe settings in items 5.3
     and 12.2, and the live check in item 9.2.
1.10 **Custom-domain safety** (`docs/plan/decisions/015-hostnames-custom-domains-tls.md`).
   Custom domains are in the paid plan, but three safety rules of the design are not built. Add:
   a pending request holds a name against every other tenant until it is verified or expires
   after 7 days, at most 10 custom domains per tenant; an hourly check of every connected domain; deactivation, with every session on that
   name ended, after about 48 hours of failure. Also set `HOSTING_CNAME_TARGET` (item 5.5) to a
   name under your main domain that points to Vercel, so tenants never see Vercel's own name
   (changing it later would mean every tenant edits its DNS again).
   - Confirm: `pnpm test:live hosting` (item 9.7) passes, and the new tests for the three rules pass.
1.11 **Customer workspaces on their own domain** (`docs/REQUIREMENTS.md` section 3, D6). Today
   every address lives under one domain. Move tenant subdomains to `<tenant-domain>`
   (`acme.vanyreapp.com`), with a setting of its own beside `APP_DOMAIN`, and keep the platform's
   own addresses (`app.`, `admin.`) on `<domain>`, and replace the five reserved names of R31 by
   the long list of reserved subdomains of decision 015. Update `docs/plan/decisions/015-hostnames-custom-domains-tls.md`,
   `docs/ARCHITECTURE.md`, `.env.example` and items 4.2, 5.1, 5.2 and 8 of this list with the
   setting's name (the admin project needs it too: support sign-in links point at the tenant's
   address).
   - Confirm: `pnpm test:e2e` passes with tenants on the second domain, and the sign-in on
     `app.<domain>` hands the user to `<name>.<tenant-domain>`.
1.12 **Nightly copies of every database to a second provider** (`docs/REQUIREMENTS.md` section 8,
   D10). Every night each database is copied to write-once storage at the provider named in
   `docs/plan/STACK.md` for backup copies, in another EU region, outside the database host; 30
   daily and 3 monthly copies are kept; a monthly job restores the latest copy and checks it.
   Until the standby region exists, this is how the platform comes back if the whole Frankfurt
   region, the database host or its account is lost: within about a day, losing at most one day.
   A missed or failed night raises an alert (a heartbeat at the uptime service of item 12.12). A
   written procedure in `docs/RUNBOOK.md` restores the latest copy at another PostgreSQL host in
   an EU region and redeploys the functions and the scheduled call next to it, with no DNS
   change; it is rehearsed once on a small database and timed.
   - Confirm: a copy appears every night, one restore from it is timed and written into
     `docs/KPI_LOG.md`, and so is the rehearsal of the whole procedure.
   - (from T01C) Built in steps T01CS03 to T01CS05 and T01CS09: the nightly copy (`pnpm backup:run`),
     the monthly restore check (`pnpm backup:verify`), the restore command (`pnpm backup:restore`),
     the live check of the storage (`pnpm backup:live`), the written procedure rehearsed on one
     machine (`pnpm rehearse:recovery`), the timed check of a restored hosted database
     (`pnpm rehearse:hosted-restore`) and the files of the job (`tools/backup/Dockerfile`,
     `tools/backup/aws/backup.yml`). Confirm with `pnpm test tools/backup/test` and
     `pnpm rehearse:recovery`. What is left for you is in items 2.7, 3, 12.9 and 12.12.
   - (from T01C) Also, after the first night: the first night's copy, one `pnpm backup:verify --log`
     and one run of the whole recovery procedure against a second host, each written into
     `docs/KPI_LOG.md`.
1.13 **Tenants see staff access to their data** (`docs/REQUIREMENTS.md` section 9, B5). When a
   support sign-in starts, the tenant's admins get an email naming the staff member, the user
   entered and the time; in the client app they can read the list of every staff access to their
   tenant. Today the access is only in the staff audit log.
   - Confirm: a browser test starts a support sign-in and finds the email and the list entry.

## 2. Accounts

Create each account with your company email and turn on two-factor sign-in for each. Keep every
password, recovery code and secret (item 5) in a password manager, and keep a printed copy of the
recovery codes in a safe place: if you lose your phone, that copy is how you get back in.

2.1 **Hosting: Vercel** (vercel.com), on the Pro plan: the every-minute scheduled job (item 5.4)
   needs it. Connect it to the GitHub repository of this project.
   - Confirm: the repository shows under "Import Git Repository".
2.2 **Database: Neon** (neon.tech, or another PostgreSQL 16 host) with a project in Frankfurt,
   region `aws-eu-central-1`, and **PostgreSQL version 16** chosen when the project is created
   (Neon offers a newer version by default, and the version cannot be changed later without a new
   project). Move to the Scale plan before the first paying customer: it carries the uptime
   commitment and the 30-day restore history that the reliability targets need
   (`docs/plan/STACK.md`).
   - Confirm: the project page shows the region "Frankfurt" and PostgreSQL 16.
2.3 **Payment: Stripe** (stripe.com). Fill in the business details; stay in test mode until
   item 12.1.
   - Confirm: the Dashboard opens with the "Test mode" switch on.
2.4 **Email: Resend** (resend.com). Add the domain you send from under Domains (the main domain,
   or the separate email domain if you bought one in item 4.1; it shows DNS records to add in
   item 4) and create an API key under API Keys.
   - Confirm: the domain shows "Verified" after item 4.
2.5 **Error reporting: Sentry** (sentry.io), one project of type "Node.js" (or "Browser JavaScript")
   in the EU region. Copy its DSN (Settings, Client Keys).
   - Confirm: the project shows "Waiting for events".
2.6 **GitHub**: the repository with this code, with Actions switched on.
   - Confirm: the Actions tab lists the workflow `ci`.
2.7 **Backup storage: Amazon Web Services** (aws.amazon.com), an account of your company's own,
   for the nightly copies of item 1.12 (`docs/plan/STACK.md`): Claude Code sets up an S3 bucket
   in Stockholm (`eu-north-1`) with write-once storage (Object Lock) and the nightly copy job.
   You create the account and turn on two-factor sign-in for its root user.
   - Confirm: the bucket exists in Stockholm and refuses to delete a test file.
   - (from T01CS09) Not verified against AWS: the Object Lock, storage-class and
     conditional-write settings of `tools/backup/s3.mjs`, and the lifecycle rules and the
     job's policy in `tools/backup/aws/backup.yml`. `pnpm backup:live` settles the storage
     part: it must be refused both deletes.
   - (from T01CS09) Not verified against Neon: that the copy role `erp_backup` may have
     `BYPASSRLS`. `pnpm backup:run` says so in its first line if it may not.
   - (from T01C) Claude Code creates the bucket and the nightly job from `tools/backup/aws/backup.yml`
     and the role `erp_backup`. Confirm: `pnpm backup:live` writes a copy, reads it back and is
     refused when it deletes it.
2.8 **Uptime monitoring: Better Stack** (betterstack.com), for item 12.12: free to start, the
   phone-alert licence from the first paying customer (`docs/plan/COSTS.md`).
   - Confirm: the dashboard opens.
2.9 (from T10PS11) **PDF renderer: a private container service** on your container host, in the
   worker's region. Build the image from `tools/print/Dockerfile`, run it with no public address
   and no outbound network, and set `PDF_RENDERER_URL` (its private address) and
   `PDF_RENDERER_AUTH` in the worker's environment (and the client API's). Then run
   `pnpm test:live pdf`. Steps: `docs/RUNBOOK.md`, "Run the PDF renderer".
   - Confirm: `pnpm test:live pdf` passes.
2.10 (T02A) **A container host for the job workers** (Render, as `docs/plan/STACK.md` plans). Two background workers from this repository: `pnpm worker` and `pnpm worker:staff`, with `DISPATCH_TENANT_DATABASE_URL` (direct URL) on both.
   Variables: those of the client project for the first, those of the admin project for the second. Until then jobs run once a minute inside the cron route (`docs/RUNBOOK.md`, "Run the job workers").
   - Confirm: the staff page Operations shows both workers seen less than 30 seconds ago.

2.11 (from T03) **File storage: an S3 bucket in Frankfurt** for the files attached to records (design
   part 3, section 8). This waits for the AWS keys and your yes to spend; nothing else is needed from you.
   Claude, at go-live, with the stored key, creates the bucket in `eu-central-1`: private ("block all
   public access" on), versioning on, a lifecycle rule that deletes non-current versions after 30
   days, and a CORS rule that allows `PUT` from the app's domains with the headers `content-type`,
   `content-length`, `x-amz-checksum-sha256` and `if-none-match` (the last one because the upload
   link is signed with `If-None-Match: *`; without it the browser's upload is refused).
   - Confirm: the bucket shows "Bucket and objects not public"; `pnpm test:live files` passes (item 9.14).
2.12 (from T03) **An access key for that bucket.** Waits for the AWS keys. Claude, at go-live, with the
   stored key, creates a key that may only `PutObject`, `GetObject`, `DeleteObject`,
   `GetObjectTagging` and `ListBucket` on that bucket, and stores it for item 5.7.
   - Confirm: the key is refused for any other bucket.
2.13 (from T03) **GuardDuty Malware Protection for S3** switched on for the bucket (an AWS setting, it
   tags every uploaded object with the scan result). Waits for the AWS keys. Then set
   `FILES_SCAN=guardduty` (item 5.7). Without it no file is ever scanned by a real service: do not
   switch `files.attachments` on before this is done (item 12.15).
   - Confirm: `pnpm test:live files` (item 9.14) shows the EICAR test file blocked.

## 3. Database roles and the direct URL for migrations

(from S085) In the Neon project (item 2.2), Roles:

3.1 Create three roles: `erp_migrator` (owns the tables), `erp_client` and `erp_admin`. None is
   a superuser or has `BYPASSRLS`; `erp_client` and `erp_admin` own no table (the migrations make
   `erp_migrator` the owner and grant the rest). Both APIs refuse to start, and `/api/health`
   answers `503`, otherwise (`docs/RUNBOOK.md`, "First deployment", lists each reason and its fix).
   - (T02A) Create a fourth role, `erp_dispatch` (not a superuser, no `BYPASSRLS`, owns nothing), before the first migration: migration 0201 stops without it.
3.2 Copy three connection strings from Connection Details:
   - the **pooled** URL (host name contains `-pooler`) of `erp_client`, for the client project;
   - the **pooled** URL of `erp_admin`, for the admin project;
   - the **direct** (non-pooled) URL of `erp_migrator`, for migrations only. `pnpm db:migrate`
     refuses a pooler host. Never put this URL into a hosting project.
   - Confirm: you have three URLs, and only the migrator's has no `-pooler` in its host name.
   - (from T01C) Also create the role `erp_backup` (login, `BYPASSRLS`, member of `pg_read_all_data`)
     and copy its **direct** (non-pooled) URL. It is used by the nightly copy job only (item 1.12):
     put it into the job's secret `BACKUP_DATABASES`, never into a hosting project.
   - (T02A) Copy the pooled URL of `erp_dispatch` for the client and the admin project (`DISPATCH_TENANT_DATABASE_URL`), and its direct URL for the job workers (item 2.10).

## 4. Domain, wildcard subdomain and nameservers

4.1 Buy four names at a registrar (`docs/REQUIREMENTS.md` section 3): `vanyretechnologies.com`,
   `vanyreapp.com`, and one name each for fallback email and for file downloads (your choice,
   for example `vanyremail.com` and `vanyrefiles.com`; any free names you like). Only the first
   two are set up below; the other two wait until the work that uses them. If you want Vercel to
   manage DNS, set the nameservers of the first two at the registrar to the ones Vercel shows
   (Domains, the domain, "Nameservers"); otherwise keep your DNS provider.
   - Confirm: `dig NS <domain>` and `dig NS <tenant-domain>` (or any online "NS lookup") show
     the nameservers you chose.
4.2 (from S085) Add the addresses to the projects (Project, Settings, Domains):
   `app.<domain>` and the wildcard `*.<tenant-domain>` to the client project, `admin.<domain>`
   to the admin project. Every workspace lives at `<name>.<tenant-domain>` (item 1.11), so the
   wildcard is required.
4.3 At your DNS provider add the records the host shows: an `A` or `CNAME` for `app` and `admin`
   under `<domain>`, and the wildcard `CNAME` for `*` under `<tenant-domain>`. Add Resend's records from item 2.4 as well, and a `CNAME`
   from the name chosen for `HOSTING_CNAME_TARGET` (items 1.10 and 5.5) to `cname.vercel-dns.com`.
   - Confirm: each domain shows "Valid Configuration" in Vercel, and Resend shows "Verified".

## 5. Environment variables per hosting project

(from S085) Project, Settings, Environment Variables, environment "Production". `.env.example`
explains each one in one line. Make each secret fresh, for example with
`openssl rand -base64 48`; never reuse a local value.

5.1 **Client project**: `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` (both the pooled
   `erp_client` URL), `APP_DOMAIN=<domain>`, the tenant-domain setting of item 1.11
   (`<tenant-domain>`), `APP_ENV=production`, `AUTH_SECRET`, `CRON_SECRET`,
   `RESEND_API_KEY`, `EMAIL_FROM` (an address on your verified domain), `STRIPE_SECRET_KEY`,
   `STRIPE_WEBHOOK_SECRET` (item 5.3), `MIN_CLIENT_BUILD` (leave `0` until a release needs it),
   `SENTRY_DSN` (optional), `TENANT_STATEMENT_TIMEOUT_MS` (optional, default 10000).
5.2 **Admin project**: `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` (both the pooled
   `erp_admin` URL), `APP_DOMAIN=<domain>`, `APP_ENV=production`, `AUTH_SECRET`,
   `ADMIN_AUTH_SECRET`, `STRIPE_SECRET_KEY`, `SENTRY_DSN` (optional), and also `RESEND_API_KEY`
   and `EMAIL_FROM`: staff sign in with an emailed code that the admin API sends itself
   (`.env.example` marks these two "client" only).
   (from S069) The admin API refuses to start without `ADMIN_AUTH_SECRET`, or with it equal to
   `AUTH_SECRET`. For every hosted admin environment, generate a fresh value and set it as
   `ADMIN_AUTH_SECRET` in the admin project's environment only. The seeded users
   `owner@staff.test` and `support@staff.test` and their known test secrets are for local and
   test databases only: never run `pnpm seed` against a hosted database.
   - (from T11C) Also set `BETTERSTACK_API_TOKEN` (a secret: the Better Stack API token of item
     12.12) and `BETTERSTACK_MONITOR_IDS` (the ids of the customer-facing monitors of
     `tools/uptime/monitors.json`, comma-separated) in the admin project: the service credits read
     each month's availability from them. Not verified in the build: check Better Stack's SLA
     endpoint, its field names and the time zone of its dates (the code sends `from` and `to` as
     UTC dates, and reads `data.attributes.availability` and `total_downtime`; the path version,
     `/api/v2` or `/api/v4`, is also unconfirmed) against
     `packages/server-admin/src/credits/uptime.ts`. Until then staff type each month's figure.
5.3 (from S068) **Stripe for signup and billing.** Signup, payment, provisioning, seat limits and
   non-payment run end to end against the local stand-in (`tools/stripe-mock`). To take real
   payments, do these in test mode first, then again in live mode (item 12.1):
   1. Key: Dashboard, Developers, API keys: set the secret key as `STRIPE_SECRET_KEY`
      (`sk_test_...` in test mode, `sk_live_...` in production). With it set, the server never
      uses the stand-in.
   2. Product and price: create the product "ERP workspace" with one recurring monthly price per
      unit (one unit = one seat, quantity is the seat count), and give that price the lookup key
      `standard` (Prices, the price, "Lookup key"). The server finds the price by that key,
      because the client database role cannot read `platform.plans`. Store the same price id in
      `platform.plans.stripe_price_id` of plan `standard` (staff database role) for the records.
   3. Webhook: Developers, Webhooks, add the endpoint
      `https://app.<domain>/api/auth/stripe/webhook` with the events
      `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`,
      `invoice.payment_failed`, `customer.subscription.updated` and
      `customer.subscription.deleted`. Set its signing secret (`whsec_...`) as
      `STRIPE_WEBHOOK_SECRET`; without it every webhook is refused.
   4. Billing portal: Settings, Billing, Customer portal: allow changing the quantity of the
      subscription and updating the payment method (the button "Open the payment page" on
      `/billing` opens it).
   5. Then the live check in item 9.2 and one manual signup in item 12.1.
   - (from T01C) In Stripe test mode, before item 9.2: switch on Stripe Tax (Settings, Tax), enter
     your Swedish registration and set the tax behaviour of the price to "exclusive". Checkout
     now asks for automatic tax (item 1.9); the live check of item 9.2 shows whether Stripe accepts
     the session with your settings.
5.4 (from S085) **Cron secret.** Vercel sends `Authorization: Bearer <CRON_SECRET>` on its own
   when the project variable `CRON_SECRET` is set; the route accepts that form (and
   `x-cron-secret`) and Vercel's `GET`. Only the client project has the every-minute cron; a
   once-per-minute schedule needs the Pro plan (item 2.1).
   - Confirm (after item 6): Settings, Cron Jobs of the client project lists `/api/internal/cron`
     and its last run succeeded.
   - (T02A) `CRON_SECRET` and the cron entry now belong to both projects: the admin project also calls `/api/internal/cron` every minute (`apps/admin/vercel.json`), to run the staff jobs while no staff worker is alive. Set the same value of `CRON_SECRET` in both projects, long and random (`openssl rand -base64 48`). The admin project also needs the Pro plan for the every-minute entry.
   - Confirm (after item 6): Settings, Cron Jobs of the admin project lists `/api/internal/cron` and its last run succeeded.

5.5 (from S096, S097, S100) **Variables of the extras**, set only if you switch the extra on:
   - `ANTHROPIC_API_KEY` and `AI_MODEL` in the client project, for the `ai.chat` feature (key from
     console.anthropic.com). `AI_MODEL=claude-opus-5-5`: the best model, as the owner decided
     (`docs/REQUIREMENTS.md` section 10, C2); there is no default in code.
   - `HOSTING_API_TOKEN`, `HOSTING_PROJECT_ID` (and `HOSTING_TEAM_ID` for a team project) in the
     client project, for the `domains.custom` feature: a Vercel API token with access to that
     project. Also `HOSTING_CNAME_TARGET`, the name under your main domain that tenants point
     their DNS at (item 1.10).
   - Confirm: the live checks of items 9.6 and 9.7 pass.
5.6 (T02A) `DISPATCH_TENANT_DATABASE_URL` in both projects: the pooled URL of `erp_dispatch` (item 3.2); the job workers get its direct URL. Without it nothing runs the jobs of that project, and invitation emails are not sent.
   - Confirm: after item 6, Operations shows no waiting pointer older than two minutes.

5.7 (from T03) **Variables of the file store**, in the client project, in the worker's environment and in
   the admin project (it exports and deletes tenants, and reads and removes their files): `FILES_S3_BUCKET`
   (the bucket's name), `FILES_S3_REGION` (`eu-central-1`), `FILES_S3_ACCESS_KEY_ID` and
   `FILES_S3_SECRET_ACCESS_KEY` (the key of item 2.12; a secret), and `FILES_SCAN=guardduty` once
   item 2.13 is done. Waits for the AWS keys. Leave `FILES_DIR` and `FILES_SIGNING_SECRET` empty: they
   are for the local stand-in only. Without a bucket the app runs as before and attachments answer
   `files_not_configured`.
   - Confirm: after the redeploy, `pnpm test:live files` (item 9.14) passes with the same variables set in your shell.

## 6. First migration, seed and first deployment

6.1 (from S085, Claude Code) **First migration**, before the first deploy, from a computer with this
   repository and Node 22 + pnpm 10:
   `MIGRATOR_PLATFORM_DATABASE_URL=<direct erp_migrator URL> MIGRATOR_TENANT_DATABASE_URL=<direct erp_migrator URL> pnpm db:migrate`
   - Confirm: it ends with `migrate: ok`; running it again applies 0 files.
6.2 (Claude Code) **Seed the platform data**: features, the plan `standard`, the staff roles
   `owner` and `support`, and the CRM template. These two commands are safe on a hosted database
   (unlike `pnpm seed`, which makes demo tenants and test staff and must never run there):
   `PLATFORM_DATABASE_URL=<erp_admin URL> ADMIN_PLATFORM_DATABASE_URL=<erp_admin URL> pnpm seed:platform`
   then the same two variables with `pnpm seed:templates`. Both variables are needed: without
   the plain `PLATFORM_DATABASE_URL` the commands fall back to the local database.
   - Confirm: the first prints `seed:platform ... features, plan standard, 2 staff roles`, the
     second `seed:templates crm: published version 1` (or `unchanged at` on a second run).
6.3 Store the Stripe price id in `platform.plans.stripe_price_id` of plan `standard` (item 5.3,
   step 2) in the Neon SQL editor as `erp_admin`.
6.4 **First deploy**: in Vercel, deploy both projects (Deployments, "Redeploy", or push to `main`).
   Each project reads its `vercel.json`: functions in Frankfurt (`fra1`), static build, one
   function for `/api/*`.
   - Confirm: item 9.4.
6.5 (T02A) After the first deployment that contains the job workers, run `pnpm jobs:rebuild` once, and `pnpm jobs:rebuild --staff` once, so that events written before it are delivered (`docs/RUNBOOK.md`, "Rebuild the job queue").
   - Confirm: each ends with `jobs:rebuild ok`, and Operations shows no waiting pointer a minute later.

## 7. Create the first staff owner and enrol the authenticator

7.1 (Claude Code, once) Claude Code creates the very first staff user on a hosted database with
   the packaged command, with your email and name, as `erp_admin`, with the same
   `ADMIN_AUTH_SECRET` as the admin project (it encrypts the authenticator data):

   ```sh
   PLATFORM_DATABASE_URL='<erp_admin URL>' TENANT_DATABASE_URL='<erp_admin URL>' \
   ADMIN_PLATFORM_DATABASE_URL='<erp_admin URL>' ADMIN_TENANT_DATABASE_URL='<erp_admin URL>' \
   APP_ENV=production APP_DOMAIN='<domain>' AUTH_SECRET='<admin project AUTH_SECRET>' \
   ADMIN_AUTH_SECRET='<admin project ADMIN_AUTH_SECRET>' \
   pnpm staff:owner -- --email you@yourcompany.com --name 'Your name'
   ```

   It prints the new staff user's id and the database host it wrote to, and leaves a `staff:owner`
   row in `platform.staff_audit`. It refuses when an owner exists already (`--another` adds one;
   `docs/RUNBOOK.md`). It was not run against a hosted database in the build.
7.2 Enrol your authenticator: open `https://admin.<domain>`, enter your email, then the six-digit
   code from the email. A staff user without an authenticator is asked to enrol one at the first
   sign-in: scan the code with an authenticator app (for example Google Authenticator, 1Password)
   and type the six digits it shows.
   - Confirm: sign out, sign in again with the email code and the authenticator code, and the
     Tenants screen opens. Staff sessions last 12 hours.
7.3 Optional: further staff users and roles are made in the admin app under Staff (`/staff/users`,
   `/staff/roles`), for example one `support` user for a colleague.

## 8. Create tenant number one for your own company

8.1 In the admin app: Tenants, "Create tenant". Fill in Name (your company), Subdomain (for
   example your company's short name) and Owner email (your own work address), then "Create".
   - Confirm: the tenant's page opens with its name as the heading and the link
     `<subdomain>.<tenant-domain>`; the Members tab lists you.
8.2 Switch on the `staff` entitlement added in item 1.5: Tenants, your tenant, Overrides,
   switch the feature `staff` on.
   - Confirm: the override is listed for that tenant only.
8.3 Open `https://<subdomain>.<tenant-domain>`, sign in with your owner email and the code, and check
   that the CRM dashboard, companies, contacts and the deals board open.

## 9. Live checks skipped in the build

Each needs an account from item 2. The commands run from a computer with the repository.

9.1 (from S012) **Live email.** Needs a Resend account and API key. Set `RESEND_API_KEY` and
   `LIVE_EMAIL_TO` (the address that receives one test message; `EMAIL_FROM` optional, a verified
   sender), then run `pnpm test:live email`. Skipped in the build because no key exists.
   - Confirm: the command passes and the message arrives.
9.2 (from S064) **Live Stripe check.** Needs a Stripe account in test mode. Take the test secret
   key (Dashboard, Developers, API keys; it starts with `sk_test_`), set `STRIPE_SECRET_KEY`, then
   run `pnpm test:live stripe`. The check creates its own product and per-seat price, a Checkout
   session for that price, reads it back and archives the product and price; it refuses any key
   that is not a test key. Skipped in the build because no key exists.
   - Confirm: the command passes.
   - (from T01C) `pnpm test:live stripe` now expects a tax line: it creates a Swedish customer and
     needs the settings of item 5.3 first.
   - (from T11C) `pnpm test:live stripe` now also makes a balance transaction in test mode
     (`packages/server-admin/test/live/stripe.live.test.ts`): a credit on a test customer, as the
     service credits make it.
9.3 (from S039) **Error reports reach Sentry.** Set `SENTRY_DSN` in both projects. Claude Code can
   check it locally: start a server with `SENTRY_DSN=<dsn>` and make a route throw, as described
   in the S039 report.
   - Confirm: the event shows under Issues in the Sentry project, with no email address, token or
     key in it.
9.4 (from S085) **Hosted deployment answers.** After the first deploy:
   `curl -i https://app.<domain>/api/health` and `curl -i https://admin.<domain>/api/health`.
   - Confirm: both answer `200`. A `503` names the database role problem to fix
     (`docs/RUNBOOK.md`, "First deployment").
9.5 (from S080) **Screen-reader check.** `pnpm test:a11y` is an automated scan (axe-core, serious
   and critical findings) and does not replace a person using a screen reader. Before launch, go
   through sign-in, the CRM dashboard, a list, a record form in a drawer, the deals board (with
   the keyboard) and the builder with a screen reader (NVDA or VoiceOver) in English, and note
   anything that is unclear or out of order.
9.6 (from S096) **Live AI chat check.** Needs an Anthropic account and API key. Set
   `ANTHROPIC_API_KEY` and `AI_MODEL` (`claude-opus-5-5`, item 5.5; there is no default in
   code), then run `pnpm test:live ai`. The check creates a
   workspace with three deals, asks the chat how many deals exist and expects the number three.
   For the hosted client project set both variables too; every tenant on the paid plan then has
   AI chat (item 1.6). Skipped in the build because no key exists.
   - Confirm: the command passes.
9.7 (from S097) **Live custom-domain check.** Needs the hosting account of the client project
   (Vercel) and a domain you control. Create an API token with access to that project and set
   `HOSTING_API_TOKEN`, `HOSTING_PROJECT_ID` (and `HOSTING_TEAM_ID` when the project belongs to a
   team) in the client project's environment, and locally. Then set `HOSTING_LIVE_DOMAIN` to a
   name under your domain (it is added to the project and removed again) and run
   `pnpm test:live hosting`. By hand: in tenant number one (the paid plan includes custom
   domains, item 1.6), open `/settings/domain`, add a real name, create the CNAME (or TXT) record the screen
   shows at your DNS provider, press Verify, and open the name in a browser: it must show that
   workspace. The adapter's calls follow the provider's documented endpoints but were never run
   against it; if an answer differs, fix `packages/server/src/adapters/hosting.ts`. Skipped in the
   build because no hosting account exists.
   - Confirm: the command passes and the verified name opens the workspace.
9.8 (from T11BS07) **Isolation probe on the hosted database.** After the first migration of the hosted database (item 6), set the admin project's database URLs (`PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL`, admin role) and run `pnpm isolation:probe --role admin` (`docs/RUNBOOK.md`, "Check tenant isolation on a running database"); it must exit 0.
9.9 (from T10PS11) **Live lock-down check of the PDF renderer.** `pnpm test:live pdf` renders the
   hostile document against the real renderer. Set `LIVE_PDF_CANARY_URL` to an address you watch
   (a second private service) and confirm it received nothing.
   - Confirm: the command passes and the watched address shows no request.
9.10 (from T10PS11) **Look at the sample PDFs.** `pnpm print:samples` writes the sample documents
   to `.tmp/print-samples/`, in English and Arabic. Open them and say if a layout is wrong.
   - Confirm: you looked at each file and wrote down what is wrong, or that nothing is.
9.11 (from T10PS11) **Arabic in the real renderer.** Make the samples with the real renderer
   (`PDF_RENDERER_URL` set to it, then `pnpm print:samples`) and check that the Arabic text in
   `.tmp/print-samples/` is joined and runs right to left.
   - Confirm: the Arabic lines are joined letters, right to left.
9.12 (from T10PS11) **Check the Gotenberg image and flags against its documentation.** The tag of
   `tools/print/Dockerfile` (`gotenberg/gotenberg:8.40.0`) must exist, and its flags and the form
   fields of `packages/server/src/adapters/pdf.ts` must match the Gotenberg documentation of that
   version (the flags were written from memory and compared only with the 8.x configuration page).
   - Confirm: the image builds, and `pnpm test:live pdf` passes.
9.13 (T02A) **Log alert for the job system.** In the log tool of both hosting projects (and of the container host) set an alert on the lines `job.failed`, `tx.timeout` and `drain.run` (the last one means no worker is alive; `docs/RUNBOOK.md`, "Failed jobs" and "When no worker is alive (drain mode)"). Skipped in the build because no log tool exists.
   - Confirm: a test line with each name raises the alert.
9.14 (from T03) **Live file store check.** Needs the S3 bucket and access key of item 2 (design part 3, section 8). Set `FILES_S3_BUCKET`, `FILES_S3_REGION`, `FILES_S3_ACCESS_KEY_ID`, `FILES_S3_SECRET_ACCESS_KEY` (and `FILES_SCAN=guardduty` once GuardDuty Malware Protection is on for the bucket), then run `pnpm test:live files`: it uploads a plain file and the EICAR test file through presigned links, waits for the scan, downloads the plain file and expects the EICAR file blocked. Skipped in the build because no bucket exists.
   - Confirm: the command passes.

9.15 (from T03) **Content Security Policy (`connect-src`) for the bucket.** Before `files.attachments` is switched on,
   add the bucket's host (`https://<bucket>.s3.eu-central-1.amazonaws.com`) to the policy in
   `apps/client/vercel.json`: to `connect-src` (the browser sends the file to it) and, so that inline
   images and PDF previews show, to `img-src`. The policy today allows only the app's own host
   (`'self'`), so an upload would be blocked by the browser. Waits for the bucket (item 2.11).
   - Confirm: after the redeploy, an upload from a page of the app (once the attachment screens exist,
     `autobuild/UI_DEFERRED.md`) shows no "Content Security Policy" error in the browser console.
9.16 (from T03) **Download links carry no `X-Content-Type-Options` until a CDN is in front.** A presigned S3
   link cannot send that header (decision of T03S14). Until the CDN of item 12.16 exists, every file
   that is not a PNG, JPEG, GIF, WebP or PDF is sent as a forced download of type
   `application/octet-stream`, which keeps a browser from showing it as a page. Nothing to do now;
   add the header at the CDN when it is put in front.
   - Confirm: an `.html` file attached to a record downloads and is not shown in the browser.

## 10. CI workflow

10.1 The workflow is already in its final place, `.github/workflows/ci.yml`; nothing has to be
   moved from `docs/ci/`. It runs `pnpm verify` and the browser suite
   on pull requests and on pushes to `main`; a push to any other branch starts nothing.
10.2 (from S085) Put the direct `erp_migrator` URL (item 3.2) into the GitHub secret
   `MIGRATOR_PLATFORM_DATABASE_URL` (Repository, Settings, Secrets and variables, Actions). The
   `migrate` job then migrates the hosted database after each push to `main`, and is skipped
   while the secret is missing. Claude Code makes the deployment wait for this job, so new code
   never runs before the migration it needs (`docs/plan/BUILD_ORDER.md`, part 1).
   - Confirm: the Actions tab shows the `ci` workflow green on `main`, including the job that
     migrates the hosted database. Watch the first run that migrates the hosted database.
10.3 (from TCIS03) GitHub stopped starting the checks on 8 December 2026 with the message
   "recent account payments have failed or your spending limit needs to be increased". In the
   billing settings of the GitHub account that owns the repository, settle the failed payment or
   raise the spending limit for Actions. The workflow now runs on pull requests and on pushes to
   `main` only, so far fewer runs are made than before.
   - Confirm: the checks `verify` and `e2e` of the newest pull request start and turn green.

## 11. Notes kept from the build

11.1 (from S056) **One integration assertion contradicted the CRM pages.** The S056 step could not
   edit `packages/config/test/integration/crm-roles.test.ts` (S036), test "resolves for viewer:
   read only, and no deal amount anywhere in the result", which asserted that
   `JSON.stringify(config)` does not contain the id of the deal's `amount` field, while the CRM
   pages name that field id in the opaque `settings` of their blocks. The suggested hand edit was
   `expect(JSON.stringify({ ...config, pages: [] })).not.toContain(AMOUNT);`. It is already
   handled: the test now checks `config.recordTypes` only (with a comment that page roots are
   kept as stored), and it passes. Nothing left to do.
   - Confirm: `pnpm test packages/config/test/integration` passes.

## 12. Before the first paying customer

12.1 **Live payment verification.** Repeat item 5.3 in Stripe live mode (live key `sk_live_...`,
   live price with lookup key `standard`, live webhook and its secret), then make one real signup
   with your own card at `https://app.<domain>`, check that the workspace opens and
   `/settings/members` shows the seats bought, and refund it in Stripe. In test mode first: one
   signup with the card `4242 4242 4242 4242`; `pnpm test:e2e e2e/seats.spec.ts` covers the same
   path against the stand-in.
12.2 **Tax settings.** Stripe Tax (Settings, Tax): your business address in Sweden, your Swedish
   VAT registration, and tax behaviour of the price. Stripe Tax calculates the tax; filing the
   returns stays with you (or your accountant).
   - Confirm: a test Checkout shows the expected tax line.
   - (from T01C) Do the same as in item 5.3 in live mode: Stripe Tax on, the Swedish registration
     entered and the price's tax behaviour set to "exclusive".
12.3 **Terms of service**, drafted by Claude, published on your website and linked from signup.
   They promise 99.9 % availability with service credits when it is missed
   (`docs/REQUIREMENTS.md` section 8, B3 and B7): they define what counts as downtime, how it is
   measured (from outside, item 12.12), the credit for each shortfall, and a cap of one month's
   fee on the credit for a month. The providers underneath promise less, so the credits are your
   own cost.
   - (from T11C) The terms state the bands of `platform.credit_schedule`: below 99.9 % the credit
     is 10 % of the month's fee, below 99.0 % 25 %, below 95.0 % 50 %, never more than the month's
     fee; and that only monthly prices are credited. If the terms differ, change the table on the
     page Service credits (`/credits` in the admin app).
12.4 **Privacy notice**, drafted by Claude, published (data hosted in the EU, Frankfurt;
   sub-processors: Vercel, Neon, Stripe, Resend, Sentry, the backup storage provider (item 2.7),
   the uptime-monitoring service (item 12.12), and the AI provider once AI chat is on;
   what is processed outside the EU, as `docs/REQUIREMENTS.md` section 3 states it, B1).
12.5 **Data-processing agreement**, drafted by Claude, for customers to sign or accept, and the agreements with each
   sub-processor above (each offers one in its settings or legal pages).
12.6 **Licence review by Claude** of `THIRD_PARTY.md` and the dependency licences that
   `pnpm check:licences` allows (MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL; MPL-2.0 and a
   few others for development tools only). The owner decided that no human reviewer is involved;
   a lawyer's look at 12.3 to 12.6 stays an option, not a step.
12.7 **K8 after launch.** Signup completion (at least 60% of started signups reach a first opened
   workspace) can only be measured on real signups, from the three funnel events (signup
   started, payment completed, workspace first opened) recorded per tenant. Check it after the
   first weeks.
12.8 (from S075) **Cancel the Stripe subscription of a deleted tenant.** Deleting a tenant
   (`tenants.delete`) removes its data and its sign-in rows but cancels nothing at Stripe. Each
   time a tenant is deleted, cancel its subscription (and delete or keep its customer, as the
   accounts team decides) in the Stripe dashboard. The ids are in the archive the staff exported
   first (`auth/organization.jsonl` holds `stripe_customer_id`, `auth/subscriptions.jsonl` holds
   each `stripe_subscription_id`) and in the `platform.staff_audit` row of the deletion
   (`action = 'tenants.delete'`, `detail.stripeCustomerId` and `detail.stripeSubscriptionIds`).
12.9 **One timed restore on the hosted database.** Follow `docs/RUNBOOK.md` once against the real
   Neon project and time it against the 4-hour target (`docs/REQUIREMENTS.md` section 8). Check
   that the Neon plan keeps enough history to restore to any minute (the 5-minute target).
   - Confirm: the restored copy opens and the time taken is written into `docs/KPI_LOG.md`.
   - (from T01C) Check the restored copy with
     `pnpm rehearse:hosted-restore --url <restored> --started <time> --log` (`--started` is the time
     the restore began, with a zone, for example from `date -u +%Y-%m-%dT%H:%M:%SZ`).
12.10 **Incident response plan**, drafted by Claude: who does what when something goes wrong
   (an outage, a leaked secret, one tenant seeing another's data), how customers are told, and
   how a personal-data breach is reported to the Swedish data protection authority (IMY) within
   72 hours, as GDPR requires. `docs/RUNBOOK.md` holds the technical steps it points to.
   - Confirm: the plan is in the repository and names who is contacted, and how.
12.11 **Insurance (your choice).** Ask an insurer about cyber and professional liability cover
   for a software company selling to businesses; large customers often ask for it in contracts.
12.12 **Uptime measured from outside, with a public status page** (`docs/REQUIREMENTS.md` section
   8, B3 and B7), with the service `docs/plan/STACK.md` names (Better Stack): checks of
   `https://app.<domain>/api/health` and `https://admin.<domain>/api/health` every 30 seconds, a
   status page at `status.<domain>`, and alerts to your phone. This is the measurement the
   credits of item 12.3 rest on.
   - Confirm: stopping a test deployment turns the status page red and your phone rings.
   - (from T01C) Create the monitors of `tools/uptime/monitors.json` (`docs/RUNBOOK.md`, "Uptime from
     outside") and put the two heartbeat addresses (`BACKUP_HEARTBEAT_URL` and
     `BACKUP_VERIFY_HEARTBEAT_URL`) into the nightly job.
   - (from T11C) Once the monitors exist, set their ids as `BETTERSTACK_MONITOR_IDS` with the API
     token as `BETTERSTACK_API_TOKEN` in the admin project (item 5.2); until then staff type each
     month's figure on the page Service credits.
- [x] Autobuild could not build step T11CS07a "Acceptance with a like-for-like K3 start reading": its builder reported BLOCKED again after a rescue. K1: 0 leaks over 361 cases (start 0); pass. Left out because they depend on it: T11CS08. Brief: autobuild/steps/T11CS07a.md. Its partial work is saved as autobuild/failed/T11CS07a.patch (apply with "git apply"). Resolved: rerun as T11CS07b with the corrected check.
12.13 **Give customers the calendar.** The calendar block is built but off for everyone. To
   give it to customers, add the key `calendar.view` to the standard plan, or grant it to one
   customer in the admin app. Printing a calendar needs `records.pdf` as well.
   - Confirm: a customer with the key sees the `calendar` block on a page; one without it sees nothing.

- [x] (Resolved at the closing of track T02A, 8 December 2026: after main was merged, the acceptance suites pass with `pnpm accept:run --only`, the a11y scans and K3 pass, and T02AS21 was built; see autobuild/archive/T02A/reports/merge-main.md and T02AS21.md.) Autobuild could not build step T02AS20b "Acceptance: run and record": its builder reported BLOCKED again after a rescue. Form: the runner has no `--only` (`grep -c -e "--only" tools/accept/run.mjs` gives 0), so the commands were run themselves, in the brief's order. Logs are in `/home/user/System_infra/.tmp/acc/`. Postgres was started with `pg_ctlcluster 16 main start` (already running). Left out because they depend on it: T02AS21. Brief: autobuild/steps/T02AS20b.md. Its partial work is saved as autobuild/failed/T02AS20b.patch (apply with "git apply").

12.14 (from T03) **Move the old logos to the bucket**, once, after item 5.7 is live: `pnpm files:move-logos`
   (with the production database variables of item 5.1 and the bucket variables of item 5.7 set in the
   shell; `pnpm files:move-logos --target <target>` runs it against a local database, one of
   `dev`, `test`, `split`, `e2e`, `perf`). Waits for the AWS keys. It copies every existing logo, can be
   run again and deletes nothing; steps and checks: `docs/RUNBOOK.md`, "Move old logos to the object
   store". Not verified against a hosted database.
   - Confirm: the last line says `files:move-logos ok (s3)`, a second run says `0 moved`, and a logo URL still shows the logo.
12.15 (from T03) **Decide which plan gets `records.history` and `files.attachments`**, and add the keys to
   that plan in `tools/seed/platform.mjs` (or grant them to one customer in the admin app, item
   12.13). Both start off. `records.history` can be given at once. Switch `files.attachments` on only
   after the bucket variables (item 5.7), GuardDuty (item 2.13) and the Content Security Policy
   (item 9.15) are done, and only once the attachment screens exist: they are left out of this build
   (`autobuild/UI_DEFERRED.md`) and are built from your mockups. The key `records.relations` of the
   design was not added; it comes with the block that needs it.
   - Confirm: a customer with the key calls `records.history` and gets entries; one without it gets a refusal.
12.16 (from T03) **Decide whether the bought download domain goes in front of the bucket** (a CDN with
   signed links). Until then download links point at the bucket's own host
   (`<bucket>.s3.eu-central-1.amazonaws.com`), which is not the app's domain, and carry no
   `X-Content-Type-Options` (item 9.16).
   - Confirm: your decision is written in `docs/DECISIONS.md`.
12.17 (from T03) **After the release that carries track T03, run `pnpm db:online`** (after `pnpm db:migrate`,
   `docs/RUNBOOK.md`, "Run migrations and online steps"). It runs the steps `0300_record_versions`
   (fills the history from the audit log) and `0301_record_links` (writes the link rows of existing
   references). They can be stopped and run again. Until `0300` has run, a record's older versions
   have no history and a save from an older tab is refused as before instead of merged.
   - Confirm: the command ends without an error and a second run changes nothing.
