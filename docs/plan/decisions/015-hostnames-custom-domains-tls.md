# 015. Hostnames, custom domains, certificates and finding the tenant

**Status (7 December 2026): Superseded in part.** The platform keeps the MVP's hosting, Vercel, so Cloudflare for SaaS, the edge Worker with its key-value lookup and signed header, and the central sign-in address below are not used. What is built (`docs/ARCHITECTURE.md` §4 and §11; `docs/DECISIONS.md`, S097): the client project serves `app.<domain>` and the wildcard `*.<domain>`, with certificates issued by Vercel, and the admin project serves `admin.<domain>`; the API itself turns the hostname into a tenant through `tenant_domains`; `app.<domain>` holds signup and the tenant picker, which hands the user to the tenant's own address with a one-time link (there is no tenant path such as `/t/acme/`); sessions are host-only cookies, each tied to the tenant it was issued for; the reserved names are the five of R31, not the long list below. Custom domains are the extra `domains.custom`, part of the paid plan (`docs/DECISIONS.md`, `OWNER:` lines): the tenant enters a name, is shown the record Vercel asks for (an ownership TXT record, then a CNAME), and the name goes live once Vercel reports it verified. Three safety rules below are not in the build yet; they are built before the first paying customer (`docs/HUMAN_TODO.md` item 1.10, `docs/plan/ROADMAP.md`), together with a platform-owned CNAME target: a pending request holds the name against every other tenant, with at most 10 custom domains per tenant; the hourly check of connected domains; and deactivation with all sessions ended after 48 hours of failure. Decided by the owner (`docs/REQUIREMENTS.md` section 14, D5 and D6): the platform's own addresses (`app.`, `admin.`) stay on the main domain, `vanyretechnologies.com`, and tenant subdomains move to a domain of their own, `vanyreapp.com` (`acme.vanyreapp.com`), before the first paying customer (`docs/HUMAN_TODO.md` item 1.11); until then the build keeps one domain. Still open: E4 (Vercel's custom-domain limits at thousands of tenants; if they do not fit, a front door such as Cloudflare comes back). The three kinds of hostname (shared address, subdomain, custom domain) hold as written, but not how the shared address finds its tenant (see the table). The shared-parent-domain analysis, the rule that a hostname is a routing hint and never a permission, and the caching rules hold with the corrections marked in the body.

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium. Tenants point their DNS at a name the platform owns, so the service behind that name can be changed without asking any tenant to touch their DNS again. In the build this is not yet so: tenants are shown the CNAME target Vercel recommends (fallback `cname.vercel-dns.com`, `docs/DECISIONS.md` S097), not a name the platform owns, so a change of provider would today mean asking each such tenant to change their DNS. The address scheme itself (tenant subdomains on the tenant domain, `vanyreapp.com`, D6) is hard to change once tenants use it.
- **Covers:** subdomains, custom domains, automatic TLS, tenant resolution from the hostname.

## In plain language

A tenant can be reached in three ways at once: the shared address (`app.vanyretechnologies.com`), its own subdomain (`acme.vanyreapp.com`) and, as a premium option, its own domain (`erp.acme.com`). Every one of those needs a valid security certificate (the padlock in the browser), issued and renewed automatically, for thousands of names. This is a specialised job. In the MVP the hosting provider, Vercel, does it for the wildcard subdomain and for each custom domain. This record had chosen a product built for it, **Cloudflare for SaaS**, as the platform's front door; it comes back only if Vercel's limits require a front door (open question E4).

Two things in this record deserve the owner's attention. First, a client's own domain is connected only **after** the client has proved it controls that domain, and is switched off if the domain stops pointing at the platform. Second, tenant subdomains sit on a domain of their own, `vanyreapp.com`, apart from the staff console and the platform's other addresses (the owner's decision, D6); tenants are still neighbours of one another on that domain, a known, manageable risk spelled out below.

*TLS* is the encryption behind `https://`. A *certificate* proves to the browser that the site is who it says it is. *DNS* is the internet's address book; a *CNAME record* is an entry saying "this name is an alias of that name"; a *TXT record* is a free-text entry, commonly used to prove control of a domain.

## Options considered (facts checked 5 December 2026)

| Option | Limit and price for custom domains | Other | Verdict |
| --- | --- | --- | --- |
| **Cloudflare for SaaS** | 100 included on every plan, then $0.10 each; maximum 50,000 on self-serve plans, unlimited on Enterprise. 5,000 domains ≈ $490/month. | Certificates issued and renewed automatically. Root ("apex") domains, wildcard custom hostnames and per-hostname metadata are Enterprise-only. https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/plans/ | **Chosen** on 5 December 2026; now the front door to add if Vercel's limits do not fit (E4) |
| Vercel (multi-tenant platforms) | Unlimited per project on Pro, soft limit 100,000. https://vercel.com/docs/platforms/multi-tenant-platforms/limits | Very good product; it presumes the app is hosted on Vercel, which decision 004 rejected for the API and worker. | Rejected on 5 December 2026; **in use since the MVP**, which is hosted on Vercel |
| AWS CloudFront SaaS Manager | 1,000,000 tenants per account by default. https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cloudfront-limits.html | Capable; considerably more to set up and operate. | Runner-up and exit path |
| Render custom domains | 15–25 included, then $0.25 each: about $1,244/month at 5,000. https://render.com/pricing | No edge logic, no firewall. | Rejected |
| Fly.io certificates | $0.10 per certificate per month. https://fly.io/docs/about/pricing/ | Hosting rejected in decision 004. | Rejected |
| Railway | 20 custom domains per service on Pro. https://docs.railway.com/networking/domains/working-with-domains | Hard limit far below need. | Ruled out |
| A self-run proxy that obtains certificates on demand (Caddy) | No per-domain fee. | A critical, internet-facing server to operate. Against the managed-services rule. | Rejected; last-resort exit |

## Decision

### The three kinds of hostname

| Kind | Example | Certificate | Tenant is found by |
| --- | --- | --- | --- |
| Shared | `app.vanyretechnologies.com` | Platform certificate | The tenant named in the address path (`/t/acme/…` in the app, `/v1/t/acme/…` in the API). The hostname says nothing here, so the session presented must be the one for that tenant; the browser holds one session cookie per tenant on this address (decision 014). *Superseded: in the MVP `app.<domain>` has no tenant. It holds signup and the tenant picker, which hands the user to the tenant's own address with a one-time token valid for 60 seconds; that host sets its own host-only cookie (`docs/ARCHITECTURE.md` §4 and §11).* |
| Subdomain | `acme.vanyreapp.com` | One wildcard certificate for `*.vanyreapp.com` | The hostname |
| Custom domain | `erp.acme.com` | One certificate per hostname, automatic | The hostname |

On subdomains and custom domains the API path still names the tenant, and it must agree with the hostname and with the session or key; any mismatch answers "not found" (decision 003). (Superseded: the MVP's API path names no tenant. The tenant comes from the hostname, and a session issued for another tenant is refused, `docs/ARCHITECTURE.md` §4.)

### Subdomain names

- A tenant's subdomain is created instantly at signup from its *slug* (the short name in the address).
- **A slug is never given to a second tenant.** Not after a rename, not after the first tenant is deleted. A name that once meant one company must never start meaning another: old bookmarks, saved passwords, installed apps and links in old emails would otherwise lead one company's people to another company's sign-in page. If a tenant renames its subdomain, the old name redirects for 90 days and is then retired for good.
- Names are checked against a **long reserved list** kept in the repository (several hundred entries): everything the platform uses or might use (`admin`, `app`, `auth`, `api`, `www`, `mail`, `status`, `customers`, `login`, `sso`, `id`, `account`, `billing`, `support`, `help`, `docs`, `files`, `download`, `cdn`, `static`, `security`, `staff`, `internal` and similar), look-alikes of those (`adm1n`, `auth-login`, `secure-login`), and well-known brand names. A blocked list covers offensive names.

### Connecting a custom domain (self-service or by staff)

*This is the target design. The MVP's flow is described in the status at the top.*

A hostname goes live only **after** ownership is proved, so a tenant can never serve its workspace on a name it does not control. While a request is pending, the name is held for the requesting tenant against every other tenant, and a tenant may hold at most 10 custom domains, so one tenant cannot block many names (the launch rule, to be built before the first paying customer, `docs/HUMAN_TODO.md` item 1.10). This record first reserved nothing until the proof, so that no tenant could block the real owner; under the launch rule a pending request holds the name until it is verified or expires (step 6).

1. The tenant admin enters the hostname. The platform checks that it is a subdomain (not a root domain, see limits) and is allowed by the tenant's plan, and that the tenant holds fewer than 10 custom domains. From this moment the name is held for this tenant against every other tenant.
2. The platform shows **one TXT record** containing a random value unique to this tenant and this request, to be created in the client's DNS. Only someone who controls the domain can create it.
3. A background job looks for the record. **When it is found, and only then,** the hostname is registered with Cloudflare and can go live for this tenant. Another tenant cannot request the same name while this request is pending.
4. The platform now shows the remaining DNS records: one CNAME pointing `erp.acme.com` at `customers.vanyretechnologies.com`, plus the record that lets the certificate be issued before the switch so there is no downtime.
5. The job checks every minute at first, then less often. When both the hostname and its certificate are active, the platform publishes the hostname in its routing directory and emails the admin. Typical time: minutes after the DNS change.
6. If verification has not succeeded after 7 days, the request expires and the admin is told why (most often: the record was created on the wrong name, or the customer's domain restricts which certificate authorities may issue for it).

Registration calls go through the job queue, so bulk onboarding cannot exceed the vendor's rate limits.

### Keeping a connected domain safe

*Not built yet (see the status at the top).*

- **Checked every hour.** If the hostname's DNS no longer points at the platform, the tenant admin is warned at once.
- **Deactivated after about 48 hours of continuous failure.** The hostname is taken out of the routing directory and removed from Cloudflare, and **every session on that hostname is ended**. The tenant stays reachable on its subdomain. The reason for acting this quickly: a name that no longer points at the platform may have lapsed, been sold or been taken over, and whoever controls it now must not inherit a working, signed-in address.
- **Reconnecting needs the proof again.** A deactivated or disconnected hostname is not held for the tenant; anyone connecting it later, including the same tenant, repeats the TXT step.
- **Removed immediately on disconnect or tenant deletion.** The hostname is deleted from Cloudflare at once, so that nobody else can take over a name that still points at the platform.

### Finding the tenant for a request

*The edge design below is not used: in the MVP the API resolves the hostname itself (`resolveTenant`, `docs/ARCHITECTURE.md` §4). The last bullet holds as built.*

- A small program at the edge (a Cloudflare Worker) looks the hostname up in an edge key-value store: hostname → tenant, region, status. Known hostnames are cached for at most a minute. **"Unknown hostname" answers are never cached** (no negative caching), so a domain that has just been connected works on the next request. Unknown hostnames get a plain "not found" page that reveals nothing.
- Changes to the directory (a hostname connected, deactivated or removed; a tenant suspended or moved) are pushed from the control plane and take effect within 60 seconds (decision 004).
- The edge forwards API requests to the tenant's region and **adds a signed header** naming the tenant it resolved. The API verifies the signature and refuses any request that did not come through the edge (decision 004).
- **The hostname is a routing hint, never a permission.** The API checks that the signed-in session belongs to the tenant the hostname resolved to. A session for tenant A presented on tenant B's hostname is rejected.

### What the edge may cache

- The app's static files, which are identical for every tenant and contain no data.
- Public, per-hostname items a tenant has chosen to show before sign-in: the welcome page's logo and colours and the install manifest. They are keyed by hostname. (In the MVP the manifest is the same on every hostname, decision 002.)
- **Nothing else.** Every authenticated response carries `Cache-Control: private, no-store` (decision 003). File previews and thumbnails are not cached at the edge.

### Consequences of "one hostname, one site" in the browser

Browsers keep cookies and local storage separately for each hostname. That gives, for free: separate sign-in state per tenant address, and a separately installable app per tenant address, carrying the tenant's name and icon (the install manifest is generated per hostname from the tenant's branding). It is also why sign-in happens on one central address (decision 014). (Superseded in part: in the MVP one manifest serves every hostname (decision 002), and there is no central sign-in address: each hostname has its own sign-in page (decision 014, Status).)

### The shared-parent-domain risk, stated plainly

Every tenant subdomain (`acme.vanyreapp.com`) sits under one *registrable domain*, `vanyreapp.com`. The owner decided that this domain holds tenants only (`docs/REQUIREMENTS.md` section 14, D6; `docs/HUMAN_TODO.md` item 1.11): the staff console (`admin.vanyretechnologies.com`) and the shared address (`app.vanyretechnologies.com`, which holds signup and the tenant picker; the MVP has no central sign-in address) stay on the main domain, so browsers treat them and the tenants as unrelated sites. Until item 1.11 is built, every address is still under one domain. Tenants remain neighbours of one another: browsers separate storage by hostname, but several of their protections work at the level of the registrable domain and treat all tenant subdomains as "the same site". In practice that means:

- a page on one subdomain can try to plant a cookie for the whole parent domain, which the browser would then send to its siblings;
- the browser's built-in protection against forged cross-site requests does not tell sibling subdomains apart;
- a tenant can choose a subdomain that looks official to someone reading an address in an email.

None of this lets one tenant read another's data by itself. Each is a way of turning some *other* flaw (for example hostile script running on one tenant's page) into a wider one. The mitigations, all in the design from day one:

| Mitigation | What it stops |
| --- | --- |
| Session cookies use the `__Host-` prefix only. Browsers refuse such a cookie unless it was set by exactly that hostname, for exactly that hostname. | A sibling subdomain planting or overwriting a session cookie |
| **No cookie is ever set for a parent domain (`vanyreapp.com` or `vanyretechnologies.com`),** by any service. A test fails the build if one appears. | Anything shared between tenants, or between a tenant and the staff console |
| State-changing requests need a custom header and an exact-origin check in the API, not only the browser's same-site rule (decision 003). | Forged requests from a sibling subdomain |
| A strict content security policy on every hostname (a browser-enforced list of what a page may load and run). Tenants cannot add their own script or HTML to their site; blocks are platform code. | Hostile script running on a tenant subdomain in the first place |
| Files uploaded by users are served only from a **separate domain** used for nothing else (decision 021; bought now, its name still to be chosen, D5). | An uploaded file running as part of the app |
| Slugs never recycled; the long reserved list; look-alike names blocked. | Addresses that impersonate the platform or a former tenant |
| HTTPS only, with strict transport security on the whole domain. | Downgrade to an unencrypted connection |

**What was adopted.** The clean structural fix is to put tenant subdomains on a *different* registrable domain from the staff console and the platform's own addresses, so that browsers treat tenants and the platform's own services as unrelated sites. The owner decided it (`docs/REQUIREMENTS.md` section 14, D6): tenants on `vanyreapp.com`, the platform on `vanyretechnologies.com`. It is built before the first paying customer (`docs/HUMAN_TODO.md` item 1.11), while it is a cheap change; afterwards it would be an expensive one. The mitigations above stay, because they protect tenants from one another.

## Limits checked, and what they mean

| Limit | Effect | Handling |
| --- | --- | --- |
| 50,000 custom hostnames on self-serve plans | Ten times the year-3 tenant count; only a minority of tenants will use a custom domain | None needed |
| Root domains (`acme.com` itself) need an Enterprise add-on | A tenant cannot put the ERP on its bare domain | Stated in the product. The tenant uses a subdomain (`erp.acme.com`); a redirect from the root can be set at the tenant's own DNS provider. |
| Wildcard custom hostnames are Enterprise-only | A tenant cannot bring `*.acme.com` | Not needed in v1. Relevant for v2 portals; add single hostnames instead. |
| Per-hostname metadata is Enterprise-only | The edge cannot read the tenant from the hostname record | Solved with the key-value lookup above |
| Requests are handled at the Cloudflare location nearest the user | Decryption in transit is not guaranteed to stay in the EU | Accepted by the owner and said in the privacy notice; Enterprise data-localisation add-on if a signed customer requires otherwise (`docs/REQUIREMENTS.md` section 14, B1) |

## Consequences

- With Cloudflare for SaaS, cost grows by $0.10 per custom domain per month; on Vercel the table above lists no fee per domain. The premium option should be priced well above either.
- Connecting a domain takes the client two visits to its DNS settings (the proof, then the alias) instead of one. That is the price of letting a name go live only for a tenant that has shown it owns it.
- A client whose DNS breaks for two days loses its custom address until it reconnects; its subdomain keeps working throughout. This is deliberate and is stated in the product.
- The hosting provider (Vercel in the MVP; Cloudflare as well if a front door is added) is a critical dependency: if it is down, every hostname is down. For Cloudflare, a Business plan adds an uptime commitment.
- Tenants' DNS points at `customers.vanyretechnologies.com`, a name the platform controls. Changing the provider behind it does not involve the tenants. (This is the target; in the MVP tenants point at Vercel's own name, see "Reversibility" above.)
- The shared tenant domain remains a standing risk between tenants that depends on the mitigations being kept. They are covered by automated tests (cookie scope, response headers, reserved names) and are a named subject for the independent Claude security review before launch (`docs/REQUIREMENTS.md` section 12). There is no human security review and no paid penetration test (owner decision, 7 December 2026); a weakness that both the tests and the Claude review miss would go unnoticed, a residual risk the owner accepted.

## When to revisit

- A signed customer needs a root domain, a wildcard, or EU-only traffic handling: price the Cloudflare Enterprise plan against that contract.
- Vercel's custom-domain limits do not fit thousands of tenants (open question E4): put a front door such as Cloudflare for SaaS in front of it.
- If Cloudflare is in use and changes the product or price materially: move to AWS CloudFront SaaS Manager behind the same `customers.vanyretechnologies.com` name.
