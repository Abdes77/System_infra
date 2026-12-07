# 020. Email from the platform and from tenants' own domains; notifications

**Status (7 December 2026): Superseded in part.** The email provider is **Resend**, as built in the MVP, behind the `sendEmail` adapter (R44, `docs/ARCHITECTURE.md` §5; a fake inbox in tests). **Amazon SES**, which this record chose, is now the exit path: if Resend cannot hold thousands of verified tenant sending domains in one account, the adapter switches to SES before tenant domains are built (open question E2; roadmap group F15). The MVP sends only sign-in codes and invitations from the platform's own domain; Stripe sends the payment reminders (`docs/SPEC.md` section 7). Not built: the outbox-driven sending pipeline below (it needs the job system, S2), tenant sending domains and the fallback sender (F15), and in-app, email and push notifications (F3). The pipeline, the permission rules for rendering, the fallback sender's fixed name, the trial restriction (trials are now offered only sometimes, by staff) and the DNS design that keeps the exit open hold for whichever provider is in use; the DNS design is proven with that provider before F15. Invoices from the tenant's own domain are a requirement (`docs/REQUIREMENTS.md` section 7).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy for platform email; medium for tenant-domain email, because every tenant has created DNS records. The design below reduces that cost.
- **Covers:** email from the platform and from tenant domains (`docs/REQUIREMENTS.md` section 7); in-app and push notifications.

## In plain language

Two kinds of email leave the platform. **Platform email** (sign-in codes, billing notices, alerts) comes from the platform's own domain. **Tenant email** (invoices, quotes, reminders to a tenant's customers) should come from the tenant's own domain, for example `invoices@acme.com`, so that the tenant's customers trust it and replies go to the right place.

For the second kind, the tenant must prove to the world's mail systems that the platform is allowed to send in its name. That is done with three DNS records, known by their abbreviations: **DKIM** (a signature on every message), **SPF** (a list of permitted senders) and **DMARC** (the domain owner's policy on what to do with mail that fails the first two). The platform generates the records, shows them to the tenant admin, checks them automatically and switches the tenant over when they are correct. Until then, and for tenants who never do it, mail goes out through a **fallback sender** on a platform-owned domain with the tenant's name and reply address.

The sending itself is bought: from Resend in the MVP, with Amazon SES, chosen here on 5 December 2026, as the exit path (open question E2).

Three safeguards were added after the independent review. **A tenant on a free trial cannot email anyone outside its own team,** so a throwaway signup cannot be used to send spam or fake invoices in the platform's name. **The sender name on the fallback address always has the same form,** "Acme Ltd via Platform", so a tenant cannot pass itself off as someone else. And **the DNS arrangement described below is tested for real before tenant sending domains are built** (roadmap group F15), with the provider then in use.

## Options considered (facts checked 5 December 2026)

| Option | Sending domains allowed | Price at 2 million emails/month | Other | Verdict |
| --- | --- | --- | --- | --- |
| **Amazon SES** | 10,000 verified identities per region by default, adjustable on request | About $200 ($0.10 per 1,000) plus $0.12 per GB of attachments | Regions in Frankfurt and the US, matching the cells. A built-in *tenants* feature isolates each tenant's sending reputation and lets one tenant be paused ($0.005 per tenant per month). Setup calls limited to 1 per second. New accounts start in a restricted "sandbox" (200 emails/day) until Amazon approves production use. https://docs.aws.amazon.com/ses/latest/dg/quotas.html , https://aws.amazon.com/ses/pricing/ | **Chosen** on 5 December 2026; now the exit path (E2) |
| Resend | 10 on Pro; 1,000 on Scale; then $20/month per extra 100 | About $650 plan + about $800 for 5,000 domains | Pleasant to work with. https://resend.com/pricing | Runner-up on 5 December 2026; **in use since the MVP**. Its domain count is checked (1,000 on Scale, then $20 a month per 100); reputation isolation per domain is open question E2 |
| Postmark | Unlimited only on the top "Platform" plan | About $930 at 1.5 million | No EU sending region listed on the pricing page. https://postmarkapp.com/pricing | Rejected |

SES wins on the limit that matters (thousands of domains), on regions, on price, and because AWS was then to be a vendor for file storage (decision 021). The platform now keeps the MVP's stack, in which Resend is in use and AWS is a vendor from launch for the nightly copies (item 1.12) but not for email; this comparison decides only if Resend cannot keep each tenant's reputation apart (E2).

## Decision

### Sending pipeline

Nothing in the product calls the email vendor directly, and no email is ever sent from inside a database transaction. The path has four steps:

1. **The event is recorded with the change that caused it.** The business transaction writes its own rows and one `outbox` row ("deal D was won", "approval A was requested"). If the change is rolled back, the event disappears with it, so no email is sent for something that did not happen.
2. **The dispatcher turns the event into a job.** The dispatcher runs under the database role `app_dispatch`, which can see that an event exists but not what it is about. The job carries identifiers only: tenant, event, and later the message identifier. It never contains an address, a subject or a body, so the job queue holds nothing worth stealing and is not a place where one tenant's content could surface in another's (decision 006).
3. **The worker prepares the message inside the tenant's context** (`withTenant`, database role `app_client`, like any request from that tenant). It works out who should receive it (workflow settings, each user's notification preferences), and writes one `email_message` row per recipient holding the **template and its version, the recipient, and references to the records the template needs**, with status "queued". The row does not hold the rendered text.
4. **The body is rendered just before sending, then sent.** The worker loads the referenced records through the record engine, renders the template, closes the database transaction, and only then hands the message to the `EmailProvider` adapter. The outcome (sent, delivered, bounced, complained) is written back in a second short transaction.

**Whose permissions apply when rendering.** A message to a member of the tenant is rendered under *that recipient's* permissions, so a field the recipient may not see on screen is blank in their email too. A message to an outside recipient (a tenant's customer) is rendered under the role declared on the workflow or action that sends it, and that role cannot exceed what its author holds (decision 012).

**Retries and duplicates.** A failed send is retried with increasing delays. Before each attempt the worker checks the row's status, and every message carries its `email_message` identifier in a header, so the rare duplicate caused by a crash between "sent" and "recorded" can be recognised.

This gives retries, an audit trail per message and a single place to change vendor. The trail shows who was sent which template about which record and what became of it; it does not keep a copy of the text. A message opened again later for inspection is re-rendered from current data and is labelled as such.

Email templates are configuration objects like print templates: translatable, previewable, versioned.

**What leaves the cell besides the email itself.** Logs, error reports and monitoring data about email contain identifiers only (tenant, message, template), never an address, a subject, a body or a field value. Delivery events coming back from the provider are matched by message identifier. Recipient addresses in `email_message` are personal data: they are covered by the tenant's export and deletion, and when a person is erased (decisions 007 and 025) their address is removed from past message rows, leaving the fact that a message was sent. The list of addresses that must not be mailed again after a bounce or complaint is kept per tenant as a one-way fingerprint of the address, so it still works after the address itself has been erased.

### Tenant sending domains

**Setup (self-service, tenant admin):**

1. The admin enters the domain and the sender addresses to use.
2. The platform shows three records to create at the tenant's DNS provider:
   - a **DKIM** alias pointing at a platform-owned mail domain;
   - a **bounce subdomain** alias (for example `bounce.acme.com`) pointing at the same platform-owned domain, which makes SPF line up;
   - a **DMARC** record, if the tenant does not already have one (the platform checks and advises; it never asks the tenant to weaken an existing policy).
3. A background job re-checks until all records are correct, registers the domain with SES, sends a test message, and only then switches the tenant's outgoing mail to its own domain. The admin sees a status page and gets an email at each step.
4. Records are re-checked daily. If they break, the tenant silently falls back to the fallback sender and the admin is warned.

**Design choice that keeps the exit open:** the tenant's records point at names the *platform* owns, and the platform holds the signing keys (SES supports this as "bring your own DKIM"). The platform can then change email vendor, or rotate keys, without any tenant touching DNS again.

**To be confirmed before F15, before anything depends on it.** This arrangement is a design, not yet a tested fact. Before tenant sending domains are built, with a real test domain and the provider then in use (the points below name SES, as chosen here), the following must be shown to work:

1. SES accepts a domain whose DKIM record is an alias to a platform-owned name, with the signing key held by the platform.
2. The bounce subdomain set up as an alias passes SES's own checks and makes SPF line up with the tenant's domain.
3. Test messages pass DKIM, SPF and DMARC at the large mailbox providers (Gmail, Microsoft, Yahoo).
4. A signing key can be replaced without the test domain's owner changing anything in DNS.
5. One SES tenant can be paused without affecting another.

If points 1, 2 or 4 fail, the fallback is SES's standard records, which the tenant creates in the same self-service flow. Everything else in this decision stays the same; the cost is a harder exit from SES, because every tenant would have to change DNS records if the vendor changed.

**Fallback sender:** `"Acme Ltd via Platform" <acme@mail.platform-mail.example>` on a domain bought only for this (the owner buys it now; its name is still to be chosen, `docs/REQUIREMENTS.md` section 14, D5), with replies directed to the tenant's own address. A separate domain is used so that tenants' sending behaviour cannot damage the reputation of the platform's main domain.

**Sender names have a fixed form.** On the fallback sender the name is always the tenant's registered name followed by "via" and the platform's name. A tenant cannot type a free sender name there, and a user's own name is never used as the sender. On the tenant's own verified domain the tenant chooses the sender names, because the domain and its reputation are then its own, but mail can only be sent from the sender addresses the admin registered in step 1.

### Protecting deliverability for everyone

- **Trial tenants cannot email outside recipients.** While a tenant is in the `trialing` state (decision 019), mail goes only to its own members whose email address has been confirmed. Messages a workflow would send to anyone else are held, shown to the admin as "will be sent once your subscription starts", and dropped after the trial if it never does. A trial tenant also cannot set up its own sending domain. This removes the cheapest route to abuse: a card-less signup used to send spam or fake invoices.
- Each tenant is a separate SES *tenant* with its own reputation figures. A tenant whose bounce or complaint rate crosses the threshold is paused automatically; other tenants are unaffected.
- Daily sending limits by plan, with a low starting limit for newly paying tenants that rises with good behaviour.
- Bounces and complaints flow back into the platform: the message is marked, the contact is flagged, and the address is not mailed again.
- **Transactional email only in v1.** Bulk marketing email needs consent management and unsubscribe handling and is a later module with its own sending pool.
- Reading incoming email (turning replies into records) is not in v1.

### Limits checked against 5,000 tenants

These are SES's limits; they apply if SES replaces Resend (E2).

| Limit | Handling |
| --- | --- |
| 10,000 identities per region (adjustable) | Tenants are split between the EU and NA regions; request an increase before 5,000 verified domains in one region |
| Setup calls 1 per second, not adjustable | Domain onboarding and re-checks go through the job queue; a daily re-check of 5,000 domains takes well under two hours |
| Sandbox until approved | Request production access before F15; approval takes days and needs a working unsubscribe/bounce process described |
| 50 dedicated address pools | Not needed; shared addresses with per-tenant reputation isolation are used |

### In-app and push notifications

| Channel | How |
| --- | --- |
| **In-app** | A `notification` row per user; the bell icon updates through the change feed (decision 013). |
| **Email** | Immediately or as a digest, by user preference. |
| **Push to an installed app** | The web's standard push mechanism, which needs no vendor: the browser or phone maker's own push service delivers it. Works for the installed app on Android, on iPhone and iPad (iOS 16.4 or later, only after "Add to Home Screen"), and in desktop browsers. |

- Workflows, approvals, mentions and system events create notifications; each user chooses channels per kind of event, within defaults set by the tenant.
- Push messages carry no business data, only a short neutral text ("You have a new approval request"). The details load after the app opens, through the normal permission checks, because push messages pass through Apple's, Google's or Mozilla's servers.
- A managed notification service (such as Knock or OneSignal) was considered and not chosen: the outbox and job queue already provide delivery, retries and preferences, and another vendor would hold user data. Their prices were not checked in this session, since the decision does not rest on price.

### When each part is built

| When | What |
| --- | --- |
| MVP (built) | Platform email through Resend: sign-in codes and invitations |
| S2 | The sending pipeline through the outbox and the job system |
| Before F15 | Settle the provider (open question E2; SES production access if SES); run the DNS proof above |
| F15 | Tenant sending domains and the fallback sender |
| F3 | In-app, email and push notifications |

## Consequences

- Tenant-domain email works for thousands of tenants at low cost (see `docs/plan/COSTS.md`).
- The platform keeps no copy of the text of sent emails, only what was sent to whom about which record. A tenant that needs a word-for-word archive of outgoing mail does not get one in v1. Legal documents are unaffected: the PDF attached to an invoice email is the stored, unalterable render (decision 021).
- A trial user cannot try "send this quote to my customer" for real; they can send it to themselves or a colleague. This is a deliberate cost to the trial experience.
- Tenants must create DNS records. Some will find it hard: the setup page needs per-provider instructions, and staff need a view showing exactly which record is wrong.
- Account hygiene matters: the sending account's standing with the provider (Resend today, Amazon if SES is adopted) is shared by all tenants in a region. Per-tenant pausing is the main safeguard.

## When to revisit

- Resend cannot keep each tenant domain's sending reputation apart (open question E2; its domain count is already checked): switch the adapter to SES before F15.
- If SES is in use and refuses or delays production access or a quota increase: switch the adapter back to Resend.
- Tenants ask for marketing email or inbound email: scope as a module.
- Tenants ask for an archive of the exact text of sent mail: store rendered messages as files in the tenant's own storage, under the tenant's retention rules.
- The proof before F15 fails: adopt the provider's standard records and record the harder exit in `docs/plan/RISKS.md`.
