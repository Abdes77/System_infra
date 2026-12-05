# 015. Hostnames, custom domains, certificates and finding the tenant

- **Status:** accepted, 5 December 2026
- **Reversibility:** medium. Tenants point their DNS at a name the platform owns, so the service behind that name can be changed without asking any tenant to touch their DNS again.
- **Covers:** subdomains, custom domains, automatic TLS, tenant resolution from the hostname.

## In plain language

A tenant can be reached in three ways at once: the shared address (`app.mydomain.com`), its own subdomain (`acme.mydomain.com`) and, as a premium option, its own domain (`erp.acme.com`). Every one of those needs a valid security certificate (the padlock in the browser), issued and renewed automatically, for thousands of names. This is a specialised job that Cloudflare sells as a product called **Cloudflare for SaaS**. It is the reason Cloudflare is the platform's front door.

*TLS* is the encryption behind `https://`. A *certificate* proves to the browser that the site is who it says it is. *DNS* is the internet's address book; a *CNAME record* is an entry saying "this name is an alias of that name".

## Options considered (facts checked 5 December 2026)

| Option | Limit and price for custom domains | Other | Verdict |
| --- | --- | --- | --- |
| **Cloudflare for SaaS** | 100 included on every plan, then $0.10 each; maximum 50,000 on self-serve plans, unlimited on Enterprise. 5,000 domains ≈ $490/month. | Certificates issued and renewed automatically. Root ("apex") domains, wildcard custom hostnames and per-hostname metadata are Enterprise-only. https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/ | **Chosen** |
| Vercel (multi-tenant platforms) | Unlimited per project on Pro, soft limit 100,000. https://vercel.com/docs/platforms/multi-tenant-platforms/limits | Very good product, but it presumes the app is hosted on Vercel, which decision 004 rejects for the API and worker. | Rejected |
| AWS CloudFront SaaS Manager | 1,000,000 tenants per account by default. https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html | Capable; considerably more to set up and operate. | Runner-up and exit path |
| Render custom domains | 15–25 included, then $0.25 each: about $1,244/month at 5,000. https://render.com/pricing | No edge logic, no firewall. | Rejected |
| Fly.io certificates | $0.10 per certificate per month. https://fly.io/docs/about/pricing/ | Hosting rejected in decision 004. | Rejected |
| Railway | 20 custom domains per service on Pro. https://docs.railway.com/networking/domains/working-with-domains | Hard limit far below need. | Ruled out |
| A self-run proxy that obtains certificates on demand (Caddy) | No per-domain fee. | A critical, internet-facing server to operate. Against the managed-services rule. | Rejected; last-resort exit |

## Decision

### The three kinds of hostname

| Kind | Example | Certificate | Tenant is found by |
| --- | --- | --- | --- |
| Shared | `app.mydomain.com` | Platform certificate | The user's membership after sign-in; the tenant then appears in the address path |
| Subdomain | `acme.mydomain.com` | One wildcard certificate for `*.mydomain.com` | The hostname |
| Custom domain | `erp.acme.com` | One certificate per hostname, automatic | The hostname |

A tenant's subdomain is created instantly at signup. Names are checked against a reserved list (`admin`, `app`, `auth`, `api`, `www`, `mail`, `status` and similar) and a blocked list. If a tenant renames its subdomain, the old name redirects for 90 days and is not given to anyone else during that time.

### Connecting a custom domain (self-service or by staff)

1. The tenant admin enters the hostname. The platform checks that it is a subdomain (not a root domain, see limits), is not already connected to another tenant and is allowed by the tenant's plan.
2. The platform registers the hostname with Cloudflare and shows the tenant **the DNS records to create**: one CNAME pointing `erp.acme.com` at `customers.mydomain.com`, plus a short text record that proves ownership before the switch so there is no downtime.
3. A background job checks every minute at first, then less often. When both the hostname and its certificate are active, the platform publishes the hostname in its routing table and emails the admin. Typical time: minutes after the DNS change.
4. If verification has not succeeded after 7 days, the request expires and the admin is told why (most often: the record was created on the wrong name, or the customer's domain restricts which certificate authorities may issue for it).
5. The connection is re-checked daily. If the tenant removes the DNS record, the admin is warned, and after 30 days the hostname is released.
6. When a hostname is disconnected or a tenant is deleted, the hostname is removed from Cloudflare **immediately**, so that nobody else can take over a name that still points at the platform.

Registration calls go through the job queue, so bulk onboarding cannot exceed the vendor's rate limits.

### Finding the tenant for a request

- A small program at the edge (a Cloudflare Worker) reads the hostname and looks it up in an edge key-value store: hostname → tenant, cell, status. Results are cached for a minute. Unknown hostnames get a plain "not found" page that reveals nothing.
- The edge forwards API requests to the tenant's cell (decision 004).
- **The hostname is a routing hint, never a permission.** The API checks that the signed-in session belongs to the tenant the hostname resolved to. A session for tenant A presented on tenant B's hostname is rejected.

### Consequences of "one hostname, one site" in the browser

Browsers treat each hostname as a separate site. That gives, for free: separate cookies and local storage per tenant address; a separately installable app per tenant address, carrying the tenant's name and icon (the install manifest is generated per hostname from the tenant's branding). It is also why sign-in happens on one central address (decision 014).

### Security rules for hostnames

- Cookies are always host-only. No cookie is ever set for the whole of `mydomain.com`, so one subdomain cannot affect another or the admin app.
- Files uploaded by users are served from a **separate domain** used for nothing else (decision 021), so an uploaded file can never run as part of the app.
- A strict content security policy on every hostname; HTTPS only, with strict transport security.

## Limits checked, and what they mean

| Limit | Effect | Handling |
| --- | --- | --- |
| 50,000 custom hostnames on self-serve plans | Ten times the year-3 tenant count; only a minority of tenants will use a custom domain | None needed |
| Root domains (`acme.com` itself) need an Enterprise add-on | A tenant cannot put the ERP on its bare domain | Stated in the product. The tenant uses a subdomain (`erp.acme.com`); a redirect from the root can be set at the tenant's own DNS provider. |
| Wildcard custom hostnames are Enterprise-only | A tenant cannot bring `*.acme.com` | Not needed in v1. Relevant for v2 portals; add single hostnames instead. |
| Per-hostname metadata is Enterprise-only | The edge cannot read the tenant from the hostname record | Solved with the key-value lookup above |
| Requests are handled at the Cloudflare location nearest the user | Decryption in transit is not guaranteed to stay in the EU | Enterprise data-localisation add-on if a customer requires it (`OPEN_QUESTIONS.md`) |

## Consequences

- Cost grows by $0.10 per custom domain per month. The premium option should be priced well above that.
- Cloudflare becomes a critical dependency: if it is down, every hostname is down. It is among the most widely used services of its kind; a Business plan adds an uptime commitment.
- Tenants' DNS points at `customers.mydomain.com`, a name the platform controls. Changing the provider behind it does not involve the tenants.

## When to revisit

- A signed customer needs a root domain, a wildcard, or EU-only traffic handling: price the Cloudflare Enterprise plan against that contract.
- Cloudflare changes the product or price materially: move to AWS CloudFront SaaS Manager behind the same `customers.mydomain.com` name.
