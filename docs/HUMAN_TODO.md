# Launch checklist

One ordered list for the owner. Work through it from top to bottom: each item says what to do,
where, and how to see that it worked. Items marked "developer" need someone who can run commands
in a copy of this repository; everything else is done in a web browser. Nothing has been
deployed or bought by the build. `docs/BUILD_REPORT.md` says what was built and measured;
`docs/RUNBOOK.md` covers day-to-day operations after launch.

Words used below: `<domain>` is your own domain name (for example `example.com`). The "client
project" is the hosting project of the app your customers use; the "admin project" is the one
for your staff app at `admin.<domain>`.

Each entry an earlier build step added is kept here, marked "(from S0xx)".

## 1. Decisions for the owner to confirm (first: the R30 decision)

Read each one and write down yes or no. Items 1.1 and 1.2 change frozen contract files, so a
developer may only make those changes after your written yes.

1.1 **R30 decision: accept the sign-in library's direct table access, or have it closed.**
   SPEC R30 asks that the client app's database role reaches platform data only through a short
   list of narrow functions. That is true for every platform table except the sign-in library's
   own tables in schema `auth` (users, sessions, codes, organizations, members, invitations,
   subscriptions): the library reads and writes them directly as the client role. The build
   reports R30 as "met with exception". The controls in place:
   - the allowed verbs per table are pinned by a frozen test
     (`packages/db/test/contract/client-role.test.ts`), which fails on any other privilege;
   - only `packages/server/src/auth/**`, `packages/server/src/billing/**` and
     `packages/server-admin/src/auth/**` may name those tables, enforced by the registered check
     `pnpm check:auth-imports` inside `pnpm verify`;
   - the isolation suite (K1) attacks another tenant's member, invitation and subscription ids.

   The risk if accepted: a bug or injected SQL in the client app could read every email address
   or forge a session for any tenant (security finding F-01, high). The alternative (developer):
   the fix in F-01 of `docs/security/findings.json` (narrow `platform_api` functions for exactly
   what the sign-in adapter does, and no table grant on `auth` for `erp_client`).
   - Where: your decision, written into `docs/DECISIONS.md` as one line starting `OWNER:`.
   - Confirm: if you choose the fix, after it is built
     `pnpm test packages/db/test/contract/client-role.test.ts` passes, `pnpm kpi:k1` passes and
     sign-in still works (`pnpm test:e2e e2e/signin.spec.ts`).

1.2 **F-02: take the branding function away from the client role** (from S088). `erp_client` may
   call `platform_api.branding_set` for any tenant, although no client code uses it. Recommended:
   yes. Developer: a new migration
   `revoke execute on function platform_api.branding_set(uuid, jsonb) from erp_client`, remove
   the entry from `packages/db/test/contract/client-role.allow.json` and name it in
   `docs/contracts/tenancy.md` §1.4.
   - Confirm: `pnpm test packages/db/test/contract/client-role.test.ts` and `pnpm seed` (local)
     still set the acme logo.

   The S088 note in full: F-01 (high): `packages/db/test/contract/client-role.allow.json` and
   `docs/contracts/tenancy.md` §1.3 must drop the client role's table grants on schema `auth` in
   favour of narrow functions, because SPEC R30 puts users and sessions behind such functions.
   F-02 (low): the same file and tenancy.md §1.4 must stop granting `platform_api.branding_set`
   to `erp_client`, because no client code calls it and it trusts any tenant id. Fix and test of
   both: `docs/security/findings.json`.

1.3 **Accept two low findings about the support hand-off link (F-06, F-13).** The one-time link
   that opens a workspace is redeemed by a normal link click (GET) and carries its token in the
   address. It works once, for 60 seconds, on one tenant's address only. Recommended: accept.
   - Confirm: nothing to run; record the yes in `docs/DECISIONS.md`.

1.4 **K3 speed target missed: accept or fund an index.** A filtered, sorted list of one record
   type with 2,000,000 records answers in 570 ms at p95; the target is 300 ms. Totals meet their
   target. Smaller tenants are not affected. Choose: accept for launch (recommended unless a
   customer brings millions of records), or have a developer add the shared index table for
   filtered fields that SPEC section 3 names.
   - Confirm (after an index is built): `pnpm kpi:k3` prints a list p95 at or below 300 ms.

1.5 **The `staff` entitlement of tenant number one.** SPEC section 5 says your own company is an
   ordinary tenant with a `staff` entitlement. No such feature exists in this build (the
   features are `core`, `builder` and `admin.core`), and nothing in the product needs it yet.
   Choose: run tenant number one without it (recommended for launch), or have a developer add a
   feature key `staff` (it starts switched off) and switch it on for tenant number one only in
   item 8.
   - Confirm: `pnpm check:feature-keys` passes after the developer's change.

1.6 **Which extras the plan includes, and two readings that got worse** (from S100). The plan
   includes seven extras (R57 to R63), all built and off for every tenant until you switch their
   feature key on (Tenants, the tenant, Overrides): `editor.visual` (drag-and-drop page editor),
   `admin.core` (the staff API; the audit and usage screens of the admin app), `records.csv`, `ai.chat`, `domains.custom`,
   `records.pdf` and `records.search`. Choose which to sell: each is a feature in a plan or an
   override per tenant. `ai.chat` costs money per question (item 5.5) and `domains.custom` needs
   the hosting token (item 5.5); leave both off until those are set. Also, the final acceptance
   run after the extras found two things for a developer to look at before launch: four
   accessibility scans of the client app fail (`pnpm test:a11y`, R27; it passed before the
   extras), and `pnpm kpi:k3` stops on a statement timeout and records no new reading (the K3
   miss of item 1.4 stands).
   - Confirm: `pnpm test:a11y` passes and `pnpm kpi:k3` prints a reading; the feature switches
     you chose show as overrides on the tenant.

## 2. Accounts

Create each account with your company email and turn on two-factor sign-in for each.

2.1 **Hosting: Vercel** (vercel.com). Connect it to the GitHub repository of this project.
   - Confirm: the repository shows under "Import Git Repository".
2.2 **Database: Neon** (neon.tech, or another PostgreSQL 16 host) with a project in Frankfurt,
   region `aws-eu-central-1`.
   - Confirm: the project page shows the region "Frankfurt".
2.3 **Payment: Stripe** (stripe.com). Fill in the business details; stay in test mode until
   item 12.1.
   - Confirm: the Dashboard opens with the "Test mode" switch on.
2.4 **Email: Resend** (resend.com). Add your domain under Domains (it shows DNS records to add in
   item 4) and create an API key under API Keys.
   - Confirm: the domain shows "Verified" after item 4.
2.5 **Error reporting: Sentry** (sentry.io), one project of type "Node.js" (or "Browser JavaScript")
   in the EU region. Copy its DSN (Settings, Client Keys).
   - Confirm: the project shows "Waiting for events".
2.6 **GitHub**: the repository with this code, with Actions switched on.
   - Confirm: the Actions tab lists the workflow `ci`.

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

4.1 Buy or pick `<domain>` at a registrar. If you want Vercel to manage DNS, set the domain's
   nameservers at the registrar to the ones Vercel shows (Domains, the domain, "Nameservers");
   otherwise keep your DNS provider.
   - Confirm: `dig NS <domain>` (or any online "NS lookup") shows the nameservers you chose.
4.2 (from S085) Add the addresses to the projects (Project, Settings, Domains):
   `app.<domain>` and the wildcard `*.<domain>` to the client project, `admin.<domain>` to the
   admin project. Every workspace lives at `<name>.<domain>`, so the wildcard is required.
4.3 At your DNS provider add the records the host shows: an `A` or `CNAME` for `app` and `admin`,
   and the wildcard `CNAME` for `*`. Add Resend's records from item 2.4 as well.
   - Confirm: each domain shows "Valid Configuration" in Vercel, and Resend shows "Verified".

## 5. Environment variables per hosting project

(from S085) Project, Settings, Environment Variables, environment "Production". `.env.example`
explains each one in one line. Make each secret fresh, for example with
`openssl rand -base64 48`; never reuse a local value.

5.1 **Client project**: `PLATFORM_DATABASE_URL` and `TENANT_DATABASE_URL` (both the pooled
   `erp_client` URL), `APP_DOMAIN=<domain>`, `APP_ENV=production`, `AUTH_SECRET`, `CRON_SECRET`,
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
   once-per-minute schedule needs a Vercel plan that allows it.
   - Confirm (after item 6): Settings, Cron Jobs of the client project lists `/api/internal/cron`
     and its last run succeeded.

5.5 (from S096, S097, S100) **Variables of the extras**, set only if you switch the extra on:
   - `ANTHROPIC_API_KEY` and `AI_MODEL` in the client project, for the `ai.chat` feature (key from
     console.anthropic.com; `AI_MODEL` is the id of a model your account may use that supports
     tool calling; there is no default in code).
   - `HOSTING_API_TOKEN`, `HOSTING_PROJECT_ID` (and `HOSTING_TEAM_ID` for a team project) in the
     client project, for the `domains.custom` feature: a Vercel API token with access to that
     project.
   - Confirm: the live checks of items 9.6 and 9.7 pass.

## 6. First migration, seed and first deployment

6.1 (from S085, developer) **First migration**, before the first deploy, from a computer with this
   repository and Node 22 + pnpm 10:
   `MIGRATOR_PLATFORM_DATABASE_URL=<direct erp_migrator URL> MIGRATOR_TENANT_DATABASE_URL=<direct erp_migrator URL> pnpm db:migrate`
   - Confirm: it ends with `migrate: ok`; running it again applies 0 files.
6.2 (developer) **Seed the platform data**: features, the plan `standard`, the staff roles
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

7.1 (developer, once) There is no screen or packaged command to create the very first staff user
   on a hosted database. A developer runs this one-off with your email and name, as `erp_admin`,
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
     `<subdomain>.<domain>`; the Members tab lists you.
8.2 If you chose to add the `staff` entitlement in item 1.5: Tenants, your tenant, Overrides,
   switch the feature `staff` on.
   - Confirm: the override is listed for that tenant only.
8.3 Open `https://<subdomain>.<domain>`, sign in with your owner email and the code, and check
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
9.3 (from S039) **Error reports reach Sentry.** Set `SENTRY_DSN` in both projects. A developer can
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
   `ANTHROPIC_API_KEY` and `AI_MODEL` (the id of a model your account may use that supports tool
   calling; there is no default in code), then run `pnpm test:live ai`. The check creates a
   workspace with three deals, asks the chat how many deals exist and expects the number three.
   For the hosted client project set both variables too; switch the feature on for a tenant with
   an override of `ai.chat` (acme has it in the seed). Skipped in the build because no key exists.
   - Confirm: the command passes.
9.7 (from S097) **Live custom-domain check.** Needs the hosting account of the client project
   (Vercel) and a domain you control. Create an API token with access to that project and set
   `HOSTING_API_TOKEN`, `HOSTING_PROJECT_ID` (and `HOSTING_TEAM_ID` when the project belongs to a
   team) in the client project's environment, and locally. Then set `HOSTING_LIVE_DOMAIN` to a
   name under your domain (it is added to the project and removed again) and run
   `pnpm test:live hosting`. By hand: switch `domains.custom` on for a tenant (acme has it in the
   seed), open `/settings/domain`, add a real name, create the CNAME (or TXT) record the screen
   shows at your DNS provider, press Verify, and open the name in a browser: it must show that
   workspace. The adapter's calls follow the provider's documented endpoints but were never run
   against it; if an answer differs, fix `packages/server/src/adapters/hosting.ts`. Skipped in the
   build because no hosting account exists.
   - Confirm: the command passes and the verified name opens the workspace.

## 10. CI workflow

10.1 The workflow is already in its final place, `.github/workflows/ci.yml`; nothing has to be
   moved from `docs/ci/`. It runs `pnpm verify` on each push and pull request.
10.2 (from S085) Put the direct `erp_migrator` URL (item 3.2) into the GitHub secret
   `MIGRATOR_PLATFORM_DATABASE_URL` (Repository, Settings, Secrets and variables, Actions). The
   `migrate` job then migrates the hosted database after each push to `main`, and is skipped
   while the secret is missing.
   - Confirm: the Actions tab shows the `ci` workflow green on `main`, including the job that
     migrates the hosted database. The workflow has never run on a hosted runner, so watch the
     first run.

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
12.2 **Tax settings.** Stripe Tax (Settings, Tax): your business address, VAT registration, and
   tax behaviour of the price; decide with your accountant how EU VAT is charged.
   - Confirm: a test Checkout shows the expected tax line.
12.3 **Terms of service** published on your website and linked from signup.
12.4 **Privacy notice** published (data hosted in the EU, Frankfurt; sub-processors: Vercel,
   Neon, Stripe, Resend, Sentry).
12.5 **Data-processing agreement** for customers to sign or accept, and the agreements with each
   sub-processor above (each offers one in its settings or legal pages).
12.6 **A lawyer's look at the licences** in `THIRD_PARTY.md` and the dependency licences that
   `pnpm check:licences` allows (MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL; MPL-2.0 and a
   few others for development tools only).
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
