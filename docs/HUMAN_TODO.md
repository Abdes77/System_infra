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
   - Done in track T01A (T01AS04): migration `0101` revokes every grant on schema `auth` from
     `erp_client`, F-01 is closed and R30 reads "met"; the residual chain through the keyed
     functions (`sweep_tenants`, then the member, invitation and user lists, and the keyed writes
     on the rows they name) is written in tenancy.md §1.3; whether to narrow it is still to be
     reviewed, by the harden step T01AS23.
   - Done in track T01A (T01AS23): the harden pass reviewed every function the client role may execute, repaired two holes (migrations `0121` to `0124`) and admitted the rest, with the narrowing it recommends for later in `docs/THREAT_MODEL.md` rows CF-1 to CF-9.
1.2 **F-02: take the branding function away from the client role.** A new migration
   `revoke execute on function platform_api.branding_set(uuid, jsonb) from erp_client`; remove
   the entry from `packages/db/test/contract/client-role.allow.json`; name it in
   `docs/contracts/tenancy.md` §1.4.
   - Confirm: `pnpm test packages/db/test/contract/client-role.test.ts` passes and `pnpm seed`
     (local) still sets the acme logo.
   - Done in track T01A (T01AS01): migration `0102` grants `branding_set` to `erp_admin` only, the seed sets the logo as admin, and F-02 is closed.
1.3 **K3: add the shared index table for filtered fields** that SPEC section 3 names, so a
   filtered, sorted list of one record type with 2,000,000 records answers within 300 ms at p95
   (it was 570 ms). Also make `pnpm kpi:k3` record a reading on every run (it did three times on
   7 December 2026; `docs/plan/BUILD_ORDER.md`).
   - Confirm: `pnpm kpi:k3` prints a list p95 at or below 300 ms.
1.4 **Accessibility scans fail after the extras (R27).** Four scans of the client app fail
   `pnpm test:a11y`; WCAG 2.2 AA is a requirement (`docs/REQUIREMENTS.md` section 8).
   - Confirm: `pnpm test:a11y` passes.
   - Done in track T00 (P00S05): the search box was the cause; `pnpm test:a11y` passes.
1.5 **The `staff` entitlement of tenant number one.** Add the feature key `staff` (off by
   default); it is switched on for tenant number one only in item 8.2.
   - Confirm: `pnpm check` passes (it runs the feature-key check).
1.6 **The six tenant extras belong to the paid plan.** Add `editor.visual`, `records.csv`,
   `ai.chat`, `domains.custom`, `records.pdf` and `records.search` to the features of plan
   `standard` in the platform seed (`tools/seed/platform.mjs`, run by `pnpm seed:platform` in
   item 6.2). `admin.core` is not one of them: it is the staff API's key, and no tenant ever has
   it. `ai.chat` and `domains.custom` only work once their variables are set (item 5.5).
   - Confirm: a new tenant created in item 8.1 shows CSV import, PDF and search without any
     override.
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
   - Done in track T01A (T01AS05, T01AS10, T01AS22): `billing_stage` gives `restricted` from day 14 and `shut` from day 30, every procedure names an `effect`, the client shows a banner and a read-only view, staff set `shutDays` or `shutUntil`, and `e2e/nonpayment.spec.ts` shows both stages.
1.9 **Stripe Tax on your own sales.** Your company is in Sweden and sells the subscriptions itself,
   so VAT is due from the first sale, but the built Checkout does not ask Stripe to calculate tax
   (`packages/server/src/billing/checkout.ts`). Turn on automatic tax in Checkout, collect
   business VAT numbers so reverse charge applies to EU businesses, and set the price's tax
   behaviour. The settings in Stripe itself are item 12.2.
   - Confirm: a test Checkout shows the expected VAT line (item 12.2).
1.10 **Custom-domain safety** (`docs/plan/decisions/015-hostnames-custom-domains-tls.md`).
   Custom domains are in the paid plan, but three safety rules of the design are not built. Add:
   a pending request holds a name against every other tenant until it is verified or expires
   after 7 days, at most 10 custom domains per tenant; an hourly check of every connected domain; deactivation, with every session on that
   name ended, after about 48 hours of failure. Also set `HOSTING_CNAME_TARGET` (item 5.5) to a
   name under your main domain that points to Vercel, so tenants never see Vercel's own name
   (changing it later would mean every tenant edits its DNS again).
   - Confirm: `pnpm test:live hosting` (item 9.7) passes, and the new tests for the three rules pass.
   - Done in track T01A (T01AS08, T01AS21, T01AS13): pending requests expire after 7 days, connected domains are checked hourly, admins are warned at the first failure and the domain is disconnected with its sessions after 48 hours, and `HOSTING_CNAME_TARGET` is required in production once `HOSTING_API_TOKEN` is set; the live check of item 9.7 is still yours.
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
   - Done in track T01A (T01AS06, T01AS18, T01AS11): workspaces resolve only under `TENANT_DOMAIN` (both APIs refuse to serve in production without a valid one), 439 reserved names replace the five, the online step `0100` adds every tenant's new address, and the browser suite runs on `<name>.ws.localhost`.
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
1.13 **Tenants see staff access to their data** (`docs/REQUIREMENTS.md` section 9, B5). When a
   support sign-in starts, the tenant's admins get an email naming the staff member, the user
   entered and the time; in the client app they can read the list of every staff access to their
   tenant. Today the access is only in the staff audit log.
   - Confirm: a browser test starts a support sign-in and finds the email and the list entry.
   - Done in track T01A (T01AS07, T01AS20, T01AS12): the support sign-in writes the tenant's `staff_access` row before the session exists, the tenant's admins are emailed, and `/settings/staff-access` lists every access; `e2e/support.spec.ts` finds the email and the entry.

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
2.8 **Uptime monitoring: Better Stack** (betterstack.com), for item 12.12: free to start, the
   phone-alert licence from the first paying customer (`docs/plan/COSTS.md`).
   - Confirm: the dashboard opens.

## 3. Database roles and the direct URL for migrations

(from S085) In the Neon project (item 2.2), Roles:

3.1 Create three roles: `erp_migrator` (owns the tables), `erp_client` and `erp_admin`. None is
   a superuser or has `BYPASSRLS`; `erp_client` and `erp_admin` own no table (the migrations make
   `erp_migrator` the owner and grant the rest). Both APIs refuse to start, and `/api/health`
   answers `503`, otherwise (`docs/RUNBOOK.md`, "First deployment", lists each reason and its fix).
3.2 Copy three connection strings from Connection Details:
   - the **pooled** URL (host name contains `-pooler`) of `erp_client`, for the client project;
   - the **pooled** URL of `erp_admin`, for the admin project;
   - the **direct** (non-pooled) URL of `erp_migrator`, for migrations only. `pnpm db:migrate`
     refuses a pooler host. Never put this URL into a hosting project.
   - Confirm: you have three URLs, and only the migrator's has no `-pooler` in its host name.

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
   (from T01A) The wildcard address `*.<tenant-domain>` goes on the client project only; `app.`
   and `admin.` stay on `<domain>`.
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
   (from T01A) The tenant-domain setting is `TENANT_DOMAIN=<tenant-domain>`. In production it must
   differ from `APP_DOMAIN`, or every route answers 503 (`tenant-domain-invalid`).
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
   (from T01A) Also `TENANT_DOMAIN=<tenant-domain>` here: support sign-in links point at the
   tenant's address, and without it the admin API answers 503 (`tenant-domain-invalid`).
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
5.4 (from S085) **Cron secret.** Vercel sends `Authorization: Bearer <CRON_SECRET>` on its own
   when the project variable `CRON_SECRET` is set; the route accepts that form (and
   `x-cron-secret`) and Vercel's `GET`. Only the client project has the every-minute cron; a
   once-per-minute schedule needs the Pro plan (item 2.1).
   - Confirm (after item 6): Settings, Cron Jobs of the client project lists `/api/internal/cron`
     and its last run succeeded.

5.5 (from S096, S097, S100) **Variables of the extras**, set only if you switch the extra on:
   - `ANTHROPIC_API_KEY` and `AI_MODEL` in the client project, for the `ai.chat` feature (key from
     console.anthropic.com). `AI_MODEL=claude-opus-5-5`: the best model, as the owner decided
     (`docs/REQUIREMENTS.md` section 10, C2); there is no default in code.
   - `HOSTING_API_TOKEN`, `HOSTING_PROJECT_ID` (and `HOSTING_TEAM_ID` for a team project) in the
     client project, for the `domains.custom` feature: a Vercel API token with access to that
     project. Also `HOSTING_CNAME_TARGET`, the name under your main domain that tenants point
     their DNS at (item 1.10).
   - (from T01A) `HOSTING_CNAME_TARGET` is required once `HOSTING_API_TOKEN` is set: without it the
     client API answers 503 (`hosting-cname-missing`) in production.
   - Confirm: the live checks of items 9.6 and 9.7 pass.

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

## 7. Create the first staff owner and enrol the authenticator

7.1 (Claude Code, once) There is no screen or packaged command to create the very first staff user
   on a hosted database. Claude Code runs this one-off with your email and name, as `erp_admin`,
   with the same `ADMIN_AUTH_SECRET` as the admin project (it encrypts the authenticator data):

   ```sh
   PLATFORM_DATABASE_URL='<erp_admin URL>' TENANT_DATABASE_URL='<erp_admin URL>' \
   ADMIN_PLATFORM_DATABASE_URL='<erp_admin URL>' ADMIN_TENANT_DATABASE_URL='<erp_admin URL>' \
   APP_ENV=production APP_DOMAIN='<domain>' AUTH_SECRET='<admin project AUTH_SECRET>' \
   ADMIN_AUTH_SECRET='<admin project ADMIN_AUTH_SECRET>' \
   pnpm exec tsx -e "import('./packages/server-admin/src/auth/index.ts').then(async (s) => { console.log(await s.ensureStaffUser({ email: 'you@yourcompany.com', name: 'Your name', roleKey: 'owner', totpSecret: null })); process.exit(0); })"
   ```

   It prints the new staff user's id; running it again changes nothing. This uses the same
   function as the local seed but was not run against a hosted database in the build.
7.2 Enrol your authenticator: open `https://admin.<domain>`, enter your email, then the six-digit
   code from the email. A staff user without an authenticator is asked to enrol one at the first
   sign-in: scan the code with an authenticator app (for example Google Authenticator, 1Password)
   and type the six digits it shows.
   - Confirm: sign out, sign in again with the email code and the authenticator code, and the
     Tenants screen opens. Staff sessions last 12 hours.
7.3 Optional: create one `support` staff user for a colleague the same way (`roleKey: 'support'`).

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
   (from T01A) The tenant's address is `https://<subdomain>.<tenant-domain>`, not under `<domain>`.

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

## 10. CI workflow

(from T01A) After a release that adds an online step, Claude Code runs `pnpm db:online` against
the hosted database (`docs/RUNBOOK.md`, "Release a new build and require clients to refresh"); CI
runs no online steps.

10.1 The workflow is already in its final place, `.github/workflows/ci.yml`; nothing has to be
   moved from `docs/ci/`. It runs `pnpm verify` on each push and pull request.
10.2 (from S085) Put the direct `erp_migrator` URL (item 3.2) into the GitHub secret
   `MIGRATOR_PLATFORM_DATABASE_URL` (Repository, Settings, Secrets and variables, Actions). The
   `migrate` job then migrates the hosted database after each push to `main`, and is skipped
   while the secret is missing. Claude Code makes the deployment wait for this job, so new code
   never runs before the migration it needs (`docs/plan/BUILD_ORDER.md`, part 1).
   - Confirm: the Actions tab shows the `ci` workflow green on `main`, including the job that
     migrates the hosted database. The workflow has never run on a hosted runner, so watch the
     first run.
   (from T01A) Add the secrets `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_CLIENT_PROJECT_ID`,
   `VERCEL_ADMIN_PROJECT_ID`. Confirm: on the first push to `main` the job `deploy` runs after
   `migrate`, and the Vercel project shows no deployment that started before it.
   (from T01A) The `vercel.json` property `git.deploymentEnabled` and the deploy commands
   of job `deploy` are unverified; check them on the first push to `main`.
   - Done in track T01A (T01AS14): the CI job `deploy` runs after `verify`, `e2e` and `migrate`, shares their release concurrency group, refuses to run when the migration did not run, and skips itself until the Vercel secrets above are set.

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
12.3 **Terms of service**, drafted by Claude, published on your website and linked from signup.
   They promise 99.9 % availability with service credits when it is missed
   (`docs/REQUIREMENTS.md` section 8, B3 and B7): they define what counts as downtime, how it is
   measured (from outside, item 12.12), the credit for each shortfall, and a cap of one month's
   fee on the credit for a month. The providers underneath promise less, so the credits are your
   own cost.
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
