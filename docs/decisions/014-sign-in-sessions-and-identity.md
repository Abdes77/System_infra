# 014. Sign-in, sessions and identity

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027). Subject to the proving exercise in roadmap phase 0 (see "To prove before building on it").
- **Reversibility:** medium. The provider sits behind an adapter and the platform keeps its own user and membership records, but moving thousands of users and every enterprise single-sign-on connection to another provider is weeks of work and asks customers' IT teams to act.
- **Covers:** sign-in methods, sessions per host, tenant policies, SSO and SCIM, the separate auth boundary for the admin app.

## In plain language

**Proving who someone is** (authentication) is bought from a specialist service, WorkOS. **Deciding what they may do** (authorization: memberships, roles, permissions) is the platform's own (decision 012). The platform also issues and controls its own sessions, so each tenant can set its own rules for how long people stay signed in.

People can sign in with a **passkey** (fingerprint, face or device PIN: the fastest and the strongest method), a **6-digit code sent by email**, a **password with an authenticator-app code**, **Google or Microsoft**, or their **company's single sign-on (SSO)**. Tenants choose which of these they allow.

Three rules shape the design:

1. **Passwords, codes and passkeys are only ever typed on one page, run by WorkOS** (`login.mydomain.com`). The platform's own code never sees a credential. A passkey is tied to one web address by the web standard, so it could not be offered separately on thousands of client domains in any case.
2. **Getting the signed-in user back to the tenant's address uses a published standard, not an invention of ours:** the OAuth 2.0 authorization-code flow with PKCE (the same mechanism behind "Sign in with Google"), implemented with a certified library.
3. **A company's single sign-on can only ever open that company's own tenant.** It cannot be used to take over a person's account elsewhere.

Staff of the owner's company use a **completely separate sign-in** with stricter rules.

## Options considered (facts checked 5 December 2026)

### Which provider

| Option | Finding | Verdict |
| --- | --- | --- |
| **WorkOS** | Sign-in for the first 1,000,000 monthly users is free; no charge per organisation. Enterprise SSO and directory sync (SCIM) are each $125 per connection per month, falling in steps to $65 beyond 50 connections. Custom sign-in domain $99/month. Includes a hosted sign-in page for every method, a self-service setup portal for the customer's IT team, per-organisation rules (require SSO, require 2FA), bot protection. **Limits:** passkeys work only on its hosted sign-in page; that page is branded once per environment, not per organisation; password strength is one setting for all tenants; the service runs in the United States with no EU region documented; the 99.99 % uptime commitment is for enterprise contracts only. https://workos.com/pricing , https://workos.com/docs/authkit/passkeys , https://workos.com/docs/authkit/branding , https://workos.com/docs/authkit/organization-policies , https://workos.com/blog/data-residency-for-enterprise-saas | **Chosen** |
| Clerk | $1 per organisation per month beyond the first 100 plus a $100 add-on: about $4,500/month at 5,000 tenants before any SSO. Sharing sign-in across extra domains costs $10 per domain per month. https://clerk.com/pricing | Rejected: price grows with tenant count and with custom domains |
| Auth0 | Business plans: $2,100/month at 10,000 users, $3,800 at 20,000, "contact us" above; at most 30 enterprise connections on published plans. https://auth0.com/pricing | Rejected: price, connection cap |
| Stytch | 10,000 users free, 5 SSO/SCIM connections included, then $125 per connection; price per user above the free tier is not published on the page. https://stytch.com/pricing | Comparable; no advantage found |
| Better Auth (open-source library, run inside the platform's own API and database) | No fees; identity data stays in the platform's own EU database; full control of every screen. But the platform would own password storage, reset flows, attack protection and SAML security. In June 2026 the project published 14 security advisories (2 critical, 10 high), including in its organisation, SSO and SCIM plugins, some fixed only in pre-release versions. https://better-auth.com/blog/security-update-june-2026 | **Exit path**, and the alternative if identity data must stay in the EU |

The deciding argument: nobody reviews this platform's code by reading it. Sign-in is the one area where a subtle mistake hands over every tenant's data. A specialist service that stores the credentials, patches its own vulnerabilities and has already built SSO for dozens of corporate identity systems is the safer division of labour for a solo, non-developer builder.

### How the user gets back to the tenant's address

| Option | Finding | Verdict |
| --- | --- | --- |
| A hand-back scheme of our own (a one-time code with our own binding rules) | This was the first draft. The independent review rejected it: a sign-in protocol designed by one team and read by nobody is where account-takeover bugs live. | Rejected |
| Every tenant address is a direct customer of WorkOS | The least code of our own. WorkOS accepts wildcard return addresses for subdomains (`https://*.mydomain.com/…`; one wildcard, lowest subdomain level only, not on public-suffix domains), so subdomains would work. For custom domains each address must be registered separately; the documentation describes doing this in the dashboard and states neither an API nor a limit. https://workos.com/docs/sso/redirect-uris | Not possible today for custom domains. Asked of the vendor (`OPEN_QUESTIONS.md`, E1); would simplify the design if available |
| **One sign-in service of ours (`auth.mydomain.com`) in the middle, speaking the standard protocol on both sides** | Towards WorkOS it is one ordinary customer with one fixed return address. Towards tenant addresses it is a standard OAuth 2.0 / OpenID Connect server built on `oidc-provider`, an open-source library that is OpenID Certified (independently tested against the standard). https://github.com/panva/node-oidc-provider | **Chosen** |

## Decision

### Who holds what

| Held by WorkOS | Held by the platform |
| --- | --- |
| Credentials: passwords, passkeys, authenticator secrets | The person record (own identifier, name, email, language) in the platform database |
| The sign-in page itself, for every method | Memberships: which person belongs to which tenant, and whether active |
| Verification of email codes, Google/Microsoft sign-in | Each tenant's copy of its users (roles, org units, attributes) in the tenant's cell database |
| Enterprise SSO connections and directory sync, one WorkOS *organisation* per tenant | Sessions, session rules, the tenant's sign-in policy |
| | Everything about permissions |

The platform talks to WorkOS only through an `identity` adapter in one package.

### The sign-in flow on any hostname

1. The user opens `acme.mydomain.com` or `erp.acme.com`. The app's **welcome page** shows the tenant's logo and colours and the sign-in methods that tenant allows.
2. On "Sign in", the API behind that hostname creates three random values (a *state*, a *nonce* and a PKCE secret; all three exist so that the answer coming back can be matched to this browser and to nothing else), keeps them in a 10-minute cookie that scripts cannot read, and sends the browser to `auth.mydomain.com`.
3. `auth` checks that the return address is **exactly** an active, verified hostname from the platform's own list (`tenant_domain`) with the one fixed return path. Anything else is refused. It then sends the browser to WorkOS's sign-in page at `login.mydomain.com`, naming the tenant so that the right methods (or the tenant's SSO) are offered.
4. The user signs in on the WorkOS page.
5. WorkOS returns to `auth`, which applies the identity rules below, checks that the person has an **accepted, active membership** of this tenant and that the method used satisfies the tenant's policy (for example "passkey or SSO only"). If not, it explains why and stops.
6. `auth` sends the browser back to the tenant hostname with a single-use code that is valid for 30 seconds and bound to that hostname, that tenant and the PKCE secret from step 2.
7. The tenant's API checks the state against its cookie, redeems the code with `auth` over a server-to-server call, verifies the signed answer, creates a **session** and sets a cookie for that hostname only.

Steps 2, 3, 6 and 7 are the standard authorization-code flow with PKCE; they are configuration of certified libraries on both sides, not protocol code written for this project. What is written here is small and specific: the allow-list lookup, the membership and policy check, and the session.

**The shared address** (`app.mydomain.com`): the same flow. After step 5 a person who belongs to several tenants picks one; the session is for that tenant and the app continues under `/t/<tenant>/…`. Each tenant gets its own cookie on the shared address, so being signed in to one tenant never implies another.

**Central sessions are kept short.** WorkOS's own "already signed in" memory on the sign-in page is set to 30 minutes idle and 8 hours at most, so moving between addresses during a working day does not mean retyping credentials, while a shared computer does not stay signed in centrally. A tenant can demand fresh credentials at every sign-in. Signing out anywhere also ends the central session.

**No silent sign-in to a tenant the person has not accepted.** A tenant admin can invite an email address; the membership becomes active only when that person signs in and accepts. Otherwise anyone could create a tenant, "add" a stranger and have that stranger's browser signed in to it.

**The welcome and sign-in pages never reveal whether an email address has an account** or belongs to a tenant; wrong and unknown addresses get the same answer.

Email **codes** are used instead of email links: a link opens in the phone's browser rather than in the installed app; a code can be typed into whichever window the user is in.

### Identity rules: who counts as the same person

A **person** is global: one human, one set of credentials, possibly members of several tenants. That convenience is also the main takeover risk, so the rules are strict:

- A global person exists only for identities the human proved themselves: a verified email (by code), a passkey, or a Google/Microsoft account with a verified email.
- **A company SSO connection or directory (SCIM) belongs to one tenant and can only create or change that tenant's users.** An SSO sign-in produces a session for that tenant only. It never counts as a sign-in for any other tenant, and it never changes the global person's email, name or credentials.
- An SSO or directory user is linked to an existing global person only when **both** hold: the tenant has proved ownership of the email domain (by a DNS record), **and** the person confirms the link once by signing in with a credential they already had. Until then the SSO user is a separate, tenant-only identity.
- Only the person can edit their global profile. Tenant admins and directories edit the tenant's own copy (`tenant_user`: display name, job attributes, roles).
- Changing a global email address requires proving the new mailbox.
- These rules are enforced in the platform's own tables whatever the provider does, and are covered by a takeover test matrix (an SSO assertion from tenant A naming a user of tenant B; a directory in A creating B's admin's email; an invitation to an address that later joins another tenant).

### Sessions

- A session is a row in the tenant's database (hashed token, user, tenant, hostname, device, methods used, created, last used). The cookie is `HttpOnly`, `Secure`, host-only (`__Host-` prefix) and `SameSite=Lax`. **Nothing readable by scripts is stored in the browser: no tokens of any kind.** The apps authenticate with this cookie only.
- A session belongs to one hostname and one tenant. Signing in again on another hostname is expected (brief section 2.3).
- Ongoing requests are validated inside the cell. The API may remember a positive check for at most 60 seconds. The central services are needed only at sign-in, so a problem there blocks new sign-ins but does not interrupt people who are working.
- **"Stay signed in"**: by default a session lasts 30 days from last use on a device the user marks as theirs, 12 hours otherwise, and never more than 90 days in total.
- Users see their devices and can sign any of them out. Admins can sign out a user everywhere.
- **How fast a removal takes effect.** Removing a membership, suspending a tenant or a directory deactivating a user is recorded in the platform database and delivered to the tenant's cell by an authenticated internal call with automatic retry. Together with the 60-second check above, the stated maximum is **60 seconds** from the action to the last accepted request. This bound is tested.
- **Step-up:** sensitive actions (exporting all data, changing sign-in policy, changing bank details, managing API keys, publishing scripts) ask for a fresh strong sign-in if the last one is older than a few minutes. The session token is replaced at sign-in and at every step-up.
- Protection against forged requests: same-site cookies, an origin check and a required custom header on every state-changing call.

### What each tenant can set

- Allowed methods (passkey, email code, password + authenticator, Google/Microsoft, SSO).
- Two-factor required for everyone or for chosen roles.
- SSO required for the tenant's verified email domains, with one break-glass admin account.
- Session lifetime: idle limit and absolute limit, whether "stay signed in" is offered, and whether every sign-in needs fresh credentials.
- Network allow-list (enterprise plans).
- Whether data may be stored on the device (decision 013).

The platform enforces these itself when it creates a session, using the method WorkOS reports, and mirrors "require SSO" and "require 2FA" into the tenant's WorkOS organisation as a second barrier.

### Enterprise sign-in (by plan)

- **SSO (SAML and OIDC):** the tenant's IT administrator sets it up in WorkOS's self-service portal, opened from the tenant's settings. No staff involvement.
- **SCIM (automatic user provisioning):** directory events create, update and deactivate that tenant's users. The tenant admin maps directory groups to roles and org units. Deactivation ends sessions within the 60-second bound.
- Both are **entitlements**. Each connection has a real monthly cost (`COSTS.md`) and must be priced into the plans that include it. Built in roadmap phase 8, or earlier when the first customer needs it.

### The admin boundary

- Staff are a **separate user pool** in a separate WorkOS environment, with separate keys and its own sign-in address. The admin app is an ordinary, direct customer of that environment (one fixed return address, no service in the middle). A tenant session is never valid at the admin API, and a staff session is never valid at a tenant API.
- Passkey required (authenticator app as fallback); no password-only and no email-code sign-in. Idle limit 30 minutes, absolute limit 12 hours.
- The admin hostname can additionally be placed behind a network-level gate (an identity-aware proxy at the edge), so that the admin app is not even reachable without a second, independent check.
- Entering a tenant's data requires an access grant (decisions 006, 011 and 012). The control plane issues a signed grant token for one tenant, one role and at most one hour; the browser carries it once to that tenant's API, which exchanges it for a short staff session in a cookie. The token is never readable by scripts and cannot be replayed.
- The owner's own company (tenant zero) is an ordinary tenant. Its employees are members of it and reach its workspace through the tenant API like any other tenant's users; being staff gives no automatic session there.

### Not blocked for v2

Portal users (a tenant's customers and suppliers) are a further kind of user that exists inside one tenant only, never as a global person, signing in at that tenant's address with email codes or passkeys. Public links are signed, narrowly scoped and short-lived. Neither needs a change to the session design.

### To prove before building on it (roadmap phase 0)

A short exercise with a pass/fail checklist, run before anything else depends on the provider:

1. A passkey registered on the WorkOS page signs a user into a subdomain and into a custom domain through `auth`.
2. The whole flow works inside an installed app on iOS and Android.
3. Naming the tenant limits the page to that tenant's methods, or the platform's refusal in step 5 is clear to the user.
4. The central "already signed in" memory can be set to 30 minutes / 8 hours, fresh credentials can be forced, and sign-out ends it.
5. SSO through the self-service portal with one real identity provider; a directory deactivation ends a session within 60 seconds.
6. A user can remove their own passkey.
7. The takeover test matrix passes against the real provider.
8. The answers to the vendor questions in `OPEN_QUESTIONS.md` (E1): registering return addresses by API, an EU data region, price steps.

If items 1, 2 or 7 fail, switch to the exit path before any other work depends on the provider.

**Human review.** The sign-in service, the return handling and the session code are the first subject of the paid security review at the end of phase 1 and of the penetration test before launch (decision 026). Automated tests and AI review are not treated as sufficient here.

## Consequences

- **Identity data (names, email addresses, sign-in logs) is processed in the United States** by WorkOS. Tenant business data stays in the tenant's region. This is common practice and is covered by a data-processing agreement, but some large EU buyers will ask about it. Logged in `OPEN_QUESTIONS.md`; the alternative is the exit path.
- **The screens where credentials are typed show the platform's brand and address, not the tenant's.** For passkeys no design can avoid this: the standard that allows related domains is capped at five (https://passkeys.dev/docs/advanced/related-origins/). For the other methods it is a choice made after the review: fewer security-critical screens of our own, and users learn that credentials are typed in exactly one place. The welcome page before it and the app after it are fully tenant-branded. Tenant-branded credential screens for the non-passkey methods are possible later (`OPEN_QUESTIONS.md`, C7).
- **Password rules are the same for all tenants** (a strong platform-wide rule). A tenant wanting more chooses "passkey or SSO only".
- New sign-ins depend on WorkOS and on the central sign-in service being up. Existing sessions do not.
- The sign-in service is a small extra deployable (`auth`) holding no tenant business data and no credential for any cell database.
- Two branded sign-in addresses are paid for (clients and staff), $99 a month each.
- SSO and SCIM cost money per connection per month.

## When to revisit

- A signed customer requires EU-only identity data, or WorkOS changes price or terms materially: move to Better Auth inside the platform's API. Users confirm their email with a code on first sign-in and register passkeys again; each SSO connection is recreated with the customer's IT team.
- WorkOS documents registering return addresses by API: let every hostname be a direct customer and retire the service in the middle.
- WorkOS adds per-organisation branding or an EU region: simplify.
