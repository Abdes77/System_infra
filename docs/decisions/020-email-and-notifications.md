# 020. Email from the platform and from tenants' own domains; notifications

- **Status:** accepted, 5 December 2026
- **Reversibility:** easy for platform email; medium for tenant-domain email, because every tenant has created DNS records. The design below reduces that cost.
- **Covers:** Part 4 point 10 of the brief; email from the platform and from tenant domains; in-app and push notifications.

## In plain language

Two kinds of email leave the platform. **Platform email** (sign-in codes, billing notices, alerts) comes from the platform's own domain. **Tenant email** (invoices, quotes, reminders to a tenant's customers) should come from the tenant's own domain, for example `invoices@acme.com`, so that the tenant's customers trust it and replies go to the right place.

For the second kind, the tenant must prove to the world's mail systems that the platform is allowed to send in its name. That is done with three DNS records, known by their abbreviations: **DKIM** (a signature on every message), **SPF** (a list of permitted senders) and **DMARC** (the domain owner's policy on what to do with mail that fails the first two). The platform generates the records, shows them to the tenant admin, checks them automatically and switches the tenant over when they are correct. Until then, and for tenants who never do it, mail goes out through a **fallback sender** on a platform-owned domain with the tenant's name and reply address.

The sending itself is bought from Amazon SES.

## Options considered (facts checked 5 December 2026)

| Option | Sending domains allowed | Price at 2 million emails/month | Other | Verdict |
| --- | --- | --- | --- | --- |
| **Amazon SES** | 10,000 verified identities per region by default, adjustable on request | About $200 ($0.10 per 1,000) plus $0.12 per GB of attachments | Regions in Frankfurt and the US, matching the cells. A built-in *tenants* feature isolates each tenant's sending reputation and lets one tenant be paused ($0.005 per tenant per month). Setup calls limited to 1 per second. New accounts start in a restricted "sandbox" (200 emails/day) until Amazon approves production use. https://docs.aws.amazon.com/ses/latest/dg/quotas.html , https://aws.amazon.com/ses/pricing/ | **Chosen** |
| Resend | 10 on Pro; 1,000 on Scale; then $20/month per extra 100 | About $650 plan + about $800 for 5,000 domains | Pleasant to work with. https://resend.com/pricing | Runner-up and exit path |
| Postmark | Unlimited only on the top "Platform" plan | About $930 at 1.5 million | No EU sending region listed on the pricing page. https://postmarkapp.com/pricing | Rejected |

SES wins on the limit that matters (thousands of domains), on regions, on price, and because AWS is already a vendor for file storage (decision 021).

## Decision

### Sending pipeline

Every email is created as a row in the outbox in the same database transaction as the event that caused it, then sent by a background job through an `EmailProvider` adapter. Nothing in the product calls the email vendor directly. This gives retries, an audit trail per message (queued, sent, delivered, bounced, complained) and a single place to change vendor.

Email templates are configuration objects like print templates: translatable, previewable, versioned.

### Tenant sending domains

**Setup (self-service, tenant admin):**

1. The admin enters the domain and the sender addresses to use.
2. The platform shows three records to create at the tenant's DNS provider:
   - a **DKIM** alias pointing at a platform-owned mail domain;
   - a **bounce subdomain** alias (for example `bounce.acme.com`) pointing at the same platform-owned domain, which makes SPF line up;
   - a **DMARC** record, if the tenant does not already have one (the platform checks and advises; it never asks the tenant to weaken an existing policy).
3. A background job re-checks until all records are correct, registers the domain with SES, sends a test message, and only then switches the tenant's outgoing mail to its own domain. The admin sees a status page and gets an email at each step.
4. Records are re-checked daily. If they break, the tenant silently falls back to the fallback sender and the admin is warned.

**Design choice that keeps the exit open:** the tenant's records point at names the *platform* owns, and the platform holds the signing keys (SES supports this as "bring your own DKIM"). The platform can then change email vendor, or rotate keys, without any tenant touching DNS again. This arrangement must be proven in a short test before the feature is built; if it does not pass SES's checks, the fallback is SES's standard records, at the cost of a harder exit.

**Fallback sender:** `"Acme Ltd" <acme@mail.platform-mail.example>` on a domain bought only for this, with replies directed to the tenant's own address. A separate domain is used so that tenants' sending behaviour cannot damage the reputation of the platform's main domain.

### Protecting deliverability for everyone

- Each tenant is a separate SES *tenant* with its own reputation figures. A tenant whose bounce or complaint rate crosses the threshold is paused automatically; other tenants are unaffected.
- Daily sending limits by plan, with a low starting limit for new tenants that rises with good behaviour.
- Bounces and complaints flow back into the platform: the message is marked, the contact is flagged, and the address is not mailed again.
- **Transactional email only in v1.** Bulk marketing email needs consent management and unsubscribe handling and is a later module with its own sending pool.
- Reading incoming email (turning replies into records) is not in v1.

### Limits checked against 5,000 tenants

| Limit | Handling |
| --- | --- |
| 10,000 identities per region (adjustable) | Tenants are split between the EU and NA regions; request an increase before 5,000 verified domains in one region |
| Setup calls 1 per second, not adjustable | Domain onboarding and re-checks go through the job queue; a daily re-check of 5,000 domains takes well under two hours |
| Sandbox until approved | Request production access in the first phase; approval takes days and needs a working unsubscribe/bounce process described |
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

## Consequences

- Tenant-domain email works for thousands of tenants at a cost of a few hundred dollars a month.
- Tenants must create DNS records. Some will find it hard: the setup page needs per-provider instructions, and staff need a view showing exactly which record is wrong.
- AWS account hygiene matters: the SES account's standing with Amazon is shared by all tenants in a region. Per-tenant pausing is the main safeguard.

## When to revisit

- SES refuses or delays production access or a quota increase: switch the adapter to Resend.
- Tenants ask for marketing email or inbound email: scope as a module.
