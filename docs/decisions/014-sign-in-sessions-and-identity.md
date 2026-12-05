# 014. Sign-in, sessions and identity

- **Status:** accepted, 5 December 2026, subject to a short proving exercise in the phase that builds sign-in (see "To prove before building on it")
- **Reversibility:** medium. The provider sits behind an adapter and the platform keeps its own user and membership records, but moving thousands of users and every enterprise single-sign-on connection to another provider is weeks of work and asks customers' IT teams to act.
- **Covers:** sign-in methods, sessions per host, tenant policies, SSO and SCIM, the separate auth boundary for the admin app.

## In plain language

**Proving who someone is** (authentication) is bought from a specialist service, WorkOS. **Deciding what they may do** (authorization: memberships, roles, permissions) is the platform's own (decision 012). The platform also issues and controls its own sessions, so each tenant can set its own rules for how long people stay signed in.

People can sign in with a **passkey** (fingerprint, face or device PIN: the fastest and the strongest method), a **6-digit code sent by email**, a **password with an authenticator-app code**, **Google or Microsoft**, or their **company's single sign-on (SSO)**. Tenants choose which of these they allow.

One fact of how browsers work shapes the design: a passkey is tied to one web address. It is impossible to make passkeys work separately on thousands of client-owned domains. So all sign-in ceremonies happen on **one central address, `auth.mydomain.com`**, and the user is then handed back to the address they came from, already signed in. The tenant's own address shows a branded welcome page first.

Staff of the owner's company use a **completely separate sign-in** with stricter rules.

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **WorkOS** | Sign-in for the first 1,000,000 monthly users is free; no charge per organisation. Enterprise SSO and directory sync (SCIM) are each $125 per connection per month, falling in steps to $65 beyond 50 connections. Custom sign-in domain $99/month. Includes a self-service setup portal for the customer's IT team, per-organisation rules (require SSO, require 2FA), bot protection. **Limits:** passkeys work only on its hosted sign-in page; that page is branded once per environment, not per organisation; password strength is one setting for all tenants; the service runs in the United States with no EU region documented; the 99.99 % uptime commitment is for enterprise contracts only. https://workos.com/pricing , https://workos.com/docs/authkit/passkeys , https://workos.com/docs/authkit/branding , https://workos.com/docs/authkit/organization-policies , https://workos.com/blog/data-residency-for-enterprise-saas | **Chosen** |
| Clerk | $1 per organisation per month beyond the first 100 plus a $100 add-on: about $4,500/month at 5,000 tenants before any SSO. Sharing sign-in across extra domains costs $10 per domain per month. https://clerk.com/pricing | Rejected: price grows with tenant count and with custom domains |
| Auth0 | Business plans: $2,100/month at 10,000 users, $3,800 at 20,000, "contact us" above; at most 30 enterprise connections on published plans. https://auth0.com/pricing | Rejected: price, connection cap |
| Stytch | 10,000 users free, 5 SSO/SCIM connections included, then $125 per connection; price per user above the free tier is not published on the page. https://stytch.com/pricing | Comparable; no advantage found |
| Better Auth (open-source library, run inside the platform's own API and database) | No fees; identity data stays in the platform's own EU database; full control of every screen. But the platform would own password storage, reset flows, attack protection and SAML security. In June 2026 the project published 14 security advisories (2 critical, 10 high), including in its organisation, SSO and SCIM plugins, some fixed only in pre-release versions. https://better-auth.com/blog/security-update-june-2026 | **Exit path**, and the alternative if identity data must stay in the EU |

The deciding argument: nobody reviews this platform's code by reading it. Sign-in is the one area where a subtle mistake hands over every tenant's data. A specialist service that stores the credentials, patches its own vulnerabilities and has already built SSO for dozens of corporate identity systems is the safer division of labour for a solo, non-developer builder. The accepted costs are listed under "Consequences".

## Decision

### Who holds what

| Held by WorkOS | Held by the platform |
| --- | --- |
| Credentials: passwords, passkeys, authenticator secrets | The user record (own identifier, name, email, language) in the platform database |
| Verification of email codes, Google/Microsoft sign-in | Memberships: which user belongs to which tenant, and whether active |
| Enterprise SSO connections and directory sync, one WorkOS *organisation* per tenant | Each tenant's copy of its users (roles, org units, attributes) in the tenant's cell database |
| The hosted page for passkey ceremonies | Sessions, session rules, the tenant's sign-in policy |
| | Everything about permissions |

The platform talks to WorkOS only through an `identity` adapter in one package.

### The sign-in flow on any hostname

1. The user opens `acme.mydomain.com` or `erp.acme.com`. The platform's own **welcome page** shows the tenant's logo and colours and the sign-in methods that tenant allows. On the shared address `app.mydomain.com` the page is unbranded and asks for the email first.
2. The browser is sent to **`auth.mydomain.com`**, where the chosen method is completed: the platform's own pages for email code, password plus authenticator code, Google/Microsoft and company SSO; WorkOS's hosted page for passkeys.
3. The auth service checks the user's membership of the tenant and the tenant's policy (for example "passkey or SSO only"), then sends the browser back to the original hostname with a **one-time code** valid for 30 seconds and bound to that browser and hostname.
4. The tenant's API exchanges the code, creates a **session** and sets a cookie for that hostname only.

On the shared address, a user who belongs to several tenants then sees the picker. Switching tenant repeats steps 3–4 silently.

Email **codes** are used instead of email links: a link opens in the phone's browser rather than in the installed app, a code can be typed into whichever window the user is in.

### Sessions

- A session is a row in the tenant's cell database (hashed token, user, tenant, device, methods used, created, last used). The cookie is `HttpOnly`, `Secure`, host-only (`__Host-` prefix) and `SameSite=Lax`. Nothing readable by scripts is stored in the browser.
- A session belongs to one hostname and one tenant. Signing in again on another hostname is expected (brief section 2.3).
- Ongoing requests are validated inside the cell. The central auth service is needed only at sign-in, so a problem there blocks new sign-ins but does not interrupt people who are working.
- **"Stay signed in"**: by default a session lasts 30 days from last use on a device the user marks as theirs, 12 hours otherwise.
- Users see their devices and can sign any of them out. Admins can sign out a user everywhere. Removing a membership ends that user's sessions at once.
- **Step-up:** sensitive actions (exporting all data, changing sign-in policy, changing bank details, managing API keys) ask for a fresh strong sign-in if the last one is older than a few minutes.
- Protection against forged requests: same-site cookies, an origin check and a required custom header on every state-changing call.

### What each tenant can set

- Allowed methods (passkey, email code, password + authenticator, Google/Microsoft, SSO).
- Two-factor required for everyone or for chosen roles.
- SSO required for the tenant's verified email domains, with one break-glass admin account.
- Session lifetime: idle limit and absolute limit, and whether "stay signed in" is offered.
- Network allow-list (enterprise plans).
- Whether data may be stored on the device (decision 013).

The platform enforces these itself when it creates a session, using the method WorkOS reports, and mirrors "require SSO" and "require 2FA" into the tenant's WorkOS organisation as a second barrier.

### Enterprise sign-in (by plan)

- **SSO (SAML and OIDC):** the tenant's IT administrator sets it up in WorkOS's self-service portal, opened from the tenant's settings. No staff involvement.
- **SCIM (automatic user provisioning):** directory events create, update and deactivate memberships. The tenant admin maps directory groups to roles and org units. Deactivation ends sessions immediately.
- Both are **entitlements**. Each connection has a real monthly cost (`COSTS.md`) and must be priced into the plans that include it.

### The admin boundary

- Staff are a **separate user pool** in a separate WorkOS environment, with separate keys. A tenant session is never valid at the admin API, and a staff session is never valid at a tenant API.
- Passkey required (authenticator app as fallback); no password-only and no email-code sign-in. Idle limit 30 minutes, absolute limit 12 hours.
- The admin hostname can additionally be placed behind a network-level gate (an identity-aware proxy at the edge), so that the admin app is not even reachable without a second, independent check.
- Entering a tenant's data requires an access grant (decision 012).

### Not blocked for v2

Portal users (a tenant's customers and suppliers) are a further kind of principal inside one tenant, signing in at that tenant's address with email codes or passkeys. Public links are signed, narrowly scoped tokens. Neither needs a change to the session design.

### To prove before building on it

A two-day exercise at the start of the sign-in phase, with a pass/fail checklist: a passkey registered at `auth.mydomain.com` signs a user into a subdomain and into a custom domain; the one-time hand-back works in an installed app on iOS and Android; SSO through the self-service portal with one real identity provider; a SCIM deactivation ends a session; a user can remove their own passkey. If the passkey or hand-back items fail, switch to the exit path before any other work depends on the provider.

## Consequences

- **Identity data (names, email addresses, sign-in logs) is processed in the United States** by WorkOS. Tenant business data stays in the tenant's region. This is common practice and is covered by a data-processing agreement, but some large EU buyers will ask about it. Logged in `OPEN_QUESTIONS.md`; the alternative is the exit path.
- **The passkey step shows the platform's brand and address, not the tenant's.** No design can put passkeys on thousands of client domains; the standard that allows related domains is capped at five (https://passkeys.dev/docs/advanced/related-origins/). The welcome page before it and the app after it are fully tenant-branded.
- **Password rules are the same for all tenants** (a strong platform-wide rule). A tenant wanting more chooses "passkey or SSO only".
- New sign-ins depend on WorkOS and on the central auth service being up. Existing sessions do not.
- SSO and SCIM cost money per connection per month.

## When to revisit

- A signed customer requires EU-only identity data, or WorkOS changes price or terms materially: move to Better Auth inside the platform's API. Users confirm their email with a code on first sign-in and register passkeys again; each SSO connection is recreated with the customer's IT team.
- WorkOS adds per-organisation branding or an EU region: simplify.
