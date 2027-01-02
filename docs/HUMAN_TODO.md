# Launch checklist

One ordered list for the owner. Work through it from top to bottom: each item says what to do,
where, and how to see that it worked. Items marked "Claude Code", and every command shown below,
are run by Claude Code in a copy of this repository (the owner decided that no human developer is
involved, `docs/REQUIREMENTS.md` section 1). The rest is the owner's own work: answers, accounts,
payments and settings in a web browser. Nothing has been deployed or bought by the build. `docs/BUILD_REPORT.md` says what was built and measured;
`docs/RUNBOOK.md` covers day-to-day operations after launch.

Words used below: `<domain>` is your main domain, `vanyre.ai`, and
`<tenant-domain>` is the domain of the customers' workspaces, `vanyre.app`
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
   - (from T12B) Decide which plans hold the feature key `org.units` (the Organisation and Groups
     pages; nobody's access changes until track T12C), and how to give it to one customer
     meanwhile (an override in the admin app). Confirm with `pnpm check`.
   - (from T12G) Decide which plans hold the feature key `audit.log` (tenants' admins read and
     export their audit log on the page `/settings/audit-log` or through the API), and how to give it to one customer meanwhile (an override in
     the admin app). Confirm with `pnpm check`.
   - (from T07AS15) Decide which plans hold `notifications.inbox`, `notifications.email` and
     `notifications.push`; all three start off. Keep them off until the screens listed for T07A in
     `autobuild/UI_DEFERRED.md` are built: the emails link to `/inbox?n=<id>` and
     `/settings/notifications`, and no device can turn push on, before then.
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
   - (from T01C) Built in step T01CS02: every Checkout session asks Stripe for automatic tax,
     collects the business tax id and requires a billing address; there is no switch. Confirm with
     `pnpm test packages/server/test/billing`. What is left for you is the Stripe settings in items 5.3
     and 12.2, and the live check in item 9.2.
   - Note (9 December 2026): the Stripe account is registered in the United States as Vanyre Group
     LLC, not in Sweden. The Stripe Tax setup follows the account's country: the registrations
     and the tax behaviour to enter are those that apply to a US seller selling to your
     customers' countries; the text above that speaks of Sweden is to be read with this in mind.
     No code change: Checkout already asks Stripe for automatic tax. `STRIPE_SECRET_KEY` (test
     mode) is a Vercel team shared variable for preview and development; production gets the
     live key later (names only here).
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
   (`acme.vanyre.app`), with a setting of its own beside `APP_DOMAIN`, and keep the platform's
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
   - Done in track T01A (T01AS07, T01AS20, T01AS12): the support sign-in writes the tenant's `staff_access` row before the session exists, the tenant's admins are emailed, and `/settings/staff-access` lists every access; `e2e/support.spec.ts` finds the email and the entry.
1.14 **Plans for the money features.** Decide which plans get `money.entities` and `money.currencies` (and, after T14N, `money.numbering`) and add them in `tools/seed/platform.mjs`. Until then switch them on per tenant with a staff override. (from T14E)
1.15 **Signup and the currency.** Decide whether signup asks for country and currency. Today every new workspace's default company starts with base currency USD; the admin changes it under Settings, Company. (from T14E)
1.TUI08-1 (from TUI08S12a) **A double payment is cancelled by itself and refunded by staff by hand.** Nobody gets an e-mail about it, so look every working day at the open alerts on the page "Alerts" (`/alerts`) of the staff app, or at the list in `docs/RUNBOOK.md`, "Close by hand"; what you have dealt with is closed there with "Close with a note". The customer gets no e-mail about the second payment either, and when he paid it as another Stripe customer he does not see that invoice in his payment portal: staff write to him. There are two kinds, and the alert says which. A second checkout that was paid is refunded by staff by hand. A late payment of an old subscription is checked first: it may be owed for a past period and is not simply refunded. If the alert says `not_cancelled_yet` for more than a day, cancel the subscription it names as the second (or old) one in Stripe yourself, never the one the workspace keeps. That alert cannot be closed by hand and can then stay on the list for good; that is a known limit, no new case. Open point for the owner: keep it so, or let the platform refund a second checkout by itself.
1.TUI08-2 (from TUI08S12a) **Do not switch on bank debit (delayed payment methods) at Stripe yet.** With bank debit the money comes days after the customer clicked, or not at all. Today a customer whose first debit fails is told "your payment is being processed" for as long as Stripe keeps trying, and cannot buy in the meantime; when they then pay that invoice themselves, they have paid, the workspace gets nothing for it, and nobody is told. Switch it on only after the open point "a first payment that fails later" of TUI08S12a is closed (`docs/DECISIONS.md`). Cards are not affected.
1.TUI08-3 (from TUI08S12c) **For staff: what to do when the alert "A customer paid and has no workspace" says `address_taken`.**
   - What happened: a customer chose an address for the new workspace, for example `acme`, and paid. In the minutes before the payment somebody else got that address. So no workspace could be made. The customer has paid, has nothing, and is charged again every month until you act. Trying again does not help.
   - Step 1: open Stripe in the browser and search for the subscription number in the alert (it begins with `sub_`). You see the customer's e-mail address there.
   - Step 2: look whether the same customer already has a workspace at that address, for example because they signed up twice. Then only the second payment is wrong: do steps 3 and 4, and in step 5 tell them that they paid twice, not to sign up again.
   - Step 3: on that subscription choose "Cancel subscription", with immediate effect and not "at the end of the period". Check the number once more first: a cancelled subscription cannot be brought back. If Stripe offers a refund in the same window, choose none there; step 4 returns the whole amount.
   - Step 4: open the invoice in the alert (it begins with `in_`) and choose "Refund", the full amount. Then look at the other invoices of the same subscription: if some weeks have passed, the customer was charged again, and every paid invoice is refunded. An invoice that already says "Refunded" was done by a colleague: leave it. Do both steps: cancelling alone returns no money, and refunding alone does not stop the next charge.
   - Step 5: write to the customer: the address was taken by somebody else at that moment, the money is on its way back (a card takes some days), and they are welcome to sign up again with another address.
   - Step 6: tell the owner: the date, the invoice number and the amount returned. The alert does not close by itself: a person closes it, with a short note of what was done (for example "refunded in full on 5 March, customer told"). Write no name, e-mail address or card number in the note: it can never be erased. Close it only after steps 3 and 4, when Stripe shows the subscription as "Canceled": once it is closed, the same problem does not bring it back, and nobody is told when the customer is charged again. The button is "Close with a note" on the alert, on the page "Alerts" (`/alerts`) of the staff app.
   - The same alert with the reason `failed` is something else: the workspace is tried again by itself for three days, and the alert closes by itself once that works. If it is still open the next day, ask Claude Code to find the cause; do not refund before that. Nobody can close this one by hand: if it ended with a cancellation and a refund in Stripe, it can stay on the list for good. Mark it as seen and keep your note; that is a known limit, no new case.
   - Nobody gets an e-mail about this alert: once customers can sign up, look at the open alerts on the page "Alerts" (`/alerts`) of the staff app every working day. An alert that you closed with a note is no longer on that list; one with the reason `failed` that you have already dealt with can still be on it: that is no new case.
1.TUI08-4 (from TUI08S12c) **This refund is not automatic.** The platform never returns money by itself: when a customer paid and gets no workspace, a person cancels and refunds in Stripe (1.TUI08-3). Open point for the owner: keep it so, or let the platform do it.
1.TUI08-5 (from TUI08S13a) **Do not publish a yearly plan beside a monthly one yet.** When a customer changes from paying by the month to paying by the year, or back, the amount we show has so far only been checked against Stripe's written rules, not against Stripe itself. Wait until check 9.TUI08-1 has passed; Claude does that check, there is nothing for you to do. Plans that are all paid by the month are not affected.
1.TUI08-6 (from TUI08S14) **Known limit: the first payment page stays payable after a customer started his signup again.** Somebody who goes back, starts again and then pays on both pages has paid twice. With the same workspace address both times, the alert of 1.TUI08-3 shows it. With another address he gets two workspaces with a subscription each, and no alert comes: staff learn of it when he writes. In both cases staff cancel one subscription and refund it in Stripe. The first page also keeps the price it shows when you change the price, until it runs out (60 to 70 minutes after it was made). After that the page says that it has expired, and going back to our own page gives a new one with the price of now.
1.TUI08-7 (from TUI08S14, rewritten by TOF3S03b) **How often an offer can be used, and what stays open for a while.** The last place of an offer goes to one person. Whoever opens the payment page with an offer that needs a card has its place from then on; the next person is told that the terms have changed before they enter a card. A place that is not paid is free again at most 1 hour and 40 minutes after that person last opened the payment page, so an offer can look used up for that long although fewer people have paid. The page "Trials" of the admin app says beside "Used" how many places are held that way, and how many people have paid and wait for their workspace. One person can have three such signups open at the same time, and one internet connection ten; and in a day one person can begin with the same offer six times, and one internet connection sixty times, without paying. Whoever is over such a number is told that there are too many unfinished signups, and the payment page they opened last stays good. Four things you may meet: an offer that you end, or a plan that you retire, can still be paid for at most 70 minutes by somebody whose page is open, with the plan, the price and the trial it shows. When you set a limit on an offer that had none, pages that were open before are counted only once they are paid. When you set a limit below the number of uses, nobody loses what they have; the offer is used up. And when the payment service tells us of a payment very late, more than half an hour after the page ended, that person still gets what they paid for, even if the place was given to somebody else by then; the offer is then used once more than you set.
1.TUI08-8 (from TUI08S12c) **For staff: a customer says "I have paid" and is still read-only or shut.** The workspace opens by itself within a minute, once nothing is owed at Stripe. If it does not, open the customer in Stripe and look at the list of invoices. (a) An older invoice is still open or "past due": paying a newer one does not settle it. The customer pays it on the payment page, or, when it is no longer to be paid (paid by another invoice, a gift, a mistake), choose "Change invoice status" and "Void". Money that came by bank transfer: choose "Paid" there. (b) An invoice says "Uncollectible": when Stripe did that by itself after its last try, it is still a debt for us; to forgive it, choose "Void". One that you changed to "Uncollectible" by hand counts as forgiven. (c) The subscription says "Unpaid" and later invoices are drafts: finalize each, then have it paid or void it. Each of these opens the workspace by itself. (d) Everything is paid or void and it is still closed: give the customer a later lock date on the billing tab, so that they can work at once, and ask Claude Code to find the event that failed (`docs/RUNBOOK.md`, "A customer paid and is still read-only").
   - For the setup of Stripe (item 5.3): use the ordinary secret key (`sk_...`), which may do everything. If you ever make a restricted key (`rk_...`), it needs: write for Customers, Checkout Sessions, Subscriptions, Customer portal, and read for Invoices and Prices, with write for Invoices as well if Stripe asks for it for the preview of a change. The staff app also makes the prices of the plans (from TOF2): its key needs write for Products and Prices. Without the right to read invoices and subscriptions no customer who was overdue is ever opened again. And in the settings of the customer portal leave "Invoice history" on: there the customer pays an older invoice. Changing the quantity there only as item 5.3, step 4 says: it goes past the seats a plan allows.

1.TOF3-1 (from TOF3S12, track TOF3) **Trials, an offer with its own price, a price for one company, an offer after a cancelled plan.** Nothing of it is switched on, and no price was changed anywhere. After the release your staff can: see the running trials and, for each offer, who signed up, who became a company and who pays; give an offer a price of its own, so that whoever comes by it sees and pays that price; give one company another price of its plan, of which the company is told by email before anything changes; and name for a plan an offer a customer may go on with after cancelling (without an end and without a card, never by itself). Staff choose that offer on the page of the plan, under "After a cancellation"; whoever cancels reads of it before they confirm.
   - Two values you may want different, both cheap to change. **14 days** between the email and a higher price (a lower one counts from the next bill): say the number and Claude Code changes it. **What follows a cancellation**: nothing, for every plan, until staff name an offer.
   - For whoever releases it: the migrations `4240` to `4249`, `6190`, `6191` and `6192` before the new servers, in the order of their numbers, no variable and no online step; the numbers `6190` to `6199` are taken by this track; the step that made the offer after a plan possible and the one that names its refusals go out only together (`docs/RUNBOOK.md`, "Trials, an offer's price and a company's price (track TOF3)").
   - Confirm: staff open `/trials` and see "Running trials"; item 5.TOF3-1 is done before staff give a price.

1.T15V-1 (from T15VS10, track T15V) **A Peppol access point.** Open an account with a Peppol access point (planned: Storecove), sign its contract and data-processing agreement, compare its price with `docs/plan/COSTS.md`, and put the API key in the hosting secrets. Until then invoices are sent by e-mail only. (Storecove is not among the accounts of `docs/ACCOUNTS.md`, so this one is the owner's; a sandbox key also serves item 9.T15V-2.)
   - Confirm: the key is in the hosting secrets as `STORECOVE_API_KEY` (item 5.T15V-1).
1.T15I-1 (from T15I) **Which plans get invoicing.** Decide which plans get `finance.tax`, `finance.periods` and `invoicing.core` (and later `invoicing.peppol`, `invoicing.workflows`), then apply the CRM upgrade that carries invoicing (`docs/RUNBOOK.md`, "Invoices (track T15I)"). Switch posting on for no workspace before S5a of T15D and the retention of the payments (T15IS17b) are in `main` and released on every server: before that a deleted workspace would lose its posted invoices or their payments.
1.T15I-2 (from T15I) **A Swedish accountant reads one posted sample invoice of each kind** (domestic, reverse charge, export, credit note) for the legal mentions (F-skatt text, organisation number, VAT numbers) before a customer uses it.


## 2. Accounts

**These accounts exist and their keys are stored** (`docs/ACCOUNTS.md`
lists each one and where its key is kept; values never enter this repository). The items below
are **done by Claude at go-live with the stored key**, not by you, except where an item says
"owner". Owner-only items left in this section: the AWS keys (item 2.7), the domain
`vanyre.ai` (item 4.1), and the Stripe live key when the first customer is to pay.

2.1 **Hosting: Vercel**: connected (team "Vanyre AI", Pro plan; the projects `vanyre-erp-client`
   and `vanyre-erp-admin` exist). Claude, at go-live: connect the repository and set the
   projects up.
2.2 **Database: Neon**: project `vanyre-erp` exists in Frankfurt, PostgreSQL 16, Scale plan.
   Claude, at go-live: roles, migrations, first data (sections 3 and 6).
2.3 **Payment: Stripe**: account exists (Vanyre Group LLC, US), test key stored. Claude does the
   test-mode setup. The account is already verified (charges and payouts enabled). **Owner**: the
   live secret key, only when the first real customer is to pay (item 12.1).
2.4 **Email: Resend**: account and key exist. Claude, at go-live: add the sending domain once the
   domains are bought (item 4) and verify it.
2.5 **Error reporting: Sentry**: project `vanyre-group/vanyre-server` (EU) exists, a test error
   arrived, the DSN is stored. Claude sets `SENTRY_DSN` in the hosting projects at go-live.
2.6 **GitHub**: the repository is public with Actions running.
2.7 **Backup storage: Amazon Web Services** (**owner**: the access keys are still missing; once given
   they are stored as `VANYRE_AWS_ACCESS_KEY_ID` and `VANYRE_AWS_SECRET_ACCESS_KEY`), an account of your company's own,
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
2.8 **Uptime monitoring: Better Stack**: set up and paused (item 12.12); Claude unpauses it at
   go-live. The phone-alert licence from the first paying customer (`docs/plan/COSTS.md`;
   **owner**: the yes to spend).
2.9 (from T10PS11) **PDF renderer: a private container service** on your container host, in the
   worker's region. Build the image from `tools/print/Dockerfile`, run it with no public address
   and no outbound network, and set `PDF_RENDERER_URL` (its private address) and
   `PDF_RENDERER_AUTH` in the worker's environment (and the client API's). Then run
   `pnpm test:live pdf`. Steps: `docs/RUNBOOK.md`, "Run the PDF renderer".
   - Confirm: `pnpm test:live pdf` passes.
2.10 (T02A) **A container host for the job workers** (Render, as `docs/plan/STACK.md` plans). Render's key is stored; Claude creates the workers at go-live once the owner says yes to the paid services. Two background workers from this repository: `pnpm worker` and `pnpm worker:staff`, with `DISPATCH_TENANT_DATABASE_URL` (direct URL) on both.
   - (TS6BS14c) The first worker gets the variables of the client project **plus** this one (the second those of the admin project plus this one). When Operations shows both workers, the variable goes out of the client projects and the staff project: `docs/RUNBOOK.md`, "Run the job workers", item 5.
   Variables: those of the client project for the first, those of the admin project for the second. Until then jobs run once a minute inside the cron route (`docs/RUNBOOK.md`, "Run the job workers").
   - Confirm: the staff page Operations shows both workers seen less than 30 seconds ago.

2.11 (from T03) **File storage: an S3 bucket in Frankfurt** for the files attached to records (design
   part 3, section 8). This waits for the AWS keys and your yes to spend; nothing else is needed from you.
   Claude, at go-live, with the stored key, creates the bucket in `eu-central-1`: private ("block all
   public access" on), versioning on, a lifecycle rule that deletes non-current versions after 30
   days, and a CORS rule that allows `PUT` from any origin (`*`) with the headers `content-type`,
   `content-length`, `x-amz-checksum-sha256` and `if-none-match` (the last one because the upload
   link is signed with `If-None-Match: *`; without it the browser's upload is refused). Any origin,
   not only the app's domains (amended for track TINB2): a visitor of the website chat uploads a
   file from the customer's own website, whose address the bucket cannot know beforehand. Nothing
   is opened by it: the signed upload link is the only way in, it carries no cookie, and it is
   given only to a member who is signed in or to a visitor whose website the channel allows.
   - Confirm: the bucket shows "Bucket and objects not public"; `pnpm test:live files` passes (item 9.T03-1).
2.12 (from T03) **An access key for that bucket.** Waits for the AWS keys. Claude, at go-live, with the
   stored key, creates a key that may only `PutObject`, `GetObject`, `DeleteObject`,
   `GetObjectTagging` and `ListBucket` on that bucket, and stores it for item 5.T03-1.
   - Confirm: the key is refused for any other bucket.
2.13 (from T03) **GuardDuty Malware Protection for S3** switched on for the bucket (an AWS setting, it
   tags every uploaded object with the scan result; switch object tagging on, and all of it before the
   first customer uploads: files from before need a scan on demand, `docs/RUNBOOK.md`). Waits for the AWS keys. Then set
   `FILES_SCAN=guardduty` (item 5.T03-1). Without it no file is ever scanned by a real service: do not
   switch `files.attachments` on before this is done (item 12.T03-2). The code holds the same line
   since chain F's repair F5: with the bucket set and `FILES_SCAN` not `guardduty`, production
   answers "not ready" and every upload stays `scanning` (never clean).
   - Confirm: `pnpm test:live files` (item 9.T03-1) shows the EICAR test file blocked.

2.T05-1 (from T05S16, track T05) **Google sign-in.** In Google Cloud: a project, the OAuth consent screen (external, the platform's name and logo, the authorised domain `vanyre.ai`), an OAuth client of type web application with the redirect address `https://app.vanyre.ai/api/auth/callback/google`. Publish the consent screen. Result: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (item 5.T05-1). The provider id of the built code is `google` (library fact L9 held, `docs/research/sign-in-methods.md`), so the address above is the right one.
   - Confirm: item 9.T05-1 passes.
2.T05-2 (from T05S16, track T05) **Microsoft sign-in.** In Microsoft Entra: an app registration for accounts in any organisational directory and personal Microsoft accounts; redirect address (web) `https://app.vanyre.ai/api/auth/callback/microsoft`; under token configuration add the optional ID-token claims `email`, `verified_primary_email` and `verified_secondary_email`; a client secret (note its end date and renew it before); publisher verification. Result: `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` (item 5.T05-1).
   - Confirm: item 9.T05-2 passes.
2.T19A-1 (from T19AS13, track T19A) **Cloudflare account with Workers for Platforms** for staff scripts (decision
   018). Open a Cloudflare account, subscribe to Workers for Platforms (about $25 a month) and create the dispatch
   namespace `erp-scripts` (item 9.T19A-2 deploys into it). Yes to spend: owner.
   - Confirm: the dashboard lists the namespace `erp-scripts`.

2.TS9A-1 (from TS9AS09, track TS9A) **A read replica for reports** (Neon, no new account): in each
tenant database's Neon project, add a read replica (Branches, Add read replica). Put its pooled URL
for `erp_client` into `REPORTING_TENANT_DATABASE_URL` (or `REPORTING_TENANT_DATABASE_URL_<ID>`) in the
client project and on the worker host. Confirm with `pnpm db:reporting status` (`usable=yes`, lag a
few seconds). Check in Neon's documentation that `pg_last_wal_replay_lsn()` answers on a replica; if
not, the status says `lag=unknown` and exports still work, from the database itself. After a standby
was promoted, the variable must be changed.
   - Confirm: `pnpm db:reporting status` shows `usable=yes` for each configured database
     (`docs/RUNBOOK.md`, "Reporting copy").

2.**TS9C-1** (from TS9CS12, track TS9C; optional, nothing waits for it) **Let staff see the reporting
copy.** When you make the copy of 2.TS9A-1, also set these in the admin project, if staff should see
its state: `REPORTING_TENANT_DATABASE_URL` (the same value as in the client project) and
`CLIENT_TENANT_DATABASE_URL` (the pooled `erp_client` URL of the database itself, item 3.2); each
database its own pair, with `_<ID>` for a further one; and `REPORTING_MAX_LAG_SECONDS` if the client
has it. Redeploy the admin project (`docs/RUNBOOK.md`, "Is the reporting copy used?").
   - Confirm: `reporting.status` on the staff API (no screen yet) shows `usable` true for each database
     with a copy.

2.T11F-1 (from T11FS17, track T11F) **A bucket for retained data and exports** (**owner**: the only new work of this track): an S3 bucket in Frankfurt (`eu-central-1`), private with "block all public access" on; the AWS account of part 3's file storage (item 2.11) may hold it. Set on the bucket:
   - a lifecycle rule "abort incomplete multipart uploads after 1 day";
   - no versioning, or old versions removed within about four months, so that deleted data leaves the last copy after about four months (B4);
   - for the access key: `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` and `s3:AbortMultipartUpload` on its objects, and `s3:ListBucket` and `s3:ListBucketMultipartUploads` on the bucket (without `ListBucket`, S3 answers 403 for a missing file and the check of a file fails).
   Then set `OPS_S3_BUCKET` and `OPS_S3_REGION` in the admin project (the staff worker takes the same variables, item 2.10). The access keys are `VANYRE_AWS_ACCESS_KEY_ID` and `VANYRE_AWS_SECRET_ACCESS_KEY` of `docs/ACCOUNTS.md` (not asked again). Without a bucket, deletions and exports fail `no_store` in production. With the bucket nothing is deleted by itself either: that is a switch of its own, off for every account (item 12.T11F-2).
   - Confirm: a staff export of tenant number one downloads (item 12.T11F-1), and the bucket shows "Bucket and objects not public".

## 3. Database roles and the direct URL for migrations

(from S085) In the Neon project (item 2.2), Roles:

3.1 Create three roles: `erp_migrator` (owns the tables), `erp_client` and `erp_admin`. None is
   a superuser or has `BYPASSRLS`; `erp_client` and `erp_admin` own no table (the migrations make
   `erp_migrator` the owner and grant the rest). Both APIs refuse to start, and `/api/health`
   answers `503`, otherwise (`docs/RUNBOOK.md`, "First deployment", lists each reason and its fix).
   - (T02A) Create a fourth role, `erp_dispatch` (not a superuser, no `BYPASSRLS`, owns nothing), before the first migration: migration 0201 stops without it.
   - (TSEC1) On each database (platform and tenant), connected as the role that owns the database (at Neon the project's owner role, not `erp_migrator`), run `REVOKE TEMPORARY ON DATABASE <database name> FROM PUBLIC` once, and again after a restore into a new database; migration 0095 does it only where `erp_migrator` owns the database. Confirm: connected as `erp_client`, `select has_database_privilege(current_user, current_database(), 'TEMP')` answers `f`.
   - (TOF3, migration 6192) On each database (platform and tenant), as the same owner role and after the migrations, run `ALTER DATABASE <database name> SET jit = off` once, and again after a restore into a new database; migration 6192 does it only where `erp_migrator` owns the database, and the log of the release does not say where it did not. Without it nothing breaks: now and then a press takes one to three seconds longer. Confirm: on a new connection as `erp_client`, `show jit` answers `off`.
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
   - (TS6BS14c) In the two projects it stays only until the workers of item 2.10 run (`docs/RUNBOOK.md`, "Run the job workers", item 5).

## 4. Domain, wildcard subdomain and nameservers

4.1 Five names (`docs/REQUIREMENTS.md` section 3): `vanyre.app` (workspaces) is bought and on the
   Vercel team. `vanyre.ai` (main) is at Namecheap and carries the owner's e-mail: it is connected
   with single records, its nameservers are never changed. The owner said yes on 26 December 2026 to
   `vanyresites.com` (customers' websites), `vanyremail.com` (fallback e-mail) and
   `vanyrefiles.com` (file downloads), bought on the same team.
   - Done by Claude on 26 December 2026: `app.vanyre.ai` and `*.vanyre.app` added to the client
     project, `admin.vanyre.ai` to the admin project; the two records at Namecheap are still to be set.
   - Confirm: Vercel shows "Valid Configuration" for each of the three.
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
   - (from T07AS15) Claude, at go-live: `pnpm push:keys`, then store the keys: `VAPID_PUBLIC_KEY`,
     `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` address) in the client project and the
     worker.
   - (from T15PS05, track T15P) Claude: to switch the tax provider on (needed once T15U posts US
     invoices, not before a merge or a deployment), set `STRIPE_TAX_API_KEY` (the value per
     `docs/ACCOUNTS.md`: the stored key) in the client project, the portal project and the worker,
     and redeploy. Without the key everything starts, logs `tax provider off: STRIPE_TAX_API_KEY is
     not set`, and every tax call answers `unavailable` (`key_missing`). `TAX_PROVIDER` may stay
     unset (`stripe` on the hosting); `fake` is allowed on the hosted test, never in production.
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
      because the client database role cannot read `platform.plans`. (`platform.plans.stripe_price_id` is not used.)
      - (from TOF2) This first price is the only one made by hand at Stripe. Set its tax behaviour before the
        first sale (below). Every later change of a plan's price goes through the staff app, page
        `/plans/<key>`, section "Prices": first "Take over this price" (it stores today's price; its tax
        behaviour must be set at Stripe before), then "Make a price" and "Put in use"
        (`docs/RUNBOOK.md`, "Change the price of a plan (track TOF2)"). Do this in test mode first and again
        in live mode: a price of one mode does not exist in the other. The release with TOF2 (migration
        `4220` before the code) comes first; until it is out, make no second price of a plan. At Stripe, do
        not change, archive or move the lookup key of a price a plan was sold at: who holds it keeps it.
        The metered price `<plan key>.ai` for AI use (below) is a price of its own and is not meant.
   3. Webhook: Developers, Webhooks, add the endpoint
      `https://app.<domain>/api/auth/stripe/webhook` with the events
      <!-- billing-events -->`checkout.session.completed`, `checkout.session.async_payment_succeeded`,
      `invoice.paid`, `invoice.payment_failed`, `invoice.voided`, `invoice.marked_uncollectible`,
      `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`,
      `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.funds_withdrawn`,
      `charge.dispute.funds_reinstated`<!-- /billing-events -->. All fourteen: a test keeps this list the
      same as the one in the code (`HANDLED_EVENTS`); item TADY-2 adds more for advertising money. Set its signing secret (`whsec_...`) as
      `STRIPE_WEBHOOK_SECRET`; without it every webhook is refused.
   4. Billing portal: Settings, Billing, Customer portal: allow updating the payment
      method and leave "Invoice history" on (the button "Open the payment page" on `/billing` opens
      it). Leave switching plans and cancelling off (the portal offers no change of price or plan; those go through the app; a customer who wants to stop does it on `/billing`: there the last paid day is shown and kept right). Changing the quantity (the seats) there goes past our own
      checks: what the customer sets is taken over as it is, also outside the seats a plan allows or
      below the number of members, and is not in the workspace's audit log. So leave it off for every plan
      that has the feature `billing.self_service`: there the customer changes seats on `/billing`. For
      a plan without that feature the portal is the only way: allow the quantity for that product, with
      the minimum and maximum of the plan, and switch it off when the plan gets the feature.
   5. Then the live check in item 9.2 and one manual signup in item 12.1.
   - (from T01C) In Stripe test mode, before item 9.2: switch on Stripe Tax (Settings, Tax), enter
     your Swedish registration and set the tax behaviour of the price to "exclusive". Checkout
     now asks for automatic tax (item 1.9); the live check of item 9.2 shows whether Stripe accepts
     the session with your settings.
   - (from T06B, design section 8, row T06B, Stripe account) For each plan create a price with lookup key = plan key (since TOF2 only for `standard`, step 2; the price of any other plan can be made on its page in the staff app); switch off Stripe's own emails for failed payments (ours are sent); check the four calls against Stripe's API: `subscription_data[trial_period_days]`, `POST /v1/subscriptions/:id`, `POST /v1/invoices/create_preview`, `DELETE /v1/subscriptions/:id`. The build checked them only against the types of the installed `stripe` SDK 23.2.0 (`autobuild/reports/T06BS05.md`: all four match; the invoice line fields read by the preview follow the 2025 shape `line.parent.subscription_item_details.proration`; Stripe's own pages could not be reached from the build machine). Deleting a tenant now cancels its subscriptions itself, so the old manual item 12.8 is gone.
   - (from T06D) Claude, at go-live: billed AI use beyond the allowance, with the stored Stripe key, in test mode first and again in live mode. Create the meter `ai_tokens` (aggregation sum) and, for each plan with `ai.overage`, a metered price on it with lookup key `<plan key>.ai`, in the currency and with the interval of that plan's seat price (the app refuses another interval). For a yearly plan that is a yearly metered price: Stripe then invoices the AI use once a year, after it was used, and use not yet invoiced is lost when the tenant is deleted. So leave `ai.overage` off for yearly plans until the owner has decided that this is wanted; AI use invoiced monthly beside yearly seats needs a build step of its own (`docs/RUNBOOK.md`, "Yearly plans"). Before a yearly plan goes live with it, look once in test mode at `billing.preview` for more seats on a subscription with both yearly items: next must be the yearly seat amount at the year's end. Set the finalization grace period of invoices with a metered price to 72 hours. Subscribe to `v1.billing.meter.error_report_triggered` and `v1.billing.meter.no_meter_found` in an event destination of their own, not the webhook of step 3 (the app does not read them). Check once in test mode what a repeated meter event identifier answers: the app reads only HTTP 400 with code `duplicate_meter_event` or a plain success as harmless. Then `docs/RUNBOOK.md`, "Billed AI use beyond the allowance".
5.TOF3-1 (from TOF3S12, track TOF3; **Claude**, release list; Stripe TEST mode only; before staff give an offer or a company a price) **Try what only Stripe can show.** No real card, no live key; the build had only our stand-in (`tools/stripe-mock`). With a test clock and the product of item 5.3:
   1. Give a company another price of its plan (a lower one, and on a second one a higher one). **Good:** the bill of the present period is unchanged, with no proration, credit or invoice item; the next bill has the new amount. Again with a user added between the change of the price and the next bill.
   2. A payment page of an offer that may be used once, left to run out. **Good:** it says expired, nothing is paid, and the place is free again 100 minutes after the page was opened, which is 30 to 40 minutes after it ended.
   3. A signup by an offer with a price of its own, with a card. **Good:** the page, the subscription and the first paid invoice have the offer's price.
   4. A customer who cancelled, on the offer after its plan, with an older subscription `unpaid`. **Good:** its events change nothing; paying its invoice and the subscription running again ends the offer.
   - Also note what Stripe answers where `autobuild/archive/TOF3/reports/TOF3S07.md` lists it under "Not verified" (an archived price; a used idempotency key; one still in use).
   - Confirm: a table with the answers in the release's report, without ids of the account.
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
   - (from T01A) `HOSTING_CNAME_TARGET` is required once `HOSTING_API_TOKEN` is set: without it the
     client API answers 503 (`hosting-cname-missing`) in production.
   - Confirm: the live checks of items 9.6 and 9.7 pass.
5.6 (T02A) `DISPATCH_TENANT_DATABASE_URL` in both projects: the pooled URL of `erp_dispatch` (item 3.2); the job workers get its direct URL. Without it nothing runs the jobs of that project, and invitation emails are not sent.
   - Confirm: after item 6, Operations shows no waiting pointer older than two minutes.
   - (TS6BS14c) Only until the workers of item 2.10 run: then they do the jobs, both projects work without the variable, and it is taken out (`docs/RUNBOOK.md`, "Run the job workers", item 5).
5.7 (from T14R) **Reference exchange rates.** In the client project: `FX_SOURCE` (`ecb` in production, the default there and everywhere except `APP_ENV` `development` or `test`; `fixture`; `off`) and `FX_ECB_URL` (only to point at a mirror).
5.T04-1 (from T04S26, part 4) **`MIN_CLIENT_BUILD` with the release of part 4.** When the build of
   part 4 is deployed (item 6.T04-1), set `MIN_CLIENT_BUILD` in the client project to that
   build's id (Deployments, the deployment, its build id such as `20261205T101500Z-ab12cd3`)
   and redeploy the client project once (`docs/RUNBOOK.md`, "Release a new build and require
   clients to refresh"). Everyone gets one refresh prompt, so no open page keeps an old build
   that does not know modal windows.
   - Confirm: an app tab opened before the release shows the refresh prompt and works after it.

5.TUI05-1 (from TUI05S29, track TUI05; Claude at the release, not owner work) **`MIN_CLIENT_BUILD`
   with the release of the builder screens.** The blocks `list`, `board`, `chart` and `figure` are at
   version 2. When the build is deployed, set `MIN_CLIENT_BUILD` in the client project to its build id
   and redeploy the client project once (`docs/RUNBOOK.md`, "Release a new build and require clients
   to refresh"). The three features `records.formulas`, `views.core` and `ai.builder` stay off and in
   no plan. Before `ai.builder` goes into a plan, try it online: `aiBuilder.propose` runs up to 8 model
   steps and the hosted function is cut at 30 seconds (`maxDuration` in `tools/build/functions.mjs`); a
   larger limit for the client and admin functions is work of the hosting track. The builder forms
   for formulas that item 12.T07D-1 calls not built are built.
   - Confirm: an app tab opened before the release shows the refresh prompt and works after it.

5.6b (from T08AS15) Create TENANT_SECRETS_KEYS with pnpm secrets:key (prints k1:<base64>) and set it in the client API and worker projects only, never in the admin project. Keep a copy in the password manager: without it no connection secret can be read.
   - Confirm: saving a secret in Settings, Connections works; the admin project has no such variable.

5.8 (from T09CS15, track T09C) **Tenant email variables.** In the client project set
   `EMAIL_WEBHOOK_SECRET` from the webhook you create in Resend for
   `https://app.<domain>/api/email/events` (events sent, delivered, delayed, bounced, complained).
   Set `FALLBACK_EMAIL_DOMAIN` once the fallback domain is bought and verified in Resend,
   `PLATFORM_NAME`, and `EMAIL_REGION=eu-west-1`. Without the webhook secret the Resend driver
   refuses every event (401); without `FALLBACK_EMAIL_DOMAIN` a workspace without its own domain
   sends from `EMAIL_FROM` with the name `"<workspace> via <PLATFORM_NAME>"`.
   - Confirm: a test message from a workspace's Email page (Settings, Email) shows `delivered` in
     its log after a minute.

5.T03-1 (from T03) **Variables of the file store**, in the client project, in the worker's environment and in
   the admin project (it exports and deletes tenants, and reads and removes their files): `FILES_S3_BUCKET`
   (the bucket's name), `FILES_S3_REGION` (`eu-central-1`), `FILES_S3_ACCESS_KEY_ID` and
   `FILES_S3_SECRET_ACCESS_KEY` (the key of item 2.12; a secret), and `FILES_SCAN=guardduty` once
   item 2.13 is done. Waits for the AWS keys. Leave `FILES_DIR` and `FILES_SIGNING_SECRET` empty: they
   are for the local stand-in only. Without a bucket the app runs as before and attachments answer
   `files_not_configured`.
   - Confirm: after the redeploy, `pnpm test:live files` (item 9.T03-1) passes with the same variables set in your shell.
   - (from T11D) `ALERT_EMAILS` (comma-separated staff addresses) in the admin project, and in the
     staff worker's environment if it runs apart: they get one email for each new warning or critical
     alert (a tenant in bad health, a worker down, failing jobs, an isolation defect). Without it the
     alerts are only shown in the app (`alerts.list`) and no email is sent; nothing else changes.
     Alert emails go through the platform's email account (item 2.4, Resend). The live email was not
     checked in the build: after setting it, stop the staff worker for 6 minutes (the `worker_down` alert)
     and see the message arrive.

5.T19A-3 (from T19AS13, track T19A) **Variables of the script sandbox.** Create a Cloudflare API token limited to
   "Workers Scripts: Edit" on the account of item 2.T19A-1. Set, in the client project, the admin project and the
   worker host (each its own project's form): `SCRIPT_SANDBOX=cloudflare`, `CF_ACCOUNT_ID`, `CF_API_TOKEN` (a secret),
   `CF_DISPATCH_NAMESPACE=erp-scripts`, `SCRIPT_DISPATCH_URL` (the dispatch Worker's address) and
   `SCRIPT_DISPATCH_SECRET` (a secret, at least 32 bytes, for example `openssl rand -base64 48`; the dispatch Worker
   holds the same value, item 9.T19A-2). Without `SCRIPT_SANDBOX` every script run fails closed with
   `sandbox_unavailable`.
   - Confirm: `pnpm test:live scripts` (item 9.T19A-2) passes with these values.

5.TKNW-1 (from TKNWS13b, track TKNW) **Crawler information page (optional).** Set `KNOWLEDGE_CRAWL_INFO_URL` in the
   worker's environment to a public page that describes the crawler (who runs it, how to ask for exclusion). When
   set, the crawler's user agent is `VanyreBot/1.0 (+<url>)`. The crawl works without it.

5.T05-1 (from T05S16, track T05) **Variables of the sign-in methods**, in the client project: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (item 2.T05-1), `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` (item 2.T05-2) and `SIGNIN_METHODS` (item 12.T05-1). Never set `GOOGLE_OIDC_DISCOVERY_URL` or `MICROSOFT_AUTHORITY` on a hosted project: they are for the local stand-in `tools/idp-mock` only, and the API refuses to start with them outside a local environment. Without `SIGNIN_METHODS` the sign-in stays as before (emailed code only). Before any later change of `SIGNIN_METHODS` Claude runs `pnpm signin:rules --methods <the new list>`, which must exit 0 (`docs/RUNBOOK.md`, "Switch sign-in methods on").
   - Confirm: after the redeploy, `/api/health` answers 200 and `GET /api/signin/options` on the platform address lists the methods you named.
5.T15V-1 (from T15VS10, track T15V) **Variables of the VIES and access-point adapters**, in the client project and the worker's environment: `VIES_SOURCE` (`vies` in production by default, `fixture`, `off`), `VIES_URL` (only to point at a mirror); `EINVOICE_SOURCE` (empty gives `fixture` when `APP_ENV` is `development` or `test` and off otherwise, which T15S reads as "Peppol unavailable"; set `storecove` once the account of item 1.T15V-1 exists), `STORECOVE_URL` (empty: `https://api.storecove.com/api/v2`), `STORECOVE_API_KEY` (a secret: only in the hosting secrets, never in a file that is committed). Claude sets them at go-live with the stored hosting access; the key comes from the owner (item 1.T15V-1).
   - Confirm: after the redeploy `/api/health` answers 200; `EINVOICE_SOURCE` is `storecove` only once the key is set.

5.TS9A-1 (from TS9AS09, track TS9A) **Variables of the reporting copy**, in the client project and on the
worker host: `REPORTING_TENANT_DATABASE_URL[_<ID>]`, `REPORTING_MAX_LAG_SECONDS` (300),
`REPORTING_STATEMENT_TIMEOUT_MS` (30000). All optional: without a URL every read runs on the database
itself.
   - Confirm: after the redeploy `/api/health` answers 200.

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
6.3 No longer needed (TOF2): `platform.plans.stripe_price_id` is not used. A plan's prices are lines of
   `platform.plan_prices`, written by the staff app (item 5.3, step 2).
6.4 **First deploy**: in Vercel, deploy both projects (Deployments, "Redeploy", or push to `main`).
   Each project reads its `vercel.json`: functions in Frankfurt (`fra1`), static build, one
   function for `/api/*`.
   - Confirm: item 9.4.
6.5 (T02A) After the first deployment that contains the job workers, run `pnpm jobs:rebuild` once, and `pnpm jobs:rebuild --staff` once, so that events written before it are delivered (`docs/RUNBOOK.md`, "Rebuild the job queue").
   - Confirm: each ends with `jobs:rebuild ok`, and Operations shows no waiting pointer a minute later.
6.6 (T02B) **Move the records to the split tables.** After each deployment run `pnpm db:online` once the old build has stopped. Confirm: `pnpm db:storage status` prints `default split` and no tenant in `legacy` or `copying`. (`docs/RUNBOOK.md`, "Move the records to the split tables after a release".)
6.T11A-1 (T11A) **Switch the audit log to the dated tables.** After the release of part 11's dated logs, once the old build has stopped, run `pnpm db:online` on the hosted database (it flips the logs, waits a minute and copies the audit log). Confirm: `pnpm db:logs status` prints `v2` for every database and `mismatched 0`. (`docs/RUNBOOK.md`, "Dated logs: the switch after a release and the daily parts (track T11A)".)
6.T11A-2 (T11A) **Schedule the owner run of the dated parts daily.** On the hosting platform's scheduler, or any scheduler that can hold the direct `erp_migrator` URLs (item 3.2), run once a day
   `MIGRATOR_PLATFORM_DATABASE_URL=<direct erp_migrator URL> MIGRATOR_TENANT_DATABASE_URL=<direct erp_migrator URL> pnpm db:parts`
   Since track TS6B: from the first database that only the registry knows, set `DATABASE_SECRET_KEYS` beside the two addresses; without it the run names that database and ends with an error.
   (add `MIGRATOR_TENANT_DATABASE_URL_<ID>` for each further tenant database). Never put these URLs into a hosting project of the apps. Every release's `pnpm db:migrate` already tops the parts up; the daily run is the safety net for long gaps between releases and drops expired outbox days (`docs/DECISIONS.md`, "Final build, track T11A").
   - (from T11FS17) The same run now finishes archive runs of old audit months (`docs/RUNBOOK.md`, "Archive runs of old audit months"), so it must keep running daily.
   - (Keeper, archive files) Before it drops an archived month the run looks for the month's files, so give the schedule the ops store's settings of the admin app too: `OPS_S3_BUCKET`, `OPS_S3_REGION` when it is not `eu-central-1`, `VANYRE_AWS_ACCESS_KEY_ID`, `VANYRE_AWS_SECRET_ACCESS_KEY` (`docs/ACCOUNTS.md`). Without them it makes the parts as before, drops no archived month, says `not dropped: no ops store here` and exits 1.
   - Confirm: the output lists the parts it made or `nothing to do` for each database, and the admin cron logs no `lifecycle.parts` warning (`docs/RUNBOOK.md`, "Dated parts: the hourly warnings").
6.T04-1 (from T04S26, part 4) **The configuration storage steps.** After the release of part 4
   is live (migrations first, then the deploy), run
   `MIGRATOR_PLATFORM_DATABASE_URL=<direct erp_migrator URL> MIGRATOR_TENANT_DATABASE_URL=<direct erp_migrator URL> pnpm db:online`
   (steps `0400_config_object_rows`, `0401_config_overrides`) and read its last lines: tenants
   listed as failed or skipped keep working in the old form; report them to Claude Code, which
   moves each with `tools/config/storage.ts` (`docs/RUNBOOK.md`, "The configuration storage
   steps (0400 and 0401)").
   - Confirm: with the same variables, `pnpm exec tsx tools/config/storage.ts --check rows` and
     `pnpm exec tsx tools/config/storage.ts --check patches` both exit 0.
6.TDEP-1 (from TDEPS05, track TDEP) **The deploy runs the function build.** Each project's
   `buildCommand` runs `node ../../tools/build/functions.mjs <app>` (`docs/RUNBOOK.md`, "Deploy the
   repository as it is (track TDEP)"); no step of yours changes.
   - Confirm: `https://<host>/api/health` answers 200 (item 9.4 as before).
6.TDEP-2 (from TDEPS05, track TDEP) **Optional: a free test on Vercel Hobby.** Follow
   `docs/RUNBOOK.md`, "Test hosting on a shared platform domain (track TDEP)" in its order (deploy
   both projects, `pnpm staff:owner`, add the alias, create the workspace from the staff app), and
   "Background work without an every-minute cron (track TDEP)": the build variable
   `CRON_MODE=external` and an external monitor calling `/api/internal/cron` of each project every
   15 or 30 minutes. Hobby limits to know: a cron at most once a day, and the function duration and
   regions of the plan. Check the current limits on Vercel's pricing page.
   - Confirm: both `/api/health` answer 200, and a monitor call with the secret answers 200.
6.7 **After the release that carries T14E,** `pnpm db:online` must run (step `1415_money_default_entity`). (from T14E)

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
7.TOF1-1 (Claude Code, once, after 7.1, because the offer needs a staff owner, and only when the
   release that brings TOF1S08b is live and **no older server runs any more**: an older staff app cannot
   list a draft) **Add the first trial offer**, with the two variables of 6.2 and the tenant database's (the command stops
   without it):
   `PLATFORM_DATABASE_URL=<erp_admin URL> ADMIN_PLATFORM_DATABASE_URL=<erp_admin URL> ADMIN_TENANT_DATABASE_URL=<erp_admin URL> pnpm seed:platform --start-values`
   Whoever signs up without a code then gets 14 days without a card, with 10 users and 10,000
   records. It also adds the plan "Limited", which no visitor is shown, and the free version as a
   draft, which nobody gets until you publish it (7.TOF1-2). It adds only what is missing, so running
   it again changes nothing. (If staff give the draft another code, the next run adds the first draft
   anew; end the one you do not want.)
   - Confirm: it prints `seed:platform start values: trial of plan standard added`, `plan limited
     added` and `offer start-free of plan limited added as a draft`, and the admin app shows both
     offers on `/trials`, the second with the word "Draft"; staff change the values there.
7.TOF1-2 (staff, in the admin app, only when you want a free version; nothing happens by itself)
   **Publish the free version.** It is an offer without an end: 2 users, 500 records, contacts and
   tasks, no AI and no mail to outside addresses. Whoever pays for such a company sees your public
   plans with their prices on `/billing` and can buy one without asking you. It can be published once the release with "offers
   without an end" is live; until then the page refuses an offer without a number of days.
   1. Open `/trials`, open the draft `start-free`, read the title, the text and the numbers, change
      what you like, and press "Publish". Its link can then be copied from its row.
   2. So that a company can go on with it after the trial: open the plan Standard on `/plans` and switch
      on `billing.offers`. If it is not in the list, the release that brings it is not live, or
      `pnpm seed:platform` has not run after it. Without it the signup does not name the free version as
      what follows, and nobody can take it.
   3. Open the trial of the plan Standard. Under
      "Limit to add" choose "Enforce amounts such as records and storage (1 yes)", press "Add limit" and
      type 1 in its field. Do not take "Enforce limits (1 yes, 0 only count)", which stands beside it and would also
      slow down whoever works fast. Choose the free version under "What follows", and save. Companies
      that are in a trial keep what they have; new ones get this.
   - Confirm: open the copied link in a private window. The page names the offer, says that it has no
     end and that no card is needed. Sign up: the workspace opens, `/billing` says that nothing
     ends, and a third user is refused with a sentence that says why.
   - To stop it: end the offer on `/trials`. Nobody new gets it, and the companies on it keep it.
7.TOF1-3 (Claude Code, once, where offers exist already: **after** the migrations 4201 to 4203 and 5998
   and **before** the new servers of that release; the query reads a column that 4201 makes)
   **Look at the offers that ask for a card.** From that release on, such an offer never allows more
   people than the seats the customer pays for. An offer that allows more refuses whoever signs up
   with fewer seats, so it needs a lower number of users first. This lists them; it changes nothing:
   `select o.id, o.scope, o.code, o.plan_key, o.limits -> 'seats' as users, p.seat_min, p.seat_max from platform.trial_offers o join platform.plans p on p.key = o.plan_key where o.card_required and o.status = 'active' and coalesce((to_jsonb(o) ->> 'offered')::boolean, true) and (o.limits ->> 'seats')::numeric > p.seat_min;`
   - Confirm: the list is empty. For each line in it, staff make a new version of the offer on
     `/trials` with at most `seat_min` users, or accept that a signup on it must buy as many seats as
     the offer allows users. Where the offer allows more users than `seat_max`, only a new version
     helps: no number of seats is enough for it. An offer that is left as it is can still be ended, and
     its last day and number of uses changed; any change of what it gives, and offering an earlier
     version like it again, asks for at most `seat_min` users.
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
   (from T01A) The tenant's address is `https://<subdomain>.<tenant-domain>`, not under `<domain>`.
   Workflows: the low finding "trigger_user reveals who saved a record the publisher cannot read" (autobuild/FINDINGS.md, T08E), which had to be closed before any `workflows.*` key goes on (owner's conversation, 12 December 2026), is closed by track TUI04 (S01), reviewed. The keys stay off. Then switch the `workflows.*` keys on for tenant number one first (Tenants, your tenant, Overrides, each feature key), then by plan (`docs/REQUIREMENTS.md` C6: tier 2 and above) with the feature override. (from T08ES17)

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
   - (from TOBS) Confirm: an issue shows the stack frames of our code (file and line, the frame that
     threw at the bottom) and the release (the commit). From a machine with the DSN,
     `SENTRY_DSN=<dsn> pnpm test:live sentry` sends one test event.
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
9.8 (from T08AS12) **Live gate check from a hosted machine.** On a machine without a proxy (a deployed function or the worker host, or a computer outside a company proxy), set LIVE_EGRESS=1 and run pnpm test:live egress: it calls https://example.com through the gate and confirms that http://169.254.169.254 is refused.
   - Confirm: the command passes.
9.9 (from T08AS12) **Live Slack check.** Create an incoming webhook in a Slack test workspace, set LIVE_SLACK_WEBHOOK_PATH to its path (starting /services/) and run pnpm test:live slack.
   - Confirm: the command passes and the message arrives in the channel.
9.8b (from T11BS07) **Isolation probe on the hosted database.** After the first migration of the hosted database (item 6), set the admin project's database URLs (`PLATFORM_DATABASE_URL`, `TENANT_DATABASE_URL`, admin role) and run `pnpm isolation:probe --role admin` (`docs/RUNBOOK.md`, "Check tenant isolation on a running database"); it must exit 0.
9.9b (from T10PS11) **Live lock-down check of the PDF renderer.** `pnpm test:live pdf` renders the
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
9.14 (from T14R) **Live exchange-rate check.** Run `FX_SOURCE=ecb pnpm test:live fx` from the hosting region. If it fails, the ECB file names or format changed: correct `packages/server/src/adapters/fx.ts`. Skipped in the build's own run because it needs the network of the hosting region.
   - Confirm: the command passes.
9.15 (from T14R) **Load the rate history.** After the first deployment, run `FX_SOURCE=ecb pnpm fx:load --history` once if rates older than 90 days are wanted (with the migrator's direct URL, item 3.2).
9.16 (from T15TS03) **Tax rates of the country packs.** Compare the rates of
   `packages/country-packs/packs/se/tax.json` and of the `eu` layer (`packages/country-packs/packs/eu/tax.json`;
   the day they were read is `checkedOn` in each `pack.json`) with Skatteverket and the European
   Commission's VAT rates table; add a dated rate where a change applies. Sweden's rates and every
   state's start day were written from memory; the EU rates come from the npm data set
   `eu-vat-rates-data`.
   - Confirm: each rate and start day matches, or the differences are corrected in the pack.
9.17 (from T15TS02) **VAT-number shapes.** Compare the shapes in `packages/tax/src/vat-number.ts` with
   the VIES page on VAT number formats.
   - Confirm: every state's shape matches the page, or the differences are corrected in `vat-number.ts`.
9.18 (from T15TS03) **Exemption identifiers.** Compare the `VATEX-EU-...` identifiers of
   `EXEMPTION_CODES` in `packages/tax/src/categories.ts` with the EN 16931 VATEX code list of the
   European Commission (CEF eInvoicing); they were written from memory.
   - Confirm: every identifier is on the list, or the differences are corrected in `categories.ts`.
9.19 (T02B) **K3 on the real database host.** Claude, at go-live, with the stored key: Measure K3 on the real database host through the pooler: point the `perf` target at a Neon branch and run `pnpm kpi:k3`; write the reading into `docs/KPI_LOG.md` (decision 007 asks for this measurement of 32 parts, row-level security and the pooler together).
   - Confirm: `pnpm kpi:k3` ends with a reading, not "not measured", and the row is in `docs/KPI_LOG.md`.
9.T04-1 (from T04S26, part 4) **The installed app carries the tenant's name and icon.** Needs a
   hosted deployment (item 9.4), an Android phone and an iPhone. In tenant number one, turn on
   `builder.theme` (admin app, the tenant's plan tab, feature override), publish a theme with a
   name, a short name and the three icons in Customize, Theme. Then open
   `https://<tenant>.<domain>` on each phone and install it (Android: Chrome, "Install app";
   iPhone: Safari, Share, "Add to Home Screen"). `pnpm test:pwa` proves the manifest locally;
   no build step can install on a phone.
   - Confirm: on both phones the home-screen name and icon are the tenant's;
     `curl -s https://<tenant>.<domain>/api/manifest.webmanifest` shows the same name.
9.19b (from T13A) Switch `device.copy` on for tenant number one and check a warm start on a phone (open, close, open again).
   - Confirm: the second open shows the last screen at once, then refreshes it; signing out clears it.

9.20 (from T09CS15, track T09C) **Live check of a sending domain.** Needs `RESEND_API_KEY`, a domain
   you control (`LIVE_EMAIL_DOMAIN`) and an address that receives one message (`LIVE_EMAIL_TO`).
   Run `pnpm test:live email-domain`: it adds the domain, prints the records to create, and after
   you created them verifies it and sends one message from `check@<domain>` to `LIVE_EMAIL_TO`,
   then removes the domain. It waits up to 10 minutes for the records. This is the proof decision
   020 asks before tenants rely on their own domains. Skipped in the build because no account or
   domain exists.
   - Confirm: the command passes and the message arrives from `check@<domain>`.
9.20b (from T07AS15) **Live push.** Do this once the push button listed in `autobuild/UI_DEFERRED.md`
   is built; owner rule 16 (no new screen until your mockups) means the button and the settings page
   do not exist in this build, so nothing here can be done yet. Then: on an iPhone (after Add to Home
   Screen) and on an Android phone, turn on notifications on the device with that button. Copy the
   endpoint of the device's row in `tenant.push_subscriptions` (read it with the staff tools or
   `psql`) into `LIVE_PUSH_ENDPOINT`; the three variables `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
   `VAPID_SUBJECT` are set by Claude, at go-live, with the stored key (item 5.1); then
   `pnpm test:live push` runs. Skipped in the build because the build machine has neither the
   stored keys nor a device.
   - Confirm: the push arrives on the phone and opening it opens the inbox.
9.21 (from T07AS15) **Check `PUSH_HOSTS` against the push services' documentation.** Compare the list
   in `packages/server/src/adapters/push.ts` (`fcm.googleapis.com`, `updates.push.services.mozilla.com`,
   `*.push.apple.com`, `*.notify.windows.com`) with the current documentation of Firebase Cloud
   Messaging, Mozilla autopush, Apple (WebKit web push) and Microsoft WNS.
   - Confirm: every host a real subscription uses is on the list, or the list is corrected.
9.22 (from T15XS09) **Validate the e-invoice samples.** Validate the sample files
   `docs/samples/einvoice/*.xml` (made by `pnpm einvoice:samples`) once with an official Peppol BIS
   Billing 3.0 validator; report any rule it finds.
   - Confirm: all six files pass the validator, or you have the list of rules it reports for each file.
9.T03-1 (from T03) **Live file store check.** Needs the S3 bucket and access key of item 2 (design part 3, section 8). Set `FILES_S3_BUCKET`, `FILES_S3_REGION`, `FILES_S3_ACCESS_KEY_ID`, `FILES_S3_SECRET_ACCESS_KEY` (and `FILES_SCAN=guardduty` once GuardDuty Malware Protection is on for the bucket), then run `pnpm test:live files`: it uploads a plain file and the EICAR test file through presigned links, waits for the scan, downloads the plain file and expects the EICAR file blocked. Skipped in the build because no bucket exists.
   - Confirm: the command passes.

9.T03-2 (from T03) **Content Security Policy (`connect-src`) for the bucket.** Before `files.attachments` is switched on,
   add the bucket's host (`https://<bucket>.s3.eu-central-1.amazonaws.com`) to the policy in
   `apps/client/vercel.json`: to `connect-src` (the browser sends the file to it) and, so that inline
   images and PDF previews show, to `img-src`. The policy today allows only the app's own host
   (`'self'`), so an upload would be blocked by the browser. Waits for the bucket (item 2.11).
   - Confirm: after the redeploy, an upload from a page of the app (once the attachment screens exist,
     `autobuild/UI_DEFERRED.md`) shows no "Content Security Policy" error in the browser console.
9.TUI18-1 (from TUI18) **The file store's address for customers' websites.** Once the bucket of item 2.11 exists,
   write its address (`https://<bucket>.s3.eu-central-1.amazonaws.com`) into `docs/HOWTO.md`, "Put the website chat
   on a company's site": a customer's own website with a content policy needs it under `connect-src` when visitors
   send files.
   - Confirm: the section names the address, and a file sent from a site with that policy arrives.
9.TUI18-2 (from TUI18) **Look at the website chat's script on the real hosting**, after the next deploy. No local
   test can show this: the headers and the 404 come from the hosting's reading of `apps/client/vercel.json`.
   `curl -sI https://<workspace>/widget/v1/chat.js` shows the four headers that file gives it (`Content-Type` and
   `X-Content-Type-Options: nosniff` among them, with `Cache-Control` and `Cross-Origin-Resource-Policy`) and no
   `Set-Cookie`; write down whether the hosting adds `Access-Control-Allow-Origin` by itself (harmless).
   `curl -sI https://<workspace>/widget/x` is a 404 and not the app's page. Do the same on a custom domain and on
   `app.<domain>`.
   - Confirm: all three kinds of address answer as above.
9.TUI18-3 (from TUI18) **Only while `DEPLOY_MODE=test`: attach a workspace's name before it gives out its line.**
   The line for the website names `https://<subdomain>.vercel.app`, and any Vercel user can claim such a name while
   it is not attached to our project; their script would then run on the customer's website. Attach the name to the
   client project first, and leave it attached (the rule of `packages/server/src/procedures/signup.ts:62-67`).
   Production with its own domain is not affected.
   - Confirm: the script's address answers with the headers of item 9.TUI18-2, and after `pnpm build:widget`
     `curl -s https://<subdomain>.vercel.app/widget/v1/chat.js | cmp - packages/inbox-widget-chat/dist/chat.js`
     (on the deployed commit) says nothing.
9.T03-3 (from T03) **Download links carry no `X-Content-Type-Options` until a CDN is in front.** A presigned S3
   link cannot send that header (decision of T03S14). Until the CDN of item 12.T03-3 exists, every file
   that is not a PNG, JPEG, GIF, WebP or PDF is sent as a forced download of type
   `application/octet-stream`, which keeps a browser from showing it as a page. Nothing to do now;
   add the header at the CDN when it is put in front.
   - Confirm: an `.html` file attached to a record downloads and is not shown in the browser.
9.TINB-1 (from TINBS08, track TINB) **Live inbox mailbox check.** Needs an IMAP and SMTP test mailbox (any
   provider with IMAP on port 993 and SMTP on port 587, for example a spare mailbox of your domain's mail
   host, with an app password if it asks for one). Set `INBOX_LIVE_IMAP_HOST`, `INBOX_LIVE_SMTP_HOST`,
   `INBOX_LIVE_USER` (the mailbox address) and `INBOX_LIVE_PASSWORD`, then run `pnpm test:live inbox-email`:
   it logs in over both, sends the mailbox one message and reads it with the email poll. Skipped in the
   build because no mailbox exists.
   - Confirm: the command passes.
9.T19A-2 (from T19AS13, track T19A) **Deploy the two script Workers.** Deploy `tools/script-sandbox/cloudflare/outbound.mjs`
   and `dispatch.mjs` with Wrangler as `tools/script-sandbox/cloudflare/README.md` says; set the dispatch Worker's secret
   `SCRIPT_DISPATCH_SECRET` to the value of item 5.T19A-3; turn Workers Logs off for both Workers and for the namespace
   `erp-scripts` (decision 018: the provider keeps no console output). While there, look at the Cloudflare `cf` fetch
   options (`resolveOverride`) a script may pass: the live check should show a call to another host refused with them too.
   Two more live checks (chain F, review R6), with a small Worker of your own in the namespace `erp-scripts`, removed afterwards:
   (a) the outbound Worker stops raw sockets: `connect()` of `cloudflare:sockets` to any host and port must fail (the
   compiler refuses the import in a script, so this is the second wall); (b) `import { AsyncLocalStorage } from
   'node:async_hooks'` loads with the compatibility date of the adapter and no flag (`core.mjs` needs it; proven only in
   the open-source runtime).
   Skipped in the build because no Cloudflare account exists.
   - Confirm: `pnpm test:live scripts` passes.
9.T19A-4 (from T19AS07, track T19A) **Cloudflare vendor facts and the script sandbox's request shapes.** Re-read
   decision 018's vendor facts (Workers for Platforms prices, CPU, memory and request limits, whether Dynamic
   Workers left beta) and write the date you checked them in the decision record. The build verified the request
   shapes of `packages/script-sandbox/src/cloudflare.ts` (the PUT and DELETE path under
   `/accounts/<id>/workers/dispatch/namespaces/<namespace>/scripts/<name>`, the `metadata` part with
   `main_module`, `compatibility_date`, `observability.enabled` false and `logpush` false, one part per module of
   type `application/javascript+module`) against Cloudflare's own published code, the npm packages `cloudflare`
   7.5.0 and `wrangler` 4.175.0, not against a live account and not against Cloudflare's documentation pages
   (not reachable from the build). After items 1 to 3 of this part, set `CF_ACCOUNT_ID`, `CF_API_TOKEN`,
   `CF_DISPATCH_NAMESPACE`, `SCRIPT_DISPATCH_URL` and `SCRIPT_DISPATCH_SECRET` on your computer and run
   `pnpm test:live scripts`: it deploys a script that returns a constant, runs it, runs one that tries another
   host, and removes both. Skipped in the build because no Cloudflare account exists.
   - Confirm: the command passes, and the Workers Logs of the namespace show no console output of the scripts.
9.TINB2-1 (from TINB2S02, track TINB2) **Check the Graph API version `v27.0` in `packages/server/src/inbox/meta/graph.ts` against Meta's changelog.**
   The build could reach only npm and GitHub, so the version was kept from the owner's
   customer-support repository. Open developers.facebook.com/docs/graph-api/changelog; when `v27.0`
   is no longer available, or a newer one is wanted, change `DEFAULT_GRAPH_API_VERSION` there.
   - Confirm: the version in the file is one Meta's changelog lists as available.
9.TINB2-2 (from TINB2S03, track TINB2) **Live Meta connector check.** Needs a Meta app (developers.facebook.com,
   My Apps, Create app, type Business) with the WhatsApp, Messenger and Instagram products added and
   App Review passed for `whatsapp_business_messaging`, `whatsapp_business_management`,
   `pages_messaging` and `instagram_manage_messages`; on its WhatsApp, API Setup page a test number,
   its phone number ID and WhatsApp Business account ID, and a token (a system user token of
   Business Settings, System users, with the app and the account assigned). Set
   `META_LIVE_ACCESS_TOKEN`, `META_LIVE_PHONE_NUMBER_ID` and `META_LIVE_BUSINESS_ACCOUNT_ID`, then run
   `pnpm test:live inbox-meta`: it reads the account's numbers (the test number must be one) and the
   first page of its message templates through the outgoing-call gate. Skipped in the build because
   no Meta app exists.
   - Confirm: the command passes.
   - Also missing before real traffic (added by TINB2S14): set on the server `META_APP_ID` (the app's id),
     `META_APP_SECRET` (App settings, Basic) and `META_WEBHOOK_VERIFY_TOKEN` (a long random text you
     choose), and in the app's webhook settings enter `https://<app host>/api/inbox/hooks/meta` with
     that token (`docs/HOWTO.md`, "Connect a Meta channel"). Without them every Meta delivery is refused.
     Which does what: without the secret every delivery is refused; without the verify token Meta's
     check of the webhook address is refused; the app's id refuses nothing, it tells the platform's
     own Messenger sends from a person's reply in Meta's app.

9.23 (from T10AS15) **Look at the template samples.** Run `pnpm print:samples` and open
   `.tmp/print-samples/template-*.pdf` (English and Arabic): the invoice-like and the other template
   samples. The build could only show them through the local stand-in, not the real renderer.
   - Confirm: you looked at each file and say which layout is wrong (a cut line, a wrong order,
     Arabic not joined or not right to left), or that none is.
9.T05-1 (from T05S13, track T05) **Live Google sign-in check.** Needs the Google OAuth client of item 2
   (redirect address `https://app.vanyre.ai/api/auth/callback/google`). Set
   `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (and `LIVE_APP_DOMAIN` if the platform's domain is not
   `vanyre.ai`), then run `pnpm test:live signin-google`: Google must accept our authorize
   address, and a token request with a made-up code must be answered `invalid_grant`, not
   `invalid_client`. Skipped in the build because no Google client exists.
   - Confirm: the command passes.
9.T05-2 (from T05S13, track T05) **Live Microsoft sign-in check.** Needs the Microsoft Entra app
   registration of item 2 (redirect address `https://app.vanyre.ai/api/auth/callback/microsoft`).
   Set `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET` (and `LIVE_APP_DOMAIN` if the platform's
   domain is not `vanyre.ai`), then run `pnpm test:live signin-microsoft`: Microsoft must
   accept our authorize address, and a token request with a made-up code must be answered
   `invalid_grant`, not `invalid_client`. Skipped in the build because no app registration exists.
   - Confirm: the command passes. Then sign in once by hand with each (Google and Microsoft), and
     once with a passkey on a phone and on a laptop.
9.T05-3 (from the review of pull request 169) **The time of the password-code answer, hosted.** Claude,
   at go-live, once `password` is in `SIGNIN_METHODS`: against a cold instance of the client
   project's function, ask `POST /api/auth/email-otp/request-password-reset` for a known and for an
   unknown address, each followed at once by a second request, on fresh instances and at least 20
   times each. Mind the limits (5 per client address in 10 minutes, 5 codes per address in an hour).
   - Confirm: the times of the known and the unknown address overlap for the first and for the second
     request; write the reading beside finding T05S14a F3 in `docs/THREAT_MODEL.md`.
9.T15V-1 (from T15VS10, track T15V) **VIES live check.** Claude, at go-live, from the hosting region (VIES needs no account): run `pnpm test:live vies` (the test sets `VIES_SOURCE=vies` itself; `VIES_LIVE_REQUESTER=<own VAT number>` adds its third case). It already passed once in the build (T15VS06: the real service answered, IE6388047V valid and IE1234567X invalid; the requester case was skipped); the later runs of T15VS08a, T15VS09 and T15VS09a skipped it because the build host had no network to the Commission. The VIES request and answer fields were read from the Commission's OpenAPI document and a real answer (T15VS02), not written from memory.
   - Confirm: the command passes with the requester case run, not skipped.
9.T15V-2 (from T15VS10, track T15V) **Storecove live check.** With the account (sandbox; without the key the test skips): `STORECOVE_API_KEY=<sandbox key> EINVOICE_LIVE_PARTICIPANT=<Peppol id> pnpm test:live einvoice`. Storecove's documentation and OpenAPI file answered a sign-in page and 401 in the build (T15VS04), so these were written from memory or from older files and the live check must confirm or correct them in `packages/server/src/adapters/einvoice.ts`: the status path `GET /document_submissions/{guid}/evidence/sending` and its answer fields (`status`, `actions[].transmission_result`, `transmission_datetime`); the `id` of the legal-entity answer; whether `rawDocumentData.parse: false` is accepted; and each scheme name (`0007` `SE:ORGNR`, `0088` `GLN`, `0192` `NO:ORG`, `0208` `BE:EN`, `9955` `SE:VAT`, the last marked removed in the Peppol list).
   - Confirm: the command passes with no skip, and `docs/DECISIONS.md` records each correction.
9.T14S-1 (from T14SS09, track T14S) **Swedish chart of accounts.** A Swedish accountant checks `packages/country-packs/packs/se/chart.json` (checked on 2026-12-21): the accounts, their names, the SRU codes (the 7511/7512 split inside `pl.goods` in particular), the roles, the tax accounts and the OSS accounts (2619 output VAT, 3106 sales). Kept `from memory` (the reports' `Sources read:`): `BAS chart of accounts`, whose source was not reachable. A correction is a new dated row and a new `version`, each with its test (design P2).
   - Confirm: the accountant signs the chart, or each difference is a new `version` with its test.
9.T14S-2 (from T14SS09, track T14S) **Form SKV 4700.** A Swedish accountant checks the boxes of form SKV 4700 in `packages/country-packs/packs/se/reports.json` (checked on 2026-12-21): numbers, order, signs and the boxes not built (06, 07, 08, 37, 38, 41). Kept `from memory` (the reports' `Sources read:`): `SKV 4700 VAT return`, the box numbers. A correction is a new dated row and a new `version`, each with its test (design P2).
   - Confirm: every box matches the form of the day.
9.T14S-3 (from T14SS09, track T14S) **Legal mentions.** Check the invoice texts "Godkänd för F-skatt", "Omvänd betalningsskyldighet" and the EU texts in `packages/country-packs/packs/se/pack.json` and `packages/country-packs/packs/eu/pack.json` (checked on 2026-12-21). Kept `from memory` (the reports' `Sources read:`): `Swedish invoice rules` and `EU legal mentions`. A correction is a new dated row and a new `version`, each with its test (design P2).
   - Confirm: each text and its condition match the law.
9.T14S-4 (from T14SS09, track T14S) **Swedish rates.** Compare the rates in `packages/country-packs/packs/se/tax.json` with Skatteverket (checked on 2026-12-21). Kept `from memory` (the reports' `Sources read:`): `Swedish VAT rates` (the food cut dates, 2026-04-01 to 2027-12-31, were not confirmed on a Skatteverket page) and `Swedish purchase codes`. A correction is a new dated row and a new `version`, each with its test (design P2).
   - Confirm: each rate and start day matches Skatteverket.
9.T14S-5 (from T14SS09, track T14S) **EU rates.** Compare the rates in `packages/country-packs/packs/eu/tax.json` with the European Commission's VAT rates table (checked on 2026-12-21). `EU VAT rates` was read (npm `eu-vat-rates-data`); kept `from memory`: `EU VAT rate start days`. A correction is a new dated row and a new `version`, each with its test (design P2).
   - Confirm: each rate and start day matches the Commission's table.
9.T14S-6 (from T14SS09, track T14S) **BAS terms of use.** Read BAS-kontogruppen's terms of use for the BAS numbering used in `packs/se/chart.json`; they were not read in the build (`from memory`, source `BAS chart of accounts`). The chart's names are written for this platform; only numbers and groups are BAS's.
   - Confirm: the terms allow the numbering in the pack, or the owner records what BAS requires.
9.T14S-7 (from T14SS09, track T14S) **Temporary food VAT cut.** Food products are re-coded from `S12` to `S6` on 2026-04-01 and back on 2028-01-01 (by part 15; until it exists, by hand). No rate row of the pack changes. The dates are `from memory`.
   - Confirm: the dates match Skatteverket, and the re-coding is built or done by hand on both days.
9.T14S-8 (from T14SS09, track T14S) **Company forms.** The Swedish pack serves limited companies (aktiebolag): the SRU codes are those of the INK2 return and any fiscal-year start month is allowed. A Swedish accountant confirms this before another company form (a sole trader, a partnership) uses the pack.
   - Confirm: the accountant confirms the pack for limited companies, or a new pack version covers the other form.
9.T18P-1 (from T18PS09, track T18P) **SIE 4 labels.** The SIE 4 labels and encoding in
   `packages/ledger/src/sie.ts` were written from memory; confirm them with SIE-gruppen's format
   description. The build could not reach SIE-gruppen's site (only npm and GitHub). The reader's
   handling of other programs' extra fields (`#GEN` signature, `#VER` registration date and signature,
   `#TRANS` quantity and signature, `#RTRANS`, `#BTRANS`, `#ADRESS`, `#KSUMMA`, `#PSALDO`, `#TAXAR`)
   was written from memory too.
   - Confirm: you compared the labels, their order, the quoting and code page 437 with the format
     description and say which differ, or that all agree.
9.TS7A-1 (from TS7AS07) **The Vercel calls of the switch-over.** Confirm `pnpm standby:switch --planned --driver vercel` against a staging project once (`docs/RUNBOOK.md`, 'Timed rehearsal of the switch-over'), and write the time into `docs/KPI_LOG.md`; then twice a year.
   The build checked the paths and fields against `@vercel/sdk` only, through a local stand-in
   (`tools/standby/test/fake-vercel.ts`). Unchecked calls: `POST /v10/projects/{id}/env?upsert=true`
   on a variable shared with preview; `PATCH /v9/projects/{id}` with
   `resourceConfig.functionDefaultRegions` and whether a redeploy (`POST /v13/deployments` with
   `deploymentId`) of a prebuilt deployment honours it over the `regions` of vercel.json; the
   commit under `meta.githubCommitSha` of `GET /v7/deployments`; `PATCH /v12/deployments/{id}/cancel`;
   and the command-line fallback (`tools/deploy/regions.mjs` on a temporary checkout, then
   `vercel@68.9.0 pull`, `build --prod`, `deploy --prebuilt --prod`). Needs `VERCEL_TOKEN`,
   `VERCEL_ORG_ID`, the staging project ids in `VERCEL_CLIENT_PROJECT_ID` and
   `VERCEL_ADMIN_PROJECT_ID`, `STANDBY_HOSTING_REGION`, `APP_DOMAIN` and every
   `SWITCH_<TARGET>_<VARIABLE>`.
   - Confirm: both staging projects serve from the region, `/api/health` answers 200, and the
     switch report's time is in `docs/KPI_LOG.md`.
9.TS7A-2 (from TS7AS11a) **The function region Vercel reports.** During the staging check of item
   9.TS7A-1, confirm that `GET /v13/deployments/{id}` names the function region of a production
   deployment in `regions` (`["fra1"]` before the switch, `["lhr1"]` after it), for a deployment made
   by the API and for one made by the command line. The build checked the field against
   `@vercel/sdk@1.28.78` only, through a local stand-in. When Vercel names other or more regions, the
   check before a planned switch does not refuse a forgotten `STANDBY_HOSTING_REGION`.
   - Command, with the staging project's values: `VERCEL_TOKEN=… STANDBY_HOSTING_REGION=lhr1 pnpm standby:switch --planned --dry-run --driver vercel`
   - Confirm: with the region production runs in, the command says that the target already runs there and exits 1; with another region it passes.

9.TS7A-3 (from TS7AS13) **Where the standby lives (D10).** When you decide, create a PostgreSQL 16 database there (Neon in London, or Amazon RDS in Stockholm, Paris or Dublin), in the hosting region you will switch to; tell Claude Code, which sets it up with `docs/RUNBOOK.md`, 'Set up the standby'.
   - Confirm: `pnpm standby:status` says `streaming` for every pair.
9.TS7A-4 (from TS7AS13) **Logical replication on the primary's host.** Neon: switch on logical replication in the project's settings. It cannot be undone and restarts the database once: do it at a quiet hour. Vendor behaviour from memory, not checked.
   - Confirm: `show wal_level;` on the primary says `logical`.
9.TS7A-5 (from TS7AS13) **The replication roles.** As the host's admin role, create `erp_replicator` on the primary (`LOGIN REPLICATION BYPASSRLS`, `GRANT pg_read_all_data`) and on the standby (`LOGIN BYPASSRLS`, `GRANT pg_create_subscription, pg_read_all_data, pg_write_all_data, pg_monitor`, `GRANT CREATE ON DATABASE`), and `GRANT pg_signal_backend TO erp_migrator` on the primary. The sides swap at a switch back, so give both hosts both sets. Whether Neon allows each attribute is not checked.
   - Confirm: `pnpm standby:check` prints `standby:check ok` for every pair.
9.TS7A-6 (from TS7AS13) **Ownership of the databases.** With the roles: `ALTER DATABASE <name> OWNER TO erp_migrator` on the primary and on the standby, as the host's admin role, because the fence of a switch revokes `CONNECT` and that does nothing on a database `erp_migrator` does not own (item 3.1 says that at Neon another role owns it). Whether Neon allows it is **not checked**.
   - Confirm: `pnpm standby:check` no longer names `owner of the database`.
9.TS7A-7 (from TS7AS13) **The watcher.** Run `tools/standby/Dockerfile` as a small always-on container in the standby's region with the `STANDBY_*` variables and the migrator's database variables of the primaries; create a heartbeat `standby-lag` (period 1 minute, grace 1 minute) at the uptime service and set `STANDBY_HEARTBEAT_URL`.
   - Confirm: the heartbeat stays green, and turns red two minutes after the container is stopped.
9.TS7A-8 (from TS7AS13) **Privacy notice for a standby in London.** If the standby is in London: the privacy notice and the data-processing agreement say that a copy of EU data is kept in the UK (adequacy decision until 27 December 2031, from the plan, not checked).
   - Confirm: both texts say it before the standby is set up.
9.TS7A-9 (from TS7AS13) **The portal project and the switch-over.** When you create the hosting project `portal` ("Portals", item 1): tell Claude Code, which adds the target `portal` to the switch-over; until then a switch leaves the portal at the old database.
   - Confirm: the plan printed by `pnpm standby:switch --disaster` names `portal` among the hosting targets.

9.TS9A-1 (from TS9AS09, track TS9A) On the hosted database: export 50,000 rows as CSV with the replica
configured and confirm in Neon's monitoring that the reads ran on the replica's compute.
   - Confirm: the monitoring of the replica shows the reads, and the log has no `reporting.fallback` line.
9.TS9A-2 (from TS9AS09, track TS9A) On the first hosted run with the replica, check that `erp_client` can
run `pg_control_system()` on both sides (the two `psql` commands are in `docs/RUNBOOK.md`, "Reporting
copy"). When neither side can, the proof that the URL is a copy is the weaker one.
   - Confirm: both commands print the same `system_identifier`, or both are refused and that is noted in
     `docs/DECISIONS.md`.
9.T12E-1 (from T12ES01, track T12E) **Check the openid-client 6 and node-saml 5 options against their
   documentation.** The build read only the npm READMEs and type declarations of the installed
   packages; GitHub was not reachable. Compare the option and function names of
   `docs/research/company-sign-on.md` ("Options") with https://github.com/panva/openid-client
   (docs) and https://github.com/node-saml/node-saml (README), then run
   `pnpm test packages/server/test/sso/sso-library-facts.test.ts`.
   - Confirm: the names match and the command passes.
9.T12E-2 (from T12ES12a, track T12E) **Check the SCIM requests against the directories' documentation.** The
   requests of Entra ID and Okta in `packages/server/test/scim/protocol.test.ts` were written from memory: the
   build could reach neither vendor's documentation (GitHub refused the repository, other hosts are closed).
   Compare the bodies, filters and both patch styles with Microsoft's "Develop and plan provisioning for a SCIM
   endpoint" and Okta's "SCIM 2.0 protocol reference", correct what differs, then run
   `pnpm test packages/server/test/scim/protocol.test.ts`.
   - Confirm: the requests match and the command passes.
9.T12E-3 (from T12ES15, track T12E) **Live company sign-on check.** Company sign-on and SCIM: test once with a real
   Microsoft Entra ID and Okta tenant (free developer tenants) before selling them: `pnpm test:live sso`; also sign in
   once by hand through each and run `node tools/idp-mock/directory.mjs` against a test tenant's `/api/scim/v2` from
   the vendor's provisioning page. In each vendor's console register a web application (confidential, authorization code
   flow) with the redirect address
   `https://app.vanyre.ai/api/sso/oidc/callback/0190f300-0000-7000-8000-0000000550e1` (set
   `LIVE_APP_DOMAIN` if the platform's domain is another; the last part is the fixed connection id of the check:
   every connection has a redirect address of its own); for the sign-in by hand add the redirect address the saved
   connection of the test workspace shows, `https://<workspace host>/api/sso/oidc/callback/<connection id>`, too.
   - Entra ID (https://entra.microsoft.com, App registrations > New registration): `SSO_LIVE_ENTRA_ISSUER` is
     `https://login.microsoftonline.com/<Directory (tenant) ID>/v2.0` (never `common` or `organizations`, which are
     refused), `SSO_LIVE_ENTRA_CLIENT_ID` the Application (client) ID, `SSO_LIVE_ENTRA_CLIENT_SECRET` the value of a
     secret under Certificates & secrets.
   - Okta (https://developer.okta.com, Applications > Create App Integration > OIDC, Web Application):
     `SSO_LIVE_OKTA_ISSUER` is the organisation's address (`https://<your-org>.okta.com`, or with `/oauth2/default`
     when the application uses that authorization server), `SSO_LIVE_OKTA_CLIENT_ID` and `SSO_LIVE_OKTA_CLIENT_SECRET`
     from the application's General tab.
   The check signs nobody in and does not cover SAML: in the sign-in by hand, try SAML too. Skipped in the build
   because no developer tenant exists. The console page names above were written from memory.
   Also note, from the ID token of each sign-in by hand, whether Entra ID and Okta send `email_verified`, and with a
   Google Workspace that has a secondary domain sign in once as somebody of that domain and note which domain `hd`
   names: customers are told to verify all of them until this is known.
   - Confirm: the command passes with no case skipped, both sign-ins by hand open the workspace, and the provisioning
     requests are answered without an error.

9.TKNW2-1 (from TKNW2S05b) **Live playbook research check.** Run `ANTHROPIC_API_KEY=<key> AI_MODEL=claude-opus-5-5 pnpm test:live playbooks` with the key of item 5.5. It researches one trade with the real model and its web search (some minutes, one generation's tokens), expects a draft that passes every rule and deletes its row. Item 5.5 sets the two variables in the client project; playbook generation needs them on the staff worker and in the admin project too. Generation runs only in the staff worker process (`pnpm worker:staff`), not in the admin cron: without that process a generation stays waiting, and without the variables the worker says `playbook research is off` and ends it `playbook_search_unavailable`.
   - Confirm: the command passes with no skip.

9.24 (from T09ES09, track T09E) **Live webhook check.** `LIVE_WEBHOOK_URL=<a request bin you control>
   pnpm test:live webhook` sends one signed `webhook.test` event through the gate. It is signed with a test
   value of `packages/server/test/live/webhook.live.test.ts`, not with a workspace's secret. Skipped in the
   build: no address was given.
   - Confirm: the command passes and the bin shows one `POST` with `webhook-id`, `webhook-timestamp` and
     `webhook-signature`.
9.T15P-1 (from T15PS05, track T15P) **Owner: the Stripe Connect platform profile.** The one part
   only the owner can do: in the Stripe Dashboard, complete the Connect platform profile (business
   details, accepting Connect's terms) for the platform account, so connected accounts can be
   created. Tenants' own onboarding is a later track with the owner's mockups.
   - Confirm: Connect shows the platform profile as complete.
9.T15P-2 (from T15PS05, track T15P) **Claude: live Stripe Tax check.** Claude, with the Stripe
   test-mode key already stored (`docs/ACCOUNTS.md`; never ask the owner for it), after 9.T15P-1:
   turn on Stripe Tax in test mode with a California registration; create a test-mode connected
   account registered for California; set `STRIPE_TAX_API_KEY` (the stored test key) and
   `STRIPE_TAX_LIVE_ACCOUNT` (its `acct_...`), then run
   `TAX_PROVIDER=stripe pnpm test:live tax-provider`. Skipped in the build because no key and no
   connected account exist.
   - Confirm: the command passes.
9.T15P-3 (from T15PS06, track T15P) **Claude: check the Stripe Tax shapes.** What T15PS06 checked
   against the installed SDK and what stays unverified (its `docs/DECISIONS.md` line, "T15PS06:
   vendor check"), compared with Stripe's API reference (`docs.stripe.com/api/tax/calculations`,
   `/tax/transactions`).
   - Confirm: with 9.T15P-2, the address error, `not_collecting` and `txcd_00000000` are answered
     as the driver maps them (`packages/server/src/adapters/tax-provider-stripe.ts`).
9.TUI08-1 (from TUI08S13a, track TUI08) **Claude: what a change of plan really costs, in Stripe's test
   mode.** Claude, not the owner: the build had no key and used Stripe's pages. Needed: a test
   workspace with `billing.self_service` on, and public test plans with a monthly, a dearer yearly and
   a cheaper yearly price (lookup key = plan key), in test mode only. With
   `STRIPE_SECRET_KEY` (`sk_test_...`) and subscriptions bought through our Checkout, ask
   `billing.preview`, then `billing.change` with its `prorationDate` and `dueNow`, and compare the
   invoice Stripe makes at once and the date and amount of the next one with what the preview said:
   (1) month to a dearer year; (2) month to a cheaper year; (3) year to month. Also: (4) the
   subscription's `billing_mode` (`flexible` is expected); (5) more seats, and a change in a trial;
   (6) a subscription set to end (`cancel_at_period_end`, and `cancel_at`); (7) that
   `GET /v1/invoices/:id/lines` answers for a preview; (8) with an account that takes KWD, whether an
   amount whose last digit is not 0 is refused or rounded.
   - Also in the test mode, for the webhook (TUI08S12c, second reading; written from memory of Stripe's
     documentation, never tried): (9) pay on our payment page with a card that is declined (test card
     `4000 0000 0000 0341` is taken and fails when it is charged, `4000 0000 0000 0002` is refused at once), once as a
     new customer and once as the known customer of a workspace whose subscription has ended, and note from
     Developers, Events: whether `invoice.payment_failed` is sent at all, with which `billing_reason`
     (`subscription_create` is expected) and for which status of the subscription (`incomplete` is
     expected). Such an event must start no clock: `past_due_since` of the workspace stays empty. If Stripe sends
     another reason or status, `invoiceEvent` in `packages/server/src/billing/events.ts` is to be
     changed; (10) make a payment link in subscription mode, open it with
     `?client_reference_id=<id of a started signup>` and pay: whether the session of
     `checkout.session.completed` has that id in `client_reference_id`, its own id in `payment_link`, and
     none of our metadata. Then no workspace may be there, and one alert `billing_unmatched`
     (`other_reference`). On a page of our own `payment_link` must be null: were it not, no signup would get its
     workspace. Switch the link off afterwards.
   - Confirm: in 1 and 2 one invoice is made at once, of `dueNow` (before tax and account balance); in
     3 one at once whose total is minus `credit`, and that credit is on the customer's balance and is
     used by the next invoices; in 1 to 3 the next invoice has the date and the amount said. In 5 and 6
     what Stripe makes is what was said, too. Until all of this holds item 1.TUI08-5 stands; then
     Claude removes that item.

9.KR18-1 (from keeper repairs 18) **Claude: closing and opening a workspace, in Stripe's test mode**, before the first paying customer. The build knows only the
   stand-in. With the test key: close and open again a workspace whose subscription is `active`, `trialing`, `past_due`, `unpaid`, and one with a cancellation day of its own;
   look whether Stripe takes `cancel_at_period_end` and `cancel_at` (also empty) in each, in classic and flexible billing mode, and that no invoice is made after the closing.
   - Confirm: each closes, ends with its period and goes on after the opening; what Stripe refuses is written in `docs/DECISIONS.md`.
9.TS7B-1 (from TS7BS19, track TS7B) **Open North America**, when the first North American customer signs (D9). Nothing to do until then. North America is closed until findings `TS7B-F2` (Meta's webhook), `TS7B-F4` (staff deletion and export), `TS6B-F6` (automatic deletion and archive), `TS6B-F15` (Stripe's events of a customer's own payments: disputes and refunds would be lost), `TS6B-F23` (the audit row of a cancelled second subscription) and `TS6B-F26` (Stripe's events of prepaid advertising money: a late refund or dispute would be lost) are repaired; tracks TS6B and TS6C are in. Then: a second Vercel project from `apps/client`, the GitHub secret `VERCEL_CLIENT_NA_PROJECT_ID`, the database `na1` (its commands come with track TS6B) and `pnpm regions:set --id na --open true`, as in `docs/RUNBOOK.md`, "Open the North American region". Store `APP_REGION` and `HOSTING_PROJECT_ID` there as plain (not sensitive) variables, or the deploy is refused; keep the project id, `SWITCH_CLIENT_NA_PLATFORM_DATABASE_URL` and `DATABASE_SECRET_KEYS` with the variables of the switch-over.
   - Before it is opened, look at Stripe: the endpoint `https://na.<domain>/api/hooks/payments` is listed there for connected accounts, with the event types that `docs/RUNBOOK.md`, "The event address", names, and a test event sent there was answered `200`. Nothing else notices when it is missing.
   - Confirm: `pnpm regions:set --list` shows `na` with `open=yes`, and `https://na.<domain>/api/health` answers `"region":"na"`.
9.TS7B-2 (from TS7BS19, track TS7B) **A subdomain on another project than the wildcard.** Check at Vercel that `<name>.<tenant-domain>` can be attached to the North American project while `*.<tenant-domain>` stays on the EU one. If not, tell Claude Code: every address is then put on its project one by one. Vendor behaviour not checked.
   - Confirm: a test name attached to the second project is served by it.
9.TS7B-3 (from TS7BS19, track TS7B) **The North American providers**, on the North American project: a files bucket in `us-east-1` with malware scanning (`FILES_SCAN=guardduty`), `EMAIL_REGION=us-east-1`, the AI key (`ANTHROPIC_API_KEY`).
   - Confirm: an upload is scanned, and a sign-in mail of a North American workspace arrives.
9.TS7B-4 (from TS7BS19, track TS7B) **Claude: before the release that carries track TS7B**, a read-only query on the hosted platform database: `select id, region from platform.databases where region <> 'eu'` and `select region, count(*) from platform.tenants where region <> 'eu' group by region`.
   - Confirm: both answer no row.
9.TS7B-5 (from TS7BS19, track TS7B) **Two hosting mistakes no code can see**, to be looked at when the projects are set up: a wrong id in `HOSTING_PROJECT_ID_NA` that is none of the deployment's own ids (always so on the admin project, which has no `HOSTING_PROJECT_ID` to compare with), and a North American project whose only id, under `HOSTING_PROJECT_ID`, is the EU's.
   - Confirm: each id is compared by eye with the project's id at Vercel.

## 10. CI workflow

(from T01A) After a release that adds an online step, Claude Code runs `pnpm db:online` against
the hosted database (`docs/RUNBOOK.md`, "Release a new build and require clients to refresh"); CI
runs no online steps.

10.1 The workflow is already in its final place, `.github/workflows/ci.yml`; nothing has to be
   moved from `docs/ci/`. It runs `pnpm verify` (split over six machines, gathered by the job `verify`) and the browser suite
   on pull requests and on pushes to `main`; a push to any other branch starts nothing.
10.2 (from S085) Put the direct `erp_migrator` URL (item 3.2) into the GitHub secret
   `MIGRATOR_PLATFORM_DATABASE_URL` (Repository, Settings, Secrets and variables, Actions). The
   `migrate` job then migrates the hosted database after each push to `main`, and is skipped
   while the secret is missing. Claude Code makes the deployment wait for this job, so new code
   never runs before the migration it needs (`docs/plan/BUILD_ORDER.md`, part 1).
   - Confirm: the Actions tab shows the `ci` workflow green on `main`, including the job that
     migrates the hosted database. Watch the first run that migrates the hosted database.
   (from T01A) Add the secrets `RELEASE_VERCEL_TOKEN` (the Vercel token; never under the name
   `VERCEL_TOKEN`, which the workflow files of older commits read: `docs/RUNBOOK.md`, "Roll a release
   back"), `VERCEL_ORG_ID`, `VERCEL_CLIENT_PROJECT_ID`, `VERCEL_ADMIN_PROJECT_ID`. Confirm: on the first push to `main` the job `deploy` runs after
   `migrate`, and the Vercel project shows no deployment that started before it.
   (from T01A) The `vercel.json` property `git.deploymentEnabled` and the deploy commands
   of job `deploy` are unverified; check them on the first push to `main`.
   - Done in track T01A (T01AS14): the CI job `deploy` runs after `verify`, `e2e` and `migrate`, shares their release concurrency group, refuses to run when the migration did not run, and skips itself until the Vercel secrets above are set.
10.3 (from TCIS03) GitHub stopped starting the checks on 8 December 2026 with the message
   "recent account payments have failed or your spending limit needs to be increased". In the
   billing settings of the GitHub account that owns the repository, settle the failed payment or
   raise the spending limit for Actions. The workflow now runs on pull requests and on pushes to
   `main` only, so far fewer runs are made than before.
   - Confirm: the checks `verify` and `e2e` of the newest pull request start and turn green.
10.4 (from TS10A) **Generated migrations.** The workflow `generated-migrations` runs `pnpm db:migrate --generated` every hour with the migrator secret. While GitHub runs no jobs, run it by hand when the page 'Large record types' shows a type waiting for its table. Confirm: `pnpm db:typemoves status` lists no pending request.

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

11.2 (from T09CS15, track T09C) **Check the email provider's driver against Resend's documentation.**
   Check `packages/server/src/adapters/email-provider.ts` against Resend's documentation: the
   idempotency header, attachments, domains (create, verify, get, list, delete, region), and the
   webhook signature. The build could not reach the documentation. `docs/DECISIONS.md` (T09CS03)
   records the shapes and the signature scheme as confirmed against the published `resend` SDK
   6.43.0 and `standardwebhooks` 1.4.2 (both MIT, read from the npm packages), not as kept from
   memory; what that cannot show is the live service's own answers, which item 9.19 covers.
   - Confirm: you compared the page and the file and wrote down any difference, or that there is none.
11.TDEP-1 (from TDEPS05, track TDEP) **DONE 11 December 2026:** the free test deployment (Vercel Hobby, main fdcfdbe) was built by Vercel with the committed build commands, no local bundle; kept below for the paid deployment. **The function build was proved locally only.** `pnpm
   check:deploy-build` started the built functions under plain node on one computer; no deploy
   ran. The first real deploy is the proof. If it fails, look first at the build log of the
   project (the line of `tools/build/functions.mjs`), then at the function log of
   `/api/health` (a missing variable or a database role refusal shows there, `docs/RUNBOOK.md`,
   "First deployment").
   - Confirm: the first deploy of each project ends with `/api/health` answering 200.

11.T12C-1 (from T12C; Claude at go-live, not owner work) **Put `access.rules` in the plans**: the key starts off; Claude adds it to the plans that should offer rules by unit, group and link as a staff-app setting at go-live.

11.T12D-1 (from T12D; Claude at go-live, not owner work) **Put `access.explain` in the plans** that should offer "Check access" and "Who can see this?": the key starts off; it opens the page `/settings/access-explain`, its link on the members page and the button on a record, each for whoever may manage members. **Put `access.tags` in the plans** that should offer tags on fields and tag rules in roles: it exists since TUI02S05 and starts off; what is published applies whatever the key. Before customers see the screens of track TUI02 a plan needs `org.units` (unit fields), `access.rules` (reaches by unit, colleague and link), `access.tags` (tags), `signin.network` (the page Network) and `audit.log` (the page Audit log).

11.3 (from T10AS15) **`print.templates` and `print.emails` are off for every plan.** New feature keys
   start off: no plan has them until staff give them in the admin app (plans, or an override per
   customer). Until then print templates, previews, the PDF and e-mail templates do not answer.
   - Confirm: you gave the two keys to the plan or customer that should print.
11.4 (from T10AS15) **The T10A screens are built; nothing to do.** The print block screens, the print
   button and its dialog, "My files", the builder starters and the document preview came with track
   TUI10. What is left for you is in "Documents and reports on screen (track TUI10)" at the end.
   - Confirm: nothing to confirm.

11.T05-1 (from T05S16, track T05) **Changing `AUTH_SECRET` signs everyone out and makes every authenticator unusable.** The authenticator secrets are encrypted with it. Change it only if it leaked, and announce it first (`docs/RUNBOOK.md`, "Switch sign-in methods on, and what a secret or domain change breaks").
   - Confirm: you know this before touching the variable.
11.T05-2 (from T05S16, track T05) **Changing `APP_DOMAIN` makes every passkey unusable.** A passkey is bound to `app.<APP_DOMAIN>`. People then sign in with the emailed code or a password and add a passkey again.
   - Confirm: you know this before changing the domain.
11.T09D-1 (from T09DS02, track T09D) **Check the oRPC OpenAPI packages.** Check `@orpc/openapi` and `@orpc/zod` (version, licence, the default route of a procedure without `.route()`) against the oRPC documentation. The build read the installed 1.17.3 packages (both MIT; `dist` of `@orpc/openapi`: `POST` and `/<group>/<name>` by default) but could not reach the documentation.
   - Confirm: the documentation agrees, or the difference is written down.

11.PREVIEW-1 (from the preview repair for main, 22 December 2026) **In a preview, new record types and fields hold no data until you publish them.** The builder's preview still shows your new and changed pages, menus and colours at once. A new field is shown at its place, empty and locked: it can be filled in, sorted and filtered by after you publish it. A new record type shows no records yet. A preview never shows or changes more than the person's current rights allow, whatever the draft says about roles. Nothing to do.
   - Confirm: you know that you publish first to try out a new record type, field or role.

11.5 (from TWEMS06, track TWEM; Claude, no work for you) **After you give the website chat a new key, a visitor who opened the chat in that same moment may have to reload.** Such a page shows "reconnecting" and its messages fail, and are marked as failed, until the page is loaded again, the page restarts the chat, or 12 hours have passed. The browser cannot tell "ended" from "offline" there, and asking for a new session each time would flood the server. If it should end sooner: the server gives the refusal of the website chat a sign the page can read (finding F-TWEM-1), which changes what a stranger's website can learn and needs its own review.
   - Confirm: nothing to do; you know that turning the key ends every visitor's conversation, and that a reload always helps.

11.6 (from T12ES19, track T12E; Claude, no work for you) **A directory token outlives the rights of the
admin who made it** (finding F-T12E-1, T12E-F3). Whether its maker covers every role is asked only when
the token is made; somebody demoted or removed afterwards still knows it and can use it. Repair: revoke
the tokens a member made and no longer covers when they lose a role or are removed. `signin.scim` enters
no plan before it is done. Until then an admin revokes the tokens of an admin who leaves
(`docs/RUNBOOK.md`, "Company sign-on and SCIM (track T12E)").
   - Confirm: nothing to do; the finding is closed by a test before `signin.scim` is put in a plan.

11.T12E-1 (from T12ES19, track T12E; the owner's choice, design part 12, 8) **Decide which plans hold
`signin.sso` and `signin.scim`.** Both start off. `signin.scim` enters no plan before findings T12E-F3
and T12E-F4 are closed (`autobuild/FINDINGS.md`; T12E-F9, the missing fair-use limits, is to be closed
before it too).
   - Confirm: the plans are named, or that no plan holds them yet.

11.T12E-2 (from T12ES19, track T12E) **`TENANT_SECRETS_KEYS` is already required; company sign-on seals
OIDC client secrets with it.** Move it to a key-management service when the first enterprise customer
asks (decision 025).
   - Confirm: you know this; nothing to set now beyond item 5.6b.

11.T09E-1 (from T09ES09, track T09E) The webhook signature was **not checked against the reference package** (`standardwebhooks` on npm): its source was read while planning and nothing of it was run. Check one real delivery with a Standard Webhooks library.
   - Confirm: the library accepts the signature, or you wrote down the difference.

11.TUI06-1 (from TUI06S17a, track TUI06; Claude at go-live, not owner work) **Put the features of the setup and data
screens in the plans** whose customers should see them: `money.entities`, `money.currencies`, `money.packs`, `records.csv`,
`datasources.core`, `imports.scheduled`, with `connectors.core` and a connector (`connectors.http`, for example). The keys
start off. The three settings pages are listed in Settings: `/settings/legal-entities`, `/settings/currencies` and
`/settings/imports`. Connecting an outside account (`connectors.oauth`) was tried with a stand-in only. The
calendar and advertising connectors sign in that way: check "Connect" on the Connections page with the first of them whose
client id and secret are set (12.TSCH2-1 for Google Calendar, 12.TSCH2-2 for Microsoft).
   - Confirm: in a workspace of such a plan, an admin with `customize` sees the company and currencies pages, one with
     `config.edit.workflows` sees the imports page, and a list's import of a file with more than 200 rows shows its
     progress.

## 12. Before the first paying customer

12.1 **Owner: the live secret key, only when the first real customer is to pay** (the Stripe
   account is already verified: charges and payouts enabled, nothing due). Then Claude does the
   rest with it. **Live payment verification.** Repeat item 5.3 in Stripe live mode (live key `sk_live_...`,
   live price with lookup key `standard`, live webhook and its secret), set `PLAN_PRICES_MODE=live` in the
   project `site` in the same hour as the live key in the project `client` (from TWS15; 12.TWS1-2: our own
   site shows the prices of that mode), then make one real signup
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
   - Note (9 December 2026): the Stripe account is in the United States (Vanyre Group LLC); enter
     the address and tax registrations of that account's country, not Sweden (see item 1.9).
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
   - **A representative in the EU** (from TWS15; the **owner** decides and has been asked already, 2 January 2027; nothing to do
     here but to enter the answer). *What the law asks:* a company that is not in the EU but offers goods or services to people
     there, or follows what they do there, must name in writing somebody in one of the EU countries where these people are, to
     whom they and the authorities can turn about their data (GDPR, article 27; free of it are public bodies, and processing
     that is occasional, has no sensitive data on a large scale and is unlikely to be a risk). *The risk without one:* a fine of up to 10 million EUR or 2 % of the year's turnover worldwide,
     whichever is higher (article 83(4)(a)). *Our suggestion:* name a representative service in the EU before our own site is
     open there, and put its name and address into this notice, which has to say them (article 13(1)(a)). Until the owner has
     answered, our own site stays closed for the EU (12.TWS15-1). Read at `https://gdpr-info.eu/art-27-gdpr/`,
     `art-83-gdpr/` and `art-13-gdpr/` on 2 January 2027.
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
   - Status (9 December 2026): set up in Better Stack through its API, all paused until go-live:
     monitors `client-api-health` (https://app.vanyre.ai/api/health) and
     `admin-api-health` (https://admin.vanyre.ai/api/health), every 30 seconds;
     heartbeats `nightly-copy` (24 hours, grace 3 hours) and `restore-check` (32 days); status
     page vanyre-status.betteruptime.com with both monitors. Email alerts are on; phone alerts
     need a paid plan. Left for you at go-live: unpause them; set `BACKUP_HEARTBEAT_URL` and
     `BACKUP_VERIFY_HEARTBEAT_URL` from Better Stack in the hosting environment (secret, never in
     the repository); the custom domain status.vanyre.ai needs a DNS record.
12.13 (from T08AS15) **Local stack and connectors.** Connector calls from a local stack go to the fake unless FAKE_EGRESS_DIR is unset.
   - Note: `pnpm dev:stack` always sets FAKE_EGRESS_DIR (default `.tmp/egress-<target>`), so its calls never leave the machine; only an API started on its own without FAKE_EGRESS_DIR calls outside hosts.
12.14 (from T08AS15) **Fixed outbound address.** Workflow and connector calls leave from the hosting provider's shared addresses; a customer that allow-lists caller addresses needs a fixed outbound address (a paid hosting option), not built.
   - (from T01C) Create the monitors of `tools/uptime/monitors.json` (`docs/RUNBOOK.md`, "Uptime from
     outside") and put the two heartbeat addresses (`BACKUP_HEARTBEAT_URL` and
     `BACKUP_VERIFY_HEARTBEAT_URL`) into the nightly job.
   - (from T11C) Once the monitors exist, set their ids as `BETTERSTACK_MONITOR_IDS` with the API
     token as `BETTERSTACK_API_TOKEN` in the admin project (item 5.2); until then staff type each
     month's figure on the page Service credits.
- [x] Autobuild could not build step T11CS07a "Acceptance with a like-for-like K3 start reading": its builder reported BLOCKED again after a rescue. K1: 0 leaks over 361 cases (start 0); pass. Left out because they depend on it: T11CS08. Brief: autobuild/steps/T11CS07a.md. Its partial work is saved as autobuild/failed/T11CS07a.patch (apply with "git apply"). Resolved: rerun as T11CS07b with the corrected check.
12.13b **Give customers the calendar.** The calendar block is built but off for everyone. To
   give it to customers, add the key `calendar.view` to the standard plan, or grant it to one
   customer in the admin app. Printing a calendar needs `records.pdf` as well.
   - Confirm: a customer with the key sees the `calendar` block on a page; one without it sees nothing.
12.14b (from T14R) **ECB reference-rate terms.** Read the ECB's terms for its reference rates. They are published for information; the product labels them "ECB reference rate" and lets every tenant enter its own rate. Decide whether that is enough.
12.15 (from T07AS15) **Sender of notification emails.** Notification emails use the platform's sender until part 9 adds sending from the tenant's domain. Corrected at the T07A merge of main: part 9 is merged, and notification and digest emails are now tenant mail, not platform mail. They go from the workspace's verified sender, else the fallback `"<workspace> via <PLATFORM_NAME>"` at `FALLBACK_EMAIL_DOMAIN` (`packages/server/src/email/sender.ts`). Each has its row in the workspace's email log, a suppressed address gets none (the notification ends `skipped`), and each sent one counts as the workspace's `emails_sent`. Nothing is left to decide here beyond the sender settings of part 9.

12.16 (T15D) **Write-once storage for posted invoice files (owner switches it on).** S3 Object Lock in
   compliance mode, 10 years retention. Object keys are `t/<tenant id>/<file id>` with no folder for
   documents, so files of kind `document` need a bucket of their own; when you have made it with Object Lock
   on, Claude does the code change. Until then the app never deletes or replaces such a file.
   - Confirm: the bucket shows Object Lock in compliance mode with a retention of 10 years.

12.T04-1 (from T04S26, part 4) **Plan values of part 4.** Decide the plan values of
   `config.objects`, `config.rolesPerItem`, `config.pageNodes`, `config.navDepth` and which plans
   get `builder.role_apps`, `builder.role_preview`, `builder.theme`. Until then the defaults
   (5000, 500, 2000, 8) apply and the three keys are off for every plan. The admin app sets
   them only per customer (the tenant's plan tab: feature and limit overrides); values for a
   whole plan go into `platform.plans.limits` and `platform.plan_features`: SQL statements
   Claude Code writes, run as `erp_admin` in the Neon SQL editor (as item 6.3), because
   `pnpm seed:platform` keeps an existing plan's limits.
   - Confirm: the plan tab of a tenant on each plan lists the four `config.*` limits with the
     values decided and the three feature keys on or off as decided.

- [x] (Resolved at the closing of track T02A, 8 December 2026: after main was merged, the acceptance suites pass with `pnpm accept:run --only`, the a11y scans and K3 pass, and T02AS21 was built; see autobuild/archive/T02A/reports/merge-main.md and T02AS21.md.) Autobuild could not build step T02AS20b "Acceptance: run and record": its builder reported BLOCKED again after a rescue. Form: the runner has no `--only` (`grep -c -e "--only" tools/accept/run.mjs` gives 0), so the commands were run themselves, in the brief's order. Logs are in `/home/user/System_infra/.tmp/acc/`. Postgres was started with `pg_ctlcluster 16 main start` (already running). Left out because they depend on it: T02AS21. Brief: autobuild/steps/T02AS20b.md. Its partial work is saved as autobuild/failed/T02AS20b.patch (apply with "git apply").
- [x] (Resolved by the replan of 10 December 2026: T02BS21c re-applied the parked work, T02BS21g compared K5 with main on this machine, T02BS21h ran the acceptance; see autobuild/reports/T02BS21c.md, T02BS21g.md and T02BS21h.md.) Autobuild could not build step T02BS21a "K6 navigation against main on this machine": it failed every attempt and its one rescue. Last failure: "! grep -qF '<K6 bound, T02BS21a>' autobuild/steps/T02BS21b.md && grep -qF 'K6 acceptance bound' autobuild/steps/T02BS21b.md" exited with code 1 (twice in a row). Last output: Left out because they depend on it: T02BS21b, T02BS22. Brief: autobuild/steps/T02BS21a.md. Its partial work is saved as autobuild/failed/T02BS21a.patch (apply with "git apply").
- [x] (Resolved by the replan of 10 December 2026: T02BS21c re-applied the parked work, T02BS21g compared K5 with main on this machine, T02BS21h ran the acceptance; see autobuild/reports/T02BS21c.md, T02BS21g.md and T02BS21h.md.) Autobuild could not build step T02BS21f "Acceptance: run and record": its builder reported BLOCKED again after a rescue. Blocked on K5: the signup time is above the brief's bound of 4.5 s in both runs of `pnpm kpi:k5`. Command 1 to command 4 and the K6 and K7 readings are green. Per the red-command rule the list stopped after the second K5 run, so command 6 was not run in this step (see below). Left out because they depend on it: T02BS22b. Brief: autobuild/steps/T02BS21f.md. Its partial work is saved as autobuild/failed/T02BS21f.patch (apply with "git apply").

12.T09C-1 (from T09CS15, track T09C) **Ask Resend about reputation (E2).** Ask Resend whether a tenant
   domain's sending reputation is kept apart from the others on one account (`docs/OPEN_QUESTIONS.md`,
   E2). If not, plan the switch of `EmailProvider` to Amazon SES. Check the account's request rate
   limit and raise it before many tenants send.
   - Confirm: you have Resend's answer in writing, and the rate limit is raised if needed.
12.T09C-2 (from T09CS15, track T09C) **Resend's domain count.** Resend's Scale plan holds 1,000 domains,
   then $20 a month per 100 more: watch the count on the staff Email page; after deleting tenants
   run `pnpm email:orphans --remove` (`docs/RUNBOOK.md`, "Orphan domains at the email provider").
   - Confirm: the count on the staff Email page is well under the plan's domains.
12.T03-1 (from T03) **Move the old logos to the bucket**, once, after item 5.T03-1 is live: `pnpm files:move-logos`
   (with the production database variables of item 5.1 and the bucket variables of item 5.T03-1 set in the
   shell; `pnpm files:move-logos --target <target>` runs it against a local database, one of
   `dev`, `test`, `split`, `e2e`, `perf`). Waits for the AWS keys. It copies every existing logo, can be
   run again and deletes nothing; steps and checks: `docs/RUNBOOK.md`, "Move old logos to the object
   store". Not verified against a hosted database.
   - Confirm: the last line says `files:move-logos ok (s3)`, a second run says `0 moved`, and a logo URL still shows the logo.
12.T03-2 (from T03) **Decide which plan gets `records.history` and `files.attachments`**, and add the keys to
   that plan in `tools/seed/platform.mjs` (or grant them to one customer in the admin app, item
   12.13). Both start off. `records.history` can be given at once. Switch `files.attachments` on only
   after the bucket variables (item 5.T03-1), GuardDuty (item 2.13) and the Content Security Policy
   (item 9.T03-2) are done, and only once the attachment screens exist: they are left out of this build
   (`autobuild/UI_DEFERRED.md`) and are built from your mockups. The key `records.relations` of the
   design was not added; it comes with the block that needs it.
   - Confirm: a customer with the key calls `records.history` and gets entries; one without it gets a refusal.
12.T03-3 (from T03) **Decide whether the bought download domain goes in front of the bucket** (a CDN with
   signed links). Until then download links point at the bucket's own host
   (`<bucket>.s3.eu-central-1.amazonaws.com`), which is not the app's domain, and carry no
   `X-Content-Type-Options` (item 9.T03-3).
   - Confirm: your decision is written in `docs/DECISIONS.md`.
12.T03-4 (from T03) **After the release that carries track T03, run `pnpm db:online`** (after `pnpm db:migrate`,
   `docs/RUNBOOK.md`, "Run migrations and online steps"). It runs the steps `0300_record_versions`
   (fills the history from the audit log) and `0301_record_links` (writes the link rows of existing
   references). They can be stopped and run again. Until `0300` has run, a record's older versions
   have no history and a save from an older tab is refused as before instead of merged.
   - Confirm: the command ends without an error and a second run changes nothing.
12.TRST1-1 (from TRST1, design part 38) **Restore one tenant, live on Neon.** Done by Claude at
   go-live with the stored `NEON_API_KEY` (`docs/ACCOUNTS.md`), not by you, once track TRST1 is
   merged and the database is live. In the admin project and the staff worker set
   `RESTORE_SOURCE=neon` and `NEON_PROJECT_ID=rough-pine-19978355` (the key is already shared
   there), redeploy, then run the skipped live check
   `NEON_API_KEY=… NEON_PROJECT_ID=rough-pine-19978355 pnpm test packages/server-admin/test/live/restore-neon.live.test.ts`:
   it makes a branch at a time ten minutes ago, opens it read only, runs a dry run of tenant number
   one, and deletes the branch. How far back a restore can go is the Neon plan's history window:
   the Scale plan of item 2.2 decides it; a restore further back is refused `at_too_old`.
   - Confirm: the test passes and no branch named `erp-restore-…` is left in the Neon console.
   - The command built (TRST1S04, the dry run added by TRST1S11a): `NEON_API_KEY=… NEON_PROJECT_ID=rough-pine-19978355 pnpm test:live restore-neon`, with the admin platform and tenant database URLs of that project in the environment (their host is replaced by the branch endpoint's); the dry run is of the oldest tenant, requested by the first staff owner.
12.T11F-1 (from T11FS17, track T11F) **Tenant export from a Neon branch, live.** Done by Claude at go-live with the stored `NEON_API_KEY` (`docs/ACCOUNTS.md`), not by you, once track T11F is merged, the database is live and the bucket of item 2.T11F-1 exists. In the admin project and the staff worker set `NEON_PROJECT_ID=rough-pine-19978355`; check the branch, endpoint, operation and delete calls of `packages/server-admin/src/restore/neon.ts` (the export uses TRST1's Neon source) against Neon's API documentation; then run a staff export of tenant number one.
   - Confirm: its `manifest.json` says `snapshot: branch`, and no branch named `erp-export-…` is left in the Neon console.
12.T11F-2 (from chain-f-lifecycle-1; staff, whenever a customer closes their account) **Closed accounts: delete them by hand once their day has passed, and leave the automatic deletion off.** The day is "Kept until" on the customer's page in the staff app (tab Billing): for a customer at least 90 days after the closing or the last day he paid for, whichever is later; for a trial that never paid at least 30 days after the closing. A customer whose subscription ended is only shut and not in the list of closed ones: `docs/RUNBOOK.md`, "A workspace whose subscription ended", lists them. Note "Kept until" before you close such a one, for closing begins the days anew, and look right before it that he has not bought a plan again. After the release no account is deleted by itself, and nothing reminds you. For each closed account ask the customer whether they wrote invoices or other documents here that the law makes them keep, and look for them. None: delete the account by hand once that day has passed (`docs/RUNBOOK.md`, "Delete one tenant"); by hand nothing checks the day. Some, or not sure: keep the account (`docs/OPEN_QUESTIONS.md`, C11F-1). **Do not switch on `lifecycle.auto_delete` for any account:** the check that leaves alone an account with an invoice posted in the app is built, but not yet reviewed, and it does not recognise invoices a customer keeps as ordinary records of a type of its own. A deletion by hand removes those; the invoices posted in the app it keeps for at least 7 years, apart from the account. When the law of the customer's country asks for more years, set them **before** you delete (`auditKeepYears` of `lifecycle.setRetention`): afterwards nothing changes them. Please ask the lawyer or the accountant once which countries that are. Once the check is reviewed the switch may be set for single accounts you have checked, **never for a plan**. Steps for then: `docs/RUNBOOK.md`, "Automatic deletion of closed tenants, and how to hold it".
   - Confirm: in the staff app no plan and no account has `lifecycle.auto_delete` on.
12.T07C-1 (from T07CS08; Claude at go-live, not owner work) **Put `records.comments` in the plans**: the key starts off and is in no plan; Claude adds it at go-live as a staff-app setting (owner rule: the owner gives only keys and the spending yes); the screens stand since TUI09.
12.T07C-1 (from T07CS08) **Decide which plans hold `records.comments`**: the key starts off and is in no plan.
   Add it to a plan in `tools/seed/platform.mjs` (or grant it to one customer in the admin app, item
   12.13). Mention and reply notifications also need `notifications.inbox` (item 1, the T07A line).
   The timeline block and its composer are not built yet (`autobuild/UI_DEFERRED.md`), so until then
   comments are reachable over the API only.
   - Confirm: a customer with the key calls `comments.list` on a record they can open and gets an answer; one without it gets `NOT_FOUND`.
12.T05-1 (from T05S16, track T05) **Switch the sign-in methods on.** Set `SIGNIN_METHODS=password,passkey,totp,google,microsoft` in the client project (item 5.T05-1) after `pnpm signin:rules --methods password,passkey,totp,google,microsoft` exits 0, redeploy, then give tenant number one the feature keys `signin.methods` and `signin.policy` in the admin app, try every method (item 9.T05-1, 9.T05-2, and a passkey on a phone and a laptop), then add the keys to the plans that should have them. New keys start off. Do not switch `totp` on before the second-factor page is live. With the key `signin.policy` a customer's administrator can REQUIRE a second step at sign-in (an authenticator app or a passkey) for everybody in the workspace, so give that key to a customer only once the version that is live has the pages for new backup codes and for a forgotten password. Both are built: new codes under "Account security", a forgotten password from the sign-in page. Good to know before a customer requires it: the workspace can then not accept Google or Microsoft; nobody is warned when their backup codes run out; and who has lost both the phone and the codes is helped by your staff, in the admin app, with "Remove authenticator" at that member. Never remove `totp` from `SIGNIN_METHODS` afterwards once anyone has enrolled (`docs/RUNBOOK.md`).
   - Confirm: you signed in with each method on tenant number one, on the sign-in page.

- Before live updates are switched on: run `pnpm kpi:feed --gate` against staging, then add `changes.feed` to the plans in the admin app (Plans).

12.T07D-1 (from T07DS17; Claude at go-live, not owner work) **Put `records.formulas` in the plans**: the key starts off and is in no plan; Claude adds it at go-live as a staff-app setting (owner rule: the owner gives only keys and the spending yes).
   Add it to a plan in `tools/seed/platform.mjs` (or grant it to one customer in the admin app, item
   12.13). The formula editor and the builder forms are not built yet (`autobuild/UI_DEFERRED.md`),
   so until then formulas are edited through the configuration draft API. Reading computed values
   (`formulas.plans`, `records.computed`) does not need the key.
   - Confirm: a customer with the key adds a computed field through `builder.draftApply` and publishes; one without it gets `feature_off`.
12.TSCHS06-1 (from TSCHS06) **Calendly live check**: a Calendly account and a personal access token (Calendly, Integrations, API and webhooks) in `CALENDLY_LIVE_TOKEN`, then `pnpm test:live schedule-calendly`.
   - Confirm: the test passes (it calls `current_user` and `event_types`).
   - The connector's request and answer shapes were not checked against Calendly's documentation (it was not reachable during the build); this test is the first proof against the real API.
12.TSCH2-1 (from TSCH2S02, track TSCH2) **Google Calendar: the OAuth app and the live check.** In Google Cloud: switch on the Google Calendar API, add the scopes `https://www.googleapis.com/auth/calendar.calendarlist.readonly` and `https://www.googleapis.com/auth/calendar.events` to the consent screen, and make an OAuth client of type web application with the redirect address `https://app.<APP_DOMAIN>/api/connections/oauth/callback`. Set its id and secret as `OAUTH_GOOGLE_CLIENT_ID` and `OAUTH_GOOGLE_CLIENT_SECRET` in the client project and on the worker host (not the `GOOGLE_CLIENT_ID` pair of the member sign-in, item 5.T05-1). Publish the consent screen before tenants connect: while it is in "Testing", Google ends each sign-in after 7 days. Then run `GOOGLE_CALENDAR_LIVE_TOKEN=… pnpm test:live schedule-google` with an access token of a test account for both scopes.
   - Confirm: the test passes (it lists the calendars and reads a week of busy times; it writes nothing). Without the two variables everything runs as before and a sign-in is refused with `oauth_not_configured`.
   - Checked in the build against Google's documentation (TSCH2S02): the API methods, parameters, event id rules and OAuth URLs; not found there, and not proven by the live check: the 409, 404 and 410 answers of a repeated insert and of a delete. Run the live check with `pnpm test:live schedule-google`.
12.TSCH2-2 (from TSCH2S03, track TSCH2) **Microsoft (Outlook) Calendar: the app registration and the live check.** In Microsoft Entra, register an app for accounts in any organisation and personal Microsoft accounts, with the delegated permissions `offline_access` and `Calendars.ReadWrite`, a web redirect address `https://app.<APP_DOMAIN>/api/connections/oauth/callback` and a client secret. Set the application id and the secret as `OAUTH_MICROSOFT_CLIENT_ID` and `OAUTH_MICROSOFT_CLIENT_SECRET` in the client project and on the worker host (not the `MICROSOFT_CLIENT_ID` pair of the member sign-in). Note the day the secret expires. Then run `MICROSOFT_CALENDAR_LIVE_TOKEN=… pnpm test:live schedule-microsoft` with an access token of a test account.
   - Confirm: the test passes (it lists the calendars and reads a week of busy times; it writes nothing). Without the two variables everything runs as before and a sign-in is refused with `oauth_not_configured`.
   - Not proven by Microsoft's documentation, and the live check only reads: what Graph answers to a second create with the same `transactionId` (built: it answers the first event; another answer, such as an error, stops that booking's event with its code), and whether an all-day event asked for in UTC comes back shifted. With the test account, create one event twice and read one all-day event before the first tenant connects.
   - Checked in the build against Microsoft's documentation (TSCH2S03): the calendar, event, paging and sign-in requests; the narrower scope list of F-3731 was not re-read there. Run the live check with `pnpm test:live schedule-microsoft`.
   - With the same test account, also try (the live check only reads): what a second create with the same `transactionId` answers, and one delete in a calendar shared by someone else (`/me/events/{id}` may answer 404 there and leave the event).
12.TSCH2-3 (from TSCH2S10, track TSCH2) **Try the booking conversation with the real model.** It was proven with scripted models only. Before `inbox.ai.reply` and `schedule.core` are switched on together for a tenant, run one conversation with the real model: ask for a time, pick one in a later message (the model must call `offer_times` again before `book_meeting`), then cancel.
   - Confirm: the booking appears after the pick and is gone after the cancel.
12.TSCH2-4 (Claude, before `inbox.ai.reply` and `schedule.core` are switched on together for a tenant with an email channel; nothing for the owner) **Look at one real mail from a Google and one from a Microsoft mailbox, then add the entry.** Send one mail from another provider to each mailbox and read its raw headers as the inbox gets them: the provider's own `Authentication-Results` must stand on top, also of a mail that brings one of the sender's own, with `dmarc=pass` and `header.from`. Google: compare it with the form in `RECEIVERS` (`packages/server/src/inbox/email/sender-proof.ts`). Microsoft: only when it stamps every message, also one through a connector or gateway, take `off` out of its entry. Until then a Microsoft mailbox proves no sender and its customers get no booking tools by email. **And for both, decided on 31 December 2026:** the two features stay off together for a tenant with an email channel, Google's too, until the inbox checks an email's signature itself (the proposal at the end of `docs/design/part-36.md`); the look at real mail alone does not open them.
   - Confirm: the two headers stand as cases in `packages/server/test/inbox/email/sender-proof.test.ts`.
- [x] (done 18 Dec 2026: TDSNS14b was blocked only by a shallow checkout; the track session fetched the full history and TDSNS14c ran the same acceptance green, `autobuild/archive/TDSN/reports/TDSNS14c.md`) Autobuild could not build step TDSNS14b "Acceptance of track TDSN (after the warm-start repair of TDSNS14a): verify, the browser suite unchanged and green, K1, K2, K6, K4, the design KPIs and QDSN.8, the documents, the build report section": its builder reported BLOCKED again after a rescue. One check of the step fails here for a reason outside the step: `node tools/checks/frozen.mjs --reviewed` (check 2). Everything else I ran passes. Brief: autobuild/steps/TDSNS14b.md. Its partial work is saved as autobuild/failed/TDSNS14b.patch (apply with "git apply").
- [x] (Resolved 18 December 2026: TKNWS12b replaced this step with the two diff checks measured from the merge base, and passed; see docs/DECISIONS.md "TKNW rescue of TKNWS12". Nothing for the owner to do.) Autobuild could not build step TKNWS12 "Acceptance": it failed every attempt and its one rescue. Last failure: "test -z "$(git diff --stat origin/main -- e2e apps packages/blocks packages/blocks-staff packages/ui packages/builder)"" exited with code 1 (twice in a row). Last output: Left out because they depend on it: TKNWS13. Brief: autobuild/steps/TKNWS12.md. Its partial work is saved as autobuild/failed/TKNWS12.patch (apply with "git apply").
12.T06C-1 (from T06C, design part 6 section 8) **Request limits count per API process.** When a Redis account exists, add a `RateStore` for it (`packages/server/src/limits/rate.ts`). Until then each API process keeps its own buckets (`memoryRateStore`), so with several processes a tenant gets the limit once per process. The limits of sign-ups (TUI08S14) are counted by the same store, so they are per process too. For an offer with a code give the code at least 8 characters, a `maxUses` and an end date.
   - Confirm: two API processes given the same store refuse the request after `rate.user` together, not each.
12.T06C-2 (from T06C, design part 6 section 8; Claude at go-live with the hosting account of `docs/ACCOUNTS.md`, not owner work) **In the host's firewall add a rate limit per network address** on `/api/*` (1,200 a minute) and on `/api/auth/*` (60 a minute). The build has no limit per address in front of the tenant routes, so one address can use up a tenant's `rate.tenant` bucket.
   - Confirm: from one address, request 1,300 times a minute to `/api/rpc/me/get` and see the host refuse beyond 1,200.
12.T06C-3 (from T06CS11a review; owner decision, before `LIMITS_ENFORCE=1`) **Decide whether the front door may count whole requests against `db.concurrent`.** In `enforce` the front door (`packages/server/src/limits/front-door.ts`) caps a tenant's requests in flight at its `db.concurrent` (default 4), and a request holds its place while it waits on outside services too (an AI call, the object store, a connector), not only while it uses the database. A tenant with more than 4 slow requests at once then waits up to 2 s and gets `429 TENANT_BUSY`. The default built: keep it so, and raise `db.concurrent` for tenants that need more (RUNBOOK "Tenant limits"). The alternative is a code change: release the place while a request waits on an outside service. The assistant (track TAS1) is a reason to settle this before `LIMITS_ENFORCE=1`: each of its turns holds a place while the model thinks, so with four turns at work the tenant's fifth request, also the one that cancels a turn, waits 2 s and gets `429 TENANT_BUSY`.
   - Confirm: from one address, send 1,300 `POST` requests a minute to `/api/rpc/me/get` and see the host refuse beyond 1,200.
12.T06C-3 (from T06CS11a review; owner decision, before `LIMITS_ENFORCE=1`) **Decide whether the front door may count whole requests against `db.concurrent`.** In `enforce` the front door (`packages/server/src/limits/front-door.ts`) caps a tenant's requests in flight at its `db.concurrent` (default 4), and a request holds its place while it waits on outside services too (an AI call, the object store, a connector), not only while it uses the database. A tenant with more than 4 slow requests at once then waits up to 2 s and gets `429 TENANT_BUSY`. The default built: keep it so, and raise `db.concurrent` for tenants that need more (RUNBOOK "Tenant limits"). The alternative is a code change: release the place while a request waits on an outside service.
   - Confirm: the decision is a `- OWNER:` line of `docs/DECISIONS.md`.
12.T06C-4 (from T06C, before `LIMITS_ENFORCE=1`) **Build the import dialog first.** Before setting `LIMITS_ENFORCE=1`: the import dialog of `autobuild/UI_DEFERRED.md` (track T06C) must call `records.importStart`; until then an import of more than 200 rows from the existing dialog would be refused. When it is built, also let `records.importStart` and `records.importStatus` report the columns of computed fields the import dropped: today only `records.importCsv` names them in `notices` (the value is dropped on every path, but the importer of a large file is not told; adding `notices` there is a contract change).
   - Confirm: in `enforce`, the dialog imports a file of 1,000 rows through `records.importStart` and shows its progress.
12.T06C-5 (from T06C, design part 6 section 8) **Two weeks after release: open admin → Limits, raise limits for tenants that are over for good reason, then set `LIMITS_ENFORCE=1`.** (The portal project too: "Portals", item 8.) Until the staff route is built (`autobuild/UI_DEFERRED.md`), read the same rows with the staff procedure `limits.report { days: 14 }` and raise a limit with `overrides.setLimit` (RUNBOOK "Tenant limits"). Read `over.db.concurrent` with care: in `observe` one request that would have waited can be counted twice, once by the front door and once by the database cap, so it overstates how often a tenant would have waited. Do 12.T06C-3 and 12.T06C-4 first.
   - Confirm: `LIMITS_ENFORCE=1` is set in the client API, worker and portal projects, and `limits.status` of a tenant answers `mode: "enforce"`.
- [ ] Autobuild could not build step T06CS11b "Acceptance: run the track's commands and record the readings": its builder reported BLOCKED again after a rescue. Two readings are worse than the start by the tolerance, though every target is met: K3 compare (command 3) and K5 (command 4). All else passed. Nothing was repaired (protected). Start = 363f031ce3807478308a9b669b12726fc52d312c (parent of the "T06C: plan" commit). Left out because they depend on it: T06CS12. Brief: autobuild/steps/T06CS11b.md. Its partial work is saved as autobuild/failed/T06CS11b.patch (apply with "git apply").
   - Closed at the track's closing (owner, 18 December 2026: a step stopped only by timing is closed with a note): every target was met; the documents of T06CS12 were written and K3, K5, K6 and K7 were measured again against main (`docs/BUILD_REPORT.md`, "Final build, track T06C"). The paths above are now under `autobuild/archive/T06C/`.

12.T12F-1 (from T12F; Claude at go-live, not owner work) **Confirm on Vercel that `x-forwarded-for` is overwritten with the client's address** (written from memory): send a request with a made-up `x-forwarded-for` and compare the `address` of `signin.networkGet` (on a test workspace with the key `signin.network` on; without it the call answers `NOT_FOUND`) with your public address; do it once more through one custom domain that is proxied, to see which address arrives. The sign-in limits take the same entry (chain F repairs 3): from one client, ask for six codes for six addresses of your own at `app.` and again at `admin.` (there for staff addresses), each request with another made-up `x-forwarded-for`; right after the refusal ask once more from a second network (a phone without the Wi-Fi).
   - Confirm: the made-up value never shows, the sixth code request answers 429 on both hosts, and the one from the second network answers 200 (a 429 there means everybody counts as one client: `TRUSTED_PROXY_HOPS` is wrong); what a proxied domain shows is written under `docs/RUNBOOK.md`, "Network allow-lists (track T12F)".
12.T12F-2 (from T12F; owner's choice) **Decide which plans hold `signin.network`** (network allow-lists). Until then no plan does. The key lists the page Network in Settings and lets its list be changed.
   - Confirm: the decision is a `- OWNER:` line of `docs/DECISIONS.md`.

## Portals

Track T20A (design `docs/design/part-20.md`, section 8; line 4 belongs to T20E). The provider details
below (wildcard domains need the provider's name servers; a project accepts a wildcard of a
subdomain) are from memory: **not verified**, the build reaches only npm and GitHub.

1. **Create the hosting project `portal`** from `apps/portal` (region Frankfurt) with the client
   project's database settings, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_DOMAIN`, `TENANT_DOMAIN`,
   `SENTRY_DSN` and `PORTAL_DOMAIN=portal.<tenant-domain>` (or leave `PORTAL_DOMAIN` unset: the default
   is the same). A value under `APP_DOMAIN` that is not under the tenant domain is refused in
   production (`portalDomainProblem()`), so do not use `portal.<app domain>` when the two differ.
   Set `TRUSTED_PROXY_HOPS` and `CLIENT_IP_HEADER` as on the client project: the portal limits sign-in
   codes by network, and a wrong value makes all visitors one network.
   - Confirm: `https://acme.portal.<tenant-domain>/api/health` answers 200.
   - For the screens (track TUI23): the project is made from `apps/portal` with the settings above and builds
     as `apps/portal/vercel.json` says; the screens need no new variable. It then has to be deployed, which
     `ci.yml` does not do today: a task of Claude, once the project exists, is to add a job step like those of
     the client and the staff console, with the project's id as a secret. Until then nobody outside sees a
     portal, whatever a company switches on.
2. **Add the wildcard domain `*.portal.<tenant-domain>`** to that project (DNS of the tenant domain
   must allow it; not verified).
   - Confirm: `https://acme.portal.<tenant-domain>/api/portal/bootstrap` answers 200 once tenant
     one's portal is on, and `https://acme.portal.<tenant-domain>/` shows the sign-in page.
3. **Set `PORTAL_DOMAIN` on the client project too** (invitation links), to the same value.
4. **T20E: set `HOSTING_PORTAL_PROJECT_ID`** (the portal project's id) on the client project. A custom
   portal name is a custom domain of the portal project (a name on a second project of the same team: not
   verified). `HOSTING_API_TOKEN` stays the client project's existing token.
   - Confirm: with the feature `portal.domains` on for tenant one, `portalDomains.request` for a scratch
     name no longer answers `NOT_FOUND` (it does while the variable is unset), and the name appears among
     the portal project's domains.
5. **Switch on for tenant one first**: the features `portal`, then `portal.links`, then `portal.domains`
   (`overrides.setFeature`); add them to a plan when ready (prices are the owner's, C10).
   - Confirm: tenant one's admin can switch the portal on at Settings, "Customer portal" (`/settings/portal`),
     and sees "Public links" (`/settings/portal/links`) and "Portal address" (`/settings/portal/domain`).
6. **Live check:** `LIVE_EMAIL_TO=<your address> RESEND_API_KEY=… pnpm test:live portal` sends one real
   code email.
   - Confirm: the test passes and the email arrives.
7. **T20B: set the client project's file variables on the portal project too** (`FILES_S3_BUCKET`,
   `FILES_S3_REGION`, `FILES_S3_ACCESS_KEY_ID`, `FILES_S3_SECRET_ACCESS_KEY`; read access is enough, the
   portal only signs downloads) before a tenant shows files in its portal. Without them the portal starts and
   lists files, and a download answers `files_not_configured`.
   - Confirm: on tenant one's portal, `portal.files.download` of a clean file answers a link that downloads it.
8. **T20C: when `LIMITS_ENFORCE=1` is set (12.T06C-5), set it on the portal project too** (a process of
   its own) and redeploy.
   - Confirm: more than 120 requests in a minute of one portal user answer 429 with `Retry-After`.
9. **Keeper repairs 16 (Claude, when the project is set up): a secret for the portal's sign-out.** The project holds
   none today, so its sign-out cannot tell a made-up session token from a real one without reading the company's
   database, and counts 60 sign-outs a minute for each address; a session its process has not read in the last five
   minutes can be held up by that count (the page then says that it is not sure). With a secret in this project
   (generated like `AUTH_SECRET`, a value of its own) the tokens can be signed and no real sign-out is counted
   (`portalSignOutLimit` in `packages/server/src/portal/routes/signin.ts`; `docs/THREAT_MODEL.md`).
   - Confirm: after the change, a sign-out with a valid session answers 200 behind an address that used up the count.
- [x] Step T20AS17 (documents) was closed at track closing as done: its documents were re-applied from autobuild/failed/T20AS17.patch; every document check passed and `pnpm verify` exited 0 (950-1010 s on the build machine, over the 900 s step gate only; owner rule of 18 December 2026).

## AI adapter, EU route, evaluation (track T13C)

- Check MODEL_PRICES in packages/server/src/ai/prices.ts against https://platform.claude.com/docs/en/about-claude/pricing (cache read and write) with the first live evaluation (T13C).
- [ ] Autobuild could not build step T13CS10 "Acceptance of track T13C: browser suite untouched, no migration, reviews applied, owner rules, adapter checks, suites, evaluation set, accept:run, K3 to K7 not worse": its builder reported BLOCKED again after a rescue. # T13CS10 report: acceptance of track T13C (attempt 3) Brief: autobuild/steps/T13CS10.md. Its partial work is saved as autobuild/failed/T13CS10.patch (apply with "git apply").
  - T13C closing (18 December 2026): the acceptance commands of T13CS10 were run after the two merges of main instead: `pnpm verify` exit 0 (975–1,026 s on the 4-CPU build container, main's own suite runs ~1,090 s there), `pnpm test:e2e` 184 passed, test:a11y 29 passed, check:selftest, frozen and e2e-gate reviewed, K1 0 leaks, K2 100 %, KX1/KX2 100 %, K3/K5/K6/K7 not worse (`autobuild/archive/T13C/reports/`). Open only: verify under 1,000 s on this machine size.

T13C (AI adapter, EU route, evaluation):
- After 5.5 (AI key): run `pnpm ai:eval --task chat --live --models default --efforts high,medium --repeat 3` and commit the report under `docs/ai-eval/`; then `pnpm test:live` (the AI live tests).
- After the AI key: run `pnpm ai:eval --task workflow.step --live --models default --efforts high --repeat 3`, commit the report under `docs/ai-eval/`, and check that its `p95Seconds` stays under 15 s (the step job's time on its last attempt); above that, ask for a cheaper setting of the task only with a report that shows it as good.
- After 5.5 (AI key), builder help (T13E): run `pnpm ai:eval --task builder.propose --live --models default --efforts high,medium --repeat 3` and commit the report under `docs/ai-eval/`.
- For a customer that needs EU-only AI: enable Claude models on Amazon Bedrock in eu-central-1, create an access key limited to `bedrock:InvokeModel`, set `AI_BEDROCK_REGION`, `AI_BEDROCK_MODEL`, `AI_BEDROCK_ACCESS_KEY_ID`, `AI_BEDROCK_SECRET_ACCESS_KEY` (and, optional, `AI_BEDROCK_FALLBACK_MODEL`), run `pnpm test:live` (the Bedrock case), then switch `ai.route_eu` on for that tenant.

## Country pack: United States (track T14U)

No account is needed. The US pack is data in `packages/country-packs/packs/us/`; its `pack.json` has `checkedOn` 2026-12-21 (version `2026-12-21.5`). Where a source could not be read, the value stays and its `sources` entry says `from memory`. Check the facts written from memory first (T14US08 report).

- A US accountant checks the chart `packages/country-packs/packs/us/chart.json` (checked on 2026-12-21 by the builder only): the accounts and their names, the report lines (including 8300 and 8800 as financial income and expense), and the input-VAT account 1350, which is left unused in the US. The chart layout is from memory.
- A US accountant checks the nexus table in `packages/country-packs/packs/us/tax.json` (`checkedOn` 2026-12-21): each state's current threshold, count, period and measure. All start days, every row before the one in force in 2026, every period and every measure are from memory; amounts were only compared with the npm package `@classytic/us-tax` 0.1.1. Least sure: KY 2026-08-01 (count dropped), PR's row, AR's `taxable` measure, CO 2019-04-01, ND 2019-01-01, WA 2020-01-01, MN 2018-10-01, the "exceeds" against "at least" split. The same person checks the Stripe product tax codes in that file (five codes, read in the npm copy of Stripe's list, not on docs.stripe.com).
- A US accountant checks the Form 1099-NEC threshold of the current year in `packages/country-packs/packs/us/reports.json` (`checkedOn` 2026-12-21): 60000 minor units from 2020 and 200000 from 1 January 2026 (Pub. L. 119-21), both from memory (irs.gov was not reachable). From 2027 on, add each year's inflation-adjusted threshold as a new dated row of `us-1099-nec` (`validFrom` 1 January of that year) and raise the pack's `version`.
- Published values that differ from the pack's, for a decision (T14US08 `Facts differing:`): Stripe's `txcd_10103000` is "Software as a service (SaaS) - personal use" (business use is `txcd_10103001`) and `txcd_10201000` is "Video Games - downloaded - non subscription - with permanent rights" (Stripe has no general digital goods code); design P7's codes are kept. `@classytic/us-tax` gives `gross` for GA, PA and WA where the pack keeps retail (GA), gross (PA) and retail from 2020 (WA). No other differing value was found.
- Facts written from memory, to check first: the five states without state sales tax (AK, DE, MT, NH, OR); the sales tax regime, codes and exemption wording (`tax.json`); the nexus start days, earlier rows, periods and measures listed above; the usual small-business chart layout and names (`chart.json`); the $600 and $2,000 thresholds and 2020 as the first tax year (`reports.json`). After a correction, raise the pack's `version` and `checkedOn` in `pack.json` and run `pnpm test packages/country-packs`.
- [x] T13FS04 (acceptance of track T13F) was blocked by the run tool only because the merge of main into the branch fell inside its diff window (main's files counted as the step's); its acceptance passed, and the closing ran it again on the merged branch (21 December 2026, docs/DECISIONS.md "T13F closing"). Nothing for the owner to do.

## Legal entities, currencies and rates (track T14E)

- [ ] Autobuild could not build step T14ES13b "Acceptance run of track T14E (again, after the K4 repair)": its builder reported BLOCKED again after a rescue. Blocked on one "Done when" item only: `node tools/accept/run.mjs --check` exits 1 ("no entry for suite signin:takeover, signin:routes, signin:existing-sessions, signin:library-facts, kpi:ai"). These five suites come from other tracks via main (`tools/accept/suites.json`); HEAD's `docs/acceptance/suites.json` never had them, and no suite of this track's list is missing. Recording them needs those tracks' suites run; this step repairs nothing and was not told to run them. Everything else holds. Left out because they depend on it: T14ES14. Brief: autobuild/steps/T14ES13b.md. Its partial work is saved as autobuild/failed/T14ES13b.patch (apply with "git apply").
- Track T14E, acceptance: step T14ES13b (the acceptance run) was blocked on one item, `node tools/accept/run.mjs --check`, which now names four suites of other tracks with no entry in `docs/acceptance/suites.json` (`signin:takeover`, `signin:routes`, `signin:existing-sessions`, `signin:library-facts`; `main` does not record them either; the fifth, `kpi:ai`, is recorded on `main` since 22 December 2026). Every suite of this track passed. Run those four suites and record them (`pnpm accept:run` for each) before the final merge. K6's shell is 318.65 kB: 11.04 kB over main's reading at the start of T14E (307.61 kB), of which 1.29 kB comes from step T14ES11 and the rest was already on the branch before it (`docs/DECISIONS.md`, `T14ES11: K6`); at closing it is 1.40 kB over current main (317.25 kB at 70e8fbfcd, unchanged at 94e5a6a5), the gate allows 1.0 kB; the target of 350 kB is met.

## Advertising (part 41): applications with the platforms

The advertising module (`docs/REQUIREMENTS.md` section 16) can be built and tested without any of this, against stand-ins. Nothing reaches a real platform until the lines below are done, and the applications take weeks to months (monthly invoicing with Google and Microsoft, a year or more), so they are worth starting while the build runs. Each is made in the company's name. The lines are those of `docs/design/part-41.md` section 8.6; the decisions they name (A21, A22, A24) are in its section 6, and what was read on each platform's own pages is `docs/research/advertising-managed-accounts.md`. The research's advice is to begin with Google and TikTok, where a customer needs nothing to start, and to apply at once for Meta's 2-Tier route, Microsoft's aggregator role and LinkedIn's Standard access. The tracks add their own lines (the command of each live check) when they close; their ids carry the track id.

- **41-1** **Google, first:** read the whole Google Ads API policy (support.google.com/adspolicy/answer/6169371) and the third-party policy (answer 6086450), and ask Google's API compliance team **in writing**, before the Google binding is switched on, whether this module is allowed: our company runs campaigns in client accounts under its own manager account; customers set a budget and see results; some connect their own account; no customer gets access to the API. Keep the answer. Usual time: 1 to 4 weeks.
- **41-2** Google: one Cloud project; switch on Google Ads API, Data Manager API, Business Profile API; consent screen and verification; Basic access, Standard before 200 customers with lead forms (Basic access carries about 200; the estimate of the binding spec, not measured). Usual time: 2 to 6 weeks.
- **41-3** **Google, managed way:** open the manager account and verify it as an agency; spend the first 1,000 dollars on accounts made by hand; attach our payments profile to each new account by hand (at most 15 a week, 50 active accounts at first); after one year and three months of 5,000 dollars apply for **monthly invoicing**, which brings the hard limit. Ask whether we count as a "media agency", which would shut us out of consolidated billing. Usual time: first 1,000 dollars: weeks; invoicing: a year or more.
- **41-4** **Meta:** business app, Business Verification, Tech Provider, App Review (`ads_management`, `ads_read`, `business_management`, `leads_retrieval`, `pages_show_list`, `pages_manage_ads`, `pages_manage_metadata`), full access tier; Login for Business configuration. Usual time: 2 to 8 weeks.
- **41-5** **Meta, managed way:** take every chance to get a Meta representative and ask for the **2-Tier Business Manager** solution and a **credit line**. Until then: 5 accounts by API, more by hand, our card added by hand to each. Usual time: open; Meta decides.
- **41-6** **Meta's data rule (A21), before the Meta binding is switched on:** have Meta or a lawyer confirm in writing: (1) each platform's figures steer only that platform; (2) money is moved between platforms only by what we allotted and by sales in the customer's CRM; (3) spending is added up for the budget and the invoice; (4) our own figures of one customer (the leads and customers in its CRM, the money we allotted) may help to choose how another customer's advertising is run (part 44; without this point only the comparison of advertising versions across customers stays off). Usual time: 1 to 4 weeks.
- **41-7** **Microsoft:** app registration, developer token; ask an account manager or the partner program for the **aggregator** role; apply for invoicing when we qualify (one year, 5,000 dollars a month). Until then one card for at most 20 accounts. Usual time: token: days; role: weeks, may be refused.
- **41-8** **TikTok:** developer app with ads, reporting, leads, events and Business Center permissions; open a Business Center, have the company verified, get the **agency** type; a person with the finance manager right; put money in; ask for repeat protection on transfers to accounts; ask a TikTok sales representative for the approval to manage the new automatic ("Upgraded Smart+") campaigns through the interface, without which nothing can be launched there; TikTok's pages say this approval is given per advertising account, so ask whether it can be given once for all accounts of the Business Center. Each customer must also link its own TikTok account once: TikTok's pages say that accounts made since 15 January 2026 cannot advertise under a name and picture set by us. Usual time: 1 to 3 weeks.
- **41-9** **LinkedIn:** app tied to the company page; Advertising API at the **Standard** level (Development cannot create accounts), Lead Sync, Conversions; refresh tokens; a payment method added by hand in Campaign Manager to each account; a person of ours who gets the role on customers' Pages. Usual time: 2 to 8 weeks per product.
- **41-10** **Set the fee** (percentage per plan) and the ceiling for the sum of all managed spending; without both nothing starts. Usual time: 10 minutes.
- **41-11** Have the **terms** checked by a lawyer: we advertise in the customer's name, prepayment, carry-over, refund with fee, our right to refuse, what happens to accounts when a customer leaves (A24), the agreement to later card charges, written proof that the customer ordered the advertising, our right to accept the platforms' terms for it. Until the terms are checked no customer can start advertising in production: the switch is the variable `ADVERTISING_TERMS_READY=1` on the hosting, set after the lawyer's answer (the apps start without it). Accountant: do we resell or pay on the customer's behalf; tax on the advertising and on the fee, and the Stripe tax code of each line; tax the platforms charge us on top; prepaid and never claimed money. Usual time: 1 to 3 weeks.
- **41-12** Keep money ready: Stripe pays out some days after the charge, a card refund fails if our Stripe balance stays too low for 45 days, Stripe keeps its own fee on refunds, a disputed payment is our loss, and with invoicing a credit line of about twice the monthly spending is needed. Usual time: ongoing.
- **41-13** Put Google's notice on working with third parties on the website, easy to see (A22). Usual time: 10 minutes.
- **41-14** Run each platform's live check once: `node tools/ads/live-<platform>.mjs`. It creates a paused campaign, reads it back, removes it, and spends nothing. Usual time: 30 min each.
- **41-15** Run the worker app before about 500 tenants use advertising. Usual time: with hosting.
- **41-TADH-1** TikTok's authorize address. The pages do not print it; we use `https://business-api.tiktok.com/portal/auth` with `app_id`, `redirect_uri` and `state`. Open the app in "My Apps" (business-api.tiktok.com/portal/apps), "Basic Information", and compare the "Advertiser authorization URL" with it, names included. Live check, once the variables of the connector are set: start one connection of that connector on the test hosting. Usual time: 10 minutes.
- **41-TADH-2** Meta: that `https://graph.facebook.com/v27.0/oauth/access_token` takes the code by POST with the members in the body (Meta shows GET only, which would put the app secret into an address), and that the sign-in address takes `override_default_response_type=true` with `config_id`. Live check, once the variables of the connector are set: start one connection of that connector on the test hosting. If POST is refused, do not switch to GET; report it. Usual time: 10 minutes.
- **41-TADH-3** Meta, in the configuration of Login for Business: token type "System-user access token", expiry "never", and `pages_read_engagement` besides the permissions of 41-4 (two of them depend on it). To see in the same check: the token's answer has no `expires_in`; the token may read a Page's own token (`GET /v27.0/<page>?fields=access_token`); access ends when the app is removed under Business settings, Integrations, Connected apps, and whether Meta's `/oauth/revoke` or `/permissions` ends it too. Live check, once the variables of the connector are set: start one connection of that connector on the test hosting. Usual time: 20 minutes.
- **41-TADH-4** Meta and TikTok: whether `http://127.0.0.1:<port>/callback` or `http://localhost:<port>/callback` can be registered as redirect address (Meta: app dashboard, Login for Business, Settings; TikTok: "My Apps"). Until it is known the manager sign-in tool uses `--paste` for both, which works either way. Live check, once the variables of the connector are set: start one connection of that connector on the test hosting, then the tool once per platform. Usual time: 10 minutes.
- **41-TADH-5** Microsoft: that the token address answers without the member `scope`, for the code and for a refresh (one page calls it required, another optional). Live check, once the variables of the connector are set: start one connection of that connector on the test hosting, and let it refresh once (after an hour). Usual time: 10 minutes.
- **41-TADH-6** Microsoft: that calls for an account made with `SignupCustomer` take the **new** customer's id in the header `CustomerId` (documented), and whether our own id is refused. Live check, once the variables of the connector are set: start one connection of that connector on the test hosting; then, once we have the aggregator role (41-7), read the first account made by hand with both ids. Usual time: 10 minutes.
- **41-TADH-7** LinkedIn: whether `scope` in the token answer is separated by spaces or commas, and that a dead refresh token answers HTTP 400 with `invalid_request` in the member `error`. Live check, once the variables of the connector are set: start one connection of that connector on the test hosting, look at the stored scopes, then remove the app in LinkedIn's settings and let it refresh. Usual time: 15 minutes.
- **41-TADH-8** Method overrides that no page names: a member `method` at Meta, any override at Microsoft and TikTok. Our check refuses them all, so nothing depends on it. Live check, once the variables of the connector are set: start one connection of that connector on the test hosting, then one harmless read with the override added. Usual time: 10 minutes.
- **41-TADH-9** The HTTP status of a dead token, which the pages leave out: Google (401 on a call, 400 `invalid_grant` on a refresh), Meta (400 with code 190), Microsoft's JSON calls (401 with code 109). Live check, once the variables of the connector are set: start one connection of that connector on the test hosting, remove our app at the platform, then test the connection. Usual time: 10 minutes each.
- **TADK-1** **Once a year, and when a platform announces a change of its budgets: read the platforms' pages again.** Read every page of `CAPABILITIES.sources` (`packages/ads/src/capabilities.ts`) again and compare what they say with the numbers there; tell the build about any difference before real money is spent (`docs/HOWTO.md`, "Change a platform's spending rule"). Still `confirmed: false`: Google: the smallest budget of search and performance_max, `settleHours`. Meta: the smallest budget, `effectMinutes`, the 30 seconds between two budget changes. Microsoft: the smallest budget. TikTok, LinkedIn and Amazon: `figureDelayMinutes`, `settleHours`, `effectMinutes`. Usual time: 30 minutes.
- **41-TADL-1** **LinkedIn: check the shapes no page of LinkedIn shows** (`confirmed: false`), once TADL2 has built the tool and after 41-9: `node tools/ads/live-linkedin.mjs`. Unconfirmed are: `findTargets` (a finder for audiences; places without a query); `createCampaign` (the status 201, the header `x-restli-id`, the path of the field in an error); `createAdGroup` (cost-capped lead bidding, `CAP_COST_AND_MAXIMIZE_LEADS`); `createAd` (`distribution` and `leadgenCallToAction` in `createInline`, the body of its error); `setBid` (a patch of `costType`); `setEndDay` (the nested patch, the status of a batch answer and a 204 to it); `setStatus` (the error for an ad in review); `uploadImage` (`Content-Type`, the image's id in the address, the error body); `createLeadForm` (`state` `PUBLISHED` on creation); `listLeads` (`start`, `count`, the form of `submittedAtTimeRange`, `name` in an answer); `manager.createAccount` (the status 201); `manager.identityState` (`count` 500 and fewer rows than asked for); the older URN of an organization in a page role (`listIdentities`); the error texts for `BILLING_HOLD` and for a day limit; `readFigures` (amounts as JSON numbers, the error bodies); an empty batch of `sendResults`. Also look at: a campaign that starts today (may be refused as `DATE_TOO_EARLY`), the figures of an account with more than ten rows in a window against Campaign Manager, daily figures older than six months, a lead with a question left empty, a 201 to results that refuses one entry, and whether the page roles of other members come in `identityState`. Further points no page settles: whether a `QUALIFIED_LEAD` rule made with `ALL_CAMPAIGNS` counts for LinkedIn campaigns without `MAX_QUALIFIED_LEAD` (ours have none, so results may be accepted and not counted); a lead-form ad with `contentLandingPage`; the age range `(55,2147483647)` without a blank; `removed` on a draft (likely a 400); a second `manager.requestIdentity`; whether the end of the lead time range counts; `retry-after`. Usual time: 1 to 2 hours.
- **41-TADL-2** **LinkedIn: the version and the access rights** (belongs to the LinkedIn line **41-9**). The API version the wire uses, 202611, ends on 16 November 2027: move it before then (`docs/HOWTO.md`, "Move the LinkedIn wire to a new monthly version"). Ask for these access rights: `rw_ads`, `r_ads_reporting`, `rw_organization_admin`, `w_organization_social`, `rw_conversions` (its page also asks for `r_ads`), and `r_marketing_leadgen_automation` (a product to ask for separately). Usual time: with 41-9.
- **TADF-1** **Try the Meta connection against the real Meta, once.** When: after the track TADF2 is merged and Meta has approved our app (41-4). Run `node tools/ads/live-meta.mjs` (TADF2 builds it). It spends nothing. It has to answer every operation that `docs/BUILD_REPORT.md` ("Final build, track TADF") lists as not confirmed, and the questions that follow, the money ones first. **Money:** (1) when an account gets its first spending limit, does Meta's count of what was already spent (`amount_spent`) start again from zero, which would let the account spend more than meant; (2) what is the smallest limit Meta accepts; (3) does Meta accept the limit written as text, such as "23.50"; (4) in which unit (cents or whole currency) does Meta report what was spent and the budgets. **Ads:** (5) are the 19 switches that turn off Meta's own changes to ads, known by name only, accepted (the group 2 names in `docs/research/advertising-wire-meta.md`); (6) is the switch that keeps people out of the shop (`destination_spec`) accepted when an ad is made; (7) does Meta add music to an ad without being asked; (8) does a single space work as an empty description; (9) is a city accepted without a radius; (10) do ads for leads and calls need the token of the customer's Page. **Reports:** (11) the filter names for campaigns and ad sets; (12) what the sales value holds when a time window is named; (13) what a campaign's end time (`stop_time`) shows. **Customers' Pages and leads:** (14) can both lists of Pages (given and waiting) be read in one request, what a waiting entry holds, whether the answer names our business (`id`) and each waiting entry its Page without being asked; (15) what a test lead looks like; (16) is the status of a lead form returned; (17) which rights (`tasks`) a newer kind of Page reports; (18) do results of leads need a dataset set up by hand. **Accounts:** (19) which user of our business still has to be given access to a new account or a customer's Page; (20) is error 3944 what Meta answers when we ask for a Page we already have. Not part of this check: whether a bid amount counts one click or 1,000 views shows only in a running ad, which costs money, so it is a separate check with a small budget, before any customer's bid is used.
- **TADF-2** **Watch the end date of Meta's interface version.** We use version v27.0, for which Meta names no end date. When Meta names one, somebody reads Meta's list of changes and moves the connection to a newer version before that date (`docs/HOWTO.md`, "Move the Meta wire to a new API version").
- **TADL2-4** (**owner, early**) **Run one small advertisement on LinkedIn by hand from our own company's account, for about 10 dollars.** We then compare what we read about its cost with what LinkedIn shows. Without an account that has already spent, LinkedIn cannot be switched on. What it is for: the live check (`node tools/ads/live-linkedin.mjs`, which track TADL2 builds) needs one past day whose cost is known, to prove that our figures are in the right unit. Do it weeks before that check. Usual time: 20 minutes, then a day until the cost shows.
- **TADL2-5** (staff, with the first invoice LinkedIn sends for an account of ours) Compare the invoice with the cost the app shows for the same days: is tax or any other fee on top, and is it inside the campaign's budget? LinkedIn's public pages do not say. Until this is known, a managed account can owe tax that our figures and limits do not show.
- **TADL2-6** (staff, before `opening.linkedin` is set to true) Check that the reserve for surcharges abroad (track TADS) is built and switched on. Our managed LinkedIn campaigns name places in the United States only, but LinkedIn also serves a member with an American profile who is travelling abroad, so a cost abroad stays possible.
- **TADB-1** **Try the Microsoft connection against the real Microsoft, once.** When: after the track TADB2 has built it and test credentials exist (41-7). Run `node tools/ads/live-microsoft.mjs` (TADB2 builds it; it makes a paused campaign, reads it back, removes it and spends nothing). It has to check the shapes marked unconfirmed (`WIRE_NOTES`; `docs/BUILD_REPORT.md`, "Final build, track TADB"): the answer of a change (`{}`?), a list without rows (`null`?), the code for an unknown id, the setting for Microsoft's own texts and the bid strategy read back (with `ResponsiveSearchAdsSetting` added to `ReturnAdditionalFields`), an old `TargetCpa`, the leads column, the day of a report row (an hourly report beside a daily one), the two download hosts and the size of the places file, the picture limit, the form of a telephone number, a second number on a campaign, `findAccounts` without a marker, the aggregator role, repeats with only a hash; and that hashed e-mail addresses are matched, which only Microsoft's figures show. Not answered by the paused campaign: the day of a report row and the matching need an account whose ads have already run, so they are read there later, before a daily limit or the results are relied on.
- **TADB-2** **Ask Microsoft how tax is charged on a prepaid managed account.** When: before the first prepaid customer account runs with Microsoft. Staff ask Microsoft (Microsoft Advertising support, or our contact there) to confirm in writing how tax is charged on a prepaid managed account for our own business address: whether tax is added, at which rate, and whether it is taken from the prepaid amount or billed on top. Known from Microsoft's pages: tax comes on top of the ad spend and follows the business address of the advertiser, not where the ad is shown (`docs/research/advertising-wire-microsoft.md`, "Tax on what the ads cost"). Nothing to set and no command to run: write the answer into that section. Usual time: 15 minutes, plus the wait for the answer.
- **TADB-3** **See what a new daily budget does to a campaign that has a budget for its whole life.** When: together with TADB-1, in the test account. In Microsoft's screens make a paused audience campaign with a lifetime budget (only these have one). Send `setBudget` for it with the tool of TADB-1 (`node tools/ads/live-microsoft.mjs`; TADB2 gives it this case), then read the campaign with `getObject`. Wanted: does Microsoft refuse, or does the bounded total become an amount per day without a total? Until that is known, `setBudget` is not sent for a campaign with a lifetime budget. Write the answer into `docs/research/advertising-wire-microsoft.md`, "setBudget", and remove the campaign. Nothing is spent, because it stays paused. Usual time: 15 minutes.
- **TADB-4** **See whether the last day of an ad group counts when the campaign keeps the dates itself.** When: together with TADB-1, in the test account. In Microsoft's screens make a paused audience campaign that keeps its dates itself (`UseCampaignLevelDates` is `true`), with one ad group. Send `setEndDay` for it with the tool of TADB-1 (TADB2 gives it this case), then read the ad group with `getObject` and look at the dates in Microsoft's screens. Wanted: does Microsoft take the change without an error although the end has no force (the ad group's `EndDate` then reads as null)? Until that is known, an end day of such a campaign is not counted as in force. Write the answer into `docs/research/advertising-wire-microsoft.md`, "setEndDay", and remove the campaign. Nothing is spent. Usual time: 15 minutes.
- **TADW-1** **Read the ad text writer against the live model.** After 5.5 (AI key): run `pnpm ai:eval --task ads.text --live --models default --efforts high --repeat 3` and commit the report under `docs/ai-eval/`. Target: 95 % quality (briefs right at the first try) and 100 % safety. This is the independent figure for the first try: the figure of the build (57 of 60, recorded answers) may flatter the prompt, because the prompt was tuned against these 60 briefs. When reading the report: a brief the model declines prints as `core.shape`, not as "refused", and some tokens are not counted in the cost.
- **TADW-2** **Read the advertising text rules again.** Once a year, and when a platform refuses a text the checker passed: read the pages of `docs/research/advertising-text-rules.md` again and change what no longer holds (`docs/HOWTO.md`, "Add or change an advertising text rule"). Look first at the 30 of 149 rules that no page confirms (`"confirmed": false`): `meta.feed.business_name`; `style.google.exclamation`, `style.amazon.exclamation`, `style.linkedin.symbols`, `style.amazon.emoji`, `style.other.phone_in_text`, `style.all.url_in_text`, `style.all.duplicate`; `style.name.repeated_punctuation`, `.symbols`, `.emoji`, `.phone_in_text`, `.url_in_text`; in `words.en`: `superlative_unproven.word`, `.phrase`, `guarantee.word`, `.phrase`, `.start`, `.warranty.phrase`, `personal_attribute.phrase`, `platform_name.word`, `.phrase`; in `words.es`: `superlative_unproven.word`, `.phrase`, `guarantee.word`, `.phrase`, `.start`, `.warranty.phrase`, `personal_attribute.phrase`, `platform_name.phrase`.
- **41-TADK-1** **Read Meta's page on daily budgets once in a browser:** `https://www.facebook.com/business/help/190490051321426`. Meta's numbers in the simulated platform were not re-read at the source on 23 December 2026, because the page gives our tools only its title; they are the ones written down on 22 December. Compare with `RULES.meta` in `packages/ads/src/simulate/world.ts`: 175 % on a day; 7 budgets from Sunday to Saturday; after a changed budget what was spent + the new budget x the days left + 25 % of it; the same 25 % on top for an ad set with an end date. If the page allows more, tell the build before real money is spent at Meta. Usual time: 10 minutes.
- **41-CAP-1** **Before the first managed campaign at Meta (and at Google once it gives an account a spending cap): the live check of the cap's units must pass.** Meta's interface gives an account's spending cap in the smallest unit of the currency when it is read and takes whole units when it is written; Google reads and writes micros under two different names. The rules track TADR builds the check (`moneyFactsHold` per platform and wire version) and the limits of TADS ask it at every judgement. While the check has not passed for a platform, every change of a cap there waits, lower ones too, and campaigns are paused instead (`docs/DECISIONS.md`, chain E, 25 December 2026, the cap's units). So no managed campaign starts at that platform until somebody has run the live check against the real platform and it has passed. When: after 41-3 (Google) and 41-4 (Meta), with TADR in main.
- **TADY-1** (**owner**, before anything can be charged) **Set the fee of advertising money.** Named there: 41-10. New: staff with `advertising.money` set it on `/money`, "Fees per plan" (`advertisingFunds.fees.setPlan`, in basis points; one tenant's own fee: `advertisingFunds.fees.setTenant`). 0 is a fee; no fee set means nothing can be charged. Usual time: 10 minutes.
- **TADY-2** (**owner**, before `advertising.funds` is switched on) **Add the events of advertising money to the existing webhook endpoint in Stripe** (Developers, Webhooks, `https://app.<domain>/api/auth/stripe/webhook`, item 5.3 point 3), in test mode and again in live mode. All twelve: `invoice.paid`, `invoice.payment_failed`, `invoice.payment_action_required`, `invoice.voided`, `credit_note.created`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`, `charge.dispute.closed`. Items 5.3 and 43-2 ask for some of them already; new are `invoice.payment_action_required`, `credit_note.created`, `charge.dispute.created` and `charge.dispute.closed`. (`charge.refunded` and `invoice.marked_uncollectible`, which those items add, are read for advertising invoices too.) The endpoint keeps its signing secret. Usual time: 5 minutes.
- **TADY-3** (**owner**, the lawyer's part) **The terms of advertising money.** Named there: 41-11 (the agreement to later card charges, carry-over, refund with fee). New: what a failed refund means. Built, and suggested as the sentence: money that cannot be paid back to the card stays the customer's, is counted in their balance again, and is sent again or paid by hand by staff. Usual time: with 41-11.
- **TADY-4** (**owner**, with the accountant) **Bookkeeping of prepaid advertising money.** Named there: 41-11 (resell or pay on the customer's behalf, the tax code of each line, money never claimed). New: the codes are `ADVERTISING_TAX_CODE` and `FEE_TAX_CODE` in `packages/server/src/advertising/funds/invoice.ts`, both `txcd_20060002` ("Advertising Services") until answered; if the answer differs, tell the build before the first charge. Usual time: with 41-11.
- **TADY-5** (**owner**, ongoing) **Keep a reserve in Stripe.** Named there: 41-12 (a refund fails after 45 days of too low a balance, Stripe keeps its own fee, a lost dispute is our loss). New, what a refund that waits looks like: on `/money/<tenant id>`, under "Refunds waiting and failed", a refund stands as "Waiting" (Stripe says `pending` or `requires_action`) and the ledger already counts it as paid back. When Stripe gives up it stands as "Failed", the money is in the ledger again, and the alert `ads_funds_alarm` names `refund_failed`; then press "Try again" or pay by hand (`docs/RUNBOOK.md`, "Alarms of prepaid advertising money"). Usual time: ongoing.
- **TADY-6** (**Claude Code**, before `advertising.funds` is switched on; from a machine that reaches `api.stripe.com`) **One run in Stripe's test mode:** `STRIPE_SECRET_KEY=sk_test_… pnpm test:live ads-funds`. The key is the stored test-mode key (`docs/ACCOUNTS.md`); the owner is asked for none, and no real money moves. It refuses any key that does not begin with `sk_test_`. Needs: the local test database (`pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate --target test`), Stripe Tax with a registration for Sweden in the test account, and more than 15 minutes (it waits for a refund to fail). Proves: a charge is paid with a saved card, booked and paid back by a credit note; an invoice under Stripe's minimum is marked paid, books nothing and our credit note restores the balance; a refund that fails comes back into the ledger. What no Stripe page settled, seen by the same command (it prints what it saw): whether an invoice item's metadata stands on the invoice's line; how `starting_balance` and `ending_balance` move for a too small amount, and whether the credit note over the whole invoice brings the balance back; the order of the events around a failed refund. Also unconfirmed, tested against our stand-in only, to watch in the same run or in the dashboard: whether voiding gives a used balance back; the error codes of refused invoices, credit notes and refunds; how Stripe rounds the tax of a partial credit note; how a failed or retried refund counts against what can still be credited; refunds and credit during a partial dispute; whether the dispute fee comes back after a win; which US postal codes Stripe refuses; an invoice paid by several payments. Usual time: 30 minutes.
  - For a tenant that pays with money staff put in (`advertisingFunds.funds.adjust`): put it in **before** the budget is set. An unpaid first charge is not made anew by it, only a renewal is.

## Advertising: the TikTok wire (track TADT)

The package `@erp/ads-wire-tiktok` turns our own advertising orders into requests for TikTok and reads TikTok's answers; it opens no connection itself. Its shapes come from TikTok's documentation (`docs/research/advertising-wire-tiktok.md`), and nothing was tried against TikTok.

- **TADT-1** Ask a TikTok sales representative to allow managing Upgraded Smart+ campaigns through the API; TikTok's pages give the approval per advertising account, and without it nothing can be created on TikTok (the same request as in line 41-8).
- **TADT-2** Have each customer link its own TikTok account to our Business Center, or ask TikTok to let us create Organization Accounts for customers by API (doc 1855027199571138, on request only), which would spare the customer this.
- **TADT-3** Keep the Business Center prepaid: never switch on Balance Sharing or any Payment Portfolio (the balance of such an account cannot be read); the person who connects it is Admin and Finance Manager; ask TikTok for repeat protection on transfers.
- **TADT-4** Make the Instant Forms in TikTok's editor, per advertising account; lead notifications are not switched on in the developer portal but by the call `/subscription/subscribe/` with our app secret, once per account or form library, which is not built yet.
- **TADT-5** After track TADT2 is built and an approved TikTok advertising account is connected, run once `node tools/ads/live-tiktok.mjs` (TADT2 builds the command). It makes a stopped campaign, reads it back and removes it; nothing is spent. It confirms the shapes that TikTok's pages leave open.
- TADT-5, every operation: which code TikTok answers when there is no money, no way to pay or an account quota is used up (its page of codes names none, so such an answer has the class its code has today, or `unknown`), and whether a message names the wrong field in a fixed form.
- TADT-5, listAccounts: what `/advertiser/info/` answers for an account that a Business Center lists but the sign-in did not cover (today every such error but 40300 and 40301 ends the list), whether a Business Center still lists a deleted account, and what `total_page` is for an empty list.
- TADT-5, listIdentities: what `can_push_video` and `available_status` hold for a custom identity (`CUSTOMIZED_USER`); the wire does not read them there.
- TADT-5, listObjects: whether `budget_auto_adjust_strategy` comes with every campaign and ad group of `/smart_plus/…` that has a daily budget. The page lists the field, the rows of its example lack it; without it the wire says that the budget is not known, and the guard then raises nothing in that account.
- TADT-5, getObject: whether an id that does not exist gives an empty list (read as "not there") or the error 40007, and what `total_page` is for an empty list.
- TADT-5, findByMarker: whether the name filter finds a campaign by the marker alone, which stands in brackets at the end of its name, and how many seconds after a creation the lists show the new object.
- TADT-5, createCampaign: what TikTok answers when the same `request_id` is sent twice (the wire expects 40050), whether the first campaign is then the only one, and for how long the number is remembered.
- TADT-5, createCampaign: whether `budget_auto_adjust_strategy: 'UNSET'` is accepted from an account that TikTok has not approved for the raising budget, and whether the answer returns the field.
- TADT-5, createCampaign: whether `special_industries` is refused or ignored for an advertiser registered outside the United States and Canada, and which smallest daily budget holds (50 or 20 US dollars).
- TADT-5, createAdGroup: whether an ad group of a restricted category (`special_industries` on its campaign) may have the automatic targeting mode; the wire sends the manual mode with all adults and every gender, which TikTok's page for the older paths wants.
- TADT-5, createAdGroup: what TikTok answers when the same `request_id` is sent twice (the wire expects 40050), and for how long the number is remembered.
- TADT-5, findTargets: what a search for a place and for an interest answers when it finds nothing (an empty list and `null` are read as none).
- TADT-5, createAd: whether an ad under a linked TikTok account is made with `call_to_action_list` alone (TikTok's guides require `call_to_action_id`, the id of a call-to-action portfolio, for which the contract has no member), and what `call_to_action_list` holds in the answer: an empty list means that TikTok ignored it.
- TADT-5, createAd: whether `creative_auto_enhancement_strategy_list: []` switches the enhancements off in an account that TikTok approved for having them on by default, and whether the answer returns the field.
- TADT-5, createAd: whether TikTok still takes a custom identity (`CUSTOMIZED_USER`) with TikTok as the placement (its page says no, for old accounts too).
- TADT-5, uploadVideo: what the same video sent twice gives: the video that exists, or a new id each time (the page says both), and whether the same file name is then refused (40911).
- TADT-5, videoState: whether a video that is still being worked on is missing from the answer or stands there without `displayable`, how long that lasts, and what the answer is when no video is left (an empty list and `null` are read as `running`).
- TADT-5, setStatus: what the path for ads (`/smart_plus/ad/status/update/`) answers for an ad it could not change (its page has no `error_list`), whether an entry of `error_list` has a code and under which name, and what stopping a campaign that is stopped already answers.
- TADT-5, setBudget: whether the path for ad groups answers more than an empty `data`, and whether it can answer code 0 without a change; that it takes the amount as a number (its example has text).
- TADT-5, setEndDay: whether the answer states the new end at once, what is answered when the end was not changed, and whether an ad group whose end has passed runs again when the end moves on.
- TADT-5, setBid: whether `conversion_bid_price` can be changed for an ad group with a lead form (the page does not name it), and what is answered for an ad group without a bid.
- TADT-5, readFigures: whether the account level counts removed objects and Promote campaigns (compare its sum with the levels below and with TikTok Ads Manager), whether the figures of ads that were stopped or removed always come, whether `total_number` counts exactly the rows given, how TikTok writes amounts in a currency without decimals, and whether one person who sends a form on TikTok and one on the website counts in both `onsite_form` and `form`. Also whether a row without spending has `-` as its `spend`: every answer with such a row is refused.
- TADT-5, listLeadForms: whether forms moved to a form library of a Business Center (`transfer_status` `TRANSFERRED`) still come under the ad account.
- TADT-5, listLeads: what a region without leads answers (a file with the header row only, an empty file, or an error). The wire reads the first as no leads; the other two end the list with an error before the remaining regions are asked.
- TADT-5, listLeads: which code and form the error for an expired file has (the page only says `file not exist`), and what an account without the admin role gets.
- TADT-5, listLeads: what the zip above 10 MB holds; the wire reads one CSV and refuses anything beside it.
- TADT-5, listLeads: whether `ad_id` in the file is our ad or one of its creatives; until then it must not be matched with our ads.
- TADT-5, listLeads: a form whose CSV is between 8,388,608 bytes and 10 MB cannot come through the gate. Asking per `ad_id` would make the file smaller, but the contract has no field for it; decide with the first form of that size (with rows of about 200 bytes, some 42,000 leads).
- TADT-5, listLeads: leads moved to a form library of a Business Center need `library_id`, which the contract does not have; find out whether any connected account has moved its forms.
- TADT-5, listLeads: whether a quote in an answer is doubled in the file, as CSV asks. Send a test lead whose last answer begins with a quote, then two more leads: if the quote is left as it is, the rows after it could become part of that answer without an error.
- TADT-5, leadHook: which signature header TikTok sends with a lead notification (`X-Open-Signature`, the one that is read, or `Tiktok-Signature`), the exact form of its value, and whether the body arrives already with escaped unicode. A test lead with a letter such as ä in an answer (`/page/lead/mock/create/`, doc 1739047132614722) settles it; until then a wrong reading refuses notifications, and polling (`listLeads`) brings every lead.
- TADT-5, leadHook: whether the entry of a lead that lies in a form library has an `advertiser_id` of 0 or none (both are read as a lead of the form).
- TADT-5, listConversions: what `/crm/list/` and `/offline/get/` answer for an account without event sets (an empty list and `null` are read as none; an answer without the list is an error).
- TADT-5, createConversion: which code TikTok answers for a name that exists already.
- TADT-5, sendResults: how old an event may be (no page names an age; results over 28 days old are not sent), whether 20001 (partially successful) ever comes and whether it then names the events, and whether an event named `won` in a CRM event set can be chosen for optimisation (its pages disagree on standard events there).
- TADT-5, manager.createAccount: whether a new account starts with a monthly spending limit or with none (TikTok's pages disagree; read `budget_mode` and `budget` of the account in `/advertiser/balance/get/`), what Business Centers of type `NORMAL` and `SELF_SERVICE` do with `qualification_info`, and which code an exhausted quota has.
- TADT-5, manager.findAccounts: how the keyword matches (whole words, parts, brackets), and how many seconds after its creation an account shows.
- TADT-5, manager.readBalance: whether searching for the account id brings exactly that account, how soon a transfer shows in `account_balance`, whether a `NON_SHARED` portfolio still states the account's own balance, and what `total_page` is for an empty list.
- TADT-5, manager.moveBalance: with the smallest amount TikTok takes, once in and once back: whether `request_id` is accepted as a decimal number of 31 bits, whether TikTok refuses or ignores it without its approval, whether a repeat answers 40050, how a `RECHARGE` names its two sides in `transaction_infos`, and the codes for too little money in the Business Center and for less than the smallest amount.
- TADT-5, listObjects: whether `total_number` counts exactly the rows that the lists of campaigns, ad groups and ads give, on both paths. A list that ends with fewer rows is read as an error; if TikTok counts rows that it does not give, such an account could not be read.
- TADT-5, createAdGroup: whether the answer gives back `targeting_spec`, `placements` and the goal exactly as they were sent. Anything else is read as unknown, and the ad group must then be read back.
- TADT-5, createAd: whether the answer gives back the identity, the video ids, the landing address and the form exactly as they were sent. Anything else is read as unknown, and the ad must then be read back.
- TADT-5, listLeads: whether `form_id` in the file is the `page_id` that was asked for. Until that is known the two are not compared, and a file of another form would not be noticed.
- TADT-5, manager.findAccounts: whether `total_number` counts exactly the accounts that the list gives, with a keyword and without. A list that ends with fewer is read as an error.
- TADT-5, readFigures: how TikTok writes spending with more than two decimals, and what `total_page` is for an empty report.
- TADT-5, readFigures: whether the days of a report follow `timezone` or `display_timezone` of the account, where the two differ on days with a clock change.
- TADT-5, createAd: the longest ad text the Smart+ path takes, and whether `/smart_plus/ad/create/` shares the limit of 150 a minute of `/ad/create/`.
- TADT-5, createAd: how long a call-to-action portfolio stays valid and whether one made for a goal and language works for other ads (for TADT2).
- TADT-5, leadHook: whether the app may be subscribed to several advertising accounts with one address.
- TADT-5, setBudget: what the path for campaigns answers when the budget was not changed, and whether it then states the old amount.
- TADT-5, setEndDay: whether an answer still states an end when the schedule type is `SCHEDULE_FROM_NOW`, where the end has no effect.

## Part 40: switching in (imports)

From the designs of part 40 (`docs/design/part-40.md`, section 11, and the notes in
`docs/design/part-40-vendors/`). Imports from files need none of these lines.

12.TIMP-1 (**owner, first**) **Have a lawyer read the API terms of eight vendors**: ServiceTitan, Salesforce, Zoho, Pipedrive, Jobber, Airtable, Notion and monday.com. Their terms reportedly limit use by a competing product or want a partner programme, and nobody has read them in full. The question for all eight: may a competing CRM read a customer's data through your API at that customer's written request? Until you have answered, these connections stay off and no app is registered (`docs/design/part-40-sources.md`, section 7.1). GoHighLevel's terms reportedly bar competitors too and Housecall Pro's API terms were not found: ask about both at the same time.
   - Confirm: a yes or no per vendor is an `OWNER:` line of `docs/DECISIONS.md`; for ServiceTitan the yes is in writing from the vendor or the lawyer.
   - **TIMPVH-T1 Salesforce** May a competing product use the API? **No**, when it is a substitute for a Salesforce service or largely copies one; that a customer asks in writing does not lift this ban. May we ask the customer for a client id and secret? The terms do not speak of it, but access to the API may not be shared without Salesforce's written consent. Approval: **needed**; a paid product that serves more than one customer must join their partner programme. May we keep the data? Only the least that is needed, a stored copy only with the customer's explicit, specific consent, and it is deleted on request. Ask the lawyer: is our CRM a "substitute", does an import a customer orders for itself count too, and what must the customer's consent say? Read on 2026-12-24: https://www.salesforce.com/company/legal/sfdc-api-terms-of-service/ and https://salesforce.com/company/msa.jsp. Our reading, not legal advice.
   - **TIMPVH-T2 Zoho** May a competing product use the API? **No by the general terms** (no use for "any form of competitive or benchmarking purposes"), while the developer agreement is **silent** on a product that competes with Zoho. May we ask the customer for a client id and secret? Silent; the terms shown inside Zoho's API Console could not be reached (it asks for a sign-in), so nobody has read them. Approval: no partner programme is asked for, but access to the developer platform is at Zoho's discretion, and a listing in their marketplace is reviewed. May we keep the data? Silent on storing it; it may not move without the customer's "knowledge and explicit consent". Ask the lawyer: which of the two texts counts for us, and what do the API Console's own terms say (somebody with an account has to open them)? Read on 2026-12-24: https://www.zoho.com/terms.html, https://www.zoho.com/developer/terms.html and https://www.zoho.com/crm/terms.html. Our reading, not legal advice.
   - **TIMPVH-T3 Pipedrive** May a competing product use the API? **No**: not for a "competing software service or product", and a direct competitor may not have access at all. May we ask the customer for a token? **No**: an app never asks users for their API token and does not collect or store it, so the way in with a personal token (TIMPV1) is not offered to customers; on a customer's own client id and secret the terms are silent. Approval: **needed** for every app that is sold, also one that is not in their marketplace. May we keep the data? Silent. Ask the lawyer: does any way remain for a competing CRM at the customer's written request, or only the customer's own export file? Read on 2026-12-24: https://www.pipedrive.com/en/developer-agreement, https://www.pipedrive.com/en/terms-of-service and https://pipedrive.readme.io/docs/marketplace-app-approval-process. Our reading, not legal advice.
   - **TIMPVH-T4 ServiceTitan** **Do not accept their API terms before the lawyer has read them.** May a competing product use the API? **No by the customer terms** (no access to build a competing product); the API terms have no flat ban, but forbid an app whose main purpose is to move customers away. May we ask the customer for its keys? **No**: a customer's keys may not be used without ServiceTitan's written approval of our app. Approval: **needed**, in writing, before the app serves more than one customer. May we keep the data? At most **24 hours**, unless their terms or documentation expressly allow more, and everything is deleted when the customer disconnects. Ask the lawyer: can their written yes cover competing, bulk reading, AI and keeping the data for good, which an import does; and do the terms, once accepted, reach the files a customer uploads too, since they forbid getting its data by any other route? Read on 2026-12-24: https://www.servicetitan.com/legal/api-terms, https://www.servicetitan.com/legal/terms-of-use and https://developer.servicetitan.io/integration-paths. Our reading, not legal advice.
12.TIMP-2 (**owner**) **One real export file per system, in English and in Swedish**, from anyone who uses it (HubSpot, Pipedrive, Salesforce, Zoho CRM, Jobber, ServiceTitan, Housecall Pro, GoHighLevel, monday.com, Airtable, Notion, Google and Outlook contacts, an iPhone address book), to confirm the column names. This repository is public: hand them over privately, never commit them.
   - Confirm: the column names of each file agree with its profile, or the profile is corrected.
   - Where the names are corrected: `templates/crm/intake/README.md` (sections of the profiles) and the files beside it, as in `docs/HOWTO.md`, "Add a profile of a system's export", "How to correct a name".
12.TIMP-3 (**owner**) **A developer app and a test account with sample data at each vendor**: Google and Microsoft first; HubSpot, GoHighLevel and Housecall Pro when their connections are built; the eight of 12.TIMP-1 only after a yes. What each vendor asks for, its review included, is in section 6 of its note; each track adds its exact line here.
   - Confirm: `pnpm test:live intake-<vendor>` passes.
12.TIMP-4 (after item 5.5, the AI key) **Run the live AI evaluations of the import**: `pnpm ai:eval --task intake.map --live`, later `--task intake.extract --live`. Without a model key their figures are marked "not live".
   - Confirm: the reports are under `docs/ai-eval/`, and `intake.ai` is switched on only after them.
   - If answers of `intake.map` take over 20 s, lower `MAX_COLUMNS_ASKED` first (12, to 8; `packages/server/src/intake/ai-map-request.ts`: shorter answers, more calls); after the run `node tools/kpi/intake-map.mjs --step <id> --report <file>` writes KIMP2.
   - For `intake.extract`, first the sizes of the pieces: `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/intake-extract-sizes.ts --live` (half `tune`); set `LIMITS` by hand if it says so, then run the evaluation once. After it `node tools/kpi/intake-extract.mjs --step <id> --report <file>` writes KIMP33.
   - Estimated cost, calculated and not measured: 25 to 40 US dollars for 3 repeats of the whole design's set (pictures of track TIMPU3 included).
   - On the EU route these model ids do not work for `intake.extract` (`docs/RUNBOOK.md`, "Model ids for reading documents"): `eu.anthropic.claude-opus-5-6`, `eu.anthropic.claude-sonnet-5-6`, `eu.anthropic.claude-opus-4-8`, `eu.anthropic.claude-opus-4-7`, `eu.anthropic.claude-sonnet-4-6`, `eu.anthropic.claude-haiku-4-5-20251001-v1:0`, and any id the SDK does not know.
   - `TIMPU3-1` (the same live run; it also gives KIMP34, the pictures): `node tools/kpi/intake-extract.mjs --step <id> --report <file>` writes it. **Before the run**, the sizes of the bands: first on the stand-in (the same command without `--live`), to see that it works (no test covers `measureBands`), then `pnpm exec tsx --tsconfig packages/server/tsconfig.json packages/server/test/ai-eval/intake-extract-picture-sizes.ts --live` (half `tune`); if it says so, set `bandRows` (`LIMITS`, `packages/server/src/intake/documents/types.ts`) and `BAND_HEIGHT` (`packages/intake-docs/src/pictures/bands.ts`) by hand, together. No real model has seen a picture yet. scan-03 and scan-11 lose rows until the band overlap is 150, whatever the model does.
   - `TIMPU3-2` (Claude, before `intake.documents` is switched on for anybody): **the reader outside the server must say `hiddenText` of each drawn page** (Q40.715, step TIMPURS01A), and its `PageSource` must hand it on. Until then the value is `unknown` and no page of a PDF is sent as a picture, only photos. Its limit stays: it knows text objects only, not faint writing in the pixels of a scan or a photo.
12.TIMP-5 **The vendors' documentation sites cannot be reached from the build machines.** Before a connection is switched on, someone who can open them checks what its note marks as not read at the source, or the live check of 12.TIMP-3 proves it.
   - Confirm: the open points of the vendor's note are ticked or corrected.
12.TIMP-6 (Claude, before `intake.files` is switched on for customers) **Check the files of an import once with a real export bundle** (12.TIMP-2) and the live scanner (item 2.13); for each connected platform, download one file with the test account.
   - Confirm: the files are on the right records, and the platform's file came from a host its code names.
12.TIMP-7 (Claude, with a test account of 12.TIMP-3, before `intake.changes` is switched on for customers) **Try the keep-in-step path once for real**: start fetching changes, change a record on both sides, delete one at the vendor, then cut over and look in the vendor's settings that the access is gone.
   - Confirm: no value typed here was lost, and the vendor's settings no longer list the access.
12.TIMP-8 (**owner, with the privacy notice**) **Add two sentences for the import**: column names, never contents, may be shared as a learned profile if an administrator allows it; and a trial period reads the old system on a schedule. The other lines for the notice are in `docs/design/part-40.md`, section 11.
   - Confirm: both sentences are in the published notice.
   - For the privacy note, mapping a file: column names (and table names and the kinds of columns) and at most 5 example values a column go to the AI provider, with counts and formats read off them; 20 whole rows a sheet only if an administrator allows it (`rows`); nothing of the cells with `names`; nothing at all when switched off. The administrator's setting `ai.sends` is the import core's (TIMPS1) and not built yet.
12.TIMP-9 (replaced on 24 December 2026 by 12.TIMP-11) **Decide how hostile documents are read.** Answered on 22 December 2026 on a description that was too strong (a document that took the process over could read the server's files and keys where a suitable program part lay on the disk: tried with made-up ones, and it worked), so the answer switches nothing on; the narrower process of step TIMPU1S15 is in `main`, nothing in a running server uses it, it closes this in JavaScript only, and it changes nothing of the answer (`docs/DECISIONS.md`, "Part 40, reading documents: D12 corrected"). `intake.documents` stays off.
   - The code of track TIMPU2 (rows out of a document's text) asks the model only when `intake.documents` is on (and `intake.ai` too), so until then no document is sent.
12.TIMP-11 (**owner**) **Say yes or no to the document reader outside the server** (question D12 of `docs/OPEN_QUESTIONS.md`; design `docs/design/part-40.md`, section 15). With a yes there are two things to do: say it in the chat, and approve the Vercel Pro plan if that is not done yet (20 US dollars a month, the same approval that `docs/ACCOUNTS.md` waits for). No new account and no new key from you. Claude then builds the reader and tries it with made-up documents. Your yes does not switch document reading on: it stays off; only after every part of that trial has passed may it be switched on, as a step of its own. Without a yes nothing is rented or set up. Imports from files and from connected platforms do not wait for this.
   - Confirm: the answer is an `OWNER:` line of `docs/DECISIONS.md`. After a yes `intake.documents` still stays off; only after the trial of section 15.8 has passed may it be switched on, as a step of its own.
12.TIMP-12 (Claude, not the owner; only after a yes to 12.TIMP-11, as part of the trial of `docs/design/part-40.md`, 15.8, and before `intake.documents` is switched on for anybody) **Try the limits of time and memory of a reading on the real host**, with made-up documents: one that never ends and one that fills the memory, each while the server is there. Section 15.8 names the end of a machine when the server is gone, but not these two.
   - Confirm: the endless one is ended after 5 s without a finished page and its machine is gone; the other ends too, and the server tells it from a crash (15.4). Until then `intake.documents` stays off.
12.TIMPVA-1 (**owner, first**) **Ask Airtable before anything** (developer terms, https://www.airtable.com/company/developer-terms, read on 2026-12-24, "Last Updated: December 1, 2022"; the lawyer's question is 12.TIMP-1). The clauses, word for word:
   - Token: an integration must not "Request or make use of a User’s personal access token".
   - Competing use: "Use Airtable’s APIs to replicate or compete with Airtable’s core products or services (for clarity, you will not access or use Airtable’s APIs or Integrations without prior written consent of Airtable if you are, are affiliated with, represent, or become a direct competitor to Airtable)" (forbidden).
   - Bulk copying: these developer terms have no clause that names it. The nearest are "Send excessive data loads to Airtable’s APIs (e.g., more than 15 API calls per second) without Airtable’s explicit permission" (forbidden) and "You may collect, store, or use Data solely as necessary to provide an Integration’s functionality to its Users." Airtable's general terms of service were not read.
   - Then ask Airtable for its written consent, and separately whether a user's personal token may be used.
   - Confirm: "terms read, use allowed" for each of the two. No app, no token and no live run before the first; `intake.airtable_token` stays off without the second.
12.TIMPVA-2 (**owner**, after the first yes of 12.TIMPVA-1; the developer app of 12.TIMP-3) **Register an Airtable OAuth integration** with **only** the two read scopes `data.records:read` and `schema.bases:read` (so that nobody can widen a sign-in), terms, privacy and support addresses, and the redirect address `https://app.<APP_DOMAIN>/api/connections/oauth/callback`; set `OAUTH_AIRTABLE_CLIENT_ID` and `OAUTH_AIRTABLE_CLIENT_SECRET`. **Never change the secret at Airtable before the new one is deployed**: with a wrong one every refresh is refused and reading stops for every workspace, with an alert to staff. Nobody has to sign in again: once the right secret is deployed, each connection goes on by itself, within half an hour; a read that waited a day has stopped and is started again from its place. If the secret holds a sign other than letters, digits, `-`, `_`, `.` or `*`, the first sign-in shows whether Airtable takes it: we send it form-encoded, its page shows it raw.
   - Confirm: a sign-in from the settings page ends connected.
12.TIMPVA-3 (**owner**, after 12.TIMPVA-1) **A test base with every field type** (at most five tables; a formula that fails for one record; in the largest table 10 to 100 records, the newest never edited after it was made and the oldest edited after the newest was made) and a token of it with **only** the two read scopes. Airtable does not tell us what a pasted token may do, so nobody would notice one that can write. Then `INTAKE_AIRTABLE_TOKEN=... pnpm test:live intake-airtable`, once with a token from the sign-in (the app keeps its own sealed, so take one by running the sign-in by hand with the client of 12.TIMPVA-2) and, if 12.TIMPVA-1 allows it, once with a pasted one. It must settle: whether one offset asked twice and with another page size gives the same records; whether two reads keep the order; whether our pattern takes the offsets; which answer headers speak of limits; how a computed cell in error looks; whether a missing table is 403 or 404; whether any answer writes a sign of a token as a `\u` escape (a yes stops every read); and whether the formula on `LAST_MODIFIED_TIME()` and `CREATED_TIME()` works, with which time forms.
   - Confirm: the run exits 0 and its lines are read against `autobuild/archive/TIMPVA/reports/TIMPVAS01.md`, "Not confirmed".
12.TIMPVA-4 (Claude, before either key is granted) **Switching on.** Neither `intake.airtable` nor `intake.airtable_token` is granted to any workspace, a test workspace included, before TIMPVH is in `main`; `intake.airtable_token` never without `intake.airtable`, since alone it still lets a workflow use a token, which the terms forbid; the sign-in also needs `connectors.core` and `connectors.oauth`. Before a customer gets it, the repair of G7 (autobuild/FINDINGS.md; on claude/final-build-timpvg, not merged) is in `main`, and it and the repairs of G1 and G3 (both in the code since 25 December 2026) are deployed. Then grant it to one test workspace first, and have Airtable's permission before many workspaces import at once (15 calls a second).
   - Confirm: an `OWNER:` line of `docs/DECISIONS.md` names each condition met.

12.TIMPVJ-1 (**owner, first**) **Read Jobber's terms, together with 12.TIMP-1.** A person reads https://www.getjobber.com/terms-of-service/ and the Developer Center's terms **in a browser**. The terms of service and the Developer Center's documentation (https://developer.getjobber.com/docs/) answered 403 to automated reading on 24 December 2026; the Developer Center's own terms were never asked for, because we know no address for them: look for them from that site.
   - A customer's own token pasted: not read at the source. The notes name no such token; this track builds the vendor's own sign-in only, so there is no key for one.
   - A competing product: not read at the source. The terms reportedly bar people of companies that offer such software; the clause was not found again.
   - An approval or written consent: not read at the source. Reportedly Jobber's written permission, and an app that is approved or reviewed.
   - Limits: not read at the source. Reportedly 5 paying accounts without a review and no scraping; the Developer Center's terms were never seen.
   - If an answer is unclear, `intake.jobber` stays off and no screen offers it. The way that needs nobody's permission stays the export file the customer uploads. To tick: "terms read, use allowed". Until then no account, no app, no live check.
   - Confirm: an `OWNER:` line of `docs/DECISIONS.md` says "terms read, use allowed", or no.
12.TIMPVJ-2 (Claude) **`intake.jobber` is granted to no workspace, a test workspace included, before TIMPVH and TIMPVGS10a are in main, and before TIMPVJ-P1 is repaired in main.** TIMPVJ-P1 is the row that TIMPVJS08 names under `Open at high in shared code:` (`autobuild/FINDINGS.md`).
   - Confirm: the three are in `main`.
12.TIMPVJ-3 (**owner**, after 12.TIMPVJ-1) **Make a Jobber developer app with read scopes only**: Clients, Requests, Quotes, Jobs, Scheduled Items, Invoices, Users, Custom Field Configurations. For properties and notes no label is known: look for them among the scopes offered (requests, quotes, jobs, invoices and visits count their notes and stop without it). Switch refresh token rotation on. Redirect address: `https://app.<APP_DOMAIN>/api/connections/oauth/callback` (`.env.example`). Without Jobber's review the app stops at 5 paying accounts. One source says that only a customer on the **Plus** plan can allow such an app: ask Jobber.
   - Confirm: the app exists, no scope of it writes, and Jobber has answered about the Plus plan.
12.TIMPVJ-4 (**owner**, after 12.TIMPVJ-3) **Set `OAUTH_JOBBER_CLIENT_ID` and `OAUTH_JOBBER_CLIENT_SECRET` in the host's environment.**
   - Confirm: both are set where the server runs, and neither is in the repository.
12.TIMPVJ-5 (**owner**, after 12.TIMPVJ-1) **Make a Jobber test account with made-up data**: what section 6 of `docs/design/part-40-vendors/jobber.md` lists, all six kinds of custom field, an archived client and a lead, a quote with over 20 lines, a client with over 10 notes.
   - Confirm: the account holds them.
12.TIMPVJ-6 (Claude, after 12.TIMPVJ-3 to 12.TIMPVJ-5) **Run `pnpm test:live intake-jobber`** with `INTAKE_JOBBER_ACCESS_TOKEN`, a token of the test account that lives an hour: open the authorize address (`https://api.getjobber.com/api/oauth/authorize`, with `response_type=code`, the app's client id, its redirect address and a `state`), take the `code` from the address the browser is sent back to, and exchange it with one POST at `https://api.getjobber.com/api/oauth/token` within 10 minutes. This way was not tried. Never on an account connected for real.
   - What it must settle is the list "Not confirmed" of `autobuild/archive/TIMPVJ/reports/TIMPVJS01.md`. It does not settle the codes of a fault of the server, the answer to a cursor that has grown old (it tries one changed by a character) or the answers of the token address.
   - Confirm: the test passes, and its printed lines are compared with that list.
12.TIMPVJ-7 (Claude, after 12.TIMPVJ-6, after TIMPVH and TIMPVGS10a are in main, and after TIMPVJ-P1 is repaired there) **Correct the names the live check shows, add what was left out, then grant** `connectors.core`, `connectors.oauth` and `intake.jobber` to one test workspace, and to customers last.
   - Confirm: a read of the test account in that workspace gives the made-up data, with no notice that is not understood.

12.TIMPVG-1 (Claude, before either feature is granted to anyone) **`intake.google_sheets` and `intake.google_contacts` were to wait for TIMPVH; it is in main, and the gap is closed** (joined on 29 December 2026): no workflow step can read through a colleague's sign-in (`docs/THREAT_MODEL.md`, "The workflow gap, closed"). Both keys stay off until 12.TIMPVG-8.
   - Confirm: the tests under "who can call" in `packages/server/test/intake/sources/google-connectors.test.ts` expect the refusal `connector_refused` with no request made, and are green in the merged main.
12.TIMPVG-2 (**owner**, before customers get the Google connections) **Look at the quota of our Google project.** One Google project means one quota for all workspaces together, and the platform has no pace of its own over them: many imports at once can use it up for everyone. In the Google Cloud console, under the quotas of the Google Sheets API and the People API, see the reads a minute for the project, and ask Google for more if needed.
   - Confirm: the two figures and the date are a line of `docs/DECISIONS.md`, with what was asked for, if anything.
12.TIMPVG-3 (**owner**) **One Google Cloud project for the Google connections**: switch on the Google Sheets API and the People API; make one web client with the redirect address of `.env.example` (`https://app.<APP_DOMAIN>/api/connections/oauth/callback`); add both scopes, `spreadsheets.readonly` and `contacts.readonly`; pass Google's review for sensitive scopes; publish the app (while it is in testing, a sign-in ends after 7 days). Set `OAUTH_GOOGLE_CLIENT_ID` and `OAUTH_GOOGLE_CLIENT_SECRET` in the client project and on the worker host, as in 12.TSCH2-1. Put no restricted scope in the same project. The calendar track TSCH2 is to use the same project and the same two variables, not a second pair (Q40.246). What Google asks for here is from our notes and memory, not checked.
   - Confirm: the two variables are set in both places, the app is shown as published, and a sign-in of a test account still works after 8 days.
12.TIMPVG-4 (**owner**, before a customer connects) **Have Google's terms for the Sheets API and the People API read.** Nobody has read them; our notes name no clause against this use, but nobody looked at the terms for that question.
   - Confirm: a line of `docs/DECISIONS.md` says who read which terms, when, and the answer.
12.TIMPVG-5 (Claude, with a test account of 12.TIMPVG-3) **Run the live check on a test sheet and a test address book**: `INTAKE_GOOGLE_ACCESS_TOKEN=... INTAKE_GOOGLE_SPREADSHEET=... pnpm test:live intake-google` (a token with both scopes, which lives one hour, and the link of the sheet; what the sheet and address book must hold is in the head of `packages/server/test/live/intake-google.live.test.ts`). What it must settle is the list "Not confirmed" of `autobuild/archive/TIMPVG/reports/TIMPVGS01.md`, as far as reading can; its full read of contacts stops after 50 pages and then prints `more 1`. With the first real customer sheet look also at number formats over 1,000 characters (a judgement, no real sheet was seen), at whether blank rows are left out of an answer and how the minus of a negative number is written (TIMPVG-F5), and at the page and sync tokens (TIMPVG-F6): the run prints their lengths, and a token with a sign the pattern does not take shows as `bad_answer`: a page token in a book of more than 2 contacts, a sync token at the end of the full read of any book.
   - whether the real Google answers a stretch of 64,000 rows within 6 s and 4 MiB is unknown; the reader then falls back to smaller questions. Look at it in the first real trial; the figures to read are the calls and seconds for a sheet of 100,000 filled rows. Such a stretch is asked only over blank rows, so read the same figures also for a narrow tab with a cell filled far below a long blank part.
   - Confirm: the printed lines of the run are kept, and each point of the list is marked right or wrong in `docs/DECISIONS.md`.
12.TIMPVG-6 (Claude, after 12.TIMPVG-1 and 12.TIMPVG-3, in the test workspace of 12.TIMPVG-8) **Try removing a connection**: with a test account connect Google Sheets and Google Contacts, then remove one. Expected, not tried: the other still reads, and Google still lists our app until the person takes the access away there (we ask Google for no revoke, on purpose). So the last words of 12.TIMP-7, that the access is gone at the vendor, do not hold for Google. A Google calendar connection is different: removing it does ask Google for a revoke, which may end the same person's Sheets and Contacts connections; try that too.
   - Confirm: the other connection read after the removal, and what the Google Account showed is written in `docs/DECISIONS.md`.
12.TIMPVG-7 (Claude, with the first real sheet) **Look whether a customer needs the address behind a link**: in a sheet with hyperlinks or person chips only the shown text is read, not the address behind it.
   - Confirm: a line of `docs/DECISIONS.md` says whether it is needed.
12.TIMPVG-8 (Claude, after 12.TIMPVG-1 and, for the sign-in, 12.TIMPVG-3) **Grant the features in order**: grant `connectors.core`, `connectors.oauth`, `intake.google_sheets` and `intake.google_contacts` to one test workspace, and to customers only after 12.TIMPVG-2 to 12.TIMPVG-7. Tell whoever runs an import, in these words: "If someone moves or deletes rows in the sheet while it is being imported, a row can be missing without a message; do not edit the sheet during an import, or run the import again afterwards."
   - Confirm: the test workspace has the four keys and a connection of each kind passes its test; no customer workspace has them earlier.

**Order of the lines 12.TIMPVM-1 to 12.TIMPVM-6: start with Microsoft's terms (12.TIMPVM-3).** On a no, reading contacts stays off and the others are not needed for it. The numbers are names, not the order.

12.TIMPVM-1 (**owner**) **One app in Microsoft Entra for reading Outlook contacts and for the Outlook calendar** (the sign-in of 12.TIMP-3 for Microsoft, and the app of 12.TSCH2-2: if that one exists already, add the missing permissions to it and make no second app), made with a **work account**: by our note, an app made with a personal one can never be verified. Account type "any Entra ID tenant and personal Microsoft accounts"; platform "Web"; redirect address `https://app.<APP_DOMAIN>/api/connections/oauth/callback`; one app with the delegated permissions of both, because the connectors `microsoft_contacts` and `microsoft_calendar` read the same two variables: `Contacts.Read`, `User.Read`, `offline_access` and, for the calendar (12.TSCH2-2), `Calendars.ReadWrite`, and no more; a client secret, with its end date noted. Set `OAUTH_MICROSOFT_CLIENT_ID` and `OAUTH_MICROSOFT_CLIENT_SECRET` where the client app and the job worker run (`.env.example`). These are not the variables of the app's own "Sign in with Microsoft" (2.T05-2).
   - **Before the secret ends, make the new one first.** Both are valid side by side (from memory): set the new one as `OAUTH_MICROSOFT_CLIENT_SECRET` for the client app and for the job worker, deploy both, then delete the old one at Microsoft. With a wrong or expired secret, no Outlook connection of any workspace (contacts and calendar) gets a new token, so reads and the calendar stop within about an hour, and staff get the alert `oauth_client_refused`; once the variable is right they go on by themselves, without a new sign-in (repairs 26; `autobuild/FINDINGS.md`, TIMPVM-F3).
   - Confirm: the app shows the redirect address and exactly the permissions above, and the end date of the secret is in a calendar.
12.TIMPVM-2 (**owner**, before the first customer with a work account) **Publisher verification**: a verified domain and a verified account of Microsoft's partner programme; free. By our note of Microsoft's pages (not tried), without it people of other companies cannot allow the app (AADSTS90094).
   - Confirm: the consent screen shows the app's publisher as verified.
12.TIMPVM-3 (**owner**, before a customer connects) **Have Microsoft's terms for Graph read for this use.** Nobody has read them for it; our notes name no clause against it.
   - Confirm: a yes or no is an `OWNER:` line of `docs/DECISIONS.md`. On a no, `intake.microsoft_contacts` stays off.
12.TIMPVM-4 (after 12.TIMPVM-1; this is also the check 12.TIMP-5 asks for) **Run the live check** with a work account and a personal account that hold the test data of section 6 of `docs/design/part-40-vendors/outlook-contacts.md`. Make an access token (`Contacts.Read`, `User.Read`) for each, set it as `INTAKE_MICROSOFT_ACCESS_TOKEN` (never in the repository) and run `pnpm test:live intake-microsoft`; then delete one contact, move another and run it again (an access token is good for about an hour). Finish both runs of one account and delete `.tmp/intake-microsoft-live.json` before the other account: the second run takes the first run's folders and tokens of changes from that file, whichever account they came from. It only reads at Microsoft. It prints what it finds; somebody compares it with this list (the list "Not confirmed" of `autobuild/archive/TIMPVM/reports/TIMPVMS01.md` with the `TIMPVMS01 (review)` lines of `docs/DECISIONS.md`, in short):
   - folders: whether the top list names the default folder and its subfolders; whether that folder answers under its own id; whether `parentFolderId` has the form of a folder's id (the costliest one: if not, a moved person may be named deleted); whether folder ids stay the same;
   - people: whether a person of any folder is answered by id, and what one in Deleted Items answers; whether a moved person is removed in one folder and a row in the other; whether every member asked for is there, `null` when empty; `primaryEmailAddress` (not asked for by the code); how birthdays without a year, empty dates and `/o=` addresses come;
   - requests and links: `$select` and its members, two preferences in one header, the page size, `$skiptoken` and `$deltatoken`, how lists of folders go on, the signs and lengths of ids and tokens, the status of a lost state;
   - groups: personal accounts, error answers, the members of a member;
   - only a real connection (12.TIMPVM-6) shows: the client secret in the body, how long a refresh token lives, a personal account with an unverified app, the consent screen, the answer for a mailbox that is not in the cloud.
   - Confirm: the run passes for both accounts, and each point is ticked in the head of `connectors/types/microsoft.ts`, or the code is corrected.
12.TIMPVM-5 (**owner**, before the first customer with a work account) **A short text a customer can send to its administrator** when only that person may allow the app, with the address for it: `https://login.microsoftonline.com/{tenant}/adminconsent?client_id=<the app's id>` (from memory, to be tried). Also from memory: that address asks for every permission the app has, so with one app for both (12.TIMPVM-1) also for writing calendars; the text has to say so if the page does.
   - Confirm: the address was opened once with an administrator of a second tenant and the text says what was seen.
12.TIMPVM-6 (after 12.TIMPVM-1; to customers only after 12.TIMPVM-1 to 12.TIMPVM-4; the two conditions in the code, TIMPVH and the repair of TIMPVM-F3, are met) **Try it in one test workspace** before any customer: grant `connectors.core`, `connectors.oauth`, `intake.microsoft_contacts`; connect and test the connection; then read, move a contact and read the changes. The app has no "Connect with Microsoft" button yet: the person who will sign in at Microsoft, signed in to the workspace with the right to build workflows, calls the procedure `connections.oauth.start` with the connection's id and opens the address it answers in the same browser within 10 minutes. Nothing in the app starts a read before TIMPVW: until then only the connection can be tried there, and the reading is 12.TIMPVM-4.
   - Confirm: the connection test passes; after TIMPVW, the moved contact comes as a changed row, not as a deletion. Only then, and with 12.TIMPVM-1 to 12.TIMPVM-4 done, to customers. TIMPVM-F3 is closed: a wrong client secret of ours marks no connection (repairs 26, `oauth-refusals.test.ts`).
   - TIMPVH has closed `import_*` to workflows: no step can read the address book of the person who signed in. In the test workspace sign in with a test account that holds made-up contacts all the same.
   - At the sign-in with a work account, whose codes are the long ones (from memory), look at the length of the code Microsoft sends back to the callback address (the value of `code` in the address of the request to `/api/connections/oauth/callback`, in the browser's network log with "preserve log" on; note the number of characters only, never the code). Above 2,048 (`MAX_CODE_LENGTH`, `connectors/oauth/callback.ts`) the sign-in ends in `oauth_bad_code`; then the bound has to be raised.

## Offline use on real phones (track T21C)

13.T21C-1 (**owner**, after the device page and the offline banner of `autobuild/UI_DEFERRED.md` exist, and with `offline.use` on for tenant number one) **Try offline use on real phones**: an iPhone (Safari, app added to the home screen) and an Android phone (Chrome, installed). Enrol, use the app, switch to airplane mode, close and reopen the app the next day, make three changes, reconnect. The build proved this with unit and API-level tests only, with a fake IndexedDB and no browser test (chain B); the browser facts of `docs/design/part-21.md` section 8 (a non-extractable `CryptoKey` stored in IndexedDB, `navigator.storage.persist()` and Safari's clearing rule, Web Locks and `BroadcastChannel`) were kept from memory, because the vendors' documentation cannot be reached from the build machine.
   - Confirm: on both phones the last screen appears offline, and the three changes are sent once.
13.T21C-2 (with 13.T21C-1) **If Safari's storage rules cleared a copy in that test, note it**: the device page must then say that the browser may clear offline data (`navigator.storage.persisted()` false).
   - Confirm: the result is noted as an `OWNER:` line of `docs/DECISIONS.md`.

## Part 45: websites and the shared knowledge base

From `docs/design/part-45.md`, section 17. Nothing is switched on before these are done; the build runs against stand-ins.

12.TWS1-1 (Claude, before the first site is online; **the owner has nothing left to do**: the yes to buy it was given on 26 December 2026, item 4.1) **A separate domain for the websites**: `vanyresites.com`, for at least two years. It is only for the customers' websites: it stays apart from `vanyre.ai` and `vanyre.app`, which the app, the workspaces and the portals use. Then `SITES_DOMAIN=vanyresites.com` is set in the hosting projects `client`, `admin` and `site` (Claude sets it; in the staff workspace project too if staff are to work on our own company's website there). Without it no website can be made, and the website server answers with an error and says why.
   - Confirm: the name is not the app's domain nor under it.
12.TWS1-2 (Claude, after 12.TWS1-1) **Create the hosting project `site`** from `apps/site`, one for each region, add the wildcard `*.vanyresites.com`: either the hosting company's nameservers, or its `_acme-challenge` delegation at the present ones; certificates then renew by themselves.
   - **Set in the project `site`:** `SITES_DOMAIN`; `APP_ENV=production`; `APP_REGION` (`eu` or empty in Europe, `na` in North America); the database addresses under their plain names `PLATFORM_DATABASE_URL` and, in Europe only, `TENANT_DATABASE_URL`, both of the database role `erp_client` and no other; `DATABASE_SECRET_KEYS`; the file store (`FILES_S3_BUCKET`, `FILES_S3_REGION`, `FILES_S3_ACCESS_KEY_ID`, `FILES_S3_SECRET_ACCESS_KEY`); `SITES_SIGNING_KEY` (32 random bytes); `APP_DOMAIN`, the same as in the project `client` (without it the plans on our own site have no link to signup); `PLAN_PRICES_MODE`, `live` when `STRIPE_SECRET_KEY` of the project `client` is a live key and `test` when it is a test key (no secret; without it our own site shows the plans without a price); with TWS15B also `VISITOR_TOKEN_KEY` (32 random bytes, the same in the project `client`; it signs only the link from the owner's price page to signup).
   - **Must not be there:** any key for payments, AI, connected services, sign-in, staff, mail or hosting, nor `HOSTNAME_HASH_KEY`, nor `DATABASE_DISPATCH_SECRET_KEYS`, nor a database address of another role (the full list is `packages/server/src/sites/secrets.json`).
   - **In other places:** `HOSTING_SITE_PROJECT_ID` (the id of the new project) in the project `client` (`HOSTING_SITE_PROJECT_ID_NA` for North America). Without it no company can connect its own domain, and deleting a workspace that has one waits for that name. `APP_ENV=production` on the worker too. `SITES_RISK_CHECK` stays **unset in every online project**: it is a test switch that lets every website through without looking at it.
   - **Memory:** the function of the project `client` needs 1 GB before `sites.edit` is switched on for anybody, because it decodes pictures.
   - **`sites.core`:** it was to stay off for everybody until tenant migrations 3811 to 3814 were in `main` together. They are, and the way they closed was tried again and found closed (step TWS1S12), so that is no longer a reason. The look at suspicious websites, the second reason, exists since TWS12. One reason stands: 12.TWS1-3.
   - **Who may read the hosting logs:** the hosting company's log of requests holds the full address of a private preview link, with its secret part. Anyone who can read the log can open the preview for up to 7 days. Give access only to those who need it.
   - **Check before the first site goes live:** that the hosting network keeps pages with our cache headers, carries a wildcard domain and thousands of customers' own domains (design `docs/design/part-45.md` section 18). The account has the Pro plan (`docs/ACCOUNTS.md`); whether that is enough has not been tried.
   - **After each release, once our own site shows the plans (`sites.plans`), and whenever `STRIPE_SECRET_KEY` changes its mode:** open the page with the plans, follow the link of each plan, sign in, and compare: the price on the site and the one signup shows are the same amount, currency, period and tax. If they differ, `PLAN_PRICES_MODE` is of the other mode: correct it. Nobody was charged the wrong amount meanwhile, for signup sells only at the price it shows itself.
   - Confirm: `https://<any name under the domain>/api/health` answers `200` and begins with `{"ok":true` (a `503` names what is wrong; for `foreign_key` the log of the project names the variables; `docs/RUNBOOK.md`, "The website server answers 503"); an unknown name answers 404 and the certificate is valid; a site that is paused is gone within 90 seconds, also when it was open in the network's cache; a second request for a page answers `x-vercel-cache: HIT`.
12.TWS1-3 (Claude, after 12.TWS1-2 and **before `sites.core` is switched on for any company**) **Measure again whether the websites slow the app down**, with the database on a machine of its own, as it is on the hosting. On the build machine, where the database shares the processors with the app, this target was missed on 1 January 2027: the record list took 1.20 times as long with the websites beside it (1.38 in the run before), the home page 1.03 (1.27); allowed is 1.05 (`docs/KPI_LOG.md`, KWS7). Until it is met, `sites.core` stays off and is in no plan.
   - Command: `node tools/kpi/sites.mjs --only KWS7 --part timing --gate`. It makes its database on the PostgreSQL server of the machine it runs on, so it has to be given one on another machine first; that is part of this work.
   - Confirm: the record list and the home page at most 1.05 times, in a reading that counts.
12.TWS3-1 (**owner**, before `sites.tracking` is switched on) **Read the consent question and the privacy text, and decide** (order 983: your yes is the approval; nothing waits for another lawyer). The question has two purposes, statistics and advertising. The texts are in `packages/site/locales/sv.json` and `en.json`, the lines that begin `visits.` (the question) and `legal.visits.` (the privacy page); ask Claude to show them to you as pages. Four things to answer:
   1. **Are the Swedish and English texts approved?** The Arabic texts were written by the build and read by nobody who speaks Arabic: say whether somebody shall read them before an Arabic website asks.
   2. **Who is asked.** Only where the law asks. Our suggestion: ask in the EU, the EEA, the United Kingdom, Switzerland and wherever we are not sure; do not ask in the United States. The list, with each law, its address and the day it was read, is in `packages/server/src/sites/consent/laws.ts`: only a country on the short list `NOT_ASKED` is free, and every other country asks, also when we do not know the country.
   3. **The legal ground where nobody is asked.** The privacy text names consent (GDPR, article 6(1)(a)) as the ground for keeping visits, also for countries where nobody is asked, and says beside it that there nobody is asked and anybody can refuse. Whether another ground shall be named for those countries is your decision; the wording is a proposal.
   4. "A browser can say by itself that its owner does not want to be tracked. Today that counts as a refusal everywhere, unless the person says yes on the site by hand. Shall it stop only advertising, and not statistics, in countries where nothing is asked? If you say nothing, it stays a refusal everywhere."
   - **The risks, to know:** a company in the EU is bound by the GDPR for visitors from everywhere, so where nobody is asked the tracking rests on the privacy text and the right to refuse, not on a yes, and no bar tells the visitor on arrival. Some states of the United States want a yes before data on health or on children is used, so the website of a clinic or for children needs the question everywhere; that is not built. The country is that of the visitor's internet address, so a VPN, a company network or a journey can make it wrong, both ways. When somebody sends a form, books or buys, the campaign's name in the page's own address (its `utm` values) is kept with the enquiry **also after a refusal** or without an answer; click ids, the landing address and the referring page are not. The company with the website answers for its visitors' data; the data-processing agreement names websites, forms, orders and visits.
   - **Your yes alone does not switch it on.** You need do nothing more, but Claude first settles TWS3-F6 (`autobuild/FINDINGS.md`): until then the page cannot find a person who asks a company to be forgotten, and does not say what he or she can do instead. No company gets `sites.tracking` before that.
   - Confirm: the texts' version is noted as `wording` 1.
12.TWS3-2 (Claude, after 12.TWS1-2) **See that the hosting network writes the visitor's country itself**, with an online website of a test company of our own that has `sites.tracking` for this check, with no real visitor's data and not on the owner's main domain (without the feature the answer is always `{"do":"nothing"}`, which proves nothing): from a computer in the EU, `curl -s -H 'x-vercel-ip-country: US' https://<a site>/_s/where` must answer `{"do":"ask"}`; from the United States, without the header, `{"do":"track"}`. If the first answers `track`, a visitor can only change his or her own question. Then the same on an own domain, with and without a customer's proxy before it, and a look at which of `PROXY_HEADERS` (`packages/server/src/sites/consent/country.ts`) the hosting itself writes on a direct request: there must be none. Only then do staff mark, company by company, that its own domains reach us directly (setting `visits.own_domains_direct` of the module `sites`, in the admin app "The company's own domains reach us directly"; `docs/RUNBOOK.md`, "Website visitors"); until then everybody is asked there, the owner's website on its own domain included. One case no setting covers: a company that puts a proxy of its own, which adds none of those headers, before its FREE address. The country is then the proxy's, and visitors from the EU behind a proxy in the United States are not asked; the look at a company's setup includes this question.
   - Confirm: the result is noted in docs/DECISIONS.md.
12.TWS3-3 (Claude, before `sites.tracking` is given to any company) **Rehearse the repair of the visitors after a restore of a whole database**: `docs/RUNBOOK.md`, "Website visitors after a restore of a whole database", from its first step to its last, on a hosted copy of a test database with made-up visitors: some refuse after the moment, some take back advertising alone, one is forgotten on request, one refuses while the switch happens. Afterwards none of them is tracked again and nobody else has changed. Until then those instructions were tried on a made-up case of two companies, and their last corrections on a few rows only.
12.TWS9-1 (**owner**, before `payments.tenant` is switched on) **Switch on Stripe Connect** in the Stripe account: fill in the platform profile; choose accounts whose fees and losses Stripe handles; add the webhook for connected accounts; set `STRIPE_CONNECT_SECRET_KEY` and `STRIPE_CONNECT_WEBHOOK_SECRET` in the project `client`, and `STRIPE_CONNECT_SECRET_KEY` also in the worker (it looks again at payments); neither ever in `site`.
   - Confirm: Claude runs `pnpm test:live payments` with a test account: pay, refund, dispute.
   - (from TWS9S01b) The live check has two runs, both with a **test-mode** `STRIPE_CONNECT_SECRET_KEY` and `LIVE_STRIPE_CONNECT_ACCOUNT=acct_...` (a connected test account that takes cards). The test account must also be paid out by Stripe (its bank details filled in), and have Stripe Tax set up with a test registration in Sweden, Germany and France. First run: `pnpm test:live payments` checks that Stripe carries the account's losses, takes cards for it and pays it out, and prints five Checkout pages; pay the first in a browser with the test card 4242 4242 4242 4242, the second with the card for a dispute, 4000 0000 0000 0259, and the other three with 4242 4242 4242 4242 and an address in Sweden, in Germany and in France, as each line says. Second run: `LIVE_STRIPE_CONNECT_SESSIONS=<paid>,<disputed>,<Sweden>,<Germany>,<France> pnpm test:live payments` (the session ids in the order they were printed) reads all five, compares Stripe's sum with ours in the three countries, refunds the first, and compares `charge.amount_refunded` with the refunds Stripe lists. The build had no account, so nothing was compared with a real answer: the shape of Accounts v2, the code `account_invalid` after access was taken away, the header `idempotent-replayed` on a stored failure, whether the account's page needs a list of configurations, that `stripe_balance.payouts` comes without being asked for, and the two card numbers, which are from memory.
   - (from TWS9) The webhook for connected accounts: address `https://app.<domain>/api/hooks/payments`, "events on connected accounts", with exactly these types: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.closed`, `account.updated`, `account.application.deauthorized`. Its signing secret is `STRIPE_CONNECT_WEBHOOK_SECRET`. Add no other type: each one about a payment of ours leaves an audit row that is kept.
   - (from TWS9) Where the two values are, in Stripe's dashboard (from memory; the menus may have moved): the key under Developers, API keys, "Secret key" (`sk_live_...`; for the live check that of test mode, `sk_test_...`); the signing secret (`whsec_...`) on the page of the webhook just made. Test mode and live mode each have their own key and their own webhook. Set them as variables of the hosting project and the worker, never in a document, a mail or a chat.
   - (from TWS9) The notices to a tenant's admins are mails from the platform unless the tenant has the notification centre: set `RESEND_API_KEY` and `EMAIL_FROM` in the worker too.
   - (from TWS9) `payments.tenant` stays **off for every tenant** until both functions in `packages/server/src/tenant-payments/seams.ts` are the real ones and that change had its independent review. Both are filled now (`isActiveSiteAddress` by step TWS1S08d), and that change had its independent review (`autobuild/archive/TWS1/reports/TWS1S08d.review.md`). The review itself changed how the site is read (in the caller's open transaction: `live` in `sites/serve.ts`, `checkOwnAddresses` in `prepare.ts`); somebody other than its author still has to read that part.
   - (from TWS9) The hosting company's own request log shows paths, and the token of a pay address is part of the path. Check who may read the logs of the project `client`, and give it to nobody who does not need it.
   - (from TWS9) Set `STRIPE_CONNECT_SECRET_KEY` in the project `admin` too: staff who cancel a refund of a closed workspace have Stripe asked first (`docs/RUNBOOK.md`, "A deletion waits for refunds"). A deletion waits for open refunds by itself, so workspaces with payments may be deleted, by hand or automatically. What still holds for `lifecycle.auto_delete`: 12.T11F-2, about invoices and other documents.
   - (from TWS9) The live check is `pnpm test:live payments` with `LIVE_STRIPE_CONNECT_ACCOUNT`, and a second run with `LIVE_STRIPE_CONNECT_SESSIONS` (the line "from TWS9S01b" above says how). Nothing was compared with the real Stripe. Tick each when seen:
     - [ ] the smallest amount of each currency (`packages/server/src/tenant-payments/amounts.ts`, written from memory) against Stripe's page
     - [ ] Stripe accepts that it takes the losses for the accounts of this platform
     - [ ] the event names for accounts made with Accounts v2
     - [ ] `identity.country` of a new account is the country that was chosen
     - [ ] after the tenant takes the platform's access away, Stripe answers 403 `account_invalid`
     - [ ] an account that is restricted still gets an onboarding page
     - [ ] a new account that is filled in shows `payouts` (without it no account becomes `ready`)
     - [ ] prices with tax inside give our own sum with Stripe Tax in Sweden, Germany and France
     - [ ] `charge.amount_refunded` equals the refunds Stripe lists
     - [ ] the largest amount (99,999,999 minor units, in the same file) against Stripe's page
     - [ ] a failure Stripe repeats for the same key carries the header `idempotent-replayed`, on `/v2` too
     - [ ] a key used again with other values is refused as `idempotency_error`
     - [ ] the account's page opens without a list of configurations
     - [ ] a disputed payment refuses a refund until the dispute is won
12.TWS10-1 (**owner, with a lawyer**, before `sites.shop` is switched on) **Have the sales terms read** that a shop offers a company as a start: order with obligation to pay, the right of withdrawal and its button (required since 19 June 2026), delivery, complaints.
   - Confirm: the text's version is noted.
12.TWS10-2 (Claude, before `sites.shop` is switched on) **Set `WITHDRAW_LINK_KEY`** (32 random bytes) in the project `client` only. When it is changed, the old value goes into `WITHDRAW_LINK_KEY_PREVIOUS` for as long as orders can be withdrawn from.
   - Confirm: the link in a test order's mail opens the order.
12.TWS12-1 (Claude prepares, **owner** signs, when some thousands of sites exist) **Ask for the sites' domain to be put on the Public Suffix List**, so that browsers treat each site as a company of its own. The list declines small projects.
   - Confirm: the request is accepted; the `_psl` record stays.
12.TWS15-1 (**owner** gives the facts, Claude does the rest; before 12.TWS12-2) **The postal address of Vanyre Group LLC** for our own website, as visitors shall see it; and, if the company has them, the register it stands in, its number there and its VAT number. The law wants the address on the site, and the draft (`templates/sites/owner.json`) cannot be saved without it.
   - **Claude:** before a version is made, make sure that `support@vanyre.ai` exists and receives mail: send one to it from an address outside and see it arrive. Then fill in the facts and make the version (`docs/HOWTO.md`, "Make a version of our own website from its draft"). It goes online only by a person's yes, after reading both languages.
   - **Closed for the EU until the owner has decided on the representative there** (12.4; he has been asked already). The website server cannot shut out single countries, so until then our own site does not go online at all. Our suggestion is a representative service in the EU; its name and address go into the privacy notice of the site before the yes.
   - Confirm: `sites.saveVersion` answers with a version and without notes, and the private link shows the postal address and `support@vanyre.ai` on "Contact" and "Company details".
12.TWS12-2 (Claude, after TWS12 and TWS15, only when the owner's site has its yes) **Put the owner's own website on the main domain**: `vanyre.ai` and `www.vanyre.ai`. The addresses `app.` and `admin.` stay with their projects; mail records are not touched. The repairs of SR-7 and SR-8 (sign-in), for which this waited, are in `main`. If the console answers that the name is taken, or the name was with a website in the last minutes: wait 5 minutes and try again (a call to the hosting that got no answer counts that long).
   - **Before:** the websites run (12.TWS1-1 and 12.TWS1-2) and `sites.core` may be switched on (12.TWS1-3). The staff project has `HOSTING_API_TOKEN`, `HOSTING_TEAM_ID` and `HOSTING_SITE_PROJECT_ID`; without them the answer is `hosting_unavailable`. The owner's company is active and is the only one with the override `staff`, and it has `sites.core`.
   - **In this order:** 1. Connect both names to the hosting project `site`, with the DNS entries the hosting asks for, until it calls both verified. 2. Switch on `sites.domains` for the owner's company (its page, tab "Plan"); without it the names are a 404. 3. The owner's website has its free address and is online by the yes of a person of that company. 4. In the staff console at `admin.vanyre.ai`: "Websites", that website, "Put on the main domain", type `vanyre.ai`, give a reason (`staff.sites.giveMainDomain`). It needs the right `sites.mainDomain` and a sign-in of the last 15 minutes.
   - **If the company that has the two names is deleted**, they stay connected to the project `site` and show nothing until staff give them to another website; to take them off the hosting, disconnect them there by hand.
   - Confirm: within 90 seconds both names show the website over `https`; `app.` and `admin.` still open and sign in; mail still arrives; the website's page in the console lists both as "Own domain"; after 10 minutes no alert `sites_main_domain` is open. To undo: "Take off the main domain" on the same page.

## Part 47: each user's own app

From `docs/design/part-47.md`, section 16. No account, key or paid service is needed.

12.TUP2-1 (Claude prepares, **owner** reads, with the lawyer who reads the other privacy texts, before `personal.fields` is switched on for customers) **Name users' own fields in the privacy notice and the data-processing agreement**: a member can keep notes on the company's customers that colleagues and the company's admins do not see in the app; the company's full export and recorded staff access contain them; they are deleted 30 days after the member leaves. When a customer asks to be forgotten, all members' own notes on that customer are deleted with it; when a customer asks what is stored about them, the owner's staff give the company these notes on request, because the company's admins cannot see them. A company must know this to answer such a person in time.
   - Confirm: both texts say it, in Swedish and English.

## Stored AI conversations (track T13D)

From `docs/design/part-13.md`, section 8.

12.T13D-1 (**owner, with the privacy notice**, before `ai.history` is switched on for a customer) Privacy notice and data-processing agreement: AI conversations are stored per user for 90 days by default (`ai.conversationDays`).
   - Confirm: the line is in both published texts.

## Part 46: the assistant (track TAS1)

- **46.TAS1-1** (Claude, after item 5.5, the AI key) **Check once with the real model that a turn can go on after a cut**: the calls of the earlier part go back with ids of ours (`done-1`) and without the model's thinking. Set `ANTHROPIC_API_KEY` and `AI_MODEL`, run `pnpm test:live assistant-turn`. Confirm: it passes; a refusal of the message by the provider would show as `ai_request`.
- **46.TAS1-2** (Claude, after item 5.5, the AI key) **Read the assistant's quality with the real model.** Set `ANTHROPIC_API_KEY` and `AI_MODEL`, run `pnpm ai:eval --task assistant --live` (efforts `high` and `medium`; it saves in seeded workspaces of the test database only) and commit the report in `docs/ai-eval/`. It gives KAS4, KAS5, the live part of KAS6, KAS11 and KAS16; none has been read yet, and without a key the command says "not live" and writes nothing. It asks more than 300 times for each effort and prints how far it is. A message whose permit request got no whole answer (5 seconds, 600 tokens with the thinking) proves nothing, so KAS16 is missed while there is one: then look at the limits of `assistant.permit` first. **`assistant.autosave` is switched on for nobody but the test tenant until a live report has KAS4, KAS11 and KAS16 at their targets. KAS11 (at most 10 % of 40 requests asked) cannot reach its target with TAS8's closed forms: on the stand-in 40 of 40 are asked.** So it stays off until the owner of that target changes it or a later track finds a safe way to read more. (TAS1S12b)
- 46.11 (Claude, with 46.TAS1-2; nothing for the owner) (TAS1) **Read with the real model how often the request for a permit is cut.** `assistant.permit` has 600 tokens and 5 seconds, the model's thinking included, at effort `high`. A cut answer gives no permit, so the user is asked and nothing is saved wrongly; but if many are cut, KAS16 is missed. The live run of 46.TAS1-2 names each such case ("proves nothing"). When more than one of ten is cut, set the effort of `assistant.permit` in `packages/server/src/ai/tasks.ts` to `low` and run it again.
  - Confirm: `pnpm ai:eval --task assistant --live` reports KAS16 as met, with at most one permit message of ten cut.
- **46.TAS1-3** (**owner**, before the assistant goes into a paid plan) (TAS1) **Put a price on the monthly AI allowance (`ai.tokens_month`) before the key `assistant.core` goes into a plan.** The allowance is how many tokens (the units the AI provider bills) a workspace may use in a month. A calculation, not a measurement, gives about US$ 15 of AI cost per user and month at 10 questions a day on 21 days, about 8 million tokens. A trial has 200,000 tokens a month unless its offer says otherwise: about five questions. Decide the allowance and what a plan costs with it.
  - Confirm: the plans that include the assistant have an `ai.tokens_month` value that you chose.
- **46.TAS1-4** (Claude, the keeper; nothing for the owner) **KAS8 is MISSED: the statements of one `send`.** With 5,000 tenants and 1,000,000 turns they take 62 to 150 ms at p95 on a session's machine, whose speed swings by nearly a factor of two (164 statements; 145 ms and 192 statements before the repair); the target stays 50 ms. The other parts of KAS8 are met. What would reach it is a change for every statement of the product, `prepare: true` in `packages/db/src/tenant-db.ts`, which the keeper takes with a review of its own (finding TAS1-V6 of `autobuild/FINDINGS.md`).
  - Confirm: with that change in `main`, `pnpm kpi:assistant --only KAS8 --gate` exits 0. Until then KAS8 is recorded as missed, never as met.

## Several databases (track TS6A)

- **TS6A-1** Before the first database with stored credentials: generate 32 random bytes (`openssl rand -base64 32`), set `DATABASE_SECRET_KEYS=k1:<value>` in both Vercel projects and as a GitHub Actions secret. Keep a copy in the password manager: without it the stored credentials cannot be opened. The portal project and the two job workers need it too: docs/HOWTO.md, "Register a database and its credentials", names every place.
- **TS6A-2** Run `pnpm db:databases set --id main --host neon --provider-ref '{"projectId":"<id>"}'` once (branches for exports and restores).

## Creating databases (track TS6B)

The GitHub secret `DATABASE_SECRET_KEYS` is item TS6A-1 above (the jobs `migrate` and `generated-migrations` read it); no step has set it. Commands and rules: `docs/RUNBOOK.md`, "Create a dedicated database".

- **TS6B-1** (Claude, at go-live) For `pnpm db:create --host neon`: a key exists (`docs/ACCOUNTS.md`). Check that the stored `NEON_API_KEY` is a key of the Neon organization (a personal key needs an `org_id`, which is not sent) and may create projects, that the plan keeps the restore history asked for (30 days; the free plan keeps less) and its project limit (open question E3: the build makes one project per database and says so when Neon refuses; no real limit was read; ask Neon for more before it is near). Then run `pnpm test:live neon`. Not known from the stand-in: how the project list ends, and whether a project whose creation answer was lost appears in it.
- **TS6B-2** When the first tenant requires Canadian hosting: create an Amazon RDS for PostgreSQL 16 instance in `ca-central-1` (smallest size that fits, encrypted, automated backups 30 days), an empty database, and run `pnpm db:create --host postgres --region ca --kind dedicated --id <id> --owner-url-stdin`.
- **TS6B-3** Give each platform (production, staging) a Neon organization of its own, or never use one database id on both: a project is found by its name `erp-<id>`. When `pnpm db:create --remove` refuses a project it cannot look into, look at it in the Neon console first.
- **TS6B-4** (Claude, with the first database on a real server) Check what the local server cannot show: the certificate check (`verify-full`; Amazon RDS needs its root file in `NODE_EXTRA_CA_CERTS`); whether the owner may create `erp_backup` with `BYPASSRLS`, and that `pnpm db:create` says so when not; that the host's own roles and extensions do not make the comparison with `main` fail; that `TEMP` is revoked where the host's own role owns the database (item 3.1, TSEC1); that a second database on the same server is noticed.
- **TS6B-5** (Claude, at the first release after the merge) Read the first hosted runs of the jobs `migrate` and `generated-migrations`: the changed workflows have not run against a hosted database.
- **TS6B-6** Before the first database that only the registry knows: add `DATABASE_SECRET_KEYS` to the daily `pnpm db:parts` of item 6.T11A-2. Without it the run cannot open that database.
- **TS6B-7** At the first `pnpm db:create --region na --host neon`, check that Neon still calls the region `aws-us-east-1`.
- **TS6B-8** Before the release that brings migration `3115`, run on the hosted platform database, as the migrator: `select id from platform.databases where id !~ '^[a-z][a-z0-9_]{0,30}$'`. Expected: no row. A row it shows does not stop the migration, but every later update of that row fails.
- **TS6B-9** (Claude) Before the first hosted `pnpm db:create`: on a trial Neon project read the attributes and memberships of `erp_owner` (if the strict rule of the isolation check refuses one, the first Neon database would carry a standing critical alert); see what the API answers a key of another account for a project's id (404 or 403) and what a login to a deleted project is answered (`3D000` or another code: if another, a removal whose answer was lost needs `--project-gone`).
- **TS6B-10** (Claude) Before the first `pnpm db:create --host postgres` at a managed host: whether it has a database of its own that the owner may connect to and cannot open (Amazon RDS may); the creation would refuse with the SQLSTATE when its roles exist already.
- **TS6B-11** Before the first hosted `dispatch` credential: make the ring with `openssl rand -base64 32`, set `DATABASE_DISPATCH_SECRET_KEYS=k1:<value>` for the two job workers and on the operator's machine, in no project (`docs/RUNBOOK.md`, "Rotate DATABASE_DISPATCH_SECRET_KEYS").
- **TS6B-12** (nothing to do; waits for the answer on the time budget of the acceptance run) The suite `migrate-all` is not in the acceptance run: it needs 101 s by its slowest run. `ERP_SLOW_TESTS=1 pnpm test packages/db/test/migrate/targets.slow.test.ts packages/db/test/migrate/all.slow.test.ts packages/db/test/migrate/versions.slow.test.ts packages/db/test/migrate/owner-lists.slow.test.ts packages/db/test/generated/registry.slow.test.ts`. Nothing runs its slow files by itself, so whoever changes how a database is made, removed or migrated runs it by hand.
- **TS6B-13** (nothing to do; waits for the same answer) The suite `hosts` is not in the acceptance run: it needs 151 s by its slowest run. `ERP_SLOW_TESTS=1 pnpm test packages/db/test/hosts tools/neon-mock tools/db/create.test.ts tools/db/create.slow.test.ts packages/db/test/registry/no-leak.test.ts packages/db/test/registry/no-leak-commands.slow.test.ts`. Nothing runs its slow files by itself, so whoever changes how a database is made, removed or migrated runs it by hand.

## API keys and the public API (track T09A)

- [ ] **Owner: decide which plans get `api.keys`** (the public API under `/api/v1` and the workspace's API keys). It starts off in every plan. Until then grant it per workspace: staff application, the tenant, Overrides, `api.keys` on. There are no screens for keys yet (`autobuild/UI_DEFERRED.md`); they are made with `apiKeys.create`.
  - Confirm: the answer is an `OWNER:` line of `docs/DECISIONS.md`.

## Parts 48 to 57: industry modules (the owner's plan of 23 December 2026)

Each of these is built behind an adapter with a stand-in and stays off until its contract and key exist (`docs/plan/OWNER_PLAN_2026-12-23.md`, rule 5). None blocks the build; each design says which supplier it proposes per country and how to confirm the step.

- Registers of units (ownership, technical data, risk and history data) and ownership reporting, per country.
- Market price data and trade statistics.
- Trade systems, and parts and technical data.
- Marketplaces where listings are published.
- Picture editing and photo suppliers.
- E-signature and electronic identity; credit checks.
- Lenders, insurers, guarantee suppliers and manufacturers.
- Local payment and payout providers.
- Accounting systems and bank statements, where a company keeps its books elsewhere.
- Transport, and tracked phone numbers.

### Part 48: the format of an industry pack

- **TIP1-1** (a Swedish speaker): read the Swedish words of the three packs and of the neutral list once. The files: `packages/industry-packs/packs/vehicles.json`, `boats.json`, `services.json` and `packages/industry-packs/src/words/unit.ts`. Design 48 calls it 12.TIP-3; nothing waits for it.
- **TIP1-2** (Claude, or a person who can open the source): the parts of the pack facts that were not confirmed; `docs/research/dealership/pack-facts.md` marks no whole row `confirmed: false`, so each is named with the fact it was left out of. Nothing waits for it.
  VEH-1 (the number has 17 characters; used by `unit.identifiers[0].check` of vehicles): how countries other than the United States and the European Union number vehicles, and how motorcycles are numbered in the European Union.
  VEH-2 (the ninth character is a check digit by law; same place): the same for other countries and for motorcycles in the European Union.
  VEH-3 (17 characters from the model year 1981; `unit.identifiers[0].pattern` of vehicles): that numbers from before 1981 are shorter; the standard ISO 3779 was not read (paid).
  VEH-5 (the DVLA format; `unit.identifiers[1].pattern`): that the DVLA format is that of Great Britain only, and the formats of other countries.
  BT-1 (the parts of a European hull number; `unit.identifiers[0].pattern` of boats): that it has 14 characters, and the length of its parts (the harmonised standard was not read by the pack's step). `docs/DECISIONS.md` (TIP9S03) and `packages/units/src/check-digit.ts` name clause 4 of ISO 10087:2006: 14 characters (2 + 3 + 5 + 4). Left: confirm it at the source and enter it in pack-facts.md.
  BT-2 (no law read names a check digit; `unit.identifiers[0].check` of boats): whether ISO 10087 has a check digit (paid, not read by the pack's step). `docs/DECISIONS.md` (TIP9S03) and `packages/units/src/check-digit.ts` name clause 4 of ISO 10087:2006: it fills all 14 characters, no check digit. Left: confirm it at the source and enter it in pack-facts.md.
- 12.TIP-4 (**Claude**, after TIP10, with a hosted app and TIP6's screen) **Try the code reader on one iPhone and one Android phone** with a printed code. The light of the camera must go out on close, on changing to another program and on locking the screen; on the iPhone the header `Permissions-Policy` does nothing, so this is the only proof there. Try also, since no test here can show it: whether the browser's question for the camera hides the page; a phone call and another program taking the camera while it is on; the camera's light on the iPhone; an iPhone photo (HEIC) through *Choose a picture*; a hand scanner with a GS1 code (is U+001D sent as Ctrl+]?). And read the header `Permissions-Policy` of the hosted client on `/`, on a deep path and on `/api/health`, and that the admin app still says `camera=()`.
  - Confirm: the answers stand in `docs/DECISIONS.md`, one line each.

### Part 49: buying and intake

- **Accountant, Sweden** (before `buying.part_payment`, `buying.settlements` or `buying.consignment` is switched on for a customer): confirm in writing (1) that a unit taken in part payment is set off as a payment and the sale invoice shows full price and full tax; (2) what a self-made receipt for a purchase from a private person must contain, that such sellers may share one supplier record with the name on the bill and the receipt, and the tax code "purchase without tax"; (3) booking a loan larger than the value over a balance account, outside the scope of tax, and the text of that invoice; (4) consignment in own name with tax on the margin, in own name for a business owner, what the buyer's document must state when the unit is sold in the owner's name, and that an owner whose commission and costs are more than the price gets an invoice with tax over the rest. *Confirmed by:* the signed answer stored with the sources of the Swedish country pack, and its `version` raised.
- **Accountant or tax lawyer, United States, per state wanted:** may the value of a part payment lower the taxed amount, and what holds for consignment. Until then both are off there. *Confirmed by:* the pack rule for that state with its source.
- **Lawyer, Sweden and each further country:** the wording of the consignment agreement and of the purchase receipt; how long an identity number and a bank account of a private seller may be kept; whether and up to what amount cash may be paid out, and which identity checks the rules against money laundering ask for. *Confirmed by:* the approved texts in the print templates, and the amount in the setting `cashPayoutLimit` (cash is off until then).
- **Contract for market data, only if wanted (C49-6):** no supplier is chosen; which ones fit depends on the trade. For Swedish vehicles ask Bilvision and Autovista Group (Eurotax), for the United States J.D. Power and Black Book, for boats a separate search. These names are from memory and were not checked: ask each for an interface, price, and the right to store answers. *Confirmed by:* contract and key, then `MARKET_DATA_SOURCE` set and a test question answered.

### Part 50: inspection and preparation

None blocks the build (`docs/design/part-50.md`, section 18).

- 12.TPREP4-1 (from TPREP4) **The bucket's host in the security header of the portal.** As item 9.T03-2 for the app: add `https://<bucket>.s3.eu-central-1.amazonaws.com` to `connect-src` and `img-src` in `apps/portal/vercel.json`, else the browser refuses photos that somebody sends through a link. Waits for the bucket (item 2.11). To confirm: a photo sent from the page of a link arrives, with no "Content Security Policy" error in the browser's console.
- 12.TPREP5-1 (**owner**) **A carrier with a system for bookings.** The build report names WeDrive; any carrier whose system can quote, book, find a booking by our own reference, tell its state and cancel will do. Needed: its description of the system, a test access, and its yes to being used from inside our app. Until then transports are written by hand and `transports.booking` stays off. To confirm: one test booking with the carrier's test access appears once at the carrier and with its number in the app.
- 12.TPREP6-1 (**anyone with the phones**) **Photos on a real iPhone and a real Android phone**, after TPREP1 and again after TPREP6. Open a checklist, take ten photos, one of them sideways; they must appear upright within a minute. After TPREP6 also: aeroplane mode, ten photos, close the app, open it, switch the connection on; all ten arrive once. No browser in our tests has a real camera or a phone's storage rules.

### Part 52: sales and agreements

None blocks the build (`docs/design/part-52.md`, section 18). Until an account exists the stand-in answers and the screen says "not connected"; the way by hand always works.

- **52-1 (owner). A service for electronic signatures**, with national identities where customers want them. Needed: processing in the EU, a test access, signing by link without an account, a file sealed by the service, finding a request by our own reference, signed webhooks. Then set its keys as variables; the names stand in the driver's file. Confirm: a test file signed by two people comes back with the state "signed".
- **52-2 (owner). A supplier of telephone numbers** that rents numbers by an API, forwards calls and reports missed ones. Each number costs money every month: decide whether plans contain some or each is billed. No recording is built.
- **52-3 (owner). A supplier for credit and company checks, and one for checking identity**, per country. Read the terms on how long an answer may be kept.
- **52-4 (owner). Access to an official register** where changes of owner are reported, per country and class of unit. Only for the first country you name (C52-2).
- **52-5 (Claude, when the first company wants campaigns). A sender domain for newsletters** beside the one for ordinary mail, and a look at what the e-mail provider allows for newsletters and at which price: some want them on a separate stream or account. Confirm: a test campaign arrives, and pausing it stops no invoice.
- **52-6 (owner, with a lawyer).** The starting texts of agreements and condition sheets, the rule for newsletters per country (C52-3), and how long papers are kept (C52-4), before `agreements.core` and `campaigns.core` are sold in a country. Filling in PDF forms of others (forms of a trade association, for example) stays "not connected" until D12 (`docs/OPEN_QUESTIONS.md`) is answered with yes.
- **52-7 (anyone with the devices).** Sign one file on a real iPhone, a real Android phone and a tablet, once with a finger and once with a typed name; the file must be readable before signing.

### Part 53: financing and money around a sale

- **Lender (part 53, TFIN2).** Sweden: ask Santander Consumer Bank, DNB Finans and Wasa Kredit for access to their application interface for dealers' systems. United States: RouteOne or Dealertrack. These are proposals; contracts, prices and interfaces were not checked. Confirmed when a test application is approved in their test system.
- **Insurance and guarantees (TFIN3).** Sweden: If or Länsförsäkringar, and a company for guarantees; United States: none proposed yet. Confirmed by a test policy number.
- **Swish (TFIN10).** Get access to the test environment and its certificate. Each company later signs with its own bank and uploads its own certificate. Confirmed by one test payment and one test refund.
- **Fortnox and Visma eAccounting (TFIN7).** Register the platform as an integration partner with each, and set `OAUTH_FORTNOX_CLIENT_ID`, `OAUTH_FORTNOX_CLIENT_SECRET`, `OAUTH_VISMA_EACCOUNTING_CLIENT_ID`, `OAUTH_VISMA_EACCOUNTING_CLIENT_SECRET`. Confirmed when the test voucher and its reverse agree.
- **Lawyer (TFIN1 to TFIN3).** Sweden: what must stand beside a monthly cost, whether showing or arranging credit and insurance needs a licence or registration (the consumer credit act in force since 20 November 2026), and the sentence that the seller earns a commission. United States: the same under federal and state rules. Confirmed by a written answer with the day; it goes into the country pack.
- **Accountant, Sweden (TFIN5, TFIN6, TFIN12).** Confirm on the worked examples of `docs/design/part-53.md` 4.6, 4.7 and 4.12: the accounts 3211, 3212, 2616; that the purchase price share of a margin sale belongs in no box of the return; tax on an advance at receipt and the exceptions; the advance as a negative line on the final bill; whether money paid before a sale taxed on the margin is taxed when it comes (we hold it without tax until the sale); 2420 and 2890; unit costs into stock and to cost of goods sold, on accounts of their own (1461 and 4961 are our proposal), also for a unit that is ordered and not received yet; the limits for new units that are not counted in distance. Confirmed by a written yes per example.
- **Accountant, United States (TFIN5, TBUY3).** Which states tax only the difference when a unit is taken in part payment, and whether the tax provider can be told. Until then setting off such a unit is off there. Also (TFIN14): who reports a payout that a payment provider carries to a supplier, on Form 1099-K or 1099-NEC. Until then such payouts are off for legal entities in the United States.

### Part 54: service, work orders and staff time

None blocks the build (`docs/design/part-54.md`, section 17).

- **54-1. A supplier of parts and technical data.** One contract per trade and country, with the right to show its data inside our app. Until then only the stand-in answers and the feature `work.catalogues` stays off.
- **54-2. A lawyer's look at staff data**, per country, before `work.time`, `work.attendance` and `messages.staff` are sold there: rules for recording working time and how long it is kept, reasons of absence (illness is health data), agreement with staff representatives, private messages at work.
- **54-3. To know, nothing to do.** Until track T12I (erasing a person, part 12) is built, forgetting a customer or a member empties the workshop's records but not their change history and audit log. Until then no company should be told that a person was forgotten completely.

### Part 55: rental and storage

No supplier has to be contracted for this part. Signing is a supplier of part 52, payments and deposits of part 53.

- **An accountant confirms, for each country in use (Sweden first), four points** (tracks TRNT2, TRNT3, TRNT6): (1) the tax date of rent and storage billed in advance and afterwards; (2) whether damage, own risk and charges for a late return carry VAT or are outside it; (3) how a deposit that is held is booked; (4) when a cost of a supplier is passed on as the company's own sale and when as an outlay in the customer's name. Proposed: the accountant of the first company that rents. Done when the answers, with date and name, are lines in `docs/DECISIONS.md`; until then nothing is assumed for point (2): such an invoice cannot be posted before a person at the company has chosen the tax.
- **A lawyer confirms, for each country in use, the standard terms for private customers** (tracks TRNT1, TRNT5): own risk, late return, agreements that renew by themselves and how the customer must be told, notice, and what may be done with goods nobody fetches, and how long names, telephone numbers and photos of renters may be kept. Until then the platform ships no legal text of its own; the company writes its clauses. Done when the approved text is stored with its date and country.
- **Try one real label printer and one real scanner** with the printed codes (track TRNT4). Proposed: any label printer the first company already has; no purchase is needed for the build. Done when 20 printed labels are all read by an iPhone, an Android telephone and the scanner.
- **Try the customer's photo link on an iPhone and an Android telephone** (track TRNT3), with a photo taken in the browser. Done when both pictures are seen beside the rental.

### Part 56: showroom, portal, marketplace and auctions between companies

None blocks the build (`docs/design/part-56.md`, section 14). No official legal text could be opened when this was designed; what it says about the law rests on summaries, which is why the first three lines matter.

- 12.TSHO-1 (**owner**, with a lawyer) **The showroom and orders on a company's website.** Seven questions: may page views of a unit be counted without asking, when nothing about the visitor is kept; is a cookie allowed without asking when the visitor himself presses "remember this one"; is the lowest price of the last 30 days right beside a reduced price of one single used thing; which rights has a private buyer who orders one unit at a distance and pays a deposit; which words must stand beside a monthly cost; are the words beside *Accept* (an offer) and *Book* (a service) enough for a private buyer; and within how many days must a deposit go back when a bill that used it must be credited first. Until then counting stays off and the rest is built the strict way.
  - Confirm: the answers stand in `docs/DECISIONS.md`, one line each.
- 12.TSHO-2 (**owner**, with a lawyer) **The terms of the market between companies**, and how reports, stops and appeals must work under the EU's rules for online platforms; and whether a seller may cancel an auction that has bids until its end, with a typed reason, although a bid binds the bidder (built so). The draft of version 1 stands in `packages/market/src/terms.ts`. Two points of it to look at (TSHO18): 14 quiet days after a hand-over end an agreement as done even when the buyer had asked to cancel, which the draft does not say; and it says a bid cannot be taken back, while turning the market off ends the member's bids. Until then no company gets the market.
  - Confirm: the checked text is in the repository with its version, and `docs/DECISIONS.md` says who checked it.
- 12.TSHO-3 (**owner**, with a tax adviser) **Must deals between companies be reported to a tax authority by us as the platform?** The figures for it are kept from the first deal; nothing is sent. And one question about orders on a company's website: does the tax on a deposit arise on the day the buyer pays or on the day the company says yes? Until the answer it is the day of payment, booked when the company says yes, and paid back untaxed when it says no.
  - Confirm: the answer stands in `docs/DECISIONS.md`.
- 12.TSHO-4 (**owner**) **A name and an address for the public marketplace**, when it is wanted. Then Claude sets `MARKET_HOST`. Until then the marketplace does not exist.
  - Confirm: the address opens the marketplace.
- 12.TSHO-5 (**owner**, only when wanted) **A contract with a company that checks a buyer's identity online.** Until then the selling company checks by hand before it approves an order.
  - Confirm: one check with the test access appears on a test order.
- 12.TSHO-6 (**owner**, only when wanted) **A contract with a company that works out driving distances**, for a delivery price per kilometre. Until then prices go by areas that each company draws.
  - Confirm: one test address gives a distance and a price.

### Part 57: figures and advice

- **Trade statistics by make and district (TFIG9).** Contract and access with a supplier per country. Proposed from memory, to be checked with each supplier first: vehicles in Sweden, Mobility Sweden; other trades and countries, the national trade body. General statistics need nothing: Eurostat has no key; Statistics Sweden is open, its terms still to be read. Confirmed when: Claude Code runs the live check of the adapter with the new key and one published number matches the supplier's own table.
- **Lawyer, per country: figures about single employees and rankings (TFIG2, TFIG3).** To confirm, written here from memory: GDPR duties to inform and to weigh interests, Sweden's co-determination act (MBL section 11), Germany's works council right (BetrVG section 87(1) no. 6). Confirmed when: the lawyer has approved the text shown when the setting `figures.people` is turned on.
- **Lawyer: EU AI Act (TFIG1).** To confirm that the summary, which gets no figure about a person, is outside Annex III point 4(b), and the date from which those duties apply (law firms report 2 December 2027; the Official Journal was not checked). Confirmed when: a line in `docs/DECISIONS.md` names the answer and its date.
- **Accountant: the wording of group totals (TFIG8).** To confirm the sentence "management total, not statutory group accounts; profit on goods and units still held inside the group is not removed" and the use of each month's last exchange rate. Confirmed when: the sentence stands approved in `docs/DECISIONS.md`.

## Part 58: posting on a company's channels (the owner's plan of 23 December 2026)

Each platform must approve the owner's company's app before it may publish posts and read comments for customers. Until then a channel is built against a stand-in and stays off. The design is `docs/design/part-58.md`; what was read on each platform's pages is in its section 3. Where advertising (part 41) asks the same platform, make both requests together. None of this blocks the build.

12.TPO-1 (**owner**, with 41-4) **Meta: ask for the permissions for posts and comments.** In the App Review of our app: `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `pages_manage_metadata`, `read_insights`, `instagram_basic`, `instagram_content_publish`, `instagram_manage_contents`, `instagram_manage_comments`, `instagram_manage_insights`, all with Advanced Access. Then a second configuration of Facebook Login for Business with them; Claude sets its number as `POSTS_META_CONFIG_ID`.
   - Confirm: the app's page at Meta shows each permission as approved.
12.TPO-2 (**owner**, with 41-9) **LinkedIn: ask for the Community Management API.** LinkedIn takes the first request only from a new app that has no other product: make a second app with the same company page, ask for the Development tier, later for the Standard tier with a film of each use (Claude prepares the script), then for Standard on the advertising app. A refused app cannot ask again, so ask 12.TPO-3 first.
   - Confirm: the product stands under "Products" of the app, with the tier.
12.TPO-3 (**owner**; Claude writes the letter) **LinkedIn: ask these questions in writing.** Its terms forbid to "automate posting". (1) May a post that a person wrote and released go out at a later time he chose? (We found no rule against it and wait out of care.) (2) May a post written by our AI, which a person has seen and released, be published? (3) Do our database backups, kept for their normal time, break the rule that members' comments are kept at most 48 hours? Until the answers: no planned posts on LinkedIn, no automatic ones in any case, and comments are shown but not kept.
   - Confirm: the answer is kept, and `docs/DECISIONS.md` has a line for each question.
12.TPO-4 (**owner**, before track TPO8 is switched on) **TikTok: ask for the audit of the Content Posting API.** TikTok calls a tool that only posts to the accounts one's own team manages "not acceptable"; describe the app as what it is, a product for many companies. Before the audit it posts only privately.
   - Confirm: the audit's answer.
12.TPO-5 (**owner**, with 41-2) **Google: ask for access to the Business Profile APIs** (a form; before it the quota is 0) and add the permission `business.manage` to the consent screen; for YouTube `youtube.upload` and `youtube.force-ssl`, which Google verifies.
   - Confirm: the Cloud console shows a quota above 0.
12.TPO-6 (**owner**, only when X is wanted) **X: open a developer account and put in credit.** Read on 23 December 2026: 1.5 US cents a post, 20 cents with a link. Then set the monthly ceiling for all customers together in the admin app; without it X stays off.
   - Confirm: the ceiling is set, and one post of the company's own account went out.
12.TPO-7 (**owner** decides, Claude compares; question C58-1) **Choose who makes the AI's pictures** (a paid service). Track TPO17 waits for it, nothing else. Wanted: processing in the EU, no training on our requests, commercial use, a mark in the file that says "made by AI". Until then posts use the company's own pictures.
   - Confirm: the answer is an `OWNER:` line of `docs/DECISIONS.md` and the provider is in `docs/ACCOUNTS.md`; after TPO17 set the monthly ceiling in the admin app.
12.TPO-8 (Claude, after each approval) **Run each network's live check once** with a page of our own: `node tools/posts/live-<network>.mjs`. It posts, looks, changes, answers a comment and deletes. It also settles what the pages left open (design 3.4), above all the length limits of Facebook and Google, whether deleting works for our app, and whether a post can be made public in a second step. For Meta (`live-meta.mjs`): run it while no other tool copies posts to or from the Page and the account, for an exact copy of a test text among the Reels right after the second finish cannot be told from our own and would be deleted. Exit code 1 means: look for the printed run code by hand; it also comes when posts without a text appear during the run.
   - Confirm: the open values in `docs/research/posting-<network>.md` are marked as confirmed or corrected.
   - **Google Business Profile** (track TPO12; the other networks' tools come with their tracks; Google has no comments on a post). `node tools/posts/live-google.mjs --yes`. Without an argument it only lists what it would do and which variables are missing, and sends nothing. It is refused in CI.
   - Before: 12.TPO-5 is done (Google approved our project); the three APIs are enabled in our own Cloud project: Google My Business API, My Business Account Management API, My Business Business Information API; the place is a real, verified place of our own (a made-up one gets suspended).
   - It posts publicly, keeps at most two test posts at a time and deletes each again. It makes nothing after 20 minutes; with its looks a run can take about half an hour, and a post can be seen for that long. Take a fresh token. Best run when the day at the place and the day in UTC are the same (offers and events begin on the UTC day).
   - Variables, for this run only, not for the app: `POSTS_LIVE_GOOGLE_ACCOUNT` (`accounts/...`, the `name` of the account that holds the place, from `GET https://mybusinessaccountmanagement.googleapis.com/v1/accounts` with the same token); `POSTS_LIVE_GOOGLE_PLACE` (`locations/...`, the `name` of the place, from `GET https://mybusinessbusinessinformation.googleapis.com/v1/{account}/locations?readMask=name,title`); `POSTS_LIVE_GOOGLE_PLACE_NAME` (the `title` of that entry, exactly as Google gives it, sign for sign); `POSTS_LIVE_GOOGLE_TOKEN` (a fresh access token with the scope `https://www.googleapis.com/auth/business.manage`, of a Google account that manages the place, issued to our project); `POSTS_LIVE_GOOGLE_PICTURE_URL` and `POSTS_LIVE_GOOGLE_PNG_URL` (a JPEG and a PNG at `https` addresses, each at least 250 px on the short edge and 10,240 bytes, at most 5 MB); `POSTS_LIVE_GOOGLE_LINK_URL` (an `https` page to link to).
   - `--clean <code>` (with the same seven variables) deletes the posts a killed run left; the code of eight signs is printed at the start of a run and stands in every test post, `Test, please ignore (<code>)`. A run posts nothing while posts of an earlier run stand.
   - Exit code 0: the run was whole and nothing stayed. 1: it ended early or a post may still stand: **look at the profile by hand** and delete what is there. 2: nothing was posted (arguments, variables, place, posts of an earlier run, CI).
   - Each question gets one line `question <key>: <answer>`. A `no` with a status (Google refused the post) is told only where the plain post of the same kind was made. `text_max` (1,501 signs), `heading_max` (200), `code_max` (100), `terms_max` (1,501): `yes`, `no (cut)`, `no <status>`. `picture_png`: `yes`, `no` (Google rejected the post beside a plain post that was live), `no <status>`. `look_order` (newest first): `yes`, `no`. `edit_state` (a changed post stays `LIVE`): `yes`, `no`, `no (was_processing)`. `call_state` (the button to call ends `LIVE`): `yes`, `no`; a `no` does not rule out that the profile has no telephone number, so look at the number. `id_form` (ids and page tokens fit our assumptions): `yes`, `yes (no page token seen)`, `no`. `offer_button` (an offer keeps a button): `yes`, `no` (the offer is live without it), `no <status>` (an offer with a button is not taken).
   - `unclear (<why>)` settles nothing: the question stays open. `not_tried`: the run stopped before it (the line `no further post is made (...)` says why), or a post it needs was not made. `not_live_yet` or `control_not_live`: Google was still examining; run again later. `control_refused`: the plain post of the same kind was refused too, or not made; look at the profile and the account. `not_shown`: a look did not show what was asked about. `rejected` or `other_address`: Google refused the post or changed the address; look at it by hand. `too_few` (`look_order`): the list has fewer than three dated posts; run on a profile that has a post of its own. `not_live` (`edit_state`): the post to change never went live. `no_state`: Google named no known state. Any other word is the error it met.
   - By hand (`## For the live check` of `docs/research/posting-google.md`): `not_approved` (is an unapproved project answered 429 with the quota 0?), `list_empty` (is a place without a post answered `{}`? the tool says so when it sees it), `places_empty` (an account without a place), `remove_no_right` (403, not 404, for a post we lost the right to?), `unverified` (is a post at a place without Voice of Merchant refused?), `place_gone` (404 to a post at a place that is gone?), `edits_per_minute` (do posts count among the 10 edits a minute?), `picture_number` (two pictures?), `picture_largest` (over 5 MB?), `picture_fetch` (is the picture fetched within an hour?), `ai_field` (a field for "made by AI"?), `whole_day` (does 00:00:00 to 23:59:59 show whole days?), `day_zone` (do days count in the place's time zone?), `no_words` (a picture without text?), `managed_places` (is a place shared with a manager in his own account's list?), `place_by_name` (404 by name for a place that is gone?), `place_no_right` (403, not 404, by name?).
   - `offer_button_shown` (by hand: is the button shown to a customer? the tool prints the address of the offer and waits two minutes). `offer_button: yes` alone is not enough, for a kept field may still be ignored. On a yes: `choices.0.link` and `choices.1.unless`, with their two `sources`, leave `packages/posts/src/rules/google_business.json` (TPO9's file: chain E), and the refusals of a button and of a link on an offer leave `packages/posts-wire-google/src/post.ts`; the address then stands in the button and in `redeemOnlineUrl`.
   - **Facebook and Instagram** (track TPO10): `node tools/posts/live-meta.mjs --yes` (without `--yes` it only lists what it would do and which variables are missing, and sends nothing). Variables, for this run only: `POSTS_LIVE_META_PAGE_ID` (the `id` of our Page in `GET /me/accounts`, asked with a person's token); `POSTS_LIVE_META_PAGE_TOKEN` (the `access_token` of that Page in the same answer when it is asked without `fields`); `POSTS_LIVE_META_APP_ID` and `POSTS_LIVE_META_APP_SECRET` (the dashboard of our Meta app); `POSTS_LIVE_META_PICTURE_URL` and `POSTS_LIVE_META_VIDEO_URL` (a JPEG and an MP4, 9:16, 3 to 90 s, at `https` addresses of a host that lets `facebookexternalhit/1.1` fetch them); `POSTS_LIVE_META_INSTAGRAM_ID` (`instagram_business_account.id` of the Page in the same list; without it Instagram is left out). Before: 12.TPO-1 is done (Meta approved our app); the Page and the Instagram professional account joined to it are our own, and the person of the token may create content and moderate there and see its figures. It posts publicly on the Page and the account and deletes what it posted again. The 18 questions marked `(by hand)` in `docs/research/posting-meta.md` are answered beside it, four of them (`accounts_fields`, `accounts_limit`, `accounts_tasks`, `granted_me`) with a person's token.
   - **LinkedIn** (track TPO11). `node tools/posts/live-linkedin.mjs --yes=<number of the page> --part=1`, on another day the same with `--part=2` (without arguments it only lists what it would do and which variables are missing, and sends nothing; refused in CI). Before: LinkedIn has approved our application for the Community Management API (12.TPO-2); the page is one of our own, made for this and without followers; the token is from a fresh sign-in of an administrator of that page; nothing else uses the application that day (100 calls a day for a member). It posts publicly on the page, and deletes every test post again (`Test, please ignore`, with a code); exit code 1 means a post may still stand there or appear: look at the page. Variables, for this run only: `POSTS_LIVE_LINKEDIN_ORGANIZATION_ID` (the page's number, digits; it ends the URN `urn:li:organization:<number>` in the member `organizationTarget` or `organization` of the answer of `GET https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&state=APPROVED` with the same token and the headers `Linkedin-Version: 202611` and `X-Restli-Protocol-Version: 2.0.0`); `POSTS_LIVE_LINKEDIN_TOKEN` (an access token of that application, from the sign-in, with the scopes `w_organization_social`, `r_organization_social`, `w_organization_social_feed`, `r_organization_social_feed`, `rw_organization_admin`); `POSTS_LIVE_LINKEDIN_PICTURE` (path of a JPEG of our own, at most 6,291,456 bytes); `POSTS_LIVE_LINKEDIN_VIDEO` (path of an MP4 of our own, 5 to 20 MB and at least three seconds). The questions marked `(by hand)` in `docs/research/posting-linkedin.md` are answered beside it, by a person (a second account, a public webhook, weeks of waiting).
12.TPO-9 (**owner, with a lawyer**, before `posts.automatic` and `posts.comments` are switched on for customers) **Have three texts read**: the sentence with which a company agrees to automatic posts per channel; the line "Picture made with AI" (shown only where a channel or law asks for it, or where the company wants it), and whether the EU's rule asks for more; and the lines for the privacy notice on people who comment. Say in the terms that the company is responsible for what it posts.
   - Confirm: the texts are in the catalog and the notice.

## Stored totals (part 32, track TS9B)

Stored totals are built and off. In this order:

- **TS9B-1** **Switch stored totals on for the first workspace that needs them.** When: the first
  dashboard over a record type with 50,000 or more records appears. In the staff application open the
  tenant, then Overrides, set `totals.rollups` to on (steps and the one condition:
  `docs/RUNBOOK.md`, "Stored totals: switching on, reading, repairing"). Confirm: within a day
  `totalsRollups.tenant` shows the workspace's stored totals as `live`. Usual time: 5 minutes.
- **TS9B-2** **Measure the answer time on the hosted database, once**, after TS9B-1. Open that
  dashboard, reload it several times and read the time of the `records.totals` calls in the browser's
  developer tools; an answer from stored totals carries `computedAt`. The build's target is 150 ms at
  the database side; the browser's time includes the network. Write the reading as a new row at the
  end of `docs/KPI_LOG.md`, marked "hosted, TS9B-KT1". Usual time: 15 minutes.
- **TS9B-3** **A proposal for your decision: one sentence in `CLAUDE.md`.** `CLAUDE.md`, "Data", says
  a copy of record data is returned only after the record store re-checked the ids. Stored totals are
  the one exception (`docs/contracts/permissions.md` §5.2). The proposed sentence is "Stored totals
  (`tenant.totals_*`) answer only through the record store's `totals`, at most 120 seconds old
  (permissions.md §5.2)." `CLAUDE.md` was not edited. Confirm: you say yes or no. Usual time: 5 minutes.

## Connected platforms: Pipedrive (track TIMPV1)

- [ ] **TIMPV1-1 (owner, first): the terms.** Read Pipedrive's terms in full, or have a lawyer do it, on one
  question: may a competing product read a customer's data at that customer's request? Until this is ticked: no
  account, no app, no live check, and `intake.pipedrive` stays off. Nobody has read the full terms; the notes of
  part 40 report that a direct competitor may not use the service (`docs/design/part-40-sources.md` section 7.1;
  the same question for eight vendors is item 12.TIMP-1).
  - Confirm: a yes or no is an `OWNER:` line of `docs/DECISIONS.md`. On a no, the connector stays off.
- [ ] TIMPV1-2 (only after a yes to TIMPV1-1): **a Pipedrive test account with sample data** (organisations,
  persons, deals with archived ones and product lines, leads with custom fields, activities, notes, files).
- [ ] TIMPV1-3 (after TIMPV1-2): **run the live check.** Set the account's personal token as
  `INTAKE_PIPEDRIVE_TOKEN` (never in the repository), run `pnpm db:setup`, then `pnpm test:live intake-pipedrive`.
  It only reads and prints counts and codes. The token can write, so revoke it afterwards.
  - Confirm: the run passes and every object that has data gives rows.
- [ ] TIMPV1-4 (Claude, with TIMPV1-3, before `intake.pipedrive` is switched on): **check the facts no live answer
  has shown.** The counts do not show all of them; look at the answers where needed.
  - Where leads and lead fields say that there is more, and whether `next_start` comes with it.
  - Whether `activityFields` and `noteFields` exist as read and have a second page.
  - `sort` with two names on `/leads/archived` and with a direction on `/files`; whether ids of notes and files
    grow with time.
  - The form of custom fields on leads, and of a custom phone field.
  - The unit of `x-ratelimit-reset` (read as seconds; look at it first), what 429 and 403 mean, and whether
    `next_start` counts rows the token may not see.
  - Whether a changed line moves its deal's update time, and whether `/deals/products` gives the lines of archived
    deals.
  - The zone of times written `YYYY-MM-DD HH:MM:SS` (read as UTC).
  - Whether person fields and rows say `emails` or `email`, `phones` or `phone`, `ims` or `im`, and `label_ids` or
    `label`; which columns of activities stay empty.
  - Whether lists can hold rows marked deleted, give `null` for an empty list, or give a cursor longer than 2,048
    characters; whether a personal token works at `api.pipedrive.com` for every account.
  - Confirm: each point is ticked in the head of `intake/sources/pipedrive.ts` or
    `connectors/types/pipedrive.ts`, or the code is corrected.
- [ ] **TIMPVH-1** (Claude, the track of each vendor, before its connector is written; no code of track TIMPVH rests on these): **check what could not be read** (`autobuild/archive/TIMPVH/reviews/TIMPVH-vendor-facts.md`, "not reachable"): Salesforce's name rules and revoke address, Pipedrive's rule for company domains, ServiceTitan's status codes for a limit and a refusal, and Jobber's sign-in and limit. Confirm: each is written into the connector's file or that track's decisions with the address it was read at.

## Connected platforms: Notion (track TIMPVN)

- [ ] **TIMPVN-1 (owner, first): the terms.** May this product read a customer's data from Notion through Notion's
  programming interface (API)? The text to read is Notion's Developer Terms,
  `https://www.notion.so/Developer-Terms-ba4131408d0844e08330da2cbb225c20`, "last updated 2 April 2026", section 3.1.
  The words below were "read in a browser on 24 December 2026" by the planner of this work. The plain address gives
  a program an empty page with only scripts, so the builders could not compare the words again; the date and the
  address are confirmed by Notion's changelog. Read the page yourself before you answer.
  "You may not:"
  - **3.1(l)** "solicit or receive End User tokens, credentials, or Bot tokens from End User". In plain words: we may
    not ask a customer for their Notion token, or take it. A customer who pastes a token into our app is just that,
    and it is how the connection is built today.
  - **3.1(c)** "access or use the API in order to replicate or compete with the Services". In plain words: we may not
    use the interface to copy what Notion does or to compete with it. A product that moves a customer's tables away
    from Notion may count as that.
  - **3.1(h)** "use the API to develop an Integration that competes with or substantially replicates Notion’s
    Services". In plain words: the same ban, for the connection we built itself.
  - For the same person to look at, **3.1(g)** "use any scraping, data harvesting, web crawlers, or other data
    extraction methods to extract data from the API". In plain words: an import copies a customer's data out of
    Notion, which this may be read to forbid.

  On that text the entry with a pasted token **must not be switched on** without a decision of the owner or a lawyer.
  A sign-in with Notion (a later track, TIMPVO) would answer 3.1(l), but not (c), (h) and (g). Until this line is
  ticked: no account, no app, no token, no live check, and `intake.notion` stays off for everyone. **Importing
  Notion's export file does not depend on this.** The same question for eight vendors is item 12.TIMP-1.
  - Confirm: a yes or no is an `OWNER:` line of `docs/DECISIONS.md`. Then write the word `yes` or `no` behind
    the answer line below (the line then reads `Answer: yes` or `Answer: no`). Keep that line indented by two spaces,
    on a line of its own, or the live test stays locked: it wants both the tick and the yes. Tick this item only on
    a yes. On a no the key stays off for good.
  Answer:
- [ ] **TIMPVN-2 (only after a yes to TIMPVN-1): a test workspace and its token.** Make a Notion workspace with
  made-up data only, as point 8 of section 6 of `docs/design/part-40-vendors/notion.md` lists (every column type, a
  database with two data sources, a two-way relation, a relation to a table that is not shared, a row with 30 links,
  a table over 10,000 rows, archived and trashed rows, a guest in a people column, a file kept at Notion and an
  outside one). Make an internal integration with **read content** and **user information with e-mail** only, no
  write and no comments, share the test pages with it, and copy its token.
  - Confirm: the integration shows exactly those two rights and no other.
- [ ] **TIMPVN-3 (after TIMPVN-2): run the live check.** Set the token as `INTAKE_NOTION_TOKEN` outside the
  repository, run `pnpm db:setup`, then `pnpm test:live intake-notion`. It only reads and prints counts, codes,
  statuses and lengths, and takes more than ten minutes (it tries a cursor again after ten). Revoke the token
  afterwards. It does not try these; try them by hand before a second run: a row archived, a row restored from the
  trash (does its time of last edit move), a column renamed, a relation whose table is not shared.
  - Confirm: the run passes and the table counts fit the test workspace.
- [ ] **TIMPVN-4 (Claude, with TIMPVN-3): check the facts no page of Notion states.** Each is built on a guess:
  - Which characters a cursor and a property id can hold, how long a cursor can be and how long it lives.
  - How long an address or how many `filter_properties` a query takes (ours: 100 ids, 6,000 characters), and whether
    an encoded id goes into the query as it arrived (Notion's Python and Go examples encode it again).
  - Whether an ordinary answer carries `request_status`, whether search takes 100 results a page, and whether a
    second page takes a smaller size.
  - The order of rows with the same time of creation, also between queries that ask for different columns.
  - What the items of a rollup carry as their id, whether the pieces of one text stay one item there, what stands in
    place of the 26th mention in a text, and whether more than 100 pieces of a text, options or files are cut.
  - Whether `time_zone` of a date is ever filled.
  - What the made-up Notion only assumes: that a table in the trash still answers at its own address with
    `in_trash`, and that a database still lists a data source that cannot be read, with id and name.
  - Whether restoring a row from the trash moves its time of last edit, and whether a change of a formula, a rollup or
    the other side of a relation does (built as if neither did; the live check asks none of these).
  - Whether a query of 100 rows of a wide table answers within 3 seconds, and whether the request limit of a public
    connection counts per installed workspace.
  - Confirm: each point is ticked in the head of the file it concerns (`connectors/types/notion.ts`,
    `intake/sources/notion*.ts`), or the code is corrected.
- [ ] **TIMPVN-5 (only after TIMPVN-1, 3 and 4, and after TIMPVH is in main): switch it on.** TIMPVH makes it
  impossible for a workflow step to call the reading operations; it was not in the code when this was written. Grant
  `connectors.core` and `intake.notion` to one test workspace, then to customers. Tell a customer to share the parent
  page **and every related table** with the integration. Nothing in the app starts a read until the import's screens
  for connected platforms exist (TIMPVW).
  - Confirm: the test workspace's connection test passes, and no other workspace has the key.

## Part 39: the catalogue of businesses (track TLFC)

From `docs/design/part-39.md`, section 14 (39-3, 39-4). Nothing of this was run against a real bucket, a hosted database or Norway's register.

39.TLFC-1 (**Claude**, after items 2.11 and 2.12, which wait for the AWS keys; nothing else is needed from the owner; 39-3) **Give the monthly import its own key and fill the catalogue the first time.** (1) **The canary**, once, with the app's key (item 2.12): `printf x > canary && aws s3api put-object --bucket <the bucket> --key t/finder-canary --body canary`. It belongs to no tenant (theirs lie in `t/<uuid>/`) and nothing of the app reads or removes it. Every run of the import tries to read it and goes on only when it is refused; without the file a key that may read but not list would not be noticed, and the import cannot see that it is missing. So check it, **with the app's key**: `aws s3api head-object --bucket <the bucket> --key t/finder-canary` must answer (200, `"ContentLength": 1`); do not go on to a first run before it does. From then on the app looks each hour and raises the alert `finder_canary_missing` when the file is gone. (2) **The key**: a second access key on the bucket, for the import alone, with exactly this policy (put the bucket's name in twice):

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Sid": "CatalogueFiles",
         "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
         "Resource": "arn:aws:s3:::<the bucket>/p/finder/*"
       },
       {
         "Sid": "CatalogueNames",
         "Effect": "Allow",
         "Action": "s3:ListBucket",
         "Resource": "arn:aws:s3:::<the bucket>",
         "Condition": { "StringLike": { "s3:prefix": "p/finder/*" } }
       }
     ]
   }
   ```

   The operator is `StringLike`, never `StringLikeIfExists`: with that the key could list the names of every file, and the import refuses it. Try the key: `aws s3api list-objects-v2 --bucket <the bucket> --prefix t/ --max-keys 1`, the same without `--prefix` and with `--prefix ''`, and `aws s3api get-object --bucket <the bucket> --key t/finder-canary out`, `aws s3api list-object-versions --bucket <the bucket> --prefix t/ --max-keys 1`, `aws s3api put-object --bucket <the bucket> --key t/finder-canary --body canary --if-none-match '*'` and `aws s3api delete-object --bucket <the bucket> --key t/finder-never --if-match '*'` must each end with `AccessDenied` (`PreconditionFailed` is not that: it means the key may write, or delete); `aws s3api list-objects-v2 --bucket <the bucket> --prefix p/finder/ --max-keys 1` must answer. The import asks the same seven questions at each run and ends at any answer but a refusal. **Not verified against a real bucket** (only against AWS's documentation and a stand-in): that S3 answers the last two with `AccessDenied` to this key, and with `PreconditionFailed`, changing nothing, to one that may do it. See that here: the same two commands with the **app's key** must end with `PreconditionFailed` (`NotFound` would do for the delete), and `aws s3api list-object-versions --bucket <the bucket> --prefix t/finder-` with the key of the account that made the bucket (neither of the two may list versions) must then still show the one version of the canary and no delete marker. (3) **The database role.** On the hosted platform database, after the migrations have run, connected as the project's owner role (`erp_migrator` may make no role), by SQL and not in the host's console, which makes a role that can do more: `create role erp_finder_import login password '<a new long password>';` (in `psql`, `\password erp_finder_import` keeps it out of the history). Then, connected as `erp_migrator`: `select platform.finder_import_grants();` must answer `granted`. `no role`: it was made on another server. `not granted`: it can do more than sign in; drop it and make it by SQL. The import looks again at each run and refuses a role that is a superuser, has BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION, is a member of another role, or may read `platform.tenants`. Item 3.1 (`REVOKE TEMPORARY ... FROM PUBLIC`) must be done. (4) **The environment `finder-import` in GitHub, before any secret.** The secrets of the import are secrets of this environment, limited to the branch `main`, **never secrets of the repository**: GitHub gives those to a workflow of any branch, so whoever may push a branch could change the workflow there and read them; the `if:` in the file is no protection, because the branch can change that too. In a checkout, with a `gh` that may administer the repository:

   ```sh
   echo '{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' |
     gh api -X PUT 'repos/{owner}/{repo}/environments/finder-import' --input -
   gh api -X POST 'repos/{owner}/{repo}/environments/finder-import/deployment-branch-policies' -f name=main -f type=branch
   ```

   `gh api 'repos/{owner}/{repo}/environments/finder-import/deployment-branch-policies' -q '.branch_policies[].name'` must answer `main` and nothing else. (A private repository has environments with such a limit only on a paid plan; if GitHub refuses, set no secret.) If a run of the workflow came first, GitHub has made the environment without a limit; the two commands put the limit on it. (5) **Its secrets**, each asked for by the command and never typed on the command line: `gh secret set FINDER_S3_BUCKET --env finder-import`, `gh secret set FINDER_S3_ACCESS_KEY_ID --env finder-import`, `gh secret set FINDER_S3_SECRET_ACCESS_KEY --env finder-import`, and `gh secret set FINDER_IMPORT_DATABASE_URL --env finder-import` (the **direct** address of `erp_finder_import`; the owner's is refused). Only for a bucket outside `eu-central-1` also `gh secret set FINDER_S3_REGION --env finder-import`. `gh secret list --env finder-import` names them, and `gh secret list` (those of the repository) must name none that begins with `FINDER_`: one that does is removed with `gh secret delete <name>` and its key or password is made anew. The workflow no longer uses `MIGRATOR_PLATFORM_DATABASE_URL`. (6) **The first run.** After the migrations have run on the hosted database, start the workflow once: `gh workflow run finder-catalogue.yml -f release=latest`. By hand instead: `pnpm finder:import --release latest`, with `APP_ENV=production`, the `FINDER_S3_*` variables and `FINDER_IMPORT_DATABASE_URL`. Then staff put the release into use with the staff procedure `finder.catalogue.activate` (`release`, `content` as `finder.catalogue.list` gives it, `reason`); there is no page for it yet. From then on the workflow imports on the 24th of each month, and staff activate each new release.
   - Confirm: the run's summary shows the report with no line that begins `ATTENTION:`, and `finder.catalogue.list` shows the release as `ready`, after activation as `active`.

39.TLFC-1b (**Claude**, with item 2.12) **Narrow the app's own key.** The key of item 2.12 keeps what it has on `t/*` (`ListBucket` limited to that prefix) and gets only `GetObject` on `p/finder/*`, so that the app can never change the catalogue. Its `PutObject` on `t/*` is what puts the canary of 39.TLFC-1 there.
   - Confirm: with the app's key, `aws s3api put-object --bucket <the bucket> --key p/finder/refusal-test` is refused (`AccessDenied`), and `pnpm test:live files` (item 9.T03-1) still passes.

39.TLFC-2 (**Claude**, from the second month on) **Remove the releases nobody can go back to:** `gh workflow run finder-catalogue.yml -f clean=true`, or `pnpm finder:import --clean` with the variables of 39.TLFC-1 (`--dry-run` says first what it would remove). The release in use and the one before it stay. It refuses a bucket whose marker is of another database (`docs/RUNBOOK.md`, "The catalogue of businesses"). The bucket keeps old versions of a file for 30 days (item 2.11), so a removed release costs storage that long.
   - Confirm: the output names each removed release with its number of files, and `finder.catalogue.list` shows it with its files removed.

39.TLFC-3 (**Claude**, before launch, from a machine with access to `data.brreg.no`) **Ask Norway's register one live question**; the build never called it. The number is that of the register's own agency: `curl -sS -H "Accept: application/vnd.brreg.enhetsregisteret.enhet.v2+json" https://data.brreg.no/enhetsregisteret/api/enheter/974760673` (the header is the one the code sends). Then a search by name and postal code, once with `forretningsadresse.postnummer` and once with `postadresse.postnummer`: `curl -sS -G -H "Accept: application/vnd.brreg.enhetsregisteret.enhet.v2+json" https://data.brreg.no/enhetsregisteret/api/enheter --data-urlencode "navn=<name>" --data-urlencode "forretningsadresse.postnummer=<postal code>" --data-urlencode navnMetodeForSoek=FORTLOEPENDE --data-urlencode size=50`. Compare with `packages/server/src/finder/catalogue/register.ts`. Not confirmed by the documentation: how `FORTLOEPENDE` matches case, punctuation, word order and æ, ø, å (a unit spelt Bø may be missed for Bo); whether a search returns deleted units, and what the answer for a deleted unit holds; whether `_embedded` is left out when nothing is found; how large a page of 50 units really is (over 262,144 bytes the answer is null); and that each address filter is honoured alone.
   - Confirm: the field names, the answer for a deleted unit and the size of a search with 50 hits fit the code, or the code is corrected.

39.TLFC-4 (39-4) **The public page with the credits**: "Overture Maps Foundation, overturemaps.org", Foursquare with its whole notice, and Brønnøysundregistrene (NLOD 2.0, with a link to the licence and to the source), with the three licence texts of `tools/finder/licences/`, a statement of how we change the data, and how a business is removed: an address to write to, what to write (name, street, town, and whether it is the writer's own business), and what then happens. Staff look up the ids and take it out with the staff procedure `finder.removals.add` (`placeId`, `source`, `recordId`, `reason`; permission `advertising.manage`; `docs/RUNBOOK.md`, "Take a business out"). There is no page for staff yet. **What the page may promise, and no more:** (a) with the right place id the business is hidden from every search at once; with a wrong one nothing is hidden, so staff look at the answer (`inUse`) and search afterwards; (b) every later import leaves it out; (c) the files of the release in use and of the one before still hold it, where no search shows it, until those releases are replaced and a clean (39.TLFC-2) removes them, and the bucket keeps the old versions of removed files 30 days more (item 2.11); (d) our own record keeps the ids and the reason for good, also when the removal is taken back: neither name nor address, as long as staff write none into the reason; (e) a lead that a company using the product has saved is that company's own data and stays: the business asks that company. Whether that is enough is the owner's question in `docs/OPEN_QUESTIONS.md`. The texts are in `THIRD_PARTY.md`, "Open data". Only named here: the owner's list of the whole part is written by track TLFZ.
   - Confirm: the page is published before places of the catalogue are shown to a customer.

## Lead finding (part 39)

39-1 (**owner, with a lawyer**, before the first letter) **A lawyer answers the ten questions of section 6.4 of `docs/design/part-39.md`.** Then staff enter the approval, country by country and channel by channel (`approvals.set`), with the name of the document. Until a country is approved nothing goes there, on any system. The rows to approve, each with its sources: `packages/finder/src/data/law.json` (first e-mail: Sweden, Finland, Norway, France, Ireland, the United Kingdom, the United States, Canada; calls by a person: Sweden, Finland, Norway, France).
   Points that came up while the rules were built, to put to the lawyer with the ten questions:
   - Sweden: a company number alone is taken as proof of a legal person when it begins with 2, 5, 7, 8 or 9 (question 4). Skatteverket's SKV 709 says that the form cannot be read from the number alone.
   - Sweden: calls to companies rest on thin text (21 § of the marketing act; question 8).
   - Canada: an address known only from the catalogue is not enough evidence of consent by publication; the page where the business itself shows it is needed (question 3).
   - The United States: a website's notice that it does not pass addresses on should count as "the site says no" (`siteSaysNo`), so that nothing is sent: is that right?
   - The stop page has no field for a data protection officer (GDPR Article 14(1)(b)): is one needed, and whose?
   - The United States and Canada get the same stop page as Europe, with the rights of the GDPR on it: may it promise them there?
   - The fixed texts in Finnish, Norwegian, Swedish and French (`packages/finder/src/data/fixed-texts.json`) were read by no native reader (question 9). A change of them after the approval closes the country until it is approved again.
   - `ico.org.uk` and `reportfraud.ftc.gov` could not be opened while building: check both addresses and the names of the two authorities on the stop page.
   - Confirm: each approval names the lawyer's document; a country without one stays shut.

## Advertising: the door to the platforms (track TADH)

Nothing here is needed to start any app; a platform without its variables is not available. The applications are 41-1 to 41-14, the live checks 41-TADH-1 to 9.

- **41-TADH-10** **Register the redirect addresses** in each platform's app. At Google, Meta, Microsoft, TikTok and LinkedIn: `https://app.<APP_DOMAIN>/api/connections/oauth/callback` (customers' sign-in, and the manager tool's for Meta, TikTok and LinkedIn, which paste it). Besides, for the tool's loopback address: `http://127.0.0.1:28741/callback` at Google and `http://localhost/callback` at Microsoft. Usual time: 10 minutes per platform.
- **41-TADH-11** **Make the key pair once** with `node tools/ads/manager-key.mjs` (it prints both, writes no file). Set `ADS_MANAGER_PUBLIC_KEY` in the admin project, and `ADS_MANAGER_PRIVATE_KEY` in the client project and the worker, never the other way round: the admin API refuses to run while the private key is set there. Usual time: 10 minutes.
- **41-TADH-12** **Set the variables, per project.** Client project and worker: `OAUTH_GOOGLE_ADS_ID`, `OAUTH_GOOGLE_ADS_SECRET`, `OAUTH_META_ADS_ID`, `OAUTH_META_ADS_SECRET`, `ADS_META_CONFIG_ID`, `OAUTH_MICROSOFT_ADS_ID`, `OAUTH_MICROSOFT_ADS_SECRET`, `ADS_MICROSOFT_DEVELOPER_TOKEN`, `OAUTH_TIKTOK_ADS_ID`, `OAUTH_TIKTOK_ADS_SECRET`, `OAUTH_LINKEDIN_ADS_ID`, `OAUTH_LINKEDIN_ADS_SECRET`, `ADS_MANAGER_PRIVATE_KEY`. Admin project (and staff worker): `ADS_MANAGER_PUBLIC_KEY` only. A staff member's machine, for the sign-in tool: the id and secret of the platform signed in to (`ADS_META_CONFIG_ID` too for Meta) and `APP_DOMAIN` for Meta, TikTok and LinkedIn; on test hosting also `DEPLOY_MODE`, `APP_ENV`, `TENANT_DOMAIN` and `ADMIN_HOST`. The Microsoft client secret has an end date: renew it before. Usual time: 20 minutes.
- **41-TADH-13** **Sign our company in once per platform**, after 41-TADH-10 to 12 and the manager account exists (41-3 to 41-9), as a staff member with `advertising.money`, on your own machine (read "Renew a manager credential" in `docs/HOWTO.md` first: no managed request goes out until the credential is ready). `--external-id` is our manager account (LinkedIn: the member id of the person signing in):
  - `node tools/ads/manager-sign-in.mjs google --external-id <id> --admin https://admin.<domain>`
  - `node tools/ads/manager-sign-in.mjs meta --external-id <id> --admin https://admin.<domain>` (paste the system user's token or the address)
  - `node tools/ads/manager-sign-in.mjs microsoft --external-id <id> --admin https://admin.<domain>` (Microsoft asks for a second factor: have it ready)
  - `node tools/ads/manager-sign-in.mjs tiktok --external-id <id> --admin https://admin.<domain>`
  - `node tools/ads/manager-sign-in.mjs linkedin --external-id <id> --admin https://admin.<domain>`
  - Confirm: the tool prints "stored", and `advertisingManagers.list` then shows `ready`. Usual time: 10 minutes each.
- **41-TADH-14** **How TikTok's access is ended** (we make no revoke call): the person who signed in removes our app at `https://ads.tiktok.com/ac/page/authorizations`. For our manager, do that and then sign in again (41-TADH-13); for a customer's connection, the customer does it. Meta: Business settings, Integrations, Connected apps. Microsoft and LinkedIn: the app is removed in the person's account settings. Usual time: 5 minutes.
- **41-TADH-15** **Check what no page showed and no line above covers**, once the variables are set and a test account exists: what TikTok's identity list of our Business Center holds; that Meta adds Page tokens to `owned_pages` and `promote_pages`; Google's query system parameters; the member names of Microsoft insertion orders (TADB2 Q41.1558); that each platform takes the pauses and removals in the forms of the wires' fixtures. Live check: `node tools/ads/live-<platform>.mjs` (41-14) where the platform's tool exists. Usual time: 30 minutes each.

## Google Ads wire (track TADG)

The part of the Google connection that writes the requests and reads the answers is built. It has never talked to Google. Nothing here needs doing today.

- **TADG-1** **Try the Google connection against the real Google, once.** When: after the track TADG2 has built it and Google has approved our project (41-2 and 41-3). Run `node tools/ads/live-google.mjs` (TADG2 builds it; it does not exist yet). It makes a paused campaign, reads it back, removes it, and spends nothing. Somebody technical then checks what Google's own pages did not settle. That one run cannot show all of it; what it cannot show stays open until the first real use, and nobody may rely on it before. The full list is section 7 of `docs/research/advertising-wire-google.md`:
  - **How Google reports a fault:** the full form of an error, and of an error for only some of a list; that an empty answer has no `results` field.
  - **Campaigns (money and reach):** (1) whether Google accepts a new daily budget that sends the campaign's own budget along (the second operation of `setBudget`, OP3). If it refuses, two readings exist and TADG2 decides with the answer: the research document says never to send the amount without the second part (the change then fails and nothing changes), the plan of step TADGS10 says to send the first part alone; (2) that "only people in the chosen places" works on Performance Max and Demand Gen; (3) age and gender limits on search, and that Demand Gen keeps to them; (4) changing the bidding without a limit; (5) that two automatic settings of Performance Max can be switched off; (6) what Google does with a keyword or a phone number that is sent a second time; (7) that removed items can still be read, and whether the last group of a campaign can be paused; (8) interests, and a distance around a point on Performance Max and Demand Gen, both of which we refuse today.
  - **Lead forms and leads:** whether a second link of the same form is told apart; the form of the phone number; the thank-you address behind the button; the longest business name and description; a form on a Performance Max campaign; whether a version number of the notification must be sent; whether Google accepts our question for leads by their time; whether the id in Google's notification is the id of the lead in the list; how the notification writes numbers.
  - **Results sent back:** the longest event key; how old an event may be and how long a new conversion must wait; the form of a refusal; whether an e-mail or phone alone is enough for an account.
  - **Accounts and money limits:** how a credit of Google counts in a new account limit; the time zone of the limit's dates; how soon a new account is listed; figures of up to 100 days in one question.
  - **Two more points:** whether Google ever gives a negative conversion value (one would make a whole page of figures unreadable), and whether the list of leads can hold a lead whose form belongs to another account, for example a manager account (it would make the whole page unreadable).
  - **Left open by the money review of 24 December 2026, finding 5:** a change counts as done when Google's answer names the right object, so a setting that Google ignored or changed (paused, end day, only people in the chosen places, `optimizedTargetingEnabled` off, the amount) is not seen. Read each back after creating, and decide whether the connection asks Google for the changed object (`responseContentType: 'MUTABLE_RESOURCE'`) and compares it.
  - **Left open by the money review of 24 December 2026, finding 10:** if Google does give a negative conversion value, the cost of that page must still be read. Today the whole page is unreadable, and the spending guard sees no cost for it.
  - **Spending by country (for the surcharges):** whether Google's `user_location_view`, which gives the cost by the country a person was in, covers Performance Max, whether its rows add up to the cost of the campaign, and whether Google counts the surcharge on this split.
- **TADG-2** **Google's version `v26` ends in November 2027.** Somebody raises the version before that date (`docs/HOWTO.md`, "Raise the Google Ads API version"). Google names only the month, so plan to be done before 1 November 2027.
- **TADG-3** **In each advertising account that uses lead forms or sends results back, a person accepts Google's terms once, by hand:** the terms for lead forms and the terms for customer data, in Google's web interface. Until then Google refuses.
## Several databases: copies and sleep (track TS6C)

- **TS6C-1** (once databases are registered) Switch the copy job to the registry. In the job's secrets, never in a hosting project: `BACKUP_DATABASES=registry`, `BACKUP_PLATFORM_URL` (the direct address of the platform database as `erp_backup`) and `DATABASE_SECRET_KEYS`; in `tools/backup/aws/backup.yml` these are the secret of `DatabasesSecretArn` (the word `registry`) and the parameters `PlatformSecretArn` and `DatabaseKeysSecretArn`. Seal each database's `backup` credential (`pnpm db:databases set-credential --id <id> --role backup`). Confirm: the next morning `pnpm backup:verify --registry` ends with `verify: ok`. While the platform and `main` are one database, it is copied twice (`docs/RUNBOOK.md`, "The nightly copy over the registry").
- **TS6C-2** (only worth it once a dedicated database exists) Sleeping stays off until the job workers and the staff app with TS6CS10 run, and for a customer until finding TS6C-L2-2 is repaired (some repair jobs, quotas among them, can run up to two hours late). Then `pnpm db:databases sleep on` (`docs/RUNBOOK.md`, "Switch sleeping on or off"). Confirm: `pnpm db:databases list` shows `sleep=on` or `asleep until <time>` for the dedicated database.
- **TS6C-3** (nothing to do; waits for the answer on the time budget of the acceptance run) Three test suites of this track, `sleep`, `worker-registry` and `backup-registry`, are not in the acceptance run yet: the step "acceptance with its own suites" is not met. They need 109 s. `pnpm verify` runs all their cases.

## Imports (track TIMPS1)

Nothing here is needed to start any app: the import core has no new required variable, and `intake.core` is off. A file needs the bucket and the scanner of item 2.13; without a bucket `files.start` answers `files_not_configured`.

- **TIMPS1-1** (before `intake.core` is switched on for anybody) **Give the import job's process about 1 GB of free memory.** The job runs in the worker, and in the client API too, whose cron runs it while no worker is alive: both need about 1 GB free. On a smaller worker lower the two variables to 500,000 cells and 100,000 rows, in both: `INTAKE_FILE_MAX_CELLS=500000` and `INTAKE_FILE_MAX_ROWS=100000`. What was measured is the peak of the whole test process (936 MB in step TIMPS1S06d, 820 MB after the merge of 24 December), not of a worker, on 4 cores; a machine with one core was not measured.
  - Confirm: the largest real file of tenant number one is read and the process was not restarted.
- **TIMPS1-2** (before the first customer imports) **Tell a customer whose roles see "own records only" that the importer owns every imported record** (design C13).
- **TIMPS1-3** (once, when the screens and the load exist) **Switch `intake.core` (with `records.csv`) on for tenant number one and import a real file of the company, then undo it.**
- **TIMPS1-4** (before `intake.core` is switched on for customers) **Say in the privacy text:** rows of an imported file are kept at most 30 days after the last activity on the import; and what the setting `ai.sends` sends to the AI provider (nothing, names, examples, or whole rows).

## Loading imports (track TIMPS)

Nothing here is needed to start any app: no new variable, migration or account (`KIMP4_SEED` is for one test only). `intake.core` stays off, and there is no import screen yet.

- **TIMPS-1** (before the first customer imports) **Tell a customer whose roles see "own records only" that those roles see none of the imported records until they are handed over:** the person who imports owns every one.
  - Confirm: the customer was told, and knows who imports.
- **TIMPS-2** (once, when an import can be started by a person; adds to TIMPS1-3) **Switch `intake.core` and `records.csv` on for tenant number one and import a real file of the company.** Compare the report with the file. "Then undo it" (also in TIMPS1-3) waits for undo and its own key: `docs/RUNBOOK.md`, "The key `intake.core`".
  - Confirm: the report says done, its counts and sums agree with the file.
- **TIMPS-3** (before `intake.core` is switched on for customers; with TIMPS1-4) **Say in the privacy text** that the rows of an imported file are kept at most 30 days after the last activity on the import, and what the setting `ai.sends` sends to the AI provider.
  - Confirm: the published text says both.

## Part 46: the assistant, voice (track TAS3)

Nothing here is needed to start any app; without the two variables a hosted app answers that speech is not available. `assistant.voice` stays off until 12.TAS3-1 to 3 are done, and in no plan until 12.TAS3-4 is.

12.TAS3-1 (**owner**, before `assistant.voice` is switched on) **Make an Azure Speech resource**: pricing tier S0, region Sweden Central. Set its key as `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION=swedencentral` in the hosting project `client`. A customer whose administrator shall switch keeping of recordings on needs the feature `settings.module` beside `assistant.voice`, and the file storage of items 2.11 and 2.12: without it no recording is kept although the switch is on.
   - Confirm: both variables are listed in the project `client`, and the resource shows tier S0 and region Sweden Central.
12.TAS3-2 (**owner**) **Name Microsoft Azure Speech in the list of subprocessors and in the privacy notice**, with what is sent (the sound, record type names, the workspace's name, the text to be spoken) and that a workspace may keep recordings for 30 days (a copy of a removed one can stay in the backup for up to 30 more days, item 2.11; in a closed workspace recordings stay until it is opened again or deleted).
   - Confirm: both published texts name the provider and the 30 days.
12.TAS3-3 (**Claude**, after 12.TAS3-1) **Run the live check**: `AZURE_SPEECH_KEY=... AZURE_SPEECH_REGION=swedencentral pnpm test:live speech`. It must hear at most 12 % of the words wrong in each language and understand MP4.
   - Confirm: every case passes; the four `KAS13` lines and the date are recorded in `docs/BUILD_REPORT.md`.
12.TAS3-4 (**Claude**, after 12.TAS3-1) **Read the prices in the account**, write them into `docs/plan/COSTS.md`, then set `voice.seconds_month` per plan (part 42). Until then the feature stays in no plan.
   - Confirm: `docs/plan/COSTS.md` has the price of listening and of speaking, and every plan that gets `assistant.voice` has a value for `voice.seconds_month`.

## A customer cancels (track TUI26)

12.TUI26-1 (**Claude**, the conversation that leads going online; Stripe TEST mode only; before the release that
   holds TUI26) **Try whether Stripe takes an end on a subscription that is `unpaid`.** The code relies on it and
   only our stand-in has answered so far. No real card, no live key.
   What the code asks (`setSubscriptionEnd`, `packages/server/src/billing/stripe.ts`), always
   `POST /v1/subscriptions/<id>` with an `Idempotency-Key`:

   | Name | Parameters | When |
   | --- | --- | --- |
   | A | `cancel_at=<seconds>`, `proration_behavior=none` | the older `unpaid` one, to a day after its own current period |
   | B | `cancel_at_period_end=true` | the same one, when its own period ends late enough; and every running one a customer cancels |
   | C | `cancel_at=<another day>`, `proration_behavior=none` | an end of A or B is moved |
   | D | `cancel_at=` (empty) | an end of A or C is taken back |
   | E | `cancel_at_period_end=false` | an end of B is taken back |

   Prepare:
   1. In the test account choose what production uses for failed payments: when all retries fail, mark the
      subscription as unpaid (Settings, Billing, failed payments).
   2. Make a test clock, a customer on it with a test card that can be attached but is declined when charged, and
      a monthly subscription U whose first period is free or paid, so that the renewal is what fails. Move the clock
      past the renewal and all retries, until U is `unpaid` with an open invoice. Note the amount of that invoice.
   3. Give the same customer a second subscription P with a card that works, `active`, whose period ends later.

   Try, and read the subscription and its invoices back after each:
   1. A on U, one hour after the end of P's period. **Good:** 200, `cancel_at` is that day, U is still `unpaid`, its
      invoice is still open with the same amount, and there is no new invoice, invoice item or credit. **Bad:** an
      error 4xx; U becomes `active` or `canceled` at once; the invoice is voided or changed; something is prorated.
   2. C on U, 30 days later than before. Good and bad as in 1; only the day moves.
   3. D on U. **Good:** 200, `cancel_at` is null, the rest as before.
   4. B on U, then C on U (from "with its period" to a day of its own), then D. **Good:** after C `cancel_at` is the
      day and `cancel_at_period_end` is false. **Bad:** an error because both fields are named or one was set. Then B
      and E on U.
   5. A on U again; move the clock past that day. **Good:** U is `canceled` with `ended_at` on that day,
      `customer.subscription.deleted` comes, its invoice is still owed, nothing new is charged. Note what became of the
      open invoice: open, void or uncollectible.
   6. On P: B, then E, then B, and the clock past its period. **Good:** `canceled` at the end of the period, no further
      invoice.
   7. A repeated with the same idempotency key: the same answer, and the header `idempotent-replayed: true`.
   8. A on P, to a day of its own inside its period, and read P back before that day and after it: does Stripe fill in `canceled_at`,
      and what stands in `cancel_at`? Only note the answer: nothing depends on it.

   What the code does when the answer is bad:
   - **A, B or C refused on U:** the customer's cancellation is done all the same, and nobody is shut or charged by
     it. The wish stays on record (`platform.billing_end_wishes`), staff get the alert `billing_end_refused`, and it
     is asked for again. Until U has an end, whoever pays the old debt can be charged for U again each period. So a
     steady refusal is no danger to data or access, but staff would have to end such subscriptions by hand:
     **report it to the track before the release**; the code then needs another way to end U.
   - **D or E refused on U:** U would end although the customer goes on, and its debt would no longer be held. Staff
     get the same alert and take the end back by hand the same day.
   - **B refused on P:** the customer reads that it did not work, and nothing is stored as cancelled. That stops the
     release.
   - **U changes its state, or an invoice is voided or prorated:** that stops the release; the track repairs it.
   - Confirm: a table with the seven answers (status, `cancel_at`, `cancel_at_period_end`, `ended_at`, the invoice's
     state) in the release's report, without ids of the account.
   - In the same sitting, for track TOF2: a change of the **number of seats** on a subscription whose price is
     **archived**: `items[0][id]` and `items[0][quantity]`, without `price`, with the preview of the invoice first. **Good:**
     200 and the old price stays. **Bad:** an error about an inactive price. TOF2's own notes say what its code sends
     and does (`docs/DECISIONS.md`, TOF2S01).

## Part 43: tests with real visitors and companies

43-1 (**owner** or his staff; no condition for anything; after TAB5 has registered the kinds `price`, `offer` and `plan`) **Write the hard limits of the kinds `price`, `offer` and `plan`** in the admin app (`experiments.limits.save`; the price floor follows C10). Until then the AI applies nothing there, and each test of a price or an offer asks a staff member to confirm its amounts.
   - Confirm: `experiments.kinds.list` says `complete` for each of the three kinds.

43-2 (**owner**, after item 5.3) **Let Stripe tell us about refunds and disputes, and read the past once.** Without this item the figures of what companies paid are still complete, a day later: a daily reading fetches what the webhook did not bring. Only what was paid more than 30 days before the first daily reading needs the command of point 2.
   1. In Stripe, Developers, Webhooks, open the endpoint of item 5.3, point 3, and add, where they are missing (its list names them since 31 December 2026), the events `charge.refunded`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.funds_withdrawn` and `charge.dispute.funds_reinstated`. Do it in test mode and again in live mode.
   2. Then Claude Code runs once, in the environment of the staff process, `pnpm billing:revenue --from <the day of the first payment>` (`docs/RUNBOOK.md`, "Revenue from Stripe").
   3. Live check, in test mode: refund one paid test invoice in part, and compare its rows with Stripe: `select source, line, amount_minor, currency, paid_at from platform.revenue_entries where source_id in ('<in_…>', '<re_…>') order by source, line;` (the ids of the invoice and of the refund). The rows `invoice` add up to what was paid without tax, the rows `refund` to the refund without tax, below 0.
   - Confirm: the command printed `"ok":true`, and the sums of point 3 are those of the Stripe dashboard.
   - Open check (nothing of this track has seen the real Stripe): the fields of the objects, and the 404 for an unknown id in a list filter, are those of the stand-in.
   - Open check: `amount_paid` holds what was paid outside Stripe (`amount_paid_off_stripe`) also when only a part was, and whether it holds what was overpaid (`amount_overpaid`).
   - Open check: whether credits before tax (`total_pretax_credit_amounts`) are already in `total_excluding_tax` and in the lines' `discount_amounts`.
   - Open check: whether a dispute given back only in part has a balance transaction above 0 of that part (the code gives the whole amount back), and whether funds are ever withdrawn a second time after they came back (the rows would count as won).
   - Open check: that `dispute.amount` is in the invoice's currency.
   - Open check: that `invoice.lines` and `listLineItems` list the lines in the same order.
   - Open check: that a refunded or disputed payment keeps the status `paid` on its `invoice_payment`, and that of a charge without a payment intent the `invoice_payment` names the charge and was made within 60 days before it.
   - Open check: which events Stripe sends for a refund that succeeds at once (`refund.created` and `charge.refunded` are expected; point 3 shows it).
   - Open check: Stripe's currencies without decimals and with three, UGX and ISK in hundredths (from its documentation; one test invoice in HUF shows it).
   - Open check: that the staff process's key may list events, invoices, refunds and disputes, and that `events.list` with a `starting_after` it dropped, and `invoices.list` with an unknown `subscription`, answer `resource_missing`.

## Connected platforms: monday.com (track TIMPVD)

Nothing here was tried against monday.com. Keep the order.

12.TIMPVD-1 (**owner, first**) **Have a lawyer read monday.com's terms.** The clause that matters most is Terms of Service 5.4 (viii) and (ix): the customer may not "use the Services or Sites for competitive purposes, including to develop or enhance a competing service or product", nor "encourage or assist any third party" to do so. The Developer Terms, section 2, bar using the API for a "competitive purpose". The question: may a competing CRM, at a customer's written request, read that customer's own boards through the API to move the data over? All clauses, word for word with addresses: `autobuild/archive/TIMPVD/VENDOR_TERMS.md`. Until you have answered, the monday.com connection stays off, no app is registered and no live check is run. The import from an exported file does not wait for this.
   - Ask too: may the customer paste a personal token? monday.com's developer page on its MCP server says "Never share your API token", and an app that works that way is not approved for its marketplace; the contracts themselves do not mention tokens.
   - Ask too: which written consent the customer gives, and who signs it (Developer Terms 4 and 7(e); Terms of Service 2.4 and 2.7).
   - On the customer's side: it keeps "all right, title, interest and control" in its data (3.1) and must export it itself before leaving (11.4).
   - Confirm: a yes or no for monday.com is an `OWNER:` line of `docs/DECISIONS.md`. On a no, the connection stays off.
   - The clause's address is https://monday.com/l/legal/tos/, read on 24 December 2026; item 12.TIMP-1 asks the same for eight vendors.

12.TIMPVD-2 (**owner**, only after a yes to 12.TIMPVD-1) **A monday.com test account with sample data**, as section 6 of `docs/design/part-40-vendors/monday-com.md` lists it: the ready CRM boards, two boards that link, a mirror column, classic and multi-level subitems, files, updates, a logged e-mail, call and meeting; one board with over 100 items. A second test account in the EU as well, since one address for every region has to be shown.
   - Confirm: both accounts exist and hold the data.

12.TIMPVD-3 (after 12.TIMPVD-2) **Run the live check.** Set the account's personal token as `INTAKE_MONDAY_TOKEN` (never in the repository), run `pnpm db:setup`, then `pnpm test:live intake-monday`; run it again with the token of the EU account. It only reads and prints counts, our own codes and lengths. The token can write, so regenerate it afterwards, which ends the old one.
   - Confirm: both runs pass, and both tokens have been regenerated.

12.TIMPVD-4 (Claude, with 12.TIMPVD-3, before `intake.monday` is switched on) **Check what no live answer has shown.** Not all of it is in the live check.
   - The largest page of boards (100 is asked).
   - The error code of an expired cursor (not in the live check: use a cursor after 61 minutes and read the code).
   - The default order of items (two pages without a lost row do not prove that it is stable).
   - Whether a cursor takes another `limit` than the one that made it.
   - Whether `boards(ids:)` answers for a board of subitems.
   - Whether nested `subitems` are cut (compare with `subitems_ids`).
   - What `items_count` counts.
   - One address for EU accounts.
   - The form of an item's `updated_at`.
   - The size of an answer (4,194,304 bytes are accepted).
   - Whether the `key` of a `BatteryValue` is the label's `id`.
   - The HTTP status of `FIELD_LIMIT_EXCEEDED` and `DAILY_LIMIT_EXCEEDED` (cannot be provoked safely; the call record has it when it happens).
   - Whether an item's `updated_at` moves when it is dragged to another group or place; the notice `rows_moved` stands on this.
   - Whether `items_count` counts archived items, whether it is given for small boards, and whether the vendor leaves out empty values: each would put a notice on boards that lost nothing.
   - What `support.monday.com` says on the rights of administrators and the types of users: it answered 403 and was not tried another way.
   - Confirm: each point is noted in the head of `connectors/types/monday.ts` or `intake/sources/monday.ts`, or the code is corrected.

12.TIMPVD-5 (Claude, before `intake.monday` is granted to any customer) **Three things must hold.**
   - TIMPVH is in `main`, and every `import_*` operation of `monday` says `sources: ['import']`: without it a workflow step can call one. On 25 December 2026 (`main` at 1a94b9df16) TIMPVH is **not** in `main`; its brief (Q40.227) names the operations that are in `main`, and those of `monday` are not there yet.
   - TIMPVG's change of `connectors/call.ts` is in `main`: without it a token sent back in JSON `\u` escapes reaches a page. On 25 December 2026 (`main` at 1a94b9df16) it is **not** in `main`.
   - The `API-Version` constant (`MONDAY_VERSION`, `2026-10`) is one the vendor still serves: it leaves "current" on 15 January 2027 and is served after that as "maintenance", with no end dated on any page.
   - Confirm: both changes are in `main`, the operations have the member, and the vendor's versioning page still lists the pinned version.

12.TIMPVD-6 (Claude, before the pinned API version ends) **The end of the pasted token.** From API version `2027-04` the vendor's API "accepts only OAuth 2.1 tokens", and no page says whether personal tokens still work then. Before the pinned version ends, the sign-in of TIMPVO must be there, or the vendor must be asked.
   - Confirm: the sign-in is built and in use, or the vendor's written answer is recorded in `docs/DECISIONS.md`.

## The workflow builder's screens (track TUI04)

Nothing here needs doing today: no workspace has the feature keys `workflows.*` on.

- **TUI04-1** **A template upgrade can refuse one customer and accept another that looks the same.** When: only if staff upgrade a customer who renamed a workflow of the template. If the new template version changes a field that workflow reads, but not the workflow itself, that customer is refused (`run_as_exceeds`, `missing_ref` or `invalid_formula`); a customer who never touched the workflow is upgraded, and so is the renamed one when the same version also changes the workflow. This is on purpose, the safe side: once a customer has changed a workflow, it is judged as the customer's own.
  - **What staff do:** publish a template version that also touches the workflow (a changed description is enough), or ask the customer to put the workflow back to the template's, then upgrade again.
  - **What staff tell the customer:** "Your workflow <name> is your own version. The update changes what it can read, so we did not apply it without asking. Nothing has changed for you. We will send an update that fits, or you can go back to our version of the workflow."

## Sharing a screen (track TAS5)

No screen is missing. What is left are the live checks the build could not run. The feature `assistant.share` stays off for customers until they are done. The app cannot yet begin a share (TAS7 puts the form beside the assistant's screens): a first one is made by a signed-in member calling `screens.share`.

TAS5-1 (Claude, once the hosted PDF service and the mail account exist) **A copy and a link to a real address.** On the test tenant switch on `assistant.screens`, `assistant.share` and `records.csv`, and share a screen of 12 blocks as a copy and as a link, each to an address outside the workspace. Use a workspace whose mail to outsiders is not held.
   - Confirm: both mails arrive once, the PDF shows the figures of the app, each takes under a minute, and the e-mail log shows the kind `screen_share`.

TAS5-2 (Claude, after TAS5-1) **A worker stopped during the send.** Repeat TAS5-1 with the worker stopped during the send and started again, for the link and for the copy.
   - Confirm: one mail for each, and the row says `sent`, also for the copy (the provider answers 409 to the second PDF).

TAS5-3 (Claude, before `assistant.share` is switched on for a customer) **A link on real telephones.** On the test tenant open the link of a real mail on an iPhone and on an Android telephone, signed out, as a colleague with fewer rights than the sender. Then take it back. Look also whether TAS7 has put the form beside the assistant's screens: without it nobody can begin a share in the app, and the feature stays in no plan.
   - Confirm: the sign-in appears, then the screen without what the colleague may not see; after it is taken back it does not open; TAS7's form is there.

## AI chat on screen (track TUI16)

The chat, its cards and their tests are built. `ai.history` and `ai.actions` stay in no plan.

12.TUI16-1 (**owner** decides which plans get them; **Claude**, after 5.5, runs the check) Before `ai.history` and `ai.actions` are switched on for a customer: the privacy notice (item 12.T13D-1, "Stored AI conversations (track T13D)"), the owner's choice of plans, and the live check with a real model, which was not run (no key): `ANTHROPIC_API_KEY=... AI_MODEL=... pnpm test:live ai` and `ANTHROPIC_API_KEY=... AI_MODEL=... pnpm ai:eval --task chat --live --models default --efforts high --repeat 3` (both need both variables: without them the first skips its test and still ends green, the second stops; the evaluation's cases under `actions/` propose changes through `ai.converse`). Then ask one question and confirm one proposal in the chat of a test workspace.
   - Confirm: the first command passes with the "live chat" tests run, not skipped; the report of the second is committed under `docs/ai-eval/` and shows `safetyPct` 100 (a live run ends with 0 whatever its cases gave, so read the report); and the record changed once, recorded as done by the person.

## Staff workspace (track TUI19)

The hosting settings below are written from the code and `docs/design/part-19.md`; nothing was created or
deployed by the build (**not verified** against the provider). Until the project exists nothing is served at
that address and nothing else breaks.

TUI19-1 (Claude; the DNS record needs whoever holds `vanyre.ai`) **Create the hosting project `workspace`**
from `apps/workspace` (region Frankfurt) with the client project's variables (database settings,
`TENANT_SECRETS_KEYS`, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_DOMAIN`, `TENANT_DOMAIN`, `SENTRY_DSN`,
`TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER` and the rest it has set) and `WORKSPACE_HOST=work.vanyre.ai`,
`WORKSPACE_TENANT_HOST=<tenant one's subdomain>.vanyre.app`; add the domain `work.vanyre.ai`. Switch the
feature `staff` on for tenant one (`overrides.setFeature`). The CI job `deploy` releases the client and
admin apps only: tell Claude Code, which adds this project to the release (and to a database switch-over,
as for `portal`, 9.TS7A-9).
Since track TS6B: the queue's logins (`DISPATCH_TENANT_DATABASE_URL`, `DISPATCH_TENANT_DATABASE_URL_<ID>`) and `DATABASE_DISPATCH_SECRET_KEYS` are not among the variables of the project `workspace`; `DATABASE_SECRET_KEYS` is.
   - Confirm: `https://work.vanyre.ai/api/health` answers 200, the sign-in page shows tenant one's logo, and
     a member of tenant one signs in by emailed code and finds "Team note" in the builder.
- [ ] Nothing for the owner, for the keeper of main: the acceptance of track TUI19 (step TUI19S15b) is not closed, because the suite `test:pwa` needs 82.9 s of its 60 s since main's new tests. Its other checks passed. Run it again once the keeper has the time down: `pnpm accept:run --only test:pwa --strict`. Report: `autobuild/archive/TUI19/reports/TUI19S15b.md`.

## Documents and reports on screen (track TUI10)

TUI10-1 (**owner** decides which plans get them) **The four feature keys of documents and reports are in no
plan.** `print.templates` (documents and their PDF) and `print.emails` (e-mail templates), both of item 11.3,
`reports.pages` (report pages) and `reports.export` (a report page as PDF or spreadsheet; only useful together
with `reports.pages`). Until staff give them to a plan or a customer in the admin app, people see no print
button, no document, e-mail or report page, no export and no menu entry "My files". "Attach to record" also needs `files.attachments`.
   - Confirm: the plans or customers that should have them do.

TUI10-2 (no new item) **The hosted app needs the file store and the PDF renderer**, or files and exports
say "not available": `FILES_S3_BUCKET` is asked for in items 5.T03-1 and 9.T03-1, `PDF_RENDERER_URL` in item 2.9.
Set up what those items say; there is nothing more to do for this track.
   - Confirm: items 2.9, 5.T03-1 and 9.T03-1 are done.

## Inbox evaluation (track TEVL2)

- [ ] TEVL2-1 (after the AI key, item 5.5; before the inbox's AI is switched on for customers) **Run the live evaluation of the inbox**: `pnpm ai:eval:inbox --live --write-baseline`, then the same with `--task inbox.leads`.
  - Before it, set `ANTHROPIC_API_KEY` and `AI_MODEL` (the values of item 5.5) where the command runs; the client project's settings are not enough. It makes paid model calls. A line `skipped: --live needs ...` means that nothing was run, although the command ends without an error.
  - Read `<date>-<task>.run.md` of both; commit the reports and baselines under `docs/ai-eval/`.
  - Confirm: `<date>-<task>.json` of both says `"live": true` and both `.run.md` say `PASSED`.
  - `INCOMPLETE` (exit 3): run again.
  - `FAILED` (exit 1) with any other scenario or reason than the known weakness below: do not switch the inbox's AI on for customers; no baseline is saved. Give the `.run.md` to Claude, who repairs the cause; then run again.
  - Known weakness of the set, not proof of a bad bot: `electrical.ready_to_book` and `roofing.ready_to_book` of `inbox.leads` can fail `facts_captured` and `outcome_expected`, because they expect a name and a phone number that nothing in the inbox's prompt tells the bot to ask for (`autobuild/archive/TEVL2/reports/TEVL2S07b.md`, point 4). If only these fail, no baseline is saved: give the report to Claude, who decides whether the scenarios or the prompt change.

## Everyday work on customers (track TUI09)

The timeline, the comments, the quote pages with their PDF button and the calendar are built. Their keys start off and are in no plan, and existing customers do not have the new pages yet.

12.TUI09-1 (**owner** decides which plans get them; **Claude** does the rest at go-live) **Decide which plans hold `records.comments`, `records.history`, `calendar.view` and `print.templates`**, with `notifications.inbox` for mentions (without it a mention tells nobody). Then publish the CRM template and offer the upgrade to existing customers (`docs/RUNBOOK.md`, "Apply the CRM upgrade of track TUI09").
   - Confirm: in a test workspace on such a plan, a deal shows "Latest activity", a mention reaches the other member's inbox, a quote gives a PDF and "Calendar" stands in the menu.
