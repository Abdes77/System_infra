# Design of part 20: portals (work group V2)

Tracks: T20A, T20B, T20C, T20D, T20E (section 11 says why five). Requirement ids `Q20.1` to
`Q20.58`, numbered across the five specs (T20A Q20.1-18, T20B Q20.19-34, T20C Q20.35-39, T20D
Q20.40-50, T20E Q20.51-58). Migrations use the block `2000` to `2099`: tenant `2000` (T20A),
tenant `2001` (T20D), platform `2002` (T20E). No online step. The code was read on
`claude/final-build` (the MVP plus tracks T00 and TCI); the designs of parts 0, 1, 4, 5, 6, 12
and 34 were read for what they build first and for what TF14 expects.

Words used below:

- **Portal**: a second app of a tenant, for people outside the tenant (its customers,
  suppliers, partners), at an address of its own.
- **Portal user**: a person who signs in to one tenant's portal. A portal user exists inside
  that tenant only: a row of a tenant table, never a person of the platform (`auth.user`),
  never a member.
- **Portal host**: the address of a tenant's portal: `<subdomain>.<PORTAL_DOMAIN>` (for example
  `acme.portal.vanyre.app`), or a custom name (T20E, for example `portal.acme.com`).
- **Workspace host**: the address of the tenant's own app for members (`acme.vanyre.app`).
- **Portal role**: a role of the tenant's configuration marked `audience: 'portal'`. Only portal
  users and public links hold portal roles; members never do.
- **Linked record**: the one record a portal user stands for (for example the customer company
  `Globex` of type `account`). Role conditions reach it through the role variable
  `user.portalRecord`.
- **Public link**: an address with a secret token that shows one record to anyone who has it,
  read-only, until it expires or is revoked.
- **Member API**: today's client API (`createApp`, `packages/server/src/app.ts`). **Portal API**:
  the new, separate Hono app `createPortalApp` that serves portal hosts only.

## 1. What this part delivers, and what stays out

A tenant can open a portal for people outside the company. A tenant admin switches the portal
on, invites a portal user by email, links them to the record they stand for (their company) and
gives them portal roles. The portal user signs in on the portal's own address with a six-digit
code sent by email, and sees the pages, navigation and records the portal roles allow: the
tenant's own pages and blocks, drawn by the same runtime, under the same permission engine. A
typical rule is "invoices whose customer is my company", written with the link rules of part 12
and the variable `user.portalRecord`. A member can share one record through a public link that
expires; the link shows one page, read-only, with no sign-in. Portal traffic counts against the
tenant's fair-use limits. A tenant can put its portal on its own domain. Everything sits behind
feature keys that start off.

Stays out:

- Passkeys, passwords, Google or Microsoft and company sign-on for portal users (2.4).
- Portal users signing themselves up; invitations only (2.6).
- Uploading files from the portal; public forms that create records; a print or PDF view of a
  record through a link (later work, on T03 uploads and T10A templates).
- Offline use and a service worker in the portal; an installable portal (2.12).
- Server-side rendering and search-engine indexing of portal pages (2.12).
- A portal user's own language choice (TF14 left it out; section 10 says how it fits later).
- AI chat in the portal (2.15).
- Portal content in the CRM template (a "customer portal" role and pages); later template work.
- Notifications to portal users other than the invitation and the sign-in code.
- A staff console page for portal users; staff reach portal tables like any tenant table.

## 2. Design decisions

### Identity and sign-in (T20A)

**2.1 Portal users are tenant-scoped identities.** Decision 012 ("When to revisit") and
decision 014 ("Not blocked for v2") decide it, and review item 45 of decision 027 repeats it:
external users exist inside one tenant only, never as global people, and fit the permission
model as principals with their own roles. Tables of 3.1: `tenant.portal_users`,
`tenant.portal_codes`, `tenant.portal_sessions`, `tenant.portal_settings`. So a portal user is
erased with the tenant, moves with it to a dedicated database (S6), is protected by the
tenant's row-level security, and can never be handed over to another tenant or to the platform
address. Part 12 (2.17) rejected tenant-only identities for *members* signing in through company
sign-on; that concerned a second identity space beside members, which this design does not
create for members. The same email address may be a member of a tenant and a portal user of the
same or another tenant: the two are unrelated identities. Rejected: portal users as rows of
`auth.user` with a flag (every member lookup, the tenant picker, the hand-off and the session
rule of tenancy §6 would have to exclude them, and a bug there makes an outsider a member).

**2.2 The portal is its own app on its own address.** The roadmap says "a portal app on its own
address". Choice: a new single-page app `apps/portal` and a new Hono app `createPortalApp`
(`packages/server/src/portal/app.ts`, exported as `@erp/server/portal`), deployed as a third
hosting project, serving only portal hosts. Reasons: a member procedure cannot be reached on a
portal host because it is not mounted there; the member app's code (builder, settings, billing)
is not shipped to outsiders; cookies are host-only, so the member cookie and the portal cookie
are never sent to the other app's host. Rejected: a path such as `acme.vanyre.app/portal`
(one origin: a portal page and the member app would share cookies and storage); the same
hosting project with rewrites by host (custom portal domains cannot be matched by a pattern).

**2.3 The portal address is derived, not stored.** `PORTAL_DOMAIN` (default
`portal.<tenant domain>`, `tenantDomain()` of T01A, or `appDomain()` while T01A is not merged)
holds every default portal host. A portal host `<label>.<PORTAL_DOMAIN>` with exactly one label
maps to the workspace host `<label>.<tenant domain>`, which is resolved with the frozen
`resolveTenant` (tenancy §4.2). No platform table and no new platform function is needed for
default addresses, and a portal host can never resolve as a workspace: `resolve_host` matches
`tenant_domains.hostname` exactly, and T01A refuses names with extra labels. Custom portal
domains (T20E) are rows of a new table `platform.portal_domains`, kept apart from
`tenant_domains` so that a hostname is a workspace or a portal, never both. Rejected: a
`<subdomain>-portal` label (it collides with subdomains other tenants may sign up); a new kind
`portal` in `tenant_domains` (the frozen `resolve_host` would then return portal hosts as
workspaces).

**2.4 Portal sign-in is an emailed six-digit code, built here, not by the sign-in library.**
Decision 014 says portal users sign in "with email codes or passkeys". Choice: email codes only
in this part. The library (Better Auth) keeps one global user table with globally unique
addresses and belongs to the member sign-in; a second instance would need its own `auth`-like
tables in the platform database, which contradicts 2.1. Our flow is small: issue a code, check
it, create a session; the frozen allow-list of tenancy §7.1 does not change. Passkeys would need
a relying party per portal host and a second WebAuthn setup; they are later work (section 11).
Rejected: reusing the member library with a flag; passkeys now.

**2.5 The code flow.** Rules (`packages/server/src/portal/signin.ts`):

1. `POST /api/portal/signin/start { email }`. The address is trimmed and lower-cased. If an
   `invited` or `active` portal user of the host's tenant has it, and that user has had fewer
   than 5 codes in the last 60 minutes (`PORTAL_CODES_PER_HOUR`), and the tenant has sent fewer
   than 200 codes in the last 60 minutes (`PORTAL_TENANT_CODES_PER_HOUR`): one `commitChange`
   (action `portal.signin.code`, audit detail `{ portalUserId }`, event
   `portal.signin.code_issued`) inserts a code row and deletes that user's code rows older than
   24 hours; then the email is sent. Otherwise nothing is written or sent.
2. The answer is always `200 { challengeId }`, a fresh `newId()` (the code row's id when one was
   made), and is never sent before 800 ms have passed since the request began
   (`PORTAL_START_MIN_MS`), so the answer and its timing do not tell whether the address is
   known. This reduces, not removes, a timing signal; accepted (section 5.4).
3. A code is six digits from `crypto.randomInt(0, 1_000_000)`, zero-padded, valid 10 minutes
   (`PORTAL_CODE_TTL_S` = 600). Stored is `code_hash` = lower-case hex SHA-256 of
   `<challengeId>:<code>`, never the code.
4. `POST /api/portal/signin/verify { challengeId, code, remember }`. A read finds the code row
   by id; no row: `400 CODE_INVALID`, nothing written. Otherwise one `commitChange` (action
   `portal.signin.verify`, event `portal.signin.verified`) whose `apply` runs `update
   tenant.portal_codes set attempts = attempts + 1 where tenant_id = $1 and id = $2 and used_at
   is null and expires_at > now() and attempts < 5 returning code_hash, portal_user_id`, compares
   the hash in constant time, and on a match marks the row used, creates the session (2.7), sets
   the user `active` (with `activated_at` the first time) and `last_signin_at`, and deletes that
   user's expired sessions. `apply` never throws for a wrong code: it returns `{ ok: false }`,
   so the counted attempt is committed; the audit detail is `{ portalUserId, ok }`. The handler
   answers `400 CODE_INVALID` for every failure (wrong, used, expired, too many tries) and `200`
   with the cookie on success. Two verifies of one code at once: the row lock of the first
   `update` makes the second see `used_at` set, so one session at most.
5. A `disabled` user gets no code; their sessions are deleted when they are disabled.

**2.6 Invitations only.** Portal users are created by a member holding `manageMembers`
(`portalUsers.invite`), never by themselves. The invitation email links to
`https://<portal host>/signin#email=<address>` (the fragment never reaches a server or a log).
An invitation does not expire; the person signs in with a code like any portal user, and the
first sign-in makes them `active`. Rejected: self sign-up with domain rules (a tenant's
customer list is not a domain list; B2B portals invite); a new grant for portal management
(`GRANT_KEYS` is pinned by frozen fixtures, part 4 and part 12 made the same choice).

**2.7 Portal sessions.** A row of `tenant.portal_sessions`: `token_hash` is the lower-case hex
SHA-256 of a token of 32 random bytes (base64url, 43 characters) that only the cookie holds.
Cookie `erp_portal`: host-only, `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` unless the
request is plain `http` on a `localhost` name; without "stay signed in" a browser-session
cookie, with it `Max-Age` = `remember_days` days. The row's `expires_at` decides: `created_at +
session_hours` (default 12), or `+ remember_days` days (default 30) when the person ticked
"Stay signed in" and the tenant offers it (`remember_days` not null). No sliding renewal: a
request never writes. Each request with the cookie runs one read (the session joined to its
portal user, 4.2). Sign-out deletes the row. Rejected: the member session rules of part 5
(they live on `auth.session` and the library), a signed cookie without a row (cannot be revoked
at once).

**2.8 Lock states.** The portal follows the tenant: a closed tenant, an unknown host, a tenant
without the feature `portal`, or with `portal_settings.enabled` false, answers `404` on every
route of the portal API, sign-in included. A tenant whose `tenant_runtime.locked` is true
answers `402 TENANT_LOCKED` on every route but `GET /api/portal/bootstrap`, which reports
`locked: true` so the page can say the portal is unavailable. Where T01A's stage
`restricted` exists, portal procedures with `effect: 'change'` answer `TENANT_READ_ONLY`.

### Roles and data (T20B)

**2.9 Portal roles are ordinary roles with `audience: 'portal'`.** The roadmap: "reusing the
runtime, the blocks and the permissions". A role body gains `audience?: 'members' | 'portal'`
(absent: members). The audience never changes once a role is published (`audience_changed`,
like `storage` of a record type), so a member can never find a portal role among their own,
and the reverse. A portal role holds no grant (`portal_role_grant`); a portal context's grants
are all false whatever the role says. Everything else of a role works unchanged: rules, `when`,
`via` (part 12, 2.9), field rules, tags (T12D), named actions (T12D), `homePageId` and `order`
(part 4). Rejected: a separate object kind `portal_role` (the builder, the matrix, `covers`,
`expandTagRules` and the role editor would all need a second path).

**2.10 Who holds what.** Members: `resolveConfig` drops portal roles from the held roles
(configuration §5.5, new wording), so a portal role id in `tenant.user_roles` gives nothing;
`members.setRoles` and member invitations refuse a portal role (`portal_role`). Portal users:
their role ids are `portal_users.role_ids`; only live portal roles among them are held; a member
role id there gives nothing; `portalUsers.invite` and `update` refuse one (`not_portal_role`). A
portal user holds at most `portal.rolesPerUser` roles (limit key, default 20).

**2.11 The linked record reaches conditions through `user.portalRecord`.** Part 12 (2.7) made
role variables one list in `packages/permissions/src/vars.ts`; this part adds one scalar
variable, `user.portalRecord`: the `record_id` of the portal user (null when none). It stands
where `user.primaryOrgUnit` may stand (any value operand), is replaced by `{ value: <id> }`, and
a comparison with it is false when it is null. It comes from the portal user's row, never from
request input. For members it is always null, so a member role that uses it allows nothing
through that condition. Typical rules of a "customer" portal role:

| Type | Rule |
| --- | --- |
| `account` (the linked type) | read `when: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } }` |
| `invoice` | read `via: [{ field: <invoice.customer> }]` (one step through the account rule above) |
| `ticket` | read and create `via: [{ field: <ticket.account> }]`; update `when: OWN_RECORDS` |

`PolicyUser` gains `portalRecord?: string | null`. Rejected: a new expression variable in
records.md §4.2 (both evaluators and the frozen expression cases would change, the reason part 12
gave for its own variables).

**2.12 What the portal shows: deny by default.** `resolveConfig` gains an option
`audience: 'members' | 'portal'` (default `members`: today's behaviour). With `portal`: the held
roles are the live portal roles among the given ids; a page is kept only when its `roles` name a
held role (a page without `roles` is dropped); a navigation item likewise (an item without
`roles` is dropped, a group included, and with it everything under it); block nodes follow part 4 (a node without `roles` shows to whoever sees the
page); `homePageId` as part 4; `roles` lists the held roles only. So a page a tenant built for
its members never appears in the portal by accident. Rejected: today's "absent means everyone"
(every existing page would show to outsiders the day the portal is switched on).

**2.13 The portal's access is built by the same loader.** `loadPortalAccess` (new,
`packages/config/src/server/portal.ts`, exported from `@erp/config/server`) takes `{ tenantId,
portalUser: { id, recordId, roleIds }, features }`, loads the published stack the way `loadAccess`
does (never a draft: no preview header is read on a portal host), resolves with
`audience: 'portal'`, and builds the policy through the same internal path `loadAccess` uses after
T12C and T12D (tag expansion, role variables with the attribute `portalRecord`, `via` branches),
with `user = { id: portalUser.id, portalRecord: portalUser.recordId }`. The resolved-config cache
key of part 4 gains the audience. The record store is `createRecordStore({ db, schema, policy,
actor })` with `actor = { userId: portalUser.id, staffId: null, requestId }`.
`permissionsVersion` for a portal user hashes the role ids, the configuration version, the linked
record id and `portal_users.version`.

**2.14 Writes by portal users are ordinary writes.** A portal role may allow `create` and
`update` (a support ticket, a delivery confirmation). The store writes `owner_id`,
`created_by`, `updated_by` = the portal user's id and the audit row's `actor_user_id` = the same
id. Ids come from `newId()` (UUID version 7) in both spaces, so a portal user's id never equals a
member's. Every portal request's id is `p-<newId()>` (a request id the client sends is ignored),
so the audit rows of portal requests can be told apart by `request_id`. Rejected: a new member of
the frozen `Actor` type (tenancy §5, every caller).

**2.15 Which blocks the portal registers.** `BlockDefinition` gains `audiences?: readonly
('members' | 'portal')[]` (absent: `['members']`). The portal app registers only blocks whose
audiences include `portal`: the nine standard blocks get `['members', 'portal']`; `chat` and
every block added later stay members-only until their part says otherwise. A node of a
members-only type on a portal page shows the placeholder of an unknown type (today's rule).
`me.features` in the portal is the tenant's keys cut to `core`, the `portal*` keys and
`PORTAL_BLOCK_FEATURES` (`packages/config/src/portal.ts`: the features of the portal blocks; a
test compares it with the portal registry), so an outsider does not see the tenant's plan.

**2.16 The runtime is reused through an adapter.** `@erp/runtime` takes a `RuntimeApi` (`me`,
`records`, and whatever groups later parts add). `apps/portal/src/runtime-api.ts` builds one
from the portal client: `me.get` is `portal.me` mapped to the member shape (no roles, every grant
false, `billingAlert` null, `support` null, `subdomain` ''), `records.*` are `portal.records.*`
(same inputs and outputs), the file procedures of T03 are `portal.files.*`, and any other method
rejects with `NOT_FOUND`. The CSV methods are never offered because `records.csv` is not in the
portal's features. No change to `@erp/runtime` or `@erp/blocks` hooks.

**2.17 The delegation rule applies to portal roles.** Part 12 (10): roles and the delegation rule
apply to portal roles unchanged. `portalUsers.invite` and `update` check `covers(actorRoles,
role)` (T12D) for each portal role added or removed (`exceeds_own_rights`), and the inviter must
be able to read the linked record through their own store (`unknown_record` otherwise). So a
member who sees only their own invoices cannot give a customer every invoice.

### Fair use (T20C)

**2.18 Portal requests count like member requests.** Every request of the portal API is charged
to the tenant bucket (`rate.tenant`) and, when it has a subject, to the subject's bucket
`rate.portal` (T06C: default 120 a minute) with `chargeRate(c, { tenantId, limits, subject: {
kind: 'portal', id } })`; the subject is `u:<portal user id>` for a session. A link request (T20D)
is charged to neither of the two, but as the paragraph after this one says. The sign-in routes are
charged to the tenant bucket only; codes are throttled by 2.5. New limit keys in
`packages/config/src/fair-use.ts`: `portal.users` (portal users of a
tenant, default 1,000, checked by `portalUsers.invite`) and `portal.links` (unexpired, unrevoked
links, default 1,000, checked by `portalLinks.create`), both through T06C's `over` in `observe`
mode and refused with `QUOTA_EXCEEDED` in `enforce` mode.

A *link request* (a path under `/api/rpc/` with the header `x-portal-link`, whatever its value) can
be sent by anyone, so it is charged to buckets of its own **in place of** `rate.tenant` and never
uses up that of members and portal users. The three act in every mode, whatever `limits.enforce` and
`LIMITS_ENFORCE` say (`chargeAlways`); an empty one is `429 RATE_LIMITED`, scope `portal`:

| Key | Default a minute | Bucket |
| --- | ---: | --- |
| `rate.links` | 600 | the tenant and the client address (an IPv6 address by its /64); requests without an address share one |
| `rate.linksTenant` | 6,000 | all link requests of the tenant, the ceiling behind the first |
| `rate.perLink` | 120 | one link (`l:<link id>`), charged once its row is read; in the `RateLimit-*` headers of its own refusal only |

Before anything is read about the link, the ceiling is looked at, then the address's bucket is
charged, then the ceiling: a refused address does not use up the ceiling, and an empty ceiling lets
no new address into the store. What a flood can still do: from ten addresses or more it empties the
ceiling, and then no link of that tenant opens for up to a minute, while its members, its portal
users and other tenants are served; people behind one address share its 600; the buckets are per
process, so each process admits as much again; and a flood of 17 tenants or more at once can fill the
store of 100,000 buckets, which then forgets the least recently used ones. The address is a key in
memory only. The look at the ceiling and the two charges run without a pause on the store in memory,
so link requests that arrive together cannot all pass the look and each add an address; a shared
store, when one comes, has to keep that in one call of its own.

### Public links (T20D)

**2.19 A link shows one record through one portal role, read-only.** Decision 014: "signed,
narrowly scoped and short-lived"; decision 021: "signed, expiring links issued by the API". A
link names a record, a portal role, a page with an `id` parameter, and an expiry. Visiting it
needs no sign-in. Its access is the portal role's policy built with `user = { id: <link id>,
portalRecord: <record id> }`, then narrowed: `restrictRecord(policy, typeId, recordId)` (new pure
function, `packages/permissions/src/portal.ts`) adds `and id eq <record id>` to every action of
the record's own type, and `readOnlyPolicy` (part 4) removes every write. Another type stays
readable only when every way its `read` allows is tied to that record: a condition that names the
record in a field, or a link rule, which leads to the record or to rows of a type that is tied
itself. Of any other type a link shows nothing, so labels of untied types disappear, and a type
read `via` an untied one, the linked type included, shows nothing (a quote read `via` a project
that is read by a condition of its own). So a link role is written for the record it shares
("shared quote": quote read `id eq user.portalRecord`, quote lines read `via quote`).

**2.20 Who may create a link.** Any member, feature `portal.links`, when all hold: they can read
the record (`store.get`), the record type's named action `export` allows it (T12D:
`store.allows(typeId, 'export', recordId)`; absent `export` counts as `read`), they cover the role
(`covers`), the role is a live portal role that allows `read` on the type, the page is live,
named by the role's pages (it would be kept by 2.12 for that role), and has an `id` parameter
(`paramName`: given, else the first required `id` parameter, else the first `id` parameter;
none: `page_has_no_record_param`). The expiry lies between 1 hour and `portal.linkMaxDays` days
ahead by the database's clock, with 30 seconds of tolerance at both ends (limit key, default 90). A
link is revoked by its creator or a holder of `manageMembers`. Nobody makes a link in a support
session or in a preview (a link outlives both), nor while the portal is off or has no domain
(`portal_off`), nor through a role whose rule does not admit this very record once the link stands
for it (`role_cannot_read`: a role that reads an invoice `via` its account shows nothing of a link to
the invoice). The rights are judged again inside the write, under the lock of role assignments. A role
that reads types a link does not is not refused: the answer names them (`leftOutTypeIds`).

**2.21 The token.** 32 random bytes, base64url; stored `token_hash` (SHA-256 hex); shown once,
in the URL `https://<portal host>/l#<token>`: a fragment is sent to no server. The portal page moves
the token from the fragment into `sessionStorage`, removes it from the address
(`history.replaceState`), and sends it as header `x-portal-link` on each call. Each call checks the row (`expires_at > now()`,
`revoked_at is null`) with one indexed read, never cached, so an expired or revoked link stops at
the next request. The same statement asks whether the portal is switched on, because the gate keeps
that answer for 30 seconds and the switch ends no link, and reads the member roles the creator holds
now. Every call then asks `loadLinkAccess` and reads the record through the link's own policy, and
needs the feature `portal.links`, whichever procedure it calls. The presence of the header alone
makes a link request, also when it is empty, malformed or sent twice: the `erp_portal` cookie is
neither read nor set, and nothing falls back to it. Whatever is missing, the answer is one and the
same `404 NOT_FOUND`. Its time is not made equal (no statement for a malformed token, one for an
unknown one, several for a live row that lacks its ground): only whoever holds a token of 256 random
bits could tell the last from the others. No change made in a link's name is ever committed,
whatever its policy says. Opening a link writes nothing
(counted only in usage: metric `portal_link_opens`, one for each `portal.linkOpen` that is answered).
Rejected: the token in a query string
(logged by proxies), a signed token without a row (cannot be revoked).

**2.22 No server-side rendering.** Decision 002 ("When to revisit") suggested a small
server-rendered app for portal and link pages, for fast first loads and search engines. Link and
portal pages are private and must not be indexed (`X-Robots-Tag: noindex, nofollow`); the portal
bundle is small without the builder (KP5). Rejected: a second rendering path for every block.

### Own domain (T20E)

**2.23 A custom portal domain follows the workspace custom-domain rules of T01A.** Same proof
(the DNS record checked by the hosting adapter), same expiry of a failing domain, same removal
of sessions on that host. The hostname is added to the portal hosting project
(`HOSTING_PORTAL_PROJECT_ID`), not the client one. The name `portal` is reserved as a subdomain
(T01A's `platform.reserved_subdomains` and `RESERVED_SUBDOMAINS`).

## 3. Data

### 3.1 Tenant database, `packages/db/migrations/tenant/2000_portal_identities.sql` (T20A)

```sql
create table tenant.portal_settings (
  tenant_id uuid not null,
  enabled boolean not null default false,
  title jsonb,                                  -- LocalizedText, null: the tenant's name
  session_hours integer not null default 12 check (session_hours between 1 and 720),
  remember_days integer default 30 check (remember_days between 1 and 90), -- null: not offered
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (tenant_id)
);
create table tenant.portal_users (
  tenant_id uuid not null,
  id uuid not null,
  email text not null check (email = lower(email) and length(email) between 3 and 254),
  name text not null check (length(name) between 1 and 100),
  status text not null default 'invited' check (status in ('invited', 'active', 'disabled')),
  record_type_id uuid,
  record_id uuid,
  role_ids uuid[] not null default '{}',
  invited_by uuid,
  invited_at timestamptz not null default now(),
  activated_at timestamptz,
  last_signin_at timestamptz,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  check ((record_type_id is null) = (record_id is null))
);
create unique index portal_users_email_key on tenant.portal_users (tenant_id, email);
create index portal_users_record_idx on tenant.portal_users (tenant_id, record_id)
  where record_id is not null;
create table tenant.portal_codes (
  tenant_id uuid not null,
  id uuid not null,
  portal_user_id uuid not null,
  code_hash text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts integer not null default 0,
  used_at timestamptz,
  primary key (tenant_id, id),
  foreign key (tenant_id, portal_user_id) references tenant.portal_users (tenant_id, id)
    on delete cascade
);
create index portal_codes_user_idx on tenant.portal_codes (tenant_id, portal_user_id, created_at);
create index portal_codes_created_idx on tenant.portal_codes (tenant_id, created_at);
create table tenant.portal_sessions (
  tenant_id uuid not null,
  id uuid not null,
  portal_user_id uuid not null,
  token_hash text not null,
  host text not null,
  remember boolean not null default false,
  user_agent text,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (tenant_id, id),
  foreign key (tenant_id, portal_user_id) references tenant.portal_users (tenant_id, id)
    on delete cascade
);
create unique index portal_sessions_token_key on tenant.portal_sessions (tenant_id, token_hash);
create index portal_sessions_user_idx on tenant.portal_sessions (tenant_id, portal_user_id);
select tenant_fn.protect('tenant.portal_settings');
select tenant_fn.protect('tenant.portal_users');
select tenant_fn.protect('tenant.portal_codes');
select tenant_fn.protect('tenant.portal_sessions');
```

Plus the grant lines of `docs/HOWTO.md` ("Add a migration"); the client role gets the default
data-table privileges, nothing in `packages/db/test/client-role.extras.json`. Drizzle descriptions
in `packages/db/src/schema/tenant.ts`; one row factory per table in
`packages/db/test/tenant-rows.ts`. `user_agent` is cut to 300 characters by the code.

### 3.2 Tenant database, `packages/db/migrations/tenant/2001_portal_links.sql` (T20D)

```sql
create table tenant.portal_links (
  tenant_id uuid not null,
  id uuid not null,
  token_hash text not null,
  record_type_id uuid not null,
  record_id uuid not null,
  role_id uuid not null,
  page_id uuid not null,
  param_name text not null,
  note text check (length(note) <= 200),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id)
);
create unique index portal_links_token_key on tenant.portal_links (tenant_id, token_hash);
create index portal_links_record_idx on tenant.portal_links (tenant_id, record_type_id, record_id);
create index portal_links_creator_idx on tenant.portal_links (tenant_id, created_by, created_at);
select tenant_fn.protect('tenant.portal_links');
```

### 3.3 Platform database, `packages/db/migrations/platform/2002_portal_domains.sql` (T20E)

- `platform.portal_domains (hostname text primary key check (hostname = lower(hostname)),
  tenant_id uuid not null references platform.tenants(id), status text not null check (status in
  ('pending', 'active')), requested_at timestamptz not null default now(), verified_at
  timestamptz, checked_at timestamptz, failing_since timestamptz)`; index `(tenant_id)`. No grant
  to `erp_client`.
- Functions, each `security definer`, `set search_path = pg_catalog, platform`, owned by
  `erp_migrator`, execute revoked from `public`, granted to `erp_client` and `erp_admin`, never
  overloaded, errors as tenancy §3:

  | Function | Returns | Behaviour |
  | --- | --- | --- |
  | `portal_domain_resolve(p_hostname text)` | row `tenant_id, status, database_id, region, name, branding` | For an `active` row of an `active` tenant, as `resolve_host` returns it; a closed tenant with `status = 'closed'`; else no row |
  | `portal_domain_request(p_tenant_id uuid, p_hostname text)` | `setof` the tenant's rows `(hostname, status, requested_at, verified_at, checked_at, failing_since)` | Adds a `pending` row; `INVALID_HOSTNAME` (the checks `domain_request` applies), `DOMAIN_TAKEN` when the name is in `portal_domains` or `tenant_domains`, or lies under the platform's, the tenant or the portal domain; `TENANT_NOT_FOUND`; at most 5 rows per tenant (`TOO_MANY_DOMAINS`). A null `p_hostname` only lists |
  | `portal_domain_activate(p_tenant_id uuid, p_hostname text)` | the same set | `pending` to `active`, `verified_at = now()`; `DOMAIN_NOT_FOUND` |
  | `portal_domain_check_record(p_tenant_id uuid, p_hostname text, p_ok boolean)` | `timestamptz` | As T01A's `domain_check_record` |
  | `portal_domain_deactivate(p_tenant_id uuid, p_hostname text)` | `void` | Deletes the row; `DOMAIN_NOT_FOUND` |
  | `portal_domain_due(p_tenant_id uuid)` | as T01A's `domain_due` | Pending rows, and active rows unchecked for 60 minutes |

- `create or replace` of `platform_api.domain_request` with its signature and T01A's body plus
  one check: a hostname in `portal_domains` raises the error it already raises for a hostname in
  use.
- `insert into platform.reserved_subdomains (name, reason) values ('portal', 'portal addresses')
  on conflict do nothing`, and `portal` in `RESERVED_SUBDOMAINS`
  (`packages/db/src/reserved-subdomains.ts`) if the list lacks it. A guard raises when a tenant
  already has the subdomain `portal` (none exists on a hosted database).
- `client-role.allow.json` gains the six `EXECUTE` lines.

Portal sessions on a removed host are deleted by the procedure, not by the function (no SQL
names platform and tenant tables together): after `portal_domain_deactivate`, one
`commitChange` (action `portal.domain.removed`) deletes `tenant.portal_sessions` rows with that
`host`.

### 3.4 What happens to existing tenants

Nothing. The tables are new and empty. No role has `audience`, so every role is a member role and
`resolveConfig` with the default audience gives today's result. The feature keys are off. No
online step is needed: nothing existing is converted. The migrations are additive; the
platform one replaces one function body with the same signature.

## 4. Server and API, client

### 4.1 Feature keys (`packages/config/src/features.ts`, all starting off)

| Key | Track | Gives |
| --- | --- | --- |
| `portal` | T20A | the portal of the tenant, its settings and portal users |
| `portal.links` | T20D | public links |
| `portal.domains` | T20E | the portal on the tenant's own domain |

### 4.2 Portal API (`packages/server/src/portal/`, export `@erp/server/portal`)

| File | Holds |
| --- | --- |
| `domain.ts` | `portalDomain()` (`PORTAL_DOMAIN`, else `portal.<tenant domain>`; refuses a value under `APP_DOMAIN` that is not under the tenant domain in production, like T01A's rule), `portalLabelOf(hostname): string \| null` (exactly one label before `.<portalDomain()>`, ports stripped, lower case), `portalHostFor(subdomain)`, `portalUrlFor(subdomain, path)` |
| `host.ts` | `resolvePortalHost(hostname): Promise<TenantRef \| null>`: a label: `resolveTenant(<label>.<tenant domain without port>)`; else (T20E) `portal_domain_resolve`. `portalHostStage()`: like `hostStage` (the preview tenant `__tenant`/`x-tenant` under the same `previewAllowed()` rule), closed or unknown: `404` |
| `state.ts` | `portalStateStage()`: `tenant_runtime` through `runtimeReader` (30 s), feature `portal`, `portal_settings.enabled` (read 30 s per tenant per process; dropped in this process by a write) |
| `session.ts` | `readPortalSession(db, cookie)`: one read: `select s.id, s.portal_user_id, s.expires_at, u.name, u.email, u.status, u.record_type_id, u.record_id, u.role_ids, u.version from tenant.portal_sessions s join tenant.portal_users u on u.tenant_id = s.tenant_id and u.id = s.portal_user_id where s.tenant_id = $1 and s.token_hash = $2 and s.expires_at > now() and u.status = 'active'`; `PORTAL_COOKIE = 'erp_portal'`; cookie writer and clearer |
| `signin.ts` | 2.5: `startSignIn`, `verifySignIn`, constants `PORTAL_CODE_TTL_S`, `PORTAL_CODE_TRIES` (5), `PORTAL_CODES_PER_HOUR` (5), `PORTAL_TENANT_CODES_PER_HOUR` (200), `PORTAL_START_MIN_MS` (800) |
| `emails.ts` | `sendPortalCode({ tenantId, to, code, portalName })`, `sendPortalInvitation({ tenantId, to, inviterName, portalName, url })` through `sendEmail`; templates `packages/server/src/emails/portal-code.tsx`, `portal-invitation.tsx`; texts `portalCode.*`, `portalInvitation.*` in `packages/server/src/emails/locales/en.json` |
| `context.ts` | `PortalContext = { requestId, host, tenant, runtime, features, limits, db, portalUser: PortalUserInfo \| null, link: PortalLinkInfo \| null, subject: { kind: 'user' \| 'link'; id: string } \| null, actor, config, schema, policy, store, configVersion, usage }` (T20A fills up to `actor`; T20B the rest; T20D `link`: `{ id, expiresAt, typeId, recordId, roleId, pageId, paramName }`) |
| `access.ts` (T20B) | `withPortalAccess(ctx)`: `loadPortalAccess`, the store, `permissionsVersion` (2.13) |
| `link.ts` (T20D) | `readPortalLink(db, token)`: the one read of 2.21, null for a value that is no token without a query; `withLinkAccess(ctx, link)` (2.19): `loadLinkAccess`, the link's store, the read of its record; null when a ground is missing |
| `rpc.ts` | `portalRpcStage(deps)`: the meta of 4.3 per path; access `session`: no valid cookie `401 UNAUTHENTICATED`; `session-or-link`: a link header makes it a link request, else as `session`; `none`; tenant state; `effect`; then the oRPC router with the `PortalContext`. A link request, in this order: `session` `401` and `none` `404`, nothing read; `portal.links` or the procedure's feature off `404`; `readPortalLink` null `404`; `rate.perLink`; tenant state; `effect`; `withLinkAccess` null `404` |
| `routes/index.ts` | `portalRoutes: PortalRouteModule[]` (`stage: 'open' \| 'host'`, like `RouteModule`): `GET /api/health`, `GET /api/portal/bootstrap`, `GET /api/portal/logo`, the three sign-in routes |
| `app.ts` | `createPortalApp(deps?)`: request id `p-<newId()>`, the security headers plus `x-robots-tag: noindex, nofollow` and `cache-control: private, no-store` on every answer, the origin check (F-08), the 2 MB body limit, the build check, open routes, `portalHostStage`, usage (`usageStage`), host routes, `portalStateStage`, `/api/rpc/*` to `portalRpcStage`, everything else `404`. The helpers it shares with `createApp` (request id, security headers, origin check, body limit) move to `packages/server/src/middleware/common.ts` and both apps use them |
| `index.ts` | exports `createPortalApp`, `portalRoutes`, `portalUrlFor`, `resolvePortalHost` |

A dependency rule (`.dependency-cruiser.cjs`): `packages/server/src/portal/**` imports nothing
from `packages/server/src/{auth,billing,procedures}/**`, so the portal function never loads the
sign-in library. `packages/server/package.json` exports `./portal`.

Routes of the portal API (no session):

| Route | Answer |
| --- | --- |
| `GET /api/health` | as the member API's |
| `GET /api/portal/bootstrap` | `{ name, title: LocalizedText \| null, logoUrl: string \| null, colors, remember: boolean, locked: boolean }` (`remember`: the tenant offers "Stay signed in"); `cache-control: no-cache`. T20A takes name, logo and colours from the host's `TenantRef`; T20B from `brandingOf` (part 4) |
| `GET /api/portal/logo` | the bytes of the branding's `logoFileId` through `readFile`, nothing else |
| `POST /api/portal/signin/start` | `{ email }` → `200 { challengeId }` (2.5) |
| `POST /api/portal/signin/verify` | `{ challengeId, code, remember?: boolean }` → `200 { ok: true }` and the cookie, or `400 CODE_INVALID` |
| `POST /api/portal/signout` | deletes the session (one `commitChange`, action `portal.signout`, event `portal.session.ended`), clears the cookie, `200` |

### 4.3 The portal contract (`packages/api-contract/src/portal/`)

`meta.ts`: `PortalProcedureMeta = { feature: FeatureKey, access: 'session' | 'session-or-link' |
'none', effect: 'read' | 'change' }` and `portalProcedure(meta)`. `contract.ts`: `portalContract
= { portal: { … } }`, type `PortalContract`; `@erp/api-contract` re-exports both. All under
`/api/rpc` of a portal host.

| Procedure | Track | Meta | Input | Output |
| --- | --- | --- | --- | --- |
| `portal.me` | T20A | `portal`, `session-or-link`, read | none | `{ portalUser: { id, name, email } \| null, link: { id, expiresAt } \| null, tenant: { id, name }, record: { typeId, id, label: string \| null } \| null, features: string[], permissionsVersion: number, configVersion: number, locked: boolean }` |
| `portal.profileSet` | T20A | `portal`, `session`, change | `{ name }` (1 to 100) | `{ name }`; `commitChange` action `portal.user.profile` |
| `portal.config` | T20B | `portal`, `session-or-link`, read | none | the `ResolvedConfig` schema of `config.resolved`; for a link its page and the record types it reads only (permissions.md §5.9, `packages/config/src/link-config.ts`) |
| `portal.records.list`, `.get`, `.totals`, `.labels`, `.computed` | T20B | `portal`, `session-or-link`, read | as `records.*` | as `records.*` |
| `portal.records.create`, `.update`, `.remove` | T20B | `portal`, `session`, change | as `records.*` | as `records.*` |
| `portal.files.info`, `.download` | T20B | `portal`, `session-or-link`, read | as T03's `files.info`, `files.download` | as those |
| `portal.linkOpen` | T20D | `portal.links`, `session-or-link`, read | none (the header) | `{ link: { id, expiresAt, typeId, recordId, pageId, paramName } }`; `NOT_FOUND` without a valid link, for a signed-in portal user too |

Each handler is one call of `ctx.store` (or the T03 file helpers on top of it), as in the member
API. In T20A `portal.me` answers `record.label` null and `configVersion` 0; T20B fills them.
For a link `portal.me` answers `portalUser` null, the `link`, its record with the label the link's
store gives, and a `permissionsVersion` of the role, the configuration version, the link and the
record.
`pnpm contract:export` also writes `contracts/<date>-<build id>-portal.json`, and `pnpm
check:contract` compares the portal contract with the portal exports of the last 30 days
(`tools/contract/current.mjs` returns `{ tenant, admin, portal }`).

### 4.4 Member procedures (`packages/api-contract/src/contract/portal-users.ts`, `portal-links.ts`, `portal-domains.ts`; handlers in `packages/server/src/procedures/` under the same names)

All scope `tenant`. `PortalUserRow = { id, email, name, status, record: { typeId, id, label:
string | null } | null, roleIds: string[], invitedAt, activatedAt: string | null, lastSignInAt:
string | null, version }` (`label` through the caller's own store; null when they cannot read
it).

| Procedure | Track | Feature, grant, effect | Input | Output and rules |
| --- | --- | --- | --- | --- |
| `portalSettings.get` | T20A | `portal`, `manageMembers`, read | none | `{ settings: { enabled, title, sessionHours, rememberDays }, version, portalUrl }` |
| `portalSettings.set` | T20A | `portal`, `manageMembers`, change | `{ enabled, title: LocalizedText \| null, sessionHours, rememberDays: number \| null, version }` | `{ version }`. One `commitChange` (action `portal.settings.set`, event `portal.settings.changed`). Shorter limits cut existing sessions: `expires_at = least(expires_at, created_at + new limit)`; `enabled: false` deletes every portal session. Stale `version`: `CONFLICT` |
| `portalUsers.list` | T20A | `portal`, `manageMembers`, read | `{ cursor?, limit? (1-100, default 50), search?, status? }` | `{ users: PortalUserRow[], nextCursor }`, ordered by email; `search` matches email or name (`ilike`, escaped) |
| `portalUsers.invite` | T20A (roles: T20B) | `portal`, `manageMembers`, change | `{ email, name, record?: { typeId, id }, roleIds? }` | the row. `VALIDATION`: `email` `invalid_email`, `email` `taken`, `record` `unknown_record` (the caller's store cannot `get` it), `roleIds` `not_portal_role`, `exceeds_own_rights`, `out_of_range` (T20B). Sends the invitation. Action `portal.user.invite`, audit detail `{ portalUserId, record, roleIds }` (never the address) |
| `portalUsers.update` | T20A (roles: T20B) | same | `{ id, version, name?, email?, record?: { typeId, id } \| null, roleIds? }` | the row. A new email ends the user's sessions. `NOT_FOUND`, `CONFLICT` |
| `portalUsers.disable`, `.enable` | T20A | same | `{ id }` | the row; disable deletes sessions and codes |
| `portalUsers.remove` | T20A | same | `{ id }` | `{ removed: true }`; deletes the row (sessions and codes go with it) |
| `portalUsers.resendInvitation` | T20A | same | `{ id }` | `{ sent: true }`; only `invited`; at most 5 in 24 hours per user (counted in the audit rows of the tenant: action `portal.user.resend`) |
| `portalUsers.resetSignIn` | C-3 | same | `{ id }` | `{ reset: true }`; the open codes go, the sessions stay; the hour's codes may be issued once more; at most 3 in 60 minutes per user (event `portal.user.signin_reset`) |
| `portalUsers.sessionsEnd` | T20A | same | `{ id }` | `{ ended: number }` |
| `portalLinks.options` | T20D | `portal.links`, member, read | `{ typeId, recordId }` | `{ roles: { id, name, shownTypeIds, leftOutTypeIds, pages: { id, title, paramNames, home }[] }[], unusable: { id, name, fault }[], minHours: 1, maxDays, portalOn }`: what `create` accepts for this caller and record, and why each other portal role that reads the type cannot be used; `unknown_record` and `FORBIDDEN` as `create` |
| `portalLinks.create` | T20D | `portal.links`, member, change | `{ typeId, recordId, roleId, pageId?, paramName?, expiresAt, note? }` | `{ link: PortalLinkRow, url, shownTypeIds, leftOutTypeIds }` (the token only here). Rules 2.20; `VALIDATION` codes `portal_off`, `unknown_record`, `not_portal_role`, `role_cannot_read`, `exceeds_own_rights`, `unknown_page`, `page_has_no_record_param`, `expiry_out_of_range`, `note` `invalid`, `too_long`; `FORBIDDEN` without `export`, in a support session and in a preview; `QUOTA_EXCEEDED` at `portal.links` |
| `portalLinks.list` | T20D | `portal.links`, member, read | `{ typeId?, recordId?, includeEnded?, cursor?, limit? (1-100, default 50) }` | `{ links: PortalLinkRow[], nextCursor }`: all links for `manageMembers`, else the caller's own; expired and revoked ones only with `includeEnded`; newest first by `id`, `cursor` the last id (one that is no id: `VALIDATION` `cursor` `invalid_cursor`). Expired is what the database's clock says |
| `portalLinks.revoke` | T20D | `core`, member, change | `{ id }` | the row, `state` `revoked`; creator or `manageMembers`, else `NOT_FOUND`; a second time the row and no write. `lockExempt`: it answers in every payment stage, with `portal` and `portal.links` off, in a support session and in a preview. Action `portal.link.revoke`, event `portal.link.revoked` `{ linkId }` |
| `portalDomains.list`, `.request`, `.verify`, `.remove` | T20E | `portal.domains`, `customize`, as `domains.*` | as `domains.*` | as `domains.*`, on `portal_domain_*` and the portal hosting project |

`PortalLinkRow = { id, typeId, recordId, label: string | null, roleId, roleName: LocalizedText |
null, pageId, pageTitle: LocalizedText | null, paramName, note, expiresAt, revokedAt, createdBy,
createdAt, state: 'active' | 'expired' | 'revoked' | 'suspended', suspendedBy: LinkFault |
'record_gone' | 'portal_off' | null }` (`label` as in `PortalUserRow`). `state` is `revoked`, else
`expired`, else `suspended` when the link does not open now, else `active`; `suspendedBy` is the
first cause: `portal_off` (not switched on, or no portal domain), the fault of `loadLinkAccess` with
the roles the creator holds now, `record_gone` (not readable through the link's own access). A tenant with `portal.links`
but without `portal` gets `NOT_FOUND` from `portalLinks.options`, `.create` and `.list`.

T20B also changes `members.setRoles` and the member invitation (`members.invite`): a portal role
is refused with `{ path: 'roleIds', code: 'portal_role' }`.

### 4.5 Configuration and permissions (T20B, T20D)

- `packages/config`: `RoleBody.audience?: 'members' | 'portal'`; the role body check accepts it;
  `portal_role_grant` (a portal role with a `true` grant) and `audience_changed` (the audience
  differs from the published body, or from the layer below for an override) are refused at
  `objects.<id>` by `builder.draftApply` and by publish; templates and upgrades carry it.
  `resolveConfig(input, roles, user, options?)` with `options.audience` (2.12). New
  `packages/config/src/portal.ts`: `PORTAL_BLOCK_FEATURES`, `isPortalRole(body)`.
- `packages/config/src/server/portal.ts`: `loadPortalAccess` (2.13).
- `packages/permissions/src/vars.ts`: `user.portalRecord` (2.11). `PolicyUser.portalRecord`.
- `packages/permissions/src/portal.ts` (T20D): `restrictRecord(policy, typeId, recordId):
  AccessPolicy` (pure). Let `X = { op: 'eq', left: { field: 'id' }, right: { value: recordId } }`.
  For the type, each action whose rule allows becomes: `when` = `X` when it had none, else
  `{ op: 'and', args: [when.root, X] }` (version 1); each `via` branch's own `when` likewise.
  Since a rule allows the rows where `when` holds or a branch holds (part 12, 2.10), every allowed
  row then has that id. A rule with `via` and no `when` gets the false `when`, not `X`: it admits
  through its branches only. "Each action" includes the named ones; a type that only `all` allows
  gets an entry of its own. An action that did not allow stays `{ allow: false }`. A combined
  condition that grows past the limits of records.md §4.1 is refused and allows nothing
  (permissions §2.6). A branch whose condition is refused, alone or once `X` is joined to it,
  refuses the whole rule, as the store does (permissions §3.2).
  Every other type, and `all`: when the `when` of its `read` is not tied to the record, every
  action is `{ allow: false }`. Tied is a node that compares a field with `recordId` (`eq`; `in`
  and `hasAny` with that value alone; `hasAll` whose list holds it), an `and` with a tied argument
  and an `or` whose arguments are all tied (the empty one is false); nothing else, `not` and `ne`
  included. A `via` branch needs no test: the store follows it one step under this same policy.
  Each other action of a tied type is judged alone in the same way. A `recordId` that is no
  lower-case UUID allows nothing at all; the `hidden` and `readonly` lists are unchanged.
- `packages/config/src/server/portal-link.ts` (T20D): `loadLinkAccess` gives the whole access of a
  link, or the first fault of `not_portal_role`, `role_cannot_read`, `exceeds_own_rights`,
  `unknown_page`, `page_has_no_record_param`; creating, listing and every link request call it. The
  policy, in this order: `buildAccessPolicy`, `restrictRecord`, a type or action whose rule the store
  refuses in the policy before `restrictRecord` stays refused (narrowing takes parts away, and what
  is left could compile; the caller gives the question, `ruleAllows`), what cannot be reached is closed (a
  `via` branch that is false as written or leads to no type or to one that admits no row by itself;
  the rule and the type left with nothing), the fields that name members are hidden (`user` and
  `orgUnit` fields; computed and default formulas over them, `owner`, `created_by`, `updated_by` or
  `CURRENT_USER`), `portalPolicy`, `readOnlyPolicy`; the store adds `effectivePolicy`. No rule sees a
  member's name that somebody typed, a workflow wrote or an earlier default left in an ordinary field.
  The creator is judged by the roles held now, per request: `creatorCoversLinkRole` asks `covers`
  with `linked`, once of the role and once with `export` as its `read`. `linkChoices` says by the same
  functions which roles and pages a record can be shared through (a role needs one page with an `id`
  parameter, its home page or not) and why the others cannot be used.

### 4.6 Jobs and events

No job, no outbox handler, no schedule. Events (no handler; they let the change feed of T06A see
the writes): `portal.settings.changed`, `portal.user.invited`, `portal.user.updated`,
`portal.user.disabled`, `portal.user.enabled`, `portal.user.removed`, `portal.user.signin_reset`, `portal.signin.code_issued`,
`portal.signin.verified`, `portal.session.ended`, `portal.link.created`, `portal.link.revoked`,
`portal.links.revoked` (all open links of a workspace at once, by `pnpm portal:end-links` after a
restore; `{ links }`, their number), `portal.domain.removed`. Expired codes and sessions are deleted on the next sign-in of the same
portal user (2.5); expired links stay listed as `expired`.

What ends a link for good besides its expiry: `portalLinks.revoke`, and the removal of its creator
from the workspace. `revokeLinksOf` (`packages/server/src/auth/left-roles.ts`) revokes the links of
the person that are neither revoked nor expired, under the lock of role assignments and once they are
seen to be no member: in `clearLeftRoles` (`members.remove`, the directory feed, an accepted
invitation, a single sign-on without default roles) and in the role write of a single sign-on with
default roles, so a removal cut short gives nobody a link back. Their number is in one audit row
`portal.link.revoke` on the person, `{ userId, links }`; the event is the `roles.assigned` of that
write. Everything else only suspends: a role changed or taken, a publish, the record deleted, the
portal or a feature switched off. The link opens again once its ground is back.

### 4.7 Client: `apps/portal` (new)

Vite and React like `apps/client` (dependencies `@erp/api-contract`, `@erp/blocks`, `@erp/db`
(`/id` only), `@erp/i18n`, `@erp/runtime`, `@erp/server` (the API entry only), `@erp/ui`,
`@orpc/client`, `@tanstack/react-query`, `@tanstack/react-router`, `hono`, `@hono/node-server`,
React). No `@erp/builder`, no staff package, no service worker, no manifest.

- `server/index.ts` (`createPortalApp`, `assertSafeDbRole('client')`, graceful stop as the client
  one), `api/index.ts` (the Vercel function), `vercel.json` (region `fra1`, `/api/*` to the
  function, every other path to `index.html`, the client's headers plus `X-Robots-Tag: noindex,
  nofollow` and `Referrer-Policy: no-referrer`, no cron), `vite.config.ts` (the `locales()`
  plug-in of the client), `index.html`.
- `src/api.ts` (the oRPC client on `portalContract`, header `x-build-id`; `x-portal-link` when a
  link token is held), `src/runtime-api.ts` (2.16, T20B), `src/registry.ts` (blocks with the
  `portal` audience, T20B).
- Routes (`src/router.tsx`): `/signin` (email, then code; "Stay signed in" when `remember`),
  `/` (T20A: "Nothing has been shared with you yet" with the person's name; T20B: redirect to
  `homePageId`, else the first navigation page, else that text), `/p/$pageId` (T20B:
  `AppRuntime` with `config` from `portal.config`), `/profile` (name, sign out), `/l`
  (T20D: the link page reads the token from the fragment, keeps it in `sessionStorage` and removes
  it from the address; no navigation, the page named by the link opened with `paramName`
  = the record id), a not-found page and the "portal unavailable" page (`locked`).
- `src/views/shell.tsx`: the tenant's logo and title, the navigation of `portal.config` as a top
  bar that folds into a menu on a narrow screen, the person's menu. Logical directions only;
  every text from the catalog namespace `portal` of `packages/i18n/locales/en.json`.
- Theme colours from `bootstrap.colors` as on the client's sign-in page.

### 4.8 Client: `apps/client`

- `views/settings/portal.tsx` (route `/settings/portal`, feature `portal`, grant
  `manageMembers`): the portal's address with a copy button, "Portal on" switch, title, session
  hours, "Stay signed in" days; the portal users list with search and status filter; the invite
  dialog (email, name, linked record: a record type select over the types the member reads, then
  a search over `records.list` of that type showing labels; T20B: portal roles as chips); per
  user: edit, disable or enable, end sessions, resend invitation, remove. One link in the
  settings menu of `views/shell.tsx`.
- T20D: `views/settings/portal-links.tsx` (route `/settings/portal/links`, feature
  `portal.links`): the links list (record label, role, page, expiry, state, creator), "New link"
  (type, record search, role, page, expiry with a date picker, note), copy of the address shown
  once, revoke.
- T20E: `views/settings/portal-domain.tsx`, the counterpart of `views/settings/domain.tsx`.
- The builder (T20B, `packages/builder/src/roles-editor/`): an "Audience" choice when a role is
  created (members or portal; feature `portal`), shown read-only afterwards; the grants section
  hidden for a portal role; the scope picker of part 12 gains "The portal user's own record" (on
  the linked type: `id eq user.portalRecord`) and keeps "Linked through <reference field>"; the
  role pickers of pages, navigation items and block nodes mark portal roles; the page and
  navigation editors say that a portal page needs a portal role named.

### 4.9 Settings

`.env.example`: `PORTAL_DOMAIN` (client and portal; local `portal.localhost:3002`); T20E:
`HOSTING_PORTAL_PROJECT_ID` (client). The env check (`tools/checks/env-example.mjs`) accepts
`portal` as a project name. `tools/dev/lib.mjs`: `PORTS.portalApp` 3002, `PORTS.portalApi`
3102; `tools/dev/stack.mjs` starts the portal API and app (`tools/dev/vite-app.mjs`) and sets
`PORTAL_DOMAIN=portal.localhost:3002`; `.env.e2e` likewise. Local portal of the seed tenant:
`http://acme.portal.localhost:3002`.

## 5. Isolation, sign-in and permissions

### 5.1 What changes

T20A adds a second kind of principal, a second sign-in path and a second API: tenant isolation
and sign-in. T20B lets outsiders hold roles and read and write records: permissions. T20C
changes no rule; its sign-in throttles sit on the sign-in path. T20D adds anonymous access to
one record: isolation and permissions. T20E adds a way to reach a tenant by hostname: isolation.
Every step that changes one of these has an independent review that did not see the work.

### 5.2 Attack cases for the isolation suite (K1), by track

K1's coverage (`tools/kpi/k1.mjs`, `expectedCoverage`) gains the procedures of the portal
contract, named by their path (`portal.records.list`), so every portal procedure needs a case
titled `tenant procedure portal.<…>:`. The suite gains `packages/server/test/isolation/portal.test.ts`
and input files `packages/server/test/isolation-inputs/portal.ts` (portal contract, called
through `portalApp().as(portalSession, portalHost)`), `portal-users.ts`, `portal-links.ts`,
`portal-domains.ts`. The isolation world (`TenantIds`) gains `portalHost`, `portalUserId`,
`portalRecordId`, `portalRoleId` (T20B), `portalLinkId` (T20D).

- **T20A:** each new table: rows of B invisible to A by SQL and by every procedure; A's portal
  cookie on B's portal host `401`; A's portal cookie on A's workspace host `401` (the member API
  never reads it); A's member cookie on A's portal host `401`; every member procedure path and
  `/api/auth/*` on a portal host `404`; every portal path on a workspace host `404`;
  `portalUsers.*` in A with B's portal user id `NOT_FOUND`; an invitation in A linking B's
  record `unknown_record`; a challenge id of B verified on A's portal host refused with no
  session; a challenge of user X never signs in user Y; a disabled user's session `401` at the
  next request; a portal host of a tenant without `portal`, with the portal off, closed or
  unknown: `404` on every route; `__tenant` and `x-tenant` ignored when `APP_ENV` is
  production; a portal host with two labels before the portal domain `404`; the start answer
  identical (status, body shape, at least 800 ms) for a known, an unknown and a disabled address.
- **T20B:** a role id of B in A's `portal_users.role_ids` gives nothing; a member role id there
  gives nothing; a portal role in A's `user_roles` gives a member nothing; `portal.records.*`
  never returns a record of another linked record (two portal users of two companies);
  `user.portalRecord` cannot be set by a header, the body or a page variable; preview headers
  are ignored on portal hosts; `portal.files.download` of a file whose field the portal user
  cannot see, and of B's file, `NOT_FOUND`; labels of records the portal user cannot read are
  absent; a portal role with a grant in a stored document gives no grant.
- **T20C:** A's portal traffic never draws on B's buckets; the subject key of a portal user and
  of a link never collides with a member's.
- **T20D:** A's link token on B's portal host `NOT_FOUND`; an expired or revoked link refused at
  the next request; every `change` procedure with a link `FORBIDDEN` or `401`; a link never shows
  another record of the linked type; a link created in A for B's record `unknown_record`;
  `portalLinks.revoke` of B's link `NOT_FOUND`; a link request with a portal cookie of another
  user is still a link request only.
- **T20E:** B cannot request A's portal domain; a workspace hostname cannot become a portal
  domain and the reverse; after removal no portal session of that host is accepted.

### 5.3 The permission matrix (K2)

The frozen matrix keeps its cases. New non-frozen suite
`packages/permissions/test/matrix/portal.test.ts` (K2 reads every suite under
`packages/permissions/test/matrix/`, as part 12 set up), with its own reference model that
replaces `user.portalRecord` and follows one `via` step on its own, without `expandRoleVars`,
`buildAccessPolicy` or the store. Role sets: the portal role of 2.11; the same with a hidden
field; a portal role with `OWN_RECORDS` on update; a member role holding `user.portalRecord`
(allows nothing through it); each pair with the frozen four roles. Subjects: portal users of two
linked records and none. Actions: `get`, `list` with a filter, `update`, `create`, `remove`, on
both storage settings. T20D adds the link: `restrictRecord` plus `readOnlyPolicy` over the same
role sets, for the linked record, another record of the type, a line through `via`, a line of
another record, a record that names the linked one in a `multiReference` and a record of an untied
type; every write is refused. The model reads by itself, from the roles, which rules are tied. At
least 300 cases (T20B) and 150 more (T20D).

### 5.4 What each independent reviewer must examine

- **T20A:** the host-to-tenant mapping (case, ports, trailing dots, extra labels, punycode, the
  preview rule); that no member procedure and no sign-in library route is mounted on the portal
  API, and the dependency rule that keeps the library out; code generation, hashing, constant-time
  comparison, the attempt counter under concurrency (the increment is committed on a wrong code);
  token entropy, hashing and cookie flags; the enumeration guard; that every write is one
  `commitChange`; that a disabled or removed user loses every session at once.
- **T20B:** every place roles are read (`resolveConfig`, `loadAccess`, `loadPortalAccess`,
  `members.setRoles`, invitations) applies the audience filter; `portalRecord` comes only from the
  row; `covers` on add and on removal; the deny-by-default rule for pages and navigation; the
  resolved-config cache key carries the audience.
- **T20C:** the sign-in path's throttles cannot be bypassed by changing case or spaces in the
  address; the subject keys.
- **T20D:** token handling and the read on every request; `restrictRecord` on rules with `when`,
  with `via` and with neither; read-only on every write path (records and files); the creation
  checks (read, `export`, `covers`, role reads the type, page of the role).
- **T20E:** hostname uniqueness across both tables under concurrent requests; session removal;
  the reserved name.

## 6. Frozen contract clauses changed

Each change is made in the step named in the spec, with a `- CONTRACT` line in
`docs/DECISIONS.md` (`pnpm contract:record`) and that step's independent review report. A new
clause takes the next free number of its section when the step runs (other parts add clauses
too: T05 §6.4 to §6.6 and T12E §6.7 of tenancy, T03 §5.3 of permissions, part 9 §5.11 of
configuration); below it is named `§6.x` and so on, with its title.

| Track | File | Clause | New wording (summary) | Why |
| --- | --- | --- | --- | --- |
| T20A | `docs/contracts/tenancy.md` | new §6.x "Portal sessions" | "A portal session is a row of `tenant.portal_sessions` of the tenant of the portal host, found by the SHA-256 of the `erp_portal` cookie of that host. Only the portal API (`createPortalApp`) reads it, only on a portal host of that tenant, while `expires_at` is ahead and its portal user is `active`. The client API never reads `erp_portal`; the portal API never reads the sign-in library's cookie; no hand-off creates a portal session. A portal user is never a member: no row of schema `auth` names them, and their id is never in `tenant.user_roles` through any procedure." | 2.1, 2.7 |
| T20A | `docs/contracts/tenancy.md` | new §7.x "Portal sign-in" | "Portal sign-in does not use the sign-in library: only `POST /api/portal/signin/start`, `POST /api/portal/signin/verify` and `POST /api/portal/signout` of the portal API. `AUTH_ALLOWED` does not change. A code is six digits, stored as the SHA-256 of `<challengeId>:<code>`, valid 10 minutes, 5 tries; at most 5 codes an hour per portal user and 200 per tenant; the answer of `start` is the same, and not sooner than 800 ms, whether or not the address belongs to a portal user." | 2.4, 2.5 |
| T20A | `docs/contracts/tenancy.md` | §9 | `@erp/server/testing` gains `seedPortalUser({ tenantId, email, name?, record?, roleIds?, status? })`, `portalSignIn(email, portalHost)` (returns `{ cookie, portalUserId }`, through the routes and the fake inbox), `portalApp()` (as `testApp()`, on `createPortalApp`) | test helpers |
| T20B | `docs/contracts/permissions.md` | §1.5 | the variable list gains `user.portalRecord` (scalar; null for members) | 2.11 |
| T20B | `docs/contracts/permissions.md` | §2.1 | `user` may carry `portalRecord` | 2.11 |
| T20B | `docs/contracts/permissions.md` | new §1.x "Portal roles" | "A role whose configuration body has `audience: 'portal'` is a portal role. A member never holds one and a portal user holds nothing else; whoever builds a policy filters by audience before §2.1. A portal role grants nothing (§1.2): its grants count as absent." | 2.9, 2.10 |
| T20B | `docs/contracts/configuration.md` | §2.8 | the role body gains `audience?: 'members' \| 'portal'`, permanent once published (`audience_changed`); a portal role has no `true` grant (`portal_role_grant`) | 2.9 |
| T20B | `docs/contracts/configuration.md` | §5.5 | the held roles of the default audience leave out portal roles | 2.10 |
| T20B | `docs/contracts/configuration.md` | §5.6, §5.7 | "with audience `portal`, a page or an item without `roles` is dropped" | 2.12 |
| T20B | `docs/contracts/configuration.md` | new §5.x "The portal audience" | `resolveConfig(input, roles, user, { audience: 'portal' })`: the held roles are the live portal roles among `roles`; §5.6 and §5.7 as amended; `roles` of the result lists the held roles only | 2.12 |
| T20D | `docs/contracts/permissions.md` | new §5.9 "Public links" | the policy of a link in its order (`buildAccessPolicy`, `restrictRecord`, closing, hiding what names members, the stored fields of §3.10, `readOnlyPolicy`, and `effectivePolicy` in the store); another type only where every way in is tied to the record; no member in an answer; the creator covers the role by the roles held now and holds `export`; read-only everywhere; the six conditions on every request, each failure the same `NOT_FOUND`; no answer shared with a session | 2.19, 2.20 |
| T20E | `docs/contracts/tenancy.md` | §3 | six function rows of 3.3; `domain_request` also refuses a hostname of `portal_domains` | 2.23 |
| T20E | `packages/db/test/contract/client-role.allow.json` | tenancy §1.2 | six `EXECUTE` lines | 3.3 |

Not changed, against the audit's guess (`autobuild/audit/code-facts-and-contracts.md`, row V2):
tenancy §4.2 (a portal host never reaches `resolve_host` as itself; 2.3), the member clauses of
§6 and §7.1 to §7.3 (the member sessions and the library are untouched), permissions §2.2 to §4 and §8 (the
store, the union and the frozen matrix are untouched; portal cases go into a new suite). Records
contract: no change. Frozen tests expected to pass unchanged: all of them; a step that finds
otherwise records the change the same way.

## 7. What people using the app notice, and how it is kept small

| When | Who | What |
| --- | --- | --- |
| The releases of part 20 | everyone | Nothing. The keys are off; no page, role or table of anyone changes. |
| Staff switch `portal` on for a tenant | its admins | A "Portal" page in the settings; a new choice "Audience" when they create a role. Members see nothing else. |
| An admin switches the portal on and invites someone | the invited person | An email from the tenant; a sign-in page on the portal's address; a six-digit code each sign-in, every 12 hours or every 30 days with "Stay signed in". |
| An admin builds portal pages | portal users | Only pages and menu items that name a portal role appear; nothing a tenant built for members shows in the portal. |
| A portal user creates a record (a ticket) | members | The record's "created by" holds the portal user's id, shown as an id like any user value today; the portal users page names the person. |
| Staff switch `portal.links` on | members | "Links" in the portal settings; an address to copy, shown once. |
| Fair-use limits in `enforce` mode | heavy portal users | A "too many requests, try again shortly" message (`RATE_LIMITED`); reads are retried by themselves. |

Kept small: keys off until staff act; deny by default for portal pages; no change to the member
sign-in or session; no refresh is forced (no `MIN_CLIENT_BUILD` change); additive migrations.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

No new vendor. The portal is a third hosting project of the same provider. Stand-ins: the fake
inbox for codes and invitations (as today), the hosting mock for custom portal domains (T20E, as
T01A's). Vendor details written from memory (wildcard domains need the provider's name servers
on Vercel; a project accepts a wildcard of a subdomain): the step that writes the runbook checks
the provider's documentation if it can be reached, and otherwise keeps these lines and marks them
"not verified".

Lines (section "Portals"):

1. Create the hosting project `portal` from `apps/portal` (region Frankfurt), with the client
   project's database settings, `RESEND_API_KEY`, `EMAIL_FROM`, `APP_DOMAIN`, `TENANT_DOMAIN`,
   `PORTAL_DOMAIN=portal.vanyre.app`, `SENTRY_DSN`. Confirm: `https://<any>.portal.vanyre.app/api/health` answers 200.
2. Add the wildcard domain `*.portal.vanyre.app` to that project (DNS of `vanyre.app`
   must allow it). Confirm: `https://acme.portal.vanyre.app` shows the sign-in page once
   tenant one's portal is on.
3. Set `PORTAL_DOMAIN` on the client project too (invitation links).
4. T20E: set `HOSTING_PORTAL_PROJECT_ID` (the portal project's id) on the client project.
5. Switch on for tenant one first: `portal`, then `portal.links`, then `portal.domains`
   (`overrides.setFeature`); add them to a plan when ready (prices are the owner's, C10).
6. Live check: `pnpm test:live portal` (one real code email to `LIVE_EMAIL_TO` through a
   portal of a scratch tenant on the hosted stack).

## 9. Tests and measurements

### 9.1 Suites

- T20A: `packages/server/test/portal/{domain,host,signin,session,containment,app}.test.ts`,
  `packages/server/test/procedures/portal-users.test.ts`, `portal-settings.test.ts`,
  `packages/db/test/portal-tables.test.ts`; `e2e/portal/signin.spec.ts`,
  `e2e/portal/manage.spec.ts`; the portal screens in `e2e/a11y/portal.spec.ts`.
- T20B: `packages/config/test/portal-audience.test.ts`, `portal-resolve.test.ts`,
  `packages/config/test/server/portal-access.test.ts`, `packages/permissions/test/vars.test.ts`
  rows, `packages/permissions/test/matrix/portal.test.ts`,
  `packages/server/test/portal/{access,records,files}.test.ts`,
  `packages/blocks/test/audiences.test.ts`, `apps/portal/test/runtime-api.test.ts`;
  `e2e/portal/data.spec.ts`, `e2e/builder-portal-roles.spec.ts`.
- T20C: `packages/server/test/portal/rate.test.ts`, `quota.test.ts`.
- T20D: `packages/permissions/test/portal-restrict.test.ts`, matrix cases,
  `packages/server/test/portal/links.test.ts`, `packages/server/test/procedures/portal-links.test.ts`;
  `e2e/portal/links.spec.ts`.
- T20E: `packages/db/test/portal-domains.test.ts`, `packages/server/test/procedures/portal-domains.test.ts`,
  `packages/server/test/portal/custom-host.test.ts`; `e2e/portal/domain.spec.ts` (hosting mock).

### 9.2 KPIs

| KPI | Target | Command |
| --- | --- | --- |
| K1 | 0 leaks; every new tenant table and every member and portal procedure covered | `pnpm kpi:k1 --gate` |
| K2 | 100 % including the portal suite | `pnpm kpi:k2 --gate` |
| K4 | 0 failed of at least 5,000 during the upgrade (T20A, T20D, T20E add migrations) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the track's start; the member shell does not grow (K6) | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| KP1 containment | 100 % of the containment cases of 5.2 | `pnpm test packages/server/test/portal/containment.test.ts` |
| KP2 sign-in abuse | wrong codes: at most 5 tries per code and 5 codes an hour, 0 sessions in a refusal; start answers equal for known and unknown addresses | `pnpm test packages/server/test/portal/signin.test.ts` |
| KP3 portal matrix | 100 % of at least 300 cases (450 after T20D) | `pnpm kpi:k2 --gate` |
| KP4 link end | an expired or revoked link refused at the first request after | `pnpm test packages/server/test/portal/links.test.ts` |
| KP5 portal size | the portal's gzipped shell at most 250 kB and no file of `@erp/builder` or a staff marker in `apps/portal/dist` | `pnpm bundle:report -- --app portal`; `pnpm check:markers` |
| KP6 portal rate | 600 requests in a minute against `rate.portal` 120: 118 to 122 accepted, each refusal with `Retry-After` | `pnpm test packages/server/test/portal/rate.test.ts` |
| KP7 portal list | a portal list over one `via` step: p95 at most 300 ms on the K3 data set (report only, written to `docs/KPI_LOG.md`) | `node tools/perf/portal-list.mjs` (new, T20B; runs on `erp_perf` after `pnpm perf:seed`) |
| KA, KB | browser suite 100 %, none skipped; 0 serious or critical accessibility findings on the portal screens | `pnpm test:e2e`, `pnpm test:a11y` |

Acceptance of each track: `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,<the track's suites> --strict`
(T20B, T20C: without `kpi:k4`, they add no migration), K3, K5, K6, K7 compared with the start,
and `node tools/checks/frozen.mjs --reviewed`. Each track registers its suites in
`tools/accept/suites.json` (ids `portal:signin`, `portal:containment`, `portal:matrix`,
`portal:rate`, `portal:links`, `portal:domains`).

## 10. Interfaces other parts rely on, and assumptions

**For TF14 (languages, part 34).** Everything the portal shows or sends is built-in text from a
catalogue, so TF14's work covers it as follows:

- Portal screen text: namespace `portal` of `packages/i18n/locales/en.json` (and the generated
  `ar-XB.json`). TF14's Arabic catalogue and its `checkTranslation` cover it like any key.
- `apps/portal/vite.config.ts` has the same `locales()` plug-in as the client and admin apps:
  TF14's change "emit only `en.json` and `ar-XB.json`" applies to three files, not two.
- `apps/portal/src/main.tsx` calls `initI18n` as the client does; TF14 gives the portal its
  `LocaleGate` in `apps/portal/src/views/root.tsx` and `remote(tag)` as on the client.
- `GET /api/portal/bootstrap` is the portal's counterpart of `branding.get`: TF14 adds the
  optional member `locale` (`LocaleFacts` without `mine`, from `localeFacts(tenantId)`), present
  when the tenant has `languages.multi` and a settings row. `portal.me` gains nothing; a portal
  user has no stored language (TF14 left it out). The device choice
  (`localStorage['erp.language.chosen']`) and `LanguageMenu` work on `/signin` and in the
  person's menu as on the client's sign-in page.
- The portal API mounts route modules from `portalRoutes` (`packages/server/src/portal/routes/index.ts`,
  `PortalRouteModule` with stages `open` and `host`, `host` after the portal host is resolved).
  TF14 adds its `GET /api/languages` (the portal tenant's facts) and
  `GET /api/locales/<tag>.json` there, from the same functions it exports for the member and
  staff apps.
- Emails: `sendPortalCode` and `sendPortalInvitation` in `packages/server/src/portal/emails.ts`
  render `portalCode.*` and `portalInvitation.*` of `packages/server/src/emails/locales/en.json`
  through `emailText`. When TF14 makes `langs` required, both pass
  `recipientLocale({ tenantId })` (no user: the tenant's default chain). `pnpm typecheck` finds
  them, as TF14 expects.
- `tenant.portal_settings.title` is a `LocalizedText` that is not a configuration object; the
  settings page edits its `en` text only. TF14 extends `views/settings/portal.tsx` to edit one
  text per offered language, as it does for other labels; the bootstrap answer already carries
  the whole map and the portal shows it with `text(label, languages)`.
- Number, amount and date formats in `apps/portal/src` follow TF14's `locale-use` check, which
  scans `apps/*/src`; the portal formats only through the blocks and `@erp/ui` until then.

**For any later part.** Stable names: `createPortalApp`, `portalRoutes`, `portalUrlFor`,
`resolvePortalHost`, `PortalContext`, `portalContract`, `PortalProcedureMeta`; tables of 3.1 to
3.3; `audience` on role bodies; `resolveConfig` option `audience`; `loadPortalAccess`;
`user.portalRecord`; `restrictRecord`; `BlockDefinition.audiences` and
`PORTAL_BLOCK_FEATURES` (a new block that suits outsiders adds `'portal'` and its feature);
feature keys of 4.1; limit keys `portal.users`, `portal.links`, `portal.rolesPerUser`,
`portal.linkMaxDays`. A part that adds a procedure group to `RuntimeApi` maps it in
`apps/portal/src/runtime-api.ts` (or leaves it rejecting).

**Assumed about parts not built** (the planner of each track compares with the code first; where
a name differs, the code on `main` is right):

- T01A (for T20A only where present, for T20E fully): `tenantDomain()`, `effect` in
  `ProcedureMeta`, `TENANT_READ_ONLY`, the `restricted` stage, `platform.reserved_subdomains`
  with `RESERVED_SUBDOMAINS`, the custom-domain functions and their periodic check, the DNS
  record check of the hosting adapter, `auth.session.host`. If T01A is not merged when T20A
  starts, T20A uses `appDomain()` and `locked` only, and adopts the rest when it merges `main`
  (rule 10 of `autobuild/CHAIN.md`).
- T03 (for T20B): `files.info`, `files.download`, `signDownload`; the `attachment` field type.
- T04 (for T20B): format 2, `homePageId`, `order`, `roles` on block nodes, `readOnlyPolicy`,
  `brandingOf`, the resolved-config cache, the role editor in `packages/builder/src/roles-editor/`.
- T06C (for T20C): `chargeRate`, `rate.portal`, `RATE_LIMITED`, `QUOTA_EXCEEDED`, `over`,
  `limitsMode`, `packages/config/src/fair-use.ts`.
- T12C (for T20B): `vars.ts` with `ROLE_VARIABLES` and `expandRoleVars`, `PolicyUser` with
  attributes, `via`, `permissionsVersion` with an attribute hash, the scope picker.
- T12D (for T20B and T20D): `covers`, `expandTagRules`, `TypeRule.actions` with `export`,
  `store.allows`.
- T12I (if merged first): a catalogue of tenant tables for erasure; each portal table gets the
  entry the check asks for (`portal_users` holds personal data; removal of a portal user is
  `portalUsers.remove`).
- T02A: no job is added, so the K1 job cases are not touched.

**Shared files.** Within this part: `packages/server/src/portal/{app,rpc,context}.ts` (T20A
creates; T20B, T20C, T20D add lines), `packages/api-contract/src/portal/contract.ts` (T20A, T20B,
T20D), `apps/portal/src/{router,api}.tsx` and `views/shell.tsx` (T20A, T20B, T20D),
`apps/client/src/views/settings/portal.tsx` (T20A, T20B), `packages/config/src/features.ts`
(T20A, T20D, T20E), `packages/config/src/fair-use.ts` (T20C), `packages/i18n/locales/*`,
`packages/db/test/tenant-rows.ts` (T20A, T20D), `packages/server/test/isolation-inputs/*` and the
isolation world (every track), `tools/accept/suites.json`, `.env.example`, `docs/contracts/*.md`
(each track its own clauses; tenancy.md: T20A §6.x, §7.x, §9, T20E §3, never at the same time on
one clause). With other parts: `packages/server/src/app.ts` (T20A moves four helpers out),
`packages/permissions/src/vars.ts` (part 12), `packages/config/src/resolve.ts` and the role body
check (part 4, part 12), `packages/blocks/src/contract.ts` (one optional member),
`apps/client/src/views/shell.tsx` (one link per track), `tools/kpi/k1.mjs` and
`tools/contract/current.mjs` (T20A), `tools/checks/{markers,deploy-config,env-example}.mjs`
(T20A), `tools/dev/{lib,stack}.mjs`, `.dependency-cruiser.cjs`.

## 11. Corrections

- **Split.** `autobuild/tracks.json` has one track T20 (V2), 11 steps, needs T06C and T12C. The
  work is five tracks and 54 steps:

  | Track | Name | Needs | Steps |
  | --- | --- | --- | ---: |
  | T20A | Portal sign-in and address | — | 16 |
  | T20B | Portal roles and data | T20A, T12D | 14 |
  | T20C | Portal fair use | T20A, T06C | 6 |
  | T20D | Public links | T20B, T20C | 10 |
  | T20E | Portal on the tenant's own domain | T20A, T01A | 8 |

  T20A starts today: it needs only what `main` holds (tables, `commitChange`, `resolveTenant`,
  `sendEmail`, the record store for the linked-record check). T20B needs T12D for `covers`,
  `expandTagRules` and `export`; T12D brings T12C (`via`, role variables), T04 (format 2, per-role
  pages) and T03 (files) with it. T20C needs T06C's buckets. T20D needs T20B (portal roles,
  `loadPortalAccess`, the portal data procedures) and T20C (anonymous link requests must never
  exist without rate limits). T20E needs T01A's custom-domain lifecycle. No track of this part
  needs T05: portal sign-in is its own flow.
- **Needs of later tracks.** TF14 needs `T20A` in addition to its list (the portal app, its
  catalogue namespace and its two email senders exist; section 10). Texts added by T20B to T20E
  after TF14 is merged get their Arabic text through TF14's checks (rule 10). Nothing else needs
  a T20 track.
- **Size.** The build order's 5.0 / 3.5 thousand lines and 11 steps cover about half: the second
  API, the separate app, the code flow and its abuse guards, the deny-by-default resolution and
  the custom domains were not counted. About 9 thousand lines of code and 7 thousand of tests.
- **`docs/plan/BUILD_ORDER.md`, part 20 row:** "Needs first: F10, F11, S4" should read "F9, F10
  (with F1 and F2 through it), S4; part 1's custom-domain lifecycle for the own domain".
  F11 is not needed.
- **`docs/plan/ROADMAP.md`, V2:** "Needs first: F10, F11, S4" as above. Add: "a separate API on
  portal hosts; email-code sign-in; deny by default for portal pages; public links through a
  portal role, read-only; the portal on the tenant's own domain".
- **Decision 014 ("Not blocked for v2"):** portal users sign in with email codes; passkeys for
  portal users are later work (a relying party per portal host).
- **Decision 002 ("When to revisit"):** no server-rendered app; portal and link pages are a
  client-rendered app marked `noindex` (2.22).
- **Decision 015:** the portal's default addresses use a platform-owned wildcard
  `*.portal.<tenant domain>` on the portal project; custom portal names are single hostnames.
- **`autobuild/audit/code-facts-and-contracts.md`, row V2:** the clauses are two new clauses of
  tenancy §6 and §7, §9, and with T20E §3 and §1.2; permissions §1.5, §2.1 and new clauses in §1
  and §5; configuration §2.8, §5.5 to §5.7 and a new clause in §5. Not tenancy §4.2, not
  permissions §8.
- **`docs/design/part-06.md` 10.3 and `docs/design/part-12.md` section 10** say T20 needs T12 and
  T06C: the true needs are per track above. Part 12's remark that part 20 "passes `kind: 'portal'`
  to the network check" does not apply: the portal API never runs that check (portal users are not
  members; 2.2).
- **2.19, 4.5, 5.3 (T20DS02a):** `restrictRecord` was to change no other type than the linked one. A
  role may read another type by a condition of its own, or without one, and a link would then show
  all of it: another type stays readable only where it is tied to the record.
- **4.5, section 6 (T20DS02b):** the policy of a link was to be `readOnlyPolicy` of `restrictRecord`
  alone. Stored totals over the linked type, types reached through an untied one and fields that name
  members would then have been shown, and a creator without `export` could have shared through a role
  that refuses `export`: closing, hiding, `portalPolicy` and the second question to `covers` stand in it.
- **2.20, 2.21, 4.4, 4.7 (T20DS03a):** the token stood in the path of a link's address, which the
  first load would write into the host's access log: it stands in the fragment, and the portal has one
  route for links. `portalLinks.options` is added, because a member's own configuration names no page
  of the portal and the form of 4.8 could offer neither pages nor the longest expiry; the row says
  what a list shows.
- **4.4, 4.6 (T20DS03b):** `portalLinks.revoke` stood under the feature `portal.links`: with the
  feature off or in a read-only workspace, whose portal still answers reads, a leaked address could
  not have been closed. It is `core` and `lockExempt`. A link ends with its creator's membership, and
  the portal switched off only suspends; neither was said.
- **2.18 (T20DS04a):** a link request was to be charged to `rate.tenant` and then to `rate.portal` of
  its link. An unknown token has no link, so a stranger could have used up the bucket of the members,
  and in `observe` nothing would have held them off: link requests have three buckets of their own
  that always act.
- **2.21, 4.2, 4.3 (T20DS04b):** a link request was to check its row only. The portal's switch stands
  in the gate's cache of 30 seconds and ends no link, so the row's statement asks it; the role, the
  creator, the page and the record are judged on every request too; `portal.links` is needed for every
  procedure; the header alone decides, and what the time of a `404` tells is written down.
- **4.3 (T20DS04c):** the table left out `portal.records.computed`, which came with T20B.
- **4.3 (T20DS04d):** `portal.config` was to answer a link as it answers a portal user. A link is told
  what a list allows: its page and the record types it reads, with no member and no id of anything else.
- **4.5 (T20DS05):** a branch that grew past the limits was to go alone, and nothing was said of a rule
  the store refuses whole before it is narrowed. A link could then have read through a rule that
  allows its portal users nothing: such a rule stays refused.
- **Later, in no track:** passkeys for portal users; uploads and public forms in the portal; a
  record's PDF through a link; a portal user's own language; portal content in the CRM template.

Not settled, and what was chosen: the numbers (12 hours, 30 days, 5 codes an hour, 200 per
tenant, 800 ms, 20 roles, 1,000 users, 1,000 links, 90 days) are the designer's; staff change the
limit keys as data, the constants are one line each.
