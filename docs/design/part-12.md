# Design of part 12: large customers (work groups F10 and F12)


> **Correction (owner, 9 December 2026).** The owner's staff need no customer permission to
> enter a workspace: the time-limited grant with a reason and every approval step described in
> this design are dropped. Every staff access is recorded in the tenant's audit log and the
> tenant's admins are told. See the current `autobuild/archive/T12G/SPEC.md` and
> `autobuild/specs/T12H/SPEC.md` (and, for part 19, the `memberId` in place of a grant in
> `autobuild/archive/T19A`, `T19B`, `T19C`), which win over the sections of this design that
> describe grants.

Tracks: T12A, T12B, T12C, T12D, T12E, T12F, T12G, T12H, T12I (section 11 says why nine).
Requirement ids `Q12.1` to `Q12.118`, numbered across the nine specs (T12A Q12.1-10, T12B 11-20,
T12C 21-34, T12D 35-47, T12E 48-66, T12F 67-72, T12G 73-88, T12H 89-102, T12I 103-118). Migrations and online
steps use the block `1200` to `1299`. The code was read on `claude/final-build` (the MVP plus
track T00); the designs of parts 0 to 5 and 14 were read for what they build first.

Words used below:

- **Org unit**: a branch, department, team or warehouse of a tenant, in one tree.
- **Group**: a named set of a tenant's members that is not part of the tree.
- **Role variable**: a name such as `user.orgUnitsBelow` that a role condition may use and that
  is replaced by the user's own values before the condition is checked.
- **Link rule** (`via`): a rule that allows a record because the record it points to through a
  reference field is one the user may read ("contacts of accounts I can see").
- **Tag**: a classification on a field (`personal`, `financial`, `secret`, or a tenant's own).
- **Delegation rule**: nobody can give a role more rights than they hold themselves.
- **Access grant**: a staff member's time-limited, reasoned permission to enter one tenant.
- **Ops role** (`erp_ops`): the database role with which the staff side's background ticks of
  part 11 (export, deletion, upgrades in waves, archives) and this part's redaction reach tenant
  databases; the staff API's own role no longer can.
- **Company sign-on (SSO)**: a tenant's own identity provider signs its people in (OIDC, SAML).
- **Directory provisioning (SCIM)**: the tenant's directory creates, changes and removes its
  members by calling the platform.
- **Fresh sign-in**: T05's `assertFreshSignIn(session, 900)`: the sign-in is at most 15 minutes old.

## 1. What this part delivers, and what stays out

Large customers get the controls they ask for before they sign. On the tenant side: a tree of
branches and departments and groups of users; role rules such as "records of my branch and
below", "records owned by my colleagues", "contacts of accounts I can see"; a field type that
points at an org unit; no fixed cap on roles per user; tags on fields that hide every field
with the tag; a rule that nobody can hand out more than they hold; finer actions (export, and
room for module actions such as approve); a "why can this person see this?" page; company
sign-on with SAML and OIDC; provisioning from the company directory with SCIM; a network
allow-list; a readable and exportable audit log with a tamper-evident chain; retention settings
that only lengthen; erasing one person and exporting one person's data. On the staff side: staff
roles are data with an editor and a packaged command for the first owner; staff enter a tenant
only through an access grant with a reason and an expiry, which the tenant sees and, on
enterprise plans, approves first; the staff API's database role loses every privilege in tenant
databases, and the background ticks that part 11 builds for export, deletion and upgrades reach
them with the ops role instead.

Out: per-record sharing with a named person and deny rules (decision 012, "When to revisit");
the console layout per staff role and staff block types (F18, part 19); a staff principal that
is not a tenant member (2.19); customer-managed encryption keys (decision 025); the North
American split between control plane and regions (S7); deleting a person's global account on
the platform address (only the tenant's copy is erased here, 2.33); `user.entities` (no
per-user list of legal entities exists; part 14 left room for it); SMS or push notices of a
grant; a translation of the SCIM error texts (the protocol's texts are English by standard).

## 2. Design decisions

### F10, staff side (T12A)

**2.1 Staff roles are read from `staff.roles`; the vocabulary stays code.** Decided by the
roadmap (F10) and `docs/REQUIREMENTS.md` section 6. `STAFF_PERMISSIONS` stays in
`packages/api-contract-admin/src/roles.ts`: it is the list of names a procedure can carry, and a
permission no code checks means nothing. Roles (which names a key holds) are rows. The gate's
default `rolePermissions` becomes `tableRolePermissions()` (per process, 30-second cache, like
the tenant role cache), which keeps only names of `STAFF_PERMISSIONS` and gives an unknown role
nothing. Rejected: permissions as free data (a typo would silently grant or deny nothing).

**2.2 The seed no longer overwrites roles; `owner` holds everything by definition.**
`pnpm seed:platform` inserts `STAFF_ROLES` with `on conflict (key) do nothing`, so it cannot undo
an edit. Migration `platform/1200` creates `owner` and `support` when missing. The role key
`owner` holds every name of `STAFF_PERMISSIONS` whatever its row says (`tableRolePermissions`
returns the whole list for it; the row is kept in step for display). So a track that adds a
staff permission (part 11's tracks add four, TF14 two) needs nothing for `owner`, and adds the
name to `support` or another seeded role, where it belongs, by a migration with
`array(select distinct unnest(permissions || '{<name>}'))`, as TF14's migration 3400 does.
`docs/HOWTO.md` gets "Add a staff permission".

**2.3 The delegation rule holds on the staff side too.** A staff member may save a role, assign
a role, or add a staff user only with permissions they hold themselves (`exceeds_own_rights`).
The role `owner` cannot be edited or removed (`owner_fixed`): it always holds every permission,
including those later tracks add. No change may leave the platform without an active staff user
holding `staff.manage` (`last_manager`). Nobody changes their own role or disables themselves
(`own_account`). A role in use cannot be removed (`in_use`). Rejected: allowing owner edits with
a "keep at least one full owner" rule (more states, no gain).

**2.4 The first owner is a packaged command.** `pnpm staff:owner -- --email <e> --name <n>`
(`tools/staff/owner.mjs`) calls the existing `ensureStaffUser` with role `owner`; it refuses
when an owner exists, unless `--another`. It replaces the one-off of `docs/HUMAN_TODO.md` item
7.1. The authenticator is enrolled at first sign-in, as today, but only within three days of being
added (31 December 2026): until it is there the mailbox alone proves who signs in, and that must end by
itself. `staffUsers.openEnrolment` gives the days anew, and this command does when nobody can sign in.

### F10, tenant side (T12B, T12C, T12D)

**2.5 Org units and groups are tenant tables, not record types and not configuration.**
Decision 024 makes org units a platform primitive. They are data that changes without a publish,
so a draft must not hold them (the reasoning of part 14, D3, for legal entities). Tables of 3.2:
`tenant.org_units` (a tree by `parent_id`), `tenant.org_unit_closure` (every ancestor-descendant
pair, so "this unit and below" is one indexed lookup), `tenant.user_org_units`,
`tenant.user_groups`, `tenant.user_group_members`. A unit's `kind` is checked in code
(`ORG_UNIT_KINDS = ['branch', 'department', 'team', 'warehouse', 'other']`), so part 16 can add a
kind without a migration. Rejected: units as records of a built-in record type (a template could
change it, and the closure would have to follow record writes).

**2.6 Records point at a unit through a field type, `orgUnit`.** The same reasoning as part 14
(D4) for `legalEntity`: no system column on the record tables that T02B rebuilds and T03 left
alone. `FIELD_TYPES.orgUnit = info('uuid', 'id', ID_OPS, 'g')` (stored as a UUID, operators
`eq ne in`, groupable, not sortable, not searchable, not totalable). A value must name a unit of
the tenant (`unknown_org_unit`) that is not archived when newly set (`archived_org_unit`). The
field option `orgUnitDefault: 'creator'` fills an empty value on create with the creator's
primary unit. `orgUnit` joins the types of the record index (T01B's `maintainIndex`, column
`v_id`), so a scope over an indexed unit field is served by the index. Rejected: a system column
`org_unit_id` (decision 012's plan; a migration on the largest table and a frozen layout change,
for a value most types never use).

**2.7 Scopes are role variables, replaced before the condition is checked.** The JSON condition
format stays at version 1 (part 7, 2.14; part 4, 2.7). A role condition may name five variables
that records.md §4.2 does not know:

| Variable | Value | Where it may stand |
| --- | --- | --- |
| `user.orgUnits` | ids of the units the user is assigned to | an entry of the right side of `in` |
| `user.orgUnitsBelow` | those, plus every unit below each assignment whose `include_below` is true | same |
| `user.groups` | ids of the user's groups | same |
| `user.colleagues` | ids of the members assigned to a unit of `user.orgUnitsBelow` or in a group of `user.groups`, the user included | same |
| `user.primaryOrgUnit` | the id of the user's primary unit, or null | any value operand |

`expandRoleVars(when, attrs)` (`packages/permissions/src/vars.ts`) walks the raw JSON before
`parseExpr`: each list variable in an `in` list is replaced by its ids as `{ value }` entries
(duplicates removed); an `in` left with no entry becomes `{ op: 'or', args: [] }` (false); more
than 200 entries become an `or` of `in` nodes of at most 200 with the same `left`;
`user.primaryOrgUnit` becomes `{ value }`, or makes its comparison false when null (`eq` with
null is false, records.md §4.5, so it is replaced by `{ op: 'or', args: [] }`). A list variable
anywhere else, an unknown `user.*` name, or more than `ROLE_VARS_MAX_IDS` = 10,000 ids in one
condition makes the condition refused, and a refused condition never allows (permissions §2.6).
Configuration checks a role condition with `parseRoleCondition(when)`, which expands with one
placeholder id per variable, then calls `parseExpr`. Rejected: list-valued variables in the
expression language (both evaluators, `expr-cases.json`, part 7's formula work and every
browser-side evaluation would change, for a feature only the server's policy needs); a SQL
subquery on the closure table inside the store (a second, special compiler).

Why `colleagues`: decision 012's large-type shapes list "owner is the user, or a member of the
user's team". `ownerId in [user.colleagues]` is that shape, and `ownerId` is indexed (records
§1.3).

**2.8 Attributes are loaded and cached like role assignments.** `getUserAttributes(db, userId)`
reads the user's units, the closure below them, groups and colleagues in one read transaction;
`createAttributeCache({ ttlMs = 30000, maxEntries = 10000 })` mirrors `createRoleCache`. So a
change of units or groups reaches every answer within 30 seconds, like a change of roles
(permissions §7.5). `permissionsVersion` gains the attributes: it hashes the role ids, the
configuration version and a hash of the attributes, so the client clears its data when they
change. Rejected: decision 012's `authz_epoch` counter per user (one more write on every
membership change, and the hash already does the job).

**2.9 A link rule allows a record through the record it points to.** A role's action rule may
carry `via: { field: <fieldId> }`, where the field is a `reference` or `multiReference` field of
the type. The rule then allows the records whose target, through that field, the user may read
(the target type's combined read condition of the same policy), and, if the rule also has
`when`, on which `when` holds. One step only: a `via` branch of the target type's read rule is
not followed (it counts as false), so no chain or cycle exists. SQL, inside the store, for a
`reference` field: `(<fieldSql(field) over r>) in (select r.id from <tableOf(target)> r where
r.tenant_id = $t and r.type_id = $target and r.deleted_at is null and <target read condition
over r>)` (the inner alias shadows the outer one only inside the subquery). For a
`multiReference` field: `exists (select 1 from tenant.record_links l where l.tenant_id = $t and
l.from_record_id = r.id and l.field_id = $f and l.to_record_id in (<the same subquery>))`.
Rejected: expanding the target ids into the condition (unbounded), a new expression node.

Since chain F repair F3 (25 December 2026) an entry may say what it asks of the target:
`{ field, action }` with `action` `read` or `update`. `read` is the rule above and what an entry
without `action` means, so every rule written before means what it meant. `update` allows the
records whose target the user may read and update: the subquery carries the target type's read
condition and its update condition, both without their own branches (still one step). It is for
the lines of a parent that keeps a total of them: a line may be created, changed, removed or moved
only on a parent the person may change (CRM template: the lines of a quote for the role `sales`).
Through a `multiReference` field one such target is enough. Any other action never allows.

**2.10 How link rules combine.** `AccessRule` (records §3.4) gains an optional
`via?: { field: string; when?: Expr }[]`. `buildAccessPolicy` keeps today's union for roles
without `via` in `when`; each role whose action has `via` adds one branch `{ field, when }`.
When a branch exists and no plain role allows the action, `when` is set to the false
expression `{ v: 1, root: { op: 'or', args: [] } }`, so the rule reads simply: allowed rows are
those where `when` holds (absent: all) **or** any branch holds. An unconditional plain role
absorbs everything (`{ allow: true }`, no branch). Branches are sorted by role id, at most 20 per
action (more: the action is refused, fail closed).

**2.11 No fixed cap on roles per user.** `USER_ROLES_MAX` stays exported (a contract file never
removes a member, part 4) and is no longer checked by `setUserRoles`. The fair-use limit
`roles.perUser` (plan limits and staff overrides, default 200) is checked by `members.setRoles`
and by invitations (`out_of_range`). `setUserRoles` takes an optional fifth argument
`{ max?: number }`; the procedures pass the limit.

**2.12 Tags are a member of the field body; tag rules are expanded with the schema.** Field body
`tags?: string[]` (at most 20; built-in `personal`, `financial`, `secret`; a tenant tag matches
`^[a-z][a-z0-9_]{0,39}$`). A role may carry `tagRules?: Record<tag, 'hidden' | 'readonly'>`
(every type) and per type `TypeRule.tags?: Record<tag, 'hidden' | 'readonly'>`. Before
`buildAccessPolicy`, `expandTagRules(roles, schema)` turns them into ordinary `fields` entries for
every field that carries the tag; within one role the stricter of an explicit entry and a tag
entry wins (`hidden` over `readonly`). So a new field with a tag is hidden at once for roles with
that tag rule, and the policy, the store and the matrix keep their shape. `SchemaView` fields
carry `tags` (configuration §3.6), so the device copy of part 13 can keep tagged fields off the
device. A computed field (T07D) carries the union of the tags of the fields its formula reads;
the configuration computes it when it builds the effective schema. Rejected: tags in the store
(the store would need the roles).

**2.13 The delegation rule is checked where rights are handed out.** `covers(actorRoles,
target)` (`packages/permissions/src/delegation.ts`, pure) is true when, for the target role:
every grant it holds the actor holds (`grantsOf`); for every type and action it allows, some
role of the actor allows the same action on the same type without a condition, or with a
condition and `via` list equal (canonical JSON) to the target's; every field the target leaves
visible on a type it reads is visible to the actor, every field it leaves writable is writable
for the actor; the same for named actions (2.14). Holding the target role itself always covers
it. Checked, on the server, whatever the browser sends:

- `members.setRoles` and invitations: each role added or removed must be covered
  (`exceeds_own_rights`). Removing counts too, so a lesser admin cannot strip a greater one.
- An invitation is judged again when it is accepted: whoever made it must still be a member and
  cover its roles as published then, else it is cancelled and the acceptance answers as for any
  invitation that is not open. When a member loses a role or is removed, the open invitations they
  made whose roles they no longer cover are cancelled.
- Publishing a configuration (tenant owner), a rollback included, in which a role object is new,
  changed or removed: the publisher must cover the new role body and the published one
  (`exceeds_own_rights` at `objects.<id>`), so a lesser publisher cannot strip a greater role
  either. Staff publishing a template and staff upgrades are not tenant principals and are not
  checked.
- The same publish when a role stays as written and a field its conditions depend on changes its
  value (the formula or the default of the field, or anything these read; for a link rule, a field
  in a read or update condition of the linked type): the publisher must hold the action on the type
  without a condition. Holding the role itself does not count here.
- The same publish when another role comes to give more or other records of a type: every role that
  reads or writes through a link to that type is judged in the same way, though it stays as written
  (chain E, repairs 17).
- A role for other people than before (a members' role that becomes a portal role) is a changed role.
- A role published under an id that somebody still has reaches them at once, so it needs
  `manageMembers` as handing it out does; the refusal says so in words.
- A link that comes to delete its record along with the one it points at needs an unconditional right
  to read and to delete records of the linking type.
- Everywhere above, a condition over a field hidden from the member is not covered by an
  unconditional right: only the same condition in one of their own roles covers it (review of
  24 December 2026, F1). Which records the role shows would tell them the value.
- A tenant whose only members with `manageMembers` hold the role being changed cannot lock
  itself out: removing the last `manageMembers` holder is refused (`last_admin`).

Conditions are compared by structure, not by meaning: a narrower condition written differently
is refused. That is the safe side; the error names the rule, and the explain page shows it.
Rejected: deciding whether one condition implies another (undecidable in general).

**2.14 Finer rights are named actions.** `TypeRule.actions?: Record<actionKey, AccessRule>`
with `actionKey` matching `^[a-z][a-z0-9_]{0,39}$`; the first built-in key is `export` (CSV
export, PDF download, the AI chat's quoting of records stays a read). An absent `export` in a
role counts as that role's `read`, so nothing changes for stored roles; `{ allow: false }`
removes it. `TypePolicy.actions` holds the union per key like the four actions.
`store.allows(typeId, action, recordId?)` answers it. Modules add keys (`approve`, `post`) with
their parts. Rejected: more grant keys (T04 pins the grants object in frozen fixtures; part 14,
D13).

**2.15 The explain page reads the same engine, one role at a time.** `access.explain({ userId,
typeId, recordId?, fieldId? })` builds, for the target member, the policy of each held role
alone and of all together, with the same attributes and tag expansion, and asks a record store
created **as the target user** whether the record is visible and which fields. The answer is
data: per role, each action's allow, the condition in a readable list, whether it holds on the
record, link branches and their result, the expanded variable sizes, the fields it hides and
why (explicit or tag), and refusals (`too_many_ids`, `condition_broken`). Only what the
explaining admin may see is named: the admin must be able to read the record, and a field the
admin cannot see appears as "a field you cannot see". Grant `manageMembers`; feature
`access.explain`.

### F12, sign-in (T12E, T12F)

**2.16 Company sign-on is our own small flow on two protocol libraries.** E1 asks whether
Better Auth is good enough for SSO and SCIM. Choice: neither the `@better-auth/sso` plugin nor
a hosted vendor. OIDC uses `openid-client` 6 (MIT; OpenID Certified relying party) and SAML uses
`@node-saml/node-saml` 5 (MIT), behind `SsoProtocol` (`packages/server/src/sso/protocol.ts`:
`start(connection, ctx) → URL` and `finish(connection, request, ctx) → SsoClaims`). The flow ends
in T05's session creation with `methods = ['sso']`. Reasons: the plugin links people by email
address, which conflicts with 2.17; it stores providers in the platform database, which would
need another `auth_*` family through T01A's adapter; the June 2026 advisories hit it; and with
our flow sessions, policy and rule R-A stay in one place. Facts S1 to S12 (9.1) are proven
first; WorkOS stays the fallback behind the same interface (`docs/OPEN_QUESTIONS.md`, E1). The
library versions and option names are written from memory: the step checks the vendors'
documentation if it can be reached, and otherwise keeps the stand-in tests as the proof and adds
the line of section 8.

**2.17 Only verified domains, never a takeover.** Decision 014's identity rules, made stricter:

1. A connection accepts only people whose email domain the tenant has proved it owns (a DNS TXT
   record `_vanyre-verify.<domain>` with the token of `tenant.sso_domains`, checked through the
   DNS adapter T01A uses for custom domains). Other addresses are refused
   (`sso_domain_not_verified`). Rejected: decision 014's tenant-only identities (a second
   identity space beside a globally unique `auth.user.email`, touching every lookup).
2. A known identity is found by `(connection, subject)`, never by email.
3. A new subject whose address belongs to an existing person is linked only after that person
   enters a six-digit code sent to the address (`/sso/confirm`, 10 minutes, 5 tries): the
   credential they already had. A new address creates a person (`email_verified = true`), but only
   when the provider's answer proves it (chain F repairs 17; `docs/ARCHITECTURE.md`, "Identity rules
   and the link code"); else the sign-in is refused (`sso_email_unproven`).
4. An SSO session is for that tenant's host only, with `methods = ['sso']`, never handed over,
   and SSO is never offered on the platform address. A company IdP can therefore only ever open
   its own tenant.
5. The directory and SSO never change the global person's name, email or credentials.

**2.18 Where the callbacks live.** On the tenant host the flow started from: `GET
/api/sso/start`, `GET /api/sso/oidc/callback`, `POST /api/sso/saml/acs`, `GET
/api/sso/saml/metadata/:connectionId`. The settings page lists the callback address of every
active host of the tenant, and the IdP registers those it uses. These are routes of our own
route module (stage `host`), not of the sign-in library, so the allow-list of tenancy §7.1 does
not change.

**2.19 Membership on first sign-on.** With `jit` on (the default) and a free seat, a verified
person who is not a member becomes one, with the connection's `default_role_ids` (each must
exist; none is fine). With SCIM tokens active, `jit` is ignored: the directory is the source.

**2.20 Policy.** T05 left `sso` to this part. `SIGNIN_FIRST_FACTORS` gains `sso`;
`effectivePolicy` offers it when the tenant has an active connection and `signin.sso`, or a saved
row that requires it or names nothing else (J-3). New
policy columns: `sso_required` (members whose address is in a verified domain must use `sso`;
others keep the row's methods) and `break_glass_user_id` (one member exempt). An SSO session
satisfies "second factor required": the company's IdP owns that step, and the settings page says
so. `satisfies(session, policy, user)` gains the user's email domain. Changing the policy with
`sso_required` ends, through T05's `signin_sessions_apply_policy`, the sessions of verified-domain
members that are not SSO sessions; the admin sees the count first.

**2.21 SCIM is our own subset of SCIM 2.0.** Routes `/scim/v2/*` on the tenant host, bearer
token per tenant (at most two active, SHA-256 stored). `ServiceProviderConfig`, `ResourceTypes`,
`Schemas`, `Users` (list with `filter=userName eq "…"` or `externalId eq "…"`, `startIndex` and
`count` up to 100, get, create, replace, patch of `active`, `name.*`, `displayName`, `emails`,
`externalId`, delete), `Groups` (list with `displayName eq`, get, create, replace, patch of
`members` and `displayName`, delete). A user's address must be in a verified domain. Deactivation
(`active: false`) and delete remove the membership, its roles, units and groups, and end the
person's sessions in that tenant at once (`signin_sessions_end_in_tenant`), inside the 60-second
bound of decision 014. Reactivation adds the membership again. A seat limit refuses with `403`.
Every change is a `commitChange` whose actor carries no user and whose audit detail names the
token (`via: 'scim:<tokenId>'`). At most 600 requests a minute per tenant (`429`).

**2.22 The directory decides roles, units and groups only where mapped.** `directory_group_map`
maps a directory group to a role, an org unit or a group of T12B. When a tenant has a mapping of a
kind, that kind is decided by the directory for directory-managed members: their roles (or
units, or groups) are recomputed from their directory groups after each change, and a manual
change of that kind for such a member is refused (`directory_managed`). Members not provisioned
by the directory are untouched. Rejected: merging manual and directory roles (no record of which
came from where in the frozen `user_roles` table).

**2.23 The network allow-list.** `tenant.network_policy`: up to 50 CIDR ranges (IPv4 and IPv6).
Checked on every request that carries a session of that tenant and at the creation of a session,
before anything else of the procedure runs; outside the list: `403 NETWORK_NOT_ALLOWED` (a new
error code). The client address is read by `clientAddress(request)`: the first address of the
header named by `TRUSTED_ADDRESS_HEADER` (default `x-forwarded-for`, which Vercel sets), else
none; no address counts as outside. Saving requires that the saving admin's own address is
inside (`would_lock_out`). Access grants (T12G) are exempt: staff come from the platform, and the
tenant sees every grant. A saved list holds without the key too (J-3, 25 December 2026; before, an
override of the key released it): the key opens the editor, and without it a list can only be
emptied. A tenant that locked itself out is helped by a support session, which may empty the list,
nothing else, and gives a reason the workspace reads in its own audit log. Cached 30 seconds per
tenant. Feature `signin.network`.

### F12, staff access and reach (T12G, T12H)

**2.24 A grant names a member to act as, a level, a reason and an expiry.** Decisions 011 and
012 planned a staff principal with a role. Choice: the grant names one member of the tenant,
whose roles decide what is visible (today's support sign-in, R22), a level (`read`, the default,
or `write`), a reason of at least ten characters and 5 to 60 minutes. Reason: every procedure,
record ownership and the sign-in library assume a user; support needs to see what a person sees;
the audit keeps both identities as today. With `read`, the policy is `readOnlyPolicy(policy)`
(T04) and every procedure whose meta has `effect: 'write'` (T01A) answers `FORBIDDEN` with
reason `grant_read_only`. `write` needs the staff permission `grants.write`. A grant cannot be
extended; a new one with a new reason is opened (decision 011, "When to revisit"). Rejected: a
staff principal without a user (every procedure and `ownerId` would need a non-user actor).

**2.25 The grant lives on the platform; the tenant decides through signed calls.** Table
`platform.staff_grants`. Staff open (`grants.open`), start (`grants.start`, which makes the
support hand-off carrying `grant_id`) and end (`grants.end`). The tenant's admins see pending and
past grants and can approve, deny or end one through `platform_api` functions. Those trust their
caller (tenancy §3), so each tenant decision is signed: `sig = hex(HMAC-SHA256(GRANT_DECISION_SECRET,
"<grantId>|<tenantId>|<userId>|<approve>|<decidedAt ISO>"))`, computed by the client API, checked
by the staff API before a grant that needed approval starts. The same holds for the tenant's
choice "require approval" (`platform.tenant_staff_policy`): a row whose signature does not check
counts as "approval required" (fail closed). Rejected: unsigned functions (SQL injected into the
client role could approve a grant); a tenant table the staff API reads (it loses that reach in
T12H).

**2.26 Approval is an enterprise option.** Feature `staffaccess.approval` lets a tenant switch
"require approval" on. Then a grant starts as `requested`; tenant admins are emailed and see it
on `/settings/staff-access`; an approval is valid for 24 hours; the grant's minutes start when
staff start it.

**2.27 A grant session is checked on every request.** The hand-off carries `grant_id`; the
redeem creates the support session as today with `expires_at = ends_at` and records `grant_id`,
the reason and the level in `tenant.staff_access` (T01A's row gains three columns). The session
middleware checks a support session's grant through `platform_api.staff_grant_get` (15-second
cache per process): ended, expired or for another tenant ends the session (`401`). A tenant admin
ending a grant therefore cuts the staff member off within 15 seconds.

**2.28 Tenants read their own audit log.** Today only staff can (tenancy §5.3). Staff will reach
it only under a grant (2.30), so tenants must be able to read it. `erp_client` gets `SELECT` on
`tenant.audit_log` and on part 11's `tenant.audit_log_v2` (still no `UPDATE` or `DELETE`); the
reader uses T11A's `AUDIT_LOG_SOURCE` (the union of both), as the staff screen does, so the
`log-tables` check holds. `audit.list` and the export route
(`GET /api/audit/export`) need `manageMembers` and feature `audit.log`. A record's audit detail
is cut to the fields the reader may see now (the rule of T03's history, D4): `detail.changes`
keeps only visible fields; for a type the reader cannot read, `detail` is `{}`. Rejected: a new
grant key `audit.read` (part 14, D13).

**2.29 Tenant reach belongs to a fourth role, used only by background ticks.** Part 11 already
moves the staff side's tenant work out of requests: T11F's lifecycle tick (`runLifecycleTick`:
export from a branch, deletion in batches, audit archives), T11E's rollout tick (upgrades in
waves), T11A's `maintainDatedParts`, T11B's isolation probe and T11D's health tick run in the
staff worker (`apps/admin/server/worker.ts`) and the admin cron route, all as `erp_admin` today.
Choice: a new login role `erp_ops` (created by `pnpm db:setup`, local password `erp_ops_local`,
URLs `OPS_PLATFORM_DATABASE_URL`, `OPS_TENANT_DATABASE_URL[_<ID>]`) holds in every tenant
database exactly what `erp_admin` holds there when T12H is built (tables, `tenant_fn` and
`lifecycle` functions and schemas), copied by reading the catalog; on the platform it holds only
`USAGE` on `platform_api` and `EXECUTE` on the functions that `getTenantDb` and the tenant loops
call (`tenant_runtime`, `sweep_tenants`). Every tick and worker path that touches a tenant
database names the role `'ops'`; their platform work stays on `erp_admin`. Then `erp_admin` loses
every privilege in tenant databases, and `assertSafeDbRole('admin')` refuses to start with any
(`tenant-privilege`). The staff API's request handlers reach no tenant database at all. Only the
tick modules (`packages/server-admin/src/lifecycle/`, `fleet/`, `rollouts/`, the worker and the
cron route, and `packages/db/src/`) may name `'ops'` (check `ops-role` in `pnpm check`).
Rejected: a new request table of our own beside T11F's `platform.tenant_operations` (two
queues for one purpose); `SECURITY DEFINER` functions for the staff API (the same reach behind a
thinner door, inside the internet-facing process).

While no worker host exists (T02A's drain stand-in), the admin project's cron route runs the
ticks, so the ops URLs sit in that project's settings too. `docs/HUMAN_TODO.md` says to remove
them there once the worker host runs; the Operations page warns while they are present.

**2.30 What moves to which path.**

| Staff operation that reaches a tenant database during a request | After T12H |
| --- | --- |
| `upgrades.plan`, `apply`, `rollback` (one-off upgrades, kept by T11E for up to 100 tenants) | run by T11E's rollout tick: `apply` creates a rollout of the named tenants with one wave and no observation, `plan` a preview of those tenants, `rollback` T11E's rollback; the procedures keep their inputs, return the rollout id, and the screen waits for it |
| `upgrades.candidates`, template usage of `templates.*`, the configuration summary of `tenants.get` | `platform.tenant_config_state`, reported by the tenant after each publish (`config.state.report`), by the rollout tick after each upgrade or rollback, and filled once by online step `1200` (unless T11E already keeps an equivalent platform table; then that one is used) |
| `tenantConfig.*` | removed from the staff contract; staff change a tenant's configuration under a `write` grant in the client builder |
| `audit.list` (one tenant's audit log, T11A's union) | removed; staff read it under a grant as a member with `manageMembers` (2.28); archived months stay T11F's `lifecycle.archives` downloads |
| anything else T11 or another track added that the planner finds | moved into a tick, or behind a grant |

Export and deletion are already T11F operations; T12H only moves their tenant reads and writes to
`'ops'`. At the end of a staff export the lifecycle tick writes, as `erp_ops`, one tenant change
with event `tenant.exported`, whose handler emails the tenant's admins.

### F12, compliance (T12I)

**2.31 A manifest of the tenant tables that hold a person.** `packages/db/src/tenant-tables.ts`
exports `TENANT_TABLES: Record<string, { person?: { userColumns: string[] } }>`; a test fails when
a table of schema `tenant` has no entry. Erasure of a member (2.33) deletes the rows of tables
with `person` (TF14 adds `user_languages`). Export and deletion keep reading the catalog (T11F).

**2.32 The audit chain is a table of its own, extended by a job.** Decision 025: computed after
the fact, never inside the save. `tenant.audit_chain` holds one entry per audit row and one per
redaction. `meta_hash = sha256(canon([id, at, actor_user_id, actor_staff_id, action, object_kind,
object_id, request_id]))`, `detail_hash = sha256(canon(detail))`, `hash = sha256(prev_hash ||
seq as 8 bytes || kind || meta_hash || detail_hash)`, the first `prev_hash` 32 zero bytes;
`canon` is JSON with keys sorted and no spaces, times as ISO strings with milliseconds. Job
`audit.chain.extend` (every 5 minutes per tenant, 5,000 rows per run, continued) reads T11A's
`AUDIT_LOG_SOURCE` (helper `auditRowsAfter(tx, { afterAt, afterId, limit })` added to
`packages/db/src/logs.ts`, so the `log-tables` check holds), chains rows older than 60 seconds in
`(at, id)` order and also picks up late rows (a row at or before the watermark without an entry).
Job `audit.chain.anchor` (daily) writes the head to `platform.audit_anchors`, which the nightly
copies (item 1.12) carry to write-once storage. Verification (T11F operation kind
`audit_verify`, staff procedure `audit.verify`) replays the chain against the rows, and for months
T11F archived, against the archive files of `platform.retained_archives` read through T11F's
`opsStore()` (their `sha256` is checked first); a redaction entry replaces the expected
`detail_hash` of its audit row from then on. Rejected: a column on the audit tables (frozen §2.3,
and T11A's parts are created by a function from the parent's shape).

**2.33 Erasing one person.** Decision 025's per-record keys need history encrypted from the
first write and a re-encryption when a field is tagged later. Choice: redaction in place by one
narrow function. `tenant_fn.redact_values(p_tenant_id, p_erasure_id, p_type_id, p_record_id, p_field_ids,
p_limit)` (`SECURITY DEFINER`, owner `erp_migrator`, `EXECUTE` for `erp_ops` only) replaces, for
that record and those fields, each `[old, new]` in `record_versions.changes` and in the audit
detail `changes` (both `audit_log` and `audit_log_v2`) by `[{"$erased":true},{"$erased":true}]`,
records each changed audit row in `tenant.audit_redactions`, and returns how many rows it changed
(call again until 0). The append-only grants stay as they are for every app role. Steps of
`privacy.eraseRecord`:

1. The admin (grant `manageMembers`, a fresh sign-in, feature `privacy.requests`, and the right to
   update the record) picks the record; the fields tagged `personal` are proposed, others can be
   added.
2. The record's fields are cleared by the admin's own store `update` (audited, history written,
   search and index entries updated); attachment fields' files are deleted from the object store.
3. A `tenant.erasures` row (`requested`) and event `privacy.erasure.requested`; its handler calls
   `platform_api.tenant_operation_request(p_tenant_id, 'redact', p_user_id)`, which inserts a T11F
   operation of kind `redact` for the tenant unless one is open.
4. The lifecycle tick, as `erp_ops`, takes every `requested` erasure row of that tenant, calls
   `redact_values` until 0 for each, and sets it `done` with counts. The chain job appends
   redaction entries.

Audit months already archived to files by T11F (older than 13 months) keep their values until the
file expires under the retention period; the erasure result names those months, and the privacy
page and the data-processing agreement say so. Rejected: rewriting archive files (their hashes
are the evidence the chain verification relies on).

`privacy.eraseMember` removes the membership (and roles, units, groups, directory rows), deletes
the rows of every manifest table with `person`, writes `tenant.erased_users`; the member's id
stays in records and audit rows, and every display of a person id in `erased_users` reads
"Erased person". The global account is not the tenant's to delete. Documents the law keeps
(posted invoices, part 15) are not erased: a record type with the option `retainOnErasure` is
refused (`legally_retained`).

**2.34 Exporting one person's data** is a job as the requesting admin (their own policy; no
`systemPolicy`): for a record, the record, its history, its links, and the records that point
at it; for a member, their membership, roles, units, groups, staff accesses about them, and the
records whose owner, creator or `user` fields name them (at most 10,000 per type). One JSON file
in the object store (kind `person_export`), downloadable by the requester for 7 days.

**2.35 Tenants lengthen retention themselves.** T11F keeps the periods in
`platform.tenant_retention (closed_keep_days >= 30, audit_keep_years >= 7)`, set by staff on
request. F12 lets tenants do it: `retention.get` and `retention.lengthen` call
`platform_api.retention_get(p_tenant_id)` and `platform_api.retention_lengthen(p_tenant_id,
p_closed_keep_days, p_audit_keep_years, p_user_id)`, which only ever raises a value (a lower one
is ignored; the maximums are 3650 days and 30 years) and writes `reason = 'tenant:<user id>'`.
Shortening back stays a staff action (`lifecycle.setRetention`). Because the function trusts its
caller, SQL injected into the client role could only lengthen a period, never shorten one.
Rejected: a tenant table (the deletion of a closed tenant must read it after the tenant is gone).

## 3. Data

All migrations are additive and pass `pnpm db:migrate` and `pnpm check:migrations`. Every tenant
table starts its key with `tenant_id`, is protected with `tenant_fn.protect` in its file, gets the
default grants of a tenant data table (`docs/HOWTO.md`, "Add a migration") unless said otherwise,
a row factory in `packages/db/test/tenant-rows.ts`, a Drizzle definition in
`packages/db/src/schema/tenant.ts` and isolation cases.

### 3.1 Platform database (`packages/db/migrations/platform/`)

**`1200_staff_roles_data.sql`** (T12A): `staff.roles` gains `name text not null default ''`,
`description text not null default ''`, `version integer not null default 1`, `updated_at
timestamptz not null default now()`, `updated_by uuid`. Inserts `owner` (the permissions of
`STAFF_PERMISSIONS` as written in the file, `staff.manage` included; informative only, 2.2) and
`support` (today's six) with `on conflict (key) do nothing`; then adds `staff.manage` to `owner`
without duplicates; sets `name` of the two rows to `Owner` and `Support` where empty.

**`1201_staff_grants.sql`** (T12G):

```
platform.staff_grants (
  id uuid primary key, tenant_id uuid not null references platform.tenants (id),
  staff_id uuid not null, staff_name text not null, user_id uuid not null,
  level text not null check (level in ('read','write')),
  reason text not null check (length(btrim(reason)) >= 10),
  minutes integer not null check (minutes between 5 and 60),
  status text not null check (status in ('requested','denied','ready','started','ended','expired')),
  requested_at timestamptz not null default now(), approve_by timestamptz,
  decided_at timestamptz, decided_by uuid, decision_sig text,
  started_at timestamptz, ends_at timestamptz, ended_at timestamptz,
  ended_by_kind text check (ended_by_kind in ('staff','tenant','expiry')), ended_by uuid
)
index staff_grants_tenant_idx (tenant_id, requested_at desc); index staff_grants_staff_idx (staff_id, requested_at desc)
platform.tenant_staff_policy (tenant_id uuid primary key references platform.tenants (id),
  require_approval boolean not null, updated_at timestamptz not null default now(),
  updated_by uuid not null, sig text not null)
platform.handoffs: grant_id uuid
auth.session: grant_id uuid
```

`ready` is a grant that needs no approval, or was approved, and has not started; a `ready` grant that needed no approval has `approve_by = requested_at + 24 h` too. Functions
(`platform_api`, both app roles, conventions of tenancy §3, errors `P0001`):

| Function | Returns | Behaviour |
| --- | --- | --- |
| `staff_grant_get(p_grant_id uuid)` | row `id, tenant_id, staff_name, user_id, level, reason, minutes, status, approve_by, started_at, ends_at, ended_at` | First marks the grant `expired` when `started` and past `ends_at`, or `requested` or `ready` and past `approve_by`. No row for an unknown id |
| `staff_grant_list(p_tenant_id uuid, p_before timestamptz, p_limit int)` | rows as above plus `requested_at`, `decided_at` | newest first; `INVALID_LIMIT` outside 1 to 100 |
| `staff_grant_decide(p_grant_id uuid, p_tenant_id uuid, p_user_id uuid, p_approve boolean, p_decided_at timestamptz, p_sig text)` | the row | `requested` and not past `approve_by` becomes `ready` (with `approve_by = p_decided_at + 24 h`) or `denied`; else `GRANT_NOT_PENDING`; another tenant: `GRANT_NOT_FOUND` |
| `staff_grant_end_by_tenant(p_grant_id uuid, p_tenant_id uuid, p_user_id uuid)` | the row | `requested`, `ready` or `started` becomes `ended` (`tenant`); `GRANT_NOT_FOUND` otherwise |
| `staff_policy_set(p_tenant_id uuid, p_require boolean, p_user_id uuid, p_sig text)` | `void` | upsert of `tenant_staff_policy` |
| `staff_policy_get(p_tenant_id uuid)` | row `require_approval, updated_at, updated_by, sig` | no row: none set |

`auth_session_insert` (T01A) accepts `grant_id`; if its body has a column list, it is replaced
with the same signature and the column added.

**`1202_ops.sql`** (T12H): stops with `role erp_ops is missing: run pnpm db:setup` when the role
does not exist.

```
platform.tenant_config_state (tenant_id uuid primary key references platform.tenants (id),
  published_version integer not null, pins jsonb not null, published_at timestamptz,
  reported_at timestamptz not null default now())
```

Grants: `erp_ops`: `USAGE` on `platform_api`; `EXECUTE` on `tenant_runtime`, `sweep_tenants`
and every other `platform_api` function the tenant loops of the ticks call (the step lists them
from the code). Nothing else on the platform: the ticks keep `erp_admin` for platform tables.
Function `tenant_config_report(p_tenant_id uuid, p_version int, p_pins jsonb, p_published_at
timestamptz)` (both app roles; upsert; a lower `published_version` never replaces a higher one).

**`1203_audit_anchors.sql`** (T12I): `platform.audit_anchors (tenant_id uuid not null, day date
not null, seq bigint not null, hash bytea not null, at timestamptz not null default now(), primary
key (tenant_id, day))`; no `UPDATE` or `DELETE` for any app role. T11F's
`platform.tenant_operations` kind check is replaced (`drop constraint`, `add constraint`) by one
that also allows `redact` and `audit_verify`. Functions (`platform_api`, both app roles):
`audit_anchor_put(p_tenant_id uuid, p_day date, p_seq bigint, p_hash bytea)` (insert, `on
conflict do nothing`; also `erp_ops`); `tenant_operation_request(p_tenant_id uuid, p_kind text,
p_user_id uuid)` (only kind `redact`, else `INVALID_KIND`; inserts a `queued` operation with
`reason = 'tenant:<user id>'` unless one of that kind is open for the tenant; returns its id);
`retention_get(p_tenant_id uuid)` (row `closed_keep_days, audit_keep_years`, the defaults 30 and
7 when no row); `retention_lengthen(p_tenant_id uuid, p_closed_keep_days int, p_audit_keep_years
int, p_user_id uuid)` (upsert keeping the greater of the stored and the given value, at most 3650
days and 30 years, `reason = 'tenant:<user id>'`; returns the row).

**`1204_signin_company.sql`** (T12E): `platform_api.signin_sessions_end_method(p_tenant_id uuid,
p_method text)` → integer: deletes the tenant's non-support sessions whose `methods` contain
`p_method`. If T01A's adapter has no function to insert a user with `email_verified = true`, this
file adds `auth_user_insert_verified(p_row jsonb)` in T01A's form.

### 3.2 Tenant database (`packages/db/migrations/tenant/`)

**`1200_org_units.sql`** (T12B):

```
tenant.org_units (tenant_id uuid not null, id uuid not null, parent_id uuid,
  kind text not null, code text, name jsonb not null, archived_at timestamptz,
  version integer not null default 1, created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), primary key (tenant_id, id))
  unique index org_units_code_key (tenant_id, code) where code is not null
  index org_units_parent_idx (tenant_id, parent_id)
tenant.org_unit_closure (tenant_id uuid not null, ancestor_id uuid not null,
  descendant_id uuid not null, depth integer not null,
  primary key (tenant_id, ancestor_id, descendant_id))
  index org_unit_closure_desc_idx (tenant_id, descendant_id)
tenant.user_org_units (tenant_id uuid not null, user_id uuid not null, org_unit_id uuid not null,
  is_primary boolean not null default false, include_below boolean not null default true,
  primary key (tenant_id, user_id, org_unit_id))
  unique index user_org_units_primary_key (tenant_id, user_id) where is_primary
  index user_org_units_unit_idx (tenant_id, org_unit_id)
tenant.user_groups (tenant_id uuid not null, id uuid not null, key text not null,
  name jsonb not null, archived_at timestamptz, version integer not null default 1,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  primary key (tenant_id, id)); unique index user_groups_key (tenant_id, key)
tenant.user_group_members (tenant_id uuid not null, group_id uuid not null, user_id uuid not null,
  primary key (tenant_id, group_id, user_id)); index user_group_members_user_idx (tenant_id, user_id)
```

No foreign keys between tenant tables are added (the MVP has none; ids are checked in code).

**`1210_signin_company.sql`** (T12E):

```
tenant.sso_domains (tenant_id, domain text, token text not null, verified_at timestamptz,
  last_checked_at timestamptz, created_at default now(), primary key (tenant_id, domain))
tenant.sso_connections (tenant_id, id uuid, protocol text not null check (protocol in ('oidc','saml')),
  name text not null, status text not null default 'draft' check (status in ('draft','active','disabled')),
  oidc_issuer text, oidc_client_id text, oidc_client_secret bytea,
  oidc_company_only boolean not null default false, -- added by 1221_sso_company_only.sql
  saml_entity_id text, saml_sso_url text, saml_certificates text[],
  claim_map jsonb not null default '{}', jit boolean not null default true,
  default_role_ids uuid[] not null default '{}', version integer not null default 1,
  created_at, updated_at, primary key (tenant_id, id))
tenant.sso_identities (tenant_id, connection_id uuid, subject text, user_id uuid not null,
  email text not null, linked_at timestamptz not null default now(), last_sign_in_at timestamptz,
  primary key (tenant_id, connection_id, subject)); index (tenant_id, user_id)
tenant.sso_link_codes (tenant_id, id uuid, connection_id uuid not null, subject text not null,
  user_id uuid not null, code_hash text not null, attempts integer not null default 0,
  expires_at timestamptz not null, primary key (tenant_id, id))
tenant.sso_replay (tenant_id, assertion_id text, expires_at timestamptz not null,
  primary key (tenant_id, assertion_id))
tenant.scim_tokens (tenant_id, id uuid, name text not null, token_hash text not null,
  created_at, created_by uuid, last_used_at timestamptz, revoked_at timestamptz,
  primary key (tenant_id, id)); unique index (tenant_id, token_hash)
tenant.directory_users (tenant_id, id uuid, user_id uuid not null, external_id text,
  user_name text not null, active boolean not null default true, given_name text,
  family_name text, display_name text, version integer not null default 1, created_at, updated_at,
  primary key (tenant_id, id)); unique index (tenant_id, user_id); index (tenant_id, user_name)
tenant.directory_groups (tenant_id, id uuid, external_id text, display_name text not null,
  version integer not null default 1, created_at, updated_at, primary key (tenant_id, id))
tenant.directory_group_members (tenant_id, group_id uuid, directory_user_id uuid,
  primary key (tenant_id, group_id, directory_user_id))
tenant.directory_group_map (tenant_id, group_id uuid, target_kind text not null
  check (target_kind in ('role','org_unit','user_group')), target_id uuid not null,
  primary key (tenant_id, group_id, target_kind, target_id))
tenant.signin_policy: sso_required boolean not null default false, break_glass_user_id uuid
```

`oidc_client_secret` is sealed with `sealTenantSecret(tenantId, text)`
(`packages/server/src/secrets/box.ts`: AES-256-GCM, key HKDF-SHA256 of `TENANT_SECRET_KEY` with
the tenant id as salt; output `version byte || iv || ciphertext || tag`). If part 8 already
built a sealing helper for connector secrets when this track is planned, that one is used and
this file is not written. SAML certificates are public; no private key is stored (requests are
not signed; see 9.1, S9).

**`1215_network_policy.sql`** (T12F): `tenant.network_policy (tenant_id uuid primary key,
cidrs text[] not null, version integer not null default 1, updated_at timestamptz not null default
now(), updated_by uuid)`.

**`1220_staff_access.sql`** (T12G): `tenant.staff_access` gains `grant_id uuid`, `reason text`,
`level text` (null on rows from before). `grant select on tenant.audit_log to erp_client`.

**`1230_ops_reach.sql`** (T12H), in every tenant database, stops when `erp_ops` is missing. A
`do` block reads the catalog and grants `erp_ops` every privilege `erp_admin` holds on a schema,
table, sequence or function of the schemas `tenant`, `tenant_fn` and `lifecycle` (whatever
earlier parts added, T11A's and T11F's owner functions included), and the same default
privileges for new tables of `tenant`. A test compares the two roles' privileges after it.

**`1231_admin_revoke.sql`** (T12H, after every staff path has moved): a `do` block revokes every
privilege of `erp_admin` on those three schemas and their objects, and its default privileges in
`tenant`. Later migrations that create a narrower tenant table or an owner function grant
`erp_ops`, never `erp_admin` (`docs/HOWTO.md`, "Add a migration", gets the line; the test of
`assertSafeDbRole` catches a mistake).

**`1240_audit_chain.sql`** (T12I):

```
tenant.audit_chain (tenant_id, seq bigint, kind text not null check (kind in ('entry','redaction')),
  audit_id uuid not null, audit_at timestamptz not null, meta_hash bytea not null,
  detail_hash bytea not null, prev_hash bytea not null, hash bytea not null,
  chained_at timestamptz not null default now(), primary key (tenant_id, seq))
  index audit_chain_audit_idx (tenant_id, audit_id)
tenant.audit_redactions (tenant_id, audit_id uuid, erasure_id uuid, at timestamptz default now(),
  primary key (tenant_id, audit_id, erasure_id))
```

Both append-only: `revoke all ... from erp_client, erp_ops; grant select, insert ... to
erp_client, erp_ops` (`erp_admin` holds nothing in tenant databases by then).

**`1241_privacy.sql`** (T12I):

```
tenant.erasures (tenant_id, id uuid, kind text check (kind in ('record','member')),
  type_id uuid, record_id uuid, user_id uuid, field_ids uuid[] not null default '{}',
  requested_by uuid not null, requested_at timestamptz not null default now(),
  status text not null default 'requested' check (status in ('requested','redacting','done','failed')),
  counts jsonb, done_at timestamptz, primary key (tenant_id, id))
tenant.erased_users (tenant_id, user_id uuid, erasure_id uuid not null,
  erased_at timestamptz not null default now(), primary key (tenant_id, user_id))
tenant.person_exports (tenant_id, id uuid, requested_by uuid not null, subject jsonb not null,
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  file_id uuid, created_at, done_at, expires_at timestamptz, primary key (tenant_id, id))
tenant_fn.redact_values(p_tenant_id uuid, p_erasure_id uuid, p_type_id uuid, p_record_id uuid,
  p_field_ids uuid[], p_limit integer) returns integer
```

`redact_values` is `SECURITY DEFINER`, `set search_path = pg_catalog, tenant`, sets
`app.tenant_id` for its transaction like `purge_tenant`, writes at most `p_limit` rows per call,
touches only `changes` keys among `p_field_ids` of rows of that record (history: `type_id`,
`record_id`; audit, in `audit_log` and `audit_log_v2`: `object_kind = 'record'`, `object_id =
p_record_id::text`), skips values already erased, inserts `audit_redactions` with
`p_erasure_id`, and is executable by `erp_ops` only.

### 3.3 Online steps (`packages/db/online/`)

- **`1200_tenant_config_state.ts`** (T12H): for each tenant (`forEachTenant`, resumable), reads
  the published version and pins as the migrator and calls `tenant_config_report`. A second run
  changes nothing (a lower version never replaces a higher one).

No other online step: org units, groups, connections, grants, chain entries and settings start
empty; the chain job starts from the oldest audit row by itself (it is resumable by design).

### 3.4 What happens to existing tenants

Nothing is lost or converted. Roles keep their meaning: no stored role names a variable, `via`,
a tag rule or `actions`, and an absent `export` equals `read`. Users keep their roles (the cap
only goes away). Policies without the new columns read as before (`sso_required` false). Staff
access rows from before keep null `grant_id`. Every staff role keeps its permissions; `owner`
gains `staff.manage`. The audit log is untouched; its chain is built behind it. Staff lose the
tenant-configuration and audit screens of the admin app (replaced by grants, 2.30) on the day
T12H is merged.

## 4. Server and API, client

Every procedure names a feature key and `effect` (T01A), checks its grant through `ctx.grants`
(T04), and writes through `commitChange`. Every new feature key starts off.

### 4.1 Feature keys (`packages/config/src/features.ts`)

| Key | Track | Gates |
| --- | --- | --- |
| `org.units` | T12B | `org.*` procedures and pages |
| `access.rules` | T12C | the builder's scope picker, link rules and the `orgUnit` field type in the builder (the store applies what is published whatever the key, as part 14 D14) |
| `access.tags` | T12D | tags and tag rules in the builder |
| `access.explain` | T12D | `access.explain` and its page |
| `signin.sso` | T12E | connections, domains, the SSO routes |
| `signin.scim` | T12E | SCIM tokens and `/scim/v2/*` |
| `signin.network` | T12F | the allow-list |
| `staffaccess.approval` | T12G | "require approval" |
| `audit.log` | T12G | `audit.list`, the export route, the page |
| `privacy.requests` | T12I | erasure and person export |
| `privacy.retention` | T12I | retention settings |

Fair-use limit keys (plan limits, staff overrides): `org.unitsMax` 10000, `org.groupsMax` 1000,
`org.unitsPerUser` 50, `roles.perUser` 200.

### 4.2 Staff side (T12A, T12G, T12H; the four staff packages only)

Staff permissions added to `STAFF_PERMISSIONS`: `staff.manage` (T12A, owner), `grants.open` (T12G,
owner and support), `grants.write` (T12G, owner), `audit.verify` (T12I, owner).

| Procedure | Permission | Input → output |
| --- | --- | --- |
| `staffRoles.list` | `staff.manage` | `{}` → `{ roles: { key, name, description, permissions, version, userCount }[], permissions: StaffPermission[] }` |
| `staffRoles.save` | `staff.manage` | `{ key, name, description?, permissions, version? }` → the role; no `version`: create (`key_taken`); else update (`CONFLICT` on a stale version) |
| `staffRoles.remove` | `staff.manage` | `{ key }` → `{ key }` |
| `staffUsers.list` | `staff.manage` | `{}` → `{ users: { staffId, name, email, roleKey, disabled, twoFactor, createdAt }[] }` |
| `staffUsers.add` | `staff.manage` | `{ email, name, roleKey }` → `{ staffId }` |
| `staffUsers.setRole` | `staff.manage` | `{ staffId, roleKey }` → `{ staffId, roleKey }`; ends that person's staff sessions |
| `staffUsers.setDisabled` | `staff.manage` | `{ staffId, disabled }` → `{ staffId, disabled }`; disabling ends sessions |
| `grants.open` | `grants.open` (+ `grants.write` for `write`) | `{ tenantId, userId, level, reason, minutes }` → `{ grantId, status }` (`requested` or `ready`) |
| `grants.list` | `grants.open` | `{ tenantId?, mine?, cursor? }` → `{ items, nextCursor }` |
| `grants.start` | `grants.open` | `{ grantId }` → `{ url }` (only the opener; `ready`; checks the decision signature where approval applied; `started`, `ends_at = now + minutes`) |
| `grants.end` | `grants.open` | `{ grantId }` → the grant |
| `support.start` | `support.signin` | unchanged input; opens and starts a `read` grant of 60 minutes; `FORBIDDEN` reason `approval_required` when the tenant requires approval |
| `upgrades.plan`, `apply`, `rollback` | `upgrades.run` | unchanged inputs; now return `{ rolloutId }` and run through T11E's rollout tick (2.30); results through T11E's `rollouts.get` and `rollouts.targets` |
| `audit.verify` | `audit.verify` | `{ tenantId }` → `{ operationId }` (a T11F operation of kind `audit_verify`; result through T11F's operation list) (T12I) |

Pages (`apps/admin/src/views/`): `staff/roles.tsx`, `staff/users.tsx` (T12A); `tenants/access.tsx`
(open, list, start, end grants; T12G); the waiting states of the one-off upgrade screens, and
`tenants/configuration.tsx` and `tenants/audit.tsx` becoming a link "Open with an access grant"
(T12H); a "Verify audit chain" button on the tenant page (T12I).

Ticks (T12H): every function of `packages/server-admin/src/lifecycle/`, `fleet/` and `rollouts/`
(part 11) that opens a tenant database passes the role `'ops'`; `snapshotTenantDb` reads a branch
as `erp_ops` (the branch credential is the `erp_ops` password); `maintainDatedParts` and the
isolation probe connect as `erp_ops`. T12I adds the lifecycle tick's handlers for the kinds
`redact` (`lifecycle/redact.ts`) and `audit_verify` (`lifecycle/audit-verify.ts`).

### 4.3 Tenant side

| Procedure (file in `packages/api-contract/src/contract/`) | Grant / effect | Feature |
| --- | --- | --- |
| `org.unitsList` (`org.ts`) | any member / read | `org.units` |
| `org.unitSave` `{ id?, parentId, kind, code?, name, archived?, version? }` | `manageMembers` / write | `org.units` |
| `org.membershipGet` `{ userId }` → `{ units: { orgUnitId, isPrimary, includeBelow }[], groupIds }` | `manageMembers` / read | `org.units` |
| `org.membershipSet` `{ userId, units }` | `manageMembers` / write | `org.units` |
| `org.groupsList`, `org.groupSave`, `org.groupMembersSet` `{ groupId, userIds }` | list: any member; others `manageMembers` | `org.units` |
| `access.explain` (`access.ts`) | `manageMembers` / read | `access.explain` |
| `signin.ssoList`, `ssoSave`, `ssoRemove`, `domainAdd`, `domainCheck`, `domainRemove`, `scimTokens`, `scimTokenCreate` (token shown once), `scimTokenRevoke`, `directoryGroups`, `directoryMapGet`, `directoryMapSet` (`signin-company.ts`) | `manageMembers` + fresh sign-in for writes | `signin.sso` / `signin.scim`; what is saved can be read, checked and removed without them |
| `signin.networkGet`, `signin.networkSet` `{ cidrs, version?, reason? }` | `manageMembers` + fresh sign-in | `signin.network`; a saved list can be read and emptied without it |
| `staffAccess.list` (now with reason, level, grant state), `staffAccess.pending`, `staffAccess.decide` `{ grantId, approve }`, `staffAccess.end` `{ grantId }`, `staffAccess.policyGet`, `staffAccess.policySet` `{ requireApproval }` | `manageMembers`; writes need a fresh sign-in | `core`; `policySet` true needs `staffaccess.approval` |
| `audit.list` `{ cursor?, limit?, from?, to?, actorUserId?, action?, objectKind? }` | `manageMembers` / read | `audit.log` |
| `privacy.eraseRecord` `{ typeId, recordId, fieldIds }`, `privacy.eraseMember` `{ userId }`, `privacy.exportPerson` `{ userId } \| { typeId, recordId }`, `privacy.requests`, `privacy.download` `{ exportId }` | `manageMembers` + fresh sign-in for the first three | `privacy.requests` |
| `retention.get` → `{ closedKeepDays, auditKeepYears }`, `retention.lengthen` `{ closedKeepDays?, auditKeepYears? }` | `manageMembers` (+ fresh sign-in to lengthen) | `privacy.retention` |

Routes: `GET /api/sso/start?connection=<id>&next=<path>`, `GET /api/sso/oidc/callback`, `POST
/api/sso/saml/acs`, `GET /api/sso/saml/metadata/:connectionId`, `POST /api/sso/confirm`
(`packages/server/src/routes/sso.ts`); `/scim/v2/*` (`packages/server/src/routes/scim.ts`, its own
body limit of 1 MB and content type `application/scim+json`); `GET /api/audit/export?from=&to=&format=csv|jsonl`
(`routes/audit-export.ts`, at most 366 days, writes an `audit.export` audit row).

`members.setRoles` gains the delegation check, the `roles.perUser` limit and `directory_managed`.
`me.get` gains nothing; `permissionsVersion` includes the attributes. `members.list` shows units,
groups and "directory-managed".

### 4.4 Jobs and events

Every outbox handler and job gets its isolation case `tenant job on.<key>` (rule after T02A).

| Name | Kind | Track | Does |
| --- | --- | --- | --- |
| `org_unit.changed`, `org_membership.changed`, `user_group.changed` | events | T12B | none handled; they let the change feed (T06A) see them |
| `on.sso.connection.disabled` | handler | T12E | `signin_sessions_end_method(tenant, 'sso')` |
| `sso.domains.recheck` | schedule, daily | T12E | re-checks verified domains; a domain failing for 7 days loses `verified_at` and an email goes to the admins |
| `on.staff_access.requested` | handler | T12G | emails the tenant's admins (`tenantAdmins`) |
| `config.state.report` | job on `config.published` | T12H | `tenant_config_report` for the new version |
| `on.tenant.exported` | handler | T12H | emails the tenant's admins that staff exported the workspace (the event is written by the lifecycle tick at the end of an export) |
| `audit.chain.extend` | schedule, 300 s | T12I | 2.32 |
| `audit.chain.anchor` | schedule, daily | T12I | 2.32 |
| `on.privacy.erasure.requested` | handler | T12I | `tenant_operation_request(tenant, 'redact', user)` |
| `privacy.person.export` | job, `bulk` | T12I | 2.34 |
| `privacy.exports.expire` | schedule, daily | T12I | deletes expired export files and marks rows |

### 4.5 Client (`apps/client`)

Data only through `@erp/blocks` hooks; text from the catalogs; `start`/`end` only.

- `views/settings/organisation.tsx` (tree with add, rename, move by a "Parent" select, archive,
  code, kind), `views/settings/groups.tsx`, a "Units and groups" section in the member page
  (T12B).
- The `orgUnit` field: input (`packages/blocks`, a searchable select over `org.unitsList`,
  archived hidden, indented by depth), display (the unit's name); the builder's field types list
  and the role editor's scope picker: "Everyone's records", "Own records", "My units", "My units
  and below", "My groups", "Records owned by colleagues", "Linked through <reference field>";
  the advanced condition editor accepts the five variables (T12C; files are those T04 left for
  the role editor in `packages/builder/src/`).
- Tags in the field editor; tag rules in the role editor; the explain page
  `views/settings/access-explain.tsx`, opened from a member ("Check access") and from a record's
  menu ("Who can see this?" picks a member) (T12D).
- `views/settings/company-sign-on.tsx` (domains with the TXT record to create, connections with
  the callback addresses of every active host and the SAML metadata link, a "Test" button that
  runs the flow in a new window, SCIM tokens, group mapping), the "Sign in with <name>" buttons on
  the tenant's sign-in page, `views/sso-confirm.tsx` (T12E).
- `views/settings/network.tsx` (T12F).
- `views/settings/staff-access.tsx` (T01A's page) gains reason, level, state, approve, deny, end,
  and the "require approval" switch; `views/settings/audit-log.tsx` with filters and export
  (T12G).
- `views/settings/privacy.tsx` (erase a member, the list of requests, downloads), "Erase personal
  data" and "Export this person's data" in a record's menu, `views/settings/retention.tsx`
  (T12I).

## 5. Isolation, sign-in and permissions

### 5.1 What changes

T12A changes who among staff may do what. T12B adds tenant tables. T12C and T12D change how
rights are computed and handed out. T12E and T12F add ways in and a way to be kept out. T12G
changes how staff enter a tenant and lets tenants read their audit log. T12H takes tenant reach
away from the staff API. T12I adds a function that changes append-only rows. Every one of these
has an independent review that did not see the work (9.2 names the steps).

### 5.2 Attack cases for the isolation suite (K1), by track

- **T12B:** every new table: rows of B invisible to A by table and by procedure; `org.unitSave`
  in A with a `parentId` of B (`unknown_org_unit`); `org.membershipSet` with a unit of B; a group
  of B in `org.groupMembersSet`; a closure row of B never reached by A's queries.
- **T12C:** an `orgUnit` value naming B's unit is refused; role variables never contain B's ids
  (A's user is a member of B too, with other units: A's policy holds only A's); `via` through a
  reference to a record of B reaches nothing (the subquery is tenant-bound); attribute cache keys
  of two tenants never mix.
- **T12D:** `access.explain` for a user of B from A (`NOT_FOUND`); a record id of B; tag rules of
  A's roles never apply to B's schema.
- **T12E:** SSO start in A with B's connection id; an OIDC callback whose state was made on B's
  host; a SAML response for B's connection posted to A's ACS; a replayed assertion; a SCIM token
  of B on A's host (`401`); SCIM `Users` of B not listed in A; a directory in A creating a user
  with B's admin's address (allowed only within A's verified domains, and only A's membership is
  created); a link code of B used in A; `sso_identities` of B invisible.
- **T12F:** A's allow-list never blocks B; a session of B on A's host still `401` first (§6.2).
- **T12G:** a grant for B redeemed on A's host; a grant of A started by a staff member who did
  not open it; a hand-off whose grant ended; a decision for B's grant passed with A's tenant id
  (`GRANT_NOT_FOUND`); a forged signature; a session after the tenant ended the grant (`401`
  within 15 s); `audit.list` in A never returns B's rows; hidden fields cut from audit details;
  a `read` grant cannot write (every write procedure answers `FORBIDDEN`).
- **T12H:** `erp_admin` reads, inserts, updates and deletes on every tenant table and calls
  `purge_tenant`: `42501`; the staff API refuses to start with a tenant privilege; `erp_ops` with
  no tenant set reads nothing, with A set reads no row of B (both databases under
  `pnpm test:split`); a lifecycle operation for A never touches B; `tenant_config_report` is the
  only write the client role can make to the new platform table; `erp_ops` holds nothing on
  `staff`, `auth` or `platform` tables.
- **T12I:** `audit_chain`, `audit_redactions`, `erasures`, `erased_users`, `person_exports` by
  table and procedure; `redact_values` not executable by `erp_client` or `erp_admin`;
  `redact_values` with A's tenant id never changes B's rows; `tenant_operation_request` refuses
  every kind but `redact`, and the `redact` handler acts only on erasure rows of that tenant; a
  person export of A never contains B's records; `retention_lengthen` never lowers a value.

### 5.3 The permission matrix (K2)

The frozen matrix keeps its cases. New cases go into non-frozen suites under
`packages/permissions/test/matrix/` (K2 reads them since T03): `scopes.test.ts` (role sets: "my
units and below" on an `orgUnit` field, "colleagues" on `ownerId`, "via account" link rule, each
pair with the frozen four roles; actions get, list with a filter, update, create, remove, on both
storage settings; the reference model of the suite expands variables and follows links on its
own, without `expandRoleVars` or the store), `tags.test.ts`, `actions.test.ts` (`export`),
`delegation.test.ts` (each covered and uncovered pair is accepted or refused), `grant-read.test.ts`
(the read-only grant policy refuses every write of the matrix).

### 5.4 What each independent reviewer must examine

- **T12A:** that the gate reads only known permissions; the delegation and last-manager rules
  under concurrent edits (two owners demoting each other); that the seed cannot widen an edited
  role; the packaged command's refusal.
- **T12B:** that every write of a closure row keeps the closure exact after moves (a property test
  against a recomputation), and cycles are impossible.
- **T12C:** that no expansion can turn a refused condition into an allowing one; the 10,000 cap
  and chunking; that `via` follows exactly one step and uses the target's read condition of the
  same user; that variables never come from request input; the cache bound.
- **T12D:** `covers` on every rule shape (equal conditions only, removal counts, tag and actions);
  that a publish cannot widen a role the publisher does not cover through any order of draft
  operations; that explain never names what the admin cannot see.
- **T12E:** the SAML checks (signature on the assertion, audience, recipient, `InResponseTo`,
  validity window, replay), the OIDC checks (state, nonce, PKCE, issuer, audience, signature),
  the verified-domain and link rules, that an SSO session is only ever for that tenant, SCIM
  token handling and the deprovisioning bound.
- **T12F:** the trusted address header, IPv6, lock-out protection.
- **T12G:** the signature scheme, the session's grant check, read-only enforcement, that staff
  can no longer sign in to a tenant without a grant, and the audit masking.
- **T12H:** every tenant-database privilege of `erp_admin` gone in every database and moved, no
  more and no less, to `erp_ops`; the `ops-role` check; that no request handler of the staff API
  opens a tenant database; that each moved path does exactly what it did.
- **T12I:** `redact_values` (only named fields of one record of one tenant, nothing else), the
  chain construction and its verifier (the self-test plants each kind of tampering), the erasure
  order (clear first, then redact the history the clearing wrote).

## 6. Frozen contract clauses changed

Each change is made in the step named in the spec, with a `- CONTRACT` line in
`docs/DECISIONS.md` (`pnpm contract:record`) and the step's independent review.

| Track | File | Clause | New wording (summary) | Why |
| --- | --- | --- | --- | --- |
| T12C | `docs/contracts/records.md` | §2 heading, §2.1 | one more type: `orgUnit`, stored as `uuid`, class `id`, operators `eq ne in`, groupable | 2.6 |
| T12C | `docs/contracts/records.md` | §2.2 | "`orgUnit`: the id of an org unit of the tenant, a lower-case UUID string." | 2.6 |
| T12C | `docs/contracts/records.md` | §3.4 | `AccessRule` may carry `via: { field, when? }[]`; allowed rows are those where `when` holds or a branch holds (2.10) | 2.9 |
| T12C | `docs/contracts/records.md` | §6.8, §6.9 | an `orgUnit` value must name a unit of the tenant (`unknown_org_unit`), not archived when newly set (`archived_org_unit`); `orgUnitDefault: 'creator'` fills an empty value on create | 2.6 |
| T12C | `packages/records/test/contract/field-types.test.ts` | `TYPES` | one row `orgUnit: ['uuid', 'id', 'eq ne in', 'g']` | 2.6 |
| T12C | `docs/contracts/configuration.md` | §2.3 | `type` may be `orgUnit`; option `orgUnitDefault` | 2.6 |
| T12C | `docs/contracts/configuration.md` | §2.8 | `when` accepted by `parseRoleCondition`; `via` on actions | 2.7, 2.9 |
| T12C | `docs/contracts/permissions.md` | §1.3, §1.5 | an action may carry `via`; a condition may use the five role variables, replaced by `expandRoleVars` with the user's attributes | 2.7, 2.9 |
| T12C | `docs/contracts/permissions.md` | §2.1, §2.2 | `PolicyUser` may carry `orgUnits`, `orgUnitsBelow`, `groups`, `colleagues`, `primaryOrgUnit`; union with branches as 2.10 | 2.8, 2.10 |
| T12C | `docs/contracts/permissions.md` | §3.2, §4.2, §4.3 | the read and write conditions include the branches | 2.9 |
| T12C | `docs/contracts/permissions.md` | §7.3 | no fixed cap; `out_of_range` above `options.max` | 2.11 |
| T12C | `packages/permissions/test/contract/role-cache.test.ts` | the `USER_ROLES_MAX` case | above `max` given, not above 20 | 2.11 |
| T12D | `docs/contracts/permissions.md` | §1.3, §1.4, §2.2 | `tags`, `tagRules`, `actions` (with `export` equal to `read` when absent); expansion before §2; union of named actions | 2.12, 2.14 |
| T12D | `docs/contracts/permissions.md` | §2.8 | `grantsOf` unchanged; new §2.9 `covers` | 2.13 |
| T12D | `docs/contracts/records.md` | §3.4 | `TypePolicy.actions` | 2.14 |
| T12D | `docs/contracts/configuration.md` | §2.3, §2.8, §3.6 | field `tags`; role `tagRules`, `TypeRule.tags`, `actions`; `toSchemaView` fields carry `tags`; publish refuses `exceeds_own_rights` | 2.12, 2.13 |
| T12E | `docs/contracts/tenancy.md` | §6.1, new §6.7 | a session is also created by company sign-on on a tenant host, `tenant_id` that host's tenant, `methods = ['sso']`; never handed over | 2.17 |
| T12E | `docs/contracts/tenancy.md` | §3, §1.3 | the new function rows; residual risk text | 3.1 |
| T12E | `packages/db/test/contract/client-role.allow.json` | §1.3 | the new functions | 3.1 |
| T12F | `docs/contracts/tenancy.md` | §6.2 | after the tenant check, a tenant's allow-list may refuse with `403 NETWORK_NOT_ALLOWED` | 2.23 |
| T12G | `docs/contracts/tenancy.md` | §1.4, §1.5 | `erp_client`: `SELECT, INSERT` on `audit_log`; never more than that | 2.28 |
| T12G | `docs/contracts/tenancy.md` | §5.3 | "`audit_log` is append-only for both app roles; both can read it; the client serves it only through `audit.list` and the export, cut to visible fields" | 2.28 |
| T12G | `packages/db/test/contract/write-path.test.ts` | §5.3 case "client cannot read" | the client reads rows of its tenant only | 2.28 |
| T12G | `packages/db/test/contract/client-role.allow.json` | §1.4, §3 | `SELECT on tenant.audit_log`; the grant functions | 2.28, 3.1 |
| T12G | `docs/contracts/tenancy.md` | §3 | rows for the six grant functions | 3.1 |
| T12H | `docs/contracts/tenancy.md` | §1 (new role), §1.7, §2.5, §4.1, §4.3 | four login roles; `erp_ops` holds in tenant databases what `erp_admin` held, and on the platform only the listed `platform_api` functions; `erp_admin` holds nothing in tenant databases; `purge_tenant` (and T11F's batch functions) for `erp_ops`; `getTenantDb` role `'ops'`; `assertSafeDbRole('admin')` reason `tenant-privilege` | 2.29 |
| T12H | `docs/contracts/configuration.md` | §7.1, §9.3, §10.7 (as T11E left them) | template upgrades are applied by the rollout tick as `erp_ops` | 2.30 |
| T12H | `packages/server-admin/test/contract/apply-upgrade.test.ts`, `templates.test.ts` | §10.7, §9 | the tenant side runs as `erp_ops` | 2.30 |
| T12H | `packages/db/test/contract/rls-catalog.test.ts`, `client-role.test.ts`, `write-path.test.ts` (only where they pin `erp_admin`'s tenant privileges) | §1.7, §2.5, §5.3 | as above | 2.29 |
| T12I | `docs/contracts/tenancy.md` | §1.5, §2.5, §5.3 | the one exception to append-only: `tenant_fn.redact_values`, `erp_ops` only, values of named fields of one record | 2.33 |
| T12I | `docs/contracts/tenancy.md` | §3 | `audit_anchor_put`, `tenant_operation_request`, `retention_get`, `retention_lengthen` | 3.1 |
| T12I | `packages/db/test/contract/client-role.allow.json` | §3 | the four functions | 3.1 |

T12A and T12B change no frozen file. A step that finds another frozen pin to change records it
the same way and names it in its report.

## 7. What people using the app notice

- **T12A:** staff with `staff.manage` see a Staff screen. Nothing else changes.
- **T12B, T12C, T12D:** nothing until a plan holds the keys. Then: an Organisation page, groups,
  new scope choices and tags in the role editor, a "Check access" page. A tenant admin can no
  longer give a role more than they hold (the build order names this), and can no longer remove a
  role from someone whose rights they do not cover. A user can hold more than 20 roles.
- **T12E:** tenants that switch company sign-on on see a "Sign in with <company>" button;
  people in verified domains confirm their existing account once with a code. With "require
  company sign-on", their other sessions end once (the admin sees the count first). Directory
  changes appear within seconds; a deactivated person is signed out at once.
- **T12F:** a tenant that sets an allow-list blocks access from elsewhere, from the next request.
- **T12G:** staff need a grant with a reason; tenant admins see the reason and level and can end a
  grant; on enterprise plans they approve first. Tenant admins can read and export the audit log.
- **T12H:** one-off upgrades wait a few seconds for the rollout tick; the staff configuration and
  audit screens of a tenant become "Open with an access grant". Tenants are emailed when staff
  export their workspace.
- **T12I:** privacy and retention pages. Nothing changes for others.

Kept small: every tenant-facing change is behind a key that starts off; the release of each
track signs nobody out; the build order's "export, deletion and template upgrades get their own
narrow path first" holds because T12H moves them before it revokes.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

- **Identity providers:** `tools/idp-mock` (T05) gains per-connection OIDC clients, a SAML
  identity provider that signs responses with a test key (`xml-crypto`, MIT, development only),
  and `tools/idp-mock/directory.mjs`, a SCIM client that replays a directory. Line: "Company
  sign-on and SCIM: test once with a real Microsoft Entra ID and Okta tenant (free developer
  tenants) before selling them: `pnpm test:live sso`; also answer E1 in `docs/OPEN_QUESTIONS.md`."
- **DNS:** the TXT check uses the DNS adapter of T01A with its stand-in. No line.
- **Secrets:** `TENANT_SECRET_KEY` (32 random bytes, base64) and `GRANT_DECISION_SECRET` in both
  hosting projects. Line: "Generate and set them; move `TENANT_SECRET_KEY` to a key-management
  service when the first enterprise customer asks (decision 025)."
- **Worker host and ops credentials:** line: "Create the `erp_ops` role on the hosted databases
  (`docs/RUNBOOK.md`), set its URLs on the worker host only; until the worker host exists also on
  the admin project, and remove them there once it runs."
- **First staff owner:** item 7.1 becomes `pnpm staff:owner -- --email … --name …`.
- **Plans:** line: "Decide which plans hold `signin.sso`, `signin.scim`, `signin.network`,
  `staffaccess.approval`, `audit.log`, `privacy.*`, `org.units`, `access.*`" (owner's choice, C6).
- **Vendor details written from memory** (`openid-client` 6, `@node-saml/node-saml` 5, the SCIM
  attributes Entra ID and Okta send, the `x-forwarded-for` behaviour of Vercel): each step checks
  the documentation if it can be reached; otherwise it keeps the stand-in proof and adds a line.

## 9. Tests and measurements

### 9.1 Library facts (T12E's first step, `packages/server/test/sso/sso-library-facts.test.ts`)

Against `tools/idp-mock`: S1 `openid-client` discovers, builds an authorization URL with PKCE and
nonce, and refuses a callback whose state differs; S2 it refuses an ID token with a wrong
audience, issuer, nonce, expired time or a bad signature; S3 it reads `email` and `sub`; S4
`node-saml` validates a signed assertion and returns the `NameID` and attributes; S5 it refuses an
unsigned assertion and a response whose signature wraps another assertion (signature wrapping);
S6 a wrong audience; S7 a wrong recipient; S8 an expired `NotOnOrAfter`; S9 it can run without a
service-provider private key (unsigned requests) and validate `InResponseTo` against an id we
keep; S10 it reports the assertion id for our replay table; S11 both libraries run on Node 22 in
the client API's bundle; S12 both are MIT. A failing fact switches to the fallback named beside
it in the spec (another option of the same library, or our own check around it); the step report
says which.

### 9.2 Suites and KPIs

| Track | Own suites | KPIs |
| --- | --- | --- |
| T12A | `packages/server-admin/test/staff-roles/` (gate, rules, matrix of every procedure × three roles), `tools/staff/test/owner.test.ts`, `e2e/admin/staff-roles.spec.ts` | K4; KA, KB |
| T12B | `packages/permissions/test/org/` (closure property test, cycles, limits), `packages/server/test/procedures/org.test.ts`, `e2e/org-units.spec.ts` | K1, K4, K6; KA, KB |
| T12C | `packages/permissions/test/vars.test.ts`, `matrix/scopes.test.ts`, `packages/records/test/org-unit-field/`, `packages/records/test/via/` (both storage settings) | K1, K2, K3 (not worse; plus a report-only reading with a "my units and below" role), K4, K6 |
| T12D | `matrix/tags.test.ts`, `actions.test.ts`, `delegation.test.ts`, `packages/server/test/procedures/access-explain.test.ts`, `e2e/access-explain.spec.ts` | K1, K2, K3, K6 |
| T12E | library facts, `packages/server/test/sso/` (flows, takeover matrix: KS5), `packages/server/test/scim/` (protocol and deprovisioning bound), `e2e/sso.spec.ts` | K1, K4, K6; KS5 |
| T12F | `packages/server/test/network/` | K1, K4 |
| T12G | `packages/server/test/grants/`, `packages/server-admin/test/grants/`, `packages/server/test/procedures/audit.test.ts`, `matrix/grant-read.test.ts`, `e2e/admin/grants.spec.ts`, `e2e/staff-access.spec.ts` | K1, K2, K4, K6 |
| T12H | `packages/db/test/ops-role.test.ts` (privileges compared, flags), `packages/server-admin/test/reach/` (no request handler opens a tenant database), the part 11 tick tests run as `erp_ops`, the `ops-role` check fixtures | K1 (KS6: 0 tenant-database privileges held by `erp_admin`), K4, K7 |
| T12I | `packages/server/test/audit-chain/` (with a self-test that plants five kinds of tampering: KS7), `packages/server/test/privacy/`, `packages/db/test/redact-values.test.ts`, `packages/db/test/tenant-tables.test.ts`, `e2e/privacy.spec.ts` | K1, K4, K6; KS7 |

K5 (signup) is not touched by any track. K7 is read where a staff screen changed (T12H).

## 10. Interfaces other parts rely on, and assumptions

**For part 16 (inventory and warehouses; branches):**

- `tenant.org_units` with `kind`; `ORG_UNIT_KINDS` in `packages/permissions/src/org.ts`
  includes `warehouse` (a warehouse is a unit; its stock data is part 16's own tables keyed
  `(tenant_id, org_unit_id, …)`); adding a kind is one array entry.
- Field type `orgUnit` with `orgUnitDefault`; `checkOrgUnitValues(tx, type, values, stored?)` and
  `fillDefaultOrgUnit` in `packages/records/src/store/org-units.ts`; `org.unitsList` for pickers.
- Role variables `user.orgUnits`, `user.orgUnitsBelow`, `user.primaryOrgUnit`: "stock of my
  warehouses" is `{ op: 'in', left: { field: <orgUnit field> }, right: [{ var: 'user.orgUnitsBelow' }] }`.
- Named actions `TypeRule.actions` (T12D) for module actions such as `post` or `approve`;
  `store.allows(typeId, action, recordId?)`.
- `getUserAttributes(db, userId)` and the attribute cache, `@erp/permissions/server`.
- A `{branch}` number token (part 14 left it to part 16) reads `org_units.code`.

**For part 19 (staff scripts and the staff workspace):**

- Staff roles are rows of `staff.roles (key, name, description, permissions text[], version,
  updated_at, updated_by)`; `STAFF_PERMISSIONS` is the vocabulary; a new permission is added by a
  migration to `owner` (2.2). The gate's reader is `tableRolePermissions()` with
  `clearStaffRoleCache()`. Part 19 adds its permissions (`scripts.write`, `scripts.publish`,
  `console.layout`) that way and may add a `layout` column to `staff.roles` by its own migration.
- The delegation rule on the staff side: `staffCovers(editorPermissions, permissions)`.
- Access grants: `platform.staff_grants`, `grants.*`; scripts that act in a tenant use a grant-like
  credential of their own (part 19's design); a script never uses `erp_admin` on tenant tables,
  which no longer works. Tenant-side maintenance goes through T11F's `platform.tenant_operations`
  with a new `kind` (its check replaced by a migration) and a handler in the lifecycle tick, which
  opens tenant databases as `'ops'`.
- Staff-only code stays in the four staff packages; the ticks that use `erp_ops` live in `server-admin`.

**For part 20 (portals):**

- Link rules `via` (one step) for "records linked to my company": a portal role reads
  `invoice` where `via: [{ field: <customer reference> }]` and the customer type's read rule
  for that role is `id eq user.<portal company>`: part 20 adds its own role variable through
  `expandRoleVars` (the variable table of 2.7 is one list in `vars.ts`).
- Roles and the delegation rule apply to portal roles unchanged; the network allow-list applies
  to members only (portal users are not members), so part 20 passes `kind: 'portal'` to the check
  and it does nothing.

**For TF14 (languages):** staff permissions are rows (TF14's migration 3400 adds
`translations.read` and `translations.write` as 2.2 says); `TENANT_TABLES` (T12I) gets its two
tables, `user_languages` with `person: { userColumns: ['user_id'] }`, so a member's erasure
(T12I) deletes them.

**For part 13 (device copy, F17):** `SchemaView` fields carry `tags`; a field with any tag is
never written to the device.

**For part 15 (invoicing):** posted documents are kept on erasure; part 15 marks its types with
`retainOnErasure: true` (a record type option it adds), which `privacy.eraseRecord` refuses with
`legally_retained`.

**Shared files.** Within this part: `packages/permissions/src/{contract,policy}.ts` (T12C, then
T12D), `packages/records/src/store/{condition,access,get,write}.ts` (T12C, T12D, T12I),
`packages/server/src/context.ts` (T12C, T12G), `packages/server/src/middleware/session.ts` (T12E
via policy, T12F, T12G), `packages/server/src/procedures/members.ts` (T12B, T12C, T12D, T12E),
`apps/client/src/views/settings/*` (several; each adds its own file and one link),
`packages/api-contract-admin/src/roles.ts` (T12A, T12G, T12I add names), `docs/contracts/*.md`
(each track its own clauses), `packages/config/src/features.ts`, `packages/i18n/locales/*`,
`packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`,
`packages/server/test/isolation-inputs/*` (lines added). Tracks never run at the same time on
the same frozen clause: T12C precedes T12D, and T12E, T12F, T12G change different clauses of
tenancy.md.

**Assumed about parts not built** (the planner checks each against the code):

- T01A: `effect` in the meta, `TENANT_READ_ONLY`, `tenant.staff_access`, `redeemSupport` writing
  it first, `tenantAdmins`, T01A's DNS adapter for custom domains, the function adapter with
  `auth_<table>_<verb>`.
- T02A: the staff worker `apps/admin/server/worker.ts`, its drain route on the admin project,
  schedules (`jobs.schedules`), jobs subscribed to a topic, `ctx.commit`, `again`.
- T03: `ObjectStore`, `signDownload`, `file_objects` kinds, `record_versions`, `record_links`,
  `store.history`, field type `multiReference`.
- T04: `ctx.grants`, `GRANT_KEYS` (seven), `readOnlyPolicy`, format 2 role and field bodies, the
  role editor, `upgrade.ts` with patches.
- T05: `effectivePolicy`, `SIGNIN_FIRST_FACTORS`, `satisfies`, `assertFreshSignIn`, the session
  creation with carried methods, `signin_sessions_end_in_tenant`, `signin_sessions_apply_policy`,
  `tools/idp-mock`.
- T07D: the effective schema knows which fields a computed field reads.
- Part 11 (`docs/design/part-11.md`, written at the same time; read for this design): T11A's
  `tenant.audit_log_v2`, `AUDIT_LOG_SOURCE`, `logs.ts` and the `log-tables` check; T11E's rollouts
  (`applyUpgrade` per target in the rollout tick; one-off `upgrades.*` kept for up to 100
  tenants); T11F's `platform.tenant_operations` (kinds `delete`, `export`), `runLifecycleTick`,
  `opsStore()`, `platform.retained_archives`, `platform.tenant_retention`, `snapshotTenantDb`,
  `purge_tenant_batch`; T11B's isolation probe and T11D's health tick, all as `erp_admin` on tenant
  databases. If a detail differs in the code, T12G, T12H and T12I follow the code.

## 11. Corrections

- **Split.** `autobuild/tracks.json` has one track T12 (F10, F12), 21 steps, needs T03, T05, T04.
  The work is nine tracks and about 130 steps, because F10 and F12 are each several independent
  pieces and two of them need nothing that is not merged:

  | Track | Name | Needs | Steps |
  | --- | --- | --- | ---: |
  | T12A | Staff roles as data | — | 11 |
  | T12B | Org units and groups | — | 10 |
  | T12C | Rules by unit, group and link; roles without a cap | T01B, T03, T04, T12B | 19 |
  | T12D | Field tags, the delegation rule, named actions, the explain page | T07D, T12C | 16 |
  | T12E | Company sign-on and directory provisioning | T05, T12B | 22 |
  | T12F | Network allow-lists | T05 | 7 |
  | T12G | Staff access grants and the tenant's audit log | T01A, T04, T05, T11A, T12A | 17 |
  | T12H | The staff API loses its reach into tenant data | T11E, T11F, T12G | 13 |
  | T12I | Audit chain, erasure and export of one person, retention | T12D, T12H | 17 |

  T12A and T12B start today. Why the needs: T12C builds the `orgUnit` type on T03's field types
  and T01B's index types, and the role editor and `ctx.grants` on T04; T12D's tags pass through
  computed fields (T07D); T12E maps directory groups to T12B's units and groups and builds on
  T05's policy and sessions; T12G needs T01A's staff access rows and `effect`, T04's
  `readOnlyPolicy`, T05's session limits, T11A's dated audit table (the tenant reads it) and
  T12A's permission rows; T12H must come after every part 11 track that reaches tenant databases
  from the staff side (T11E, T11F, and through them T11A to T11D, T02A, T03, T04) and after the
  grants (T12G), because it moves all of that reach and then revokes it; T12I needs the `personal`
  tag (T12D) and the ops role with T11F's operations, archives and retention table (T12H brings
  them).
- **Shared with part 11.** T12A changes how staff permissions are stored while T11B to T11F add
  four names: those tracks need no migration for `owner` (2.2) and add a migration line only for
  `support` (`credits.read`, `fleet.read`, `alerts.manage`) once T12A is merged. T12H edits T11's
  tick modules (one role name per call site); T12I adds two operation kinds and their handlers to
  T11F's lifecycle tick. Part 11's design says T19 needs T11C to T11F; this part adds T12A and
  T12H.
- **Needs of later tracks.** T16 needs `T12C` (not "T12"). T19 needs `T12A` and `T12H` (besides
  part 11's). T20 needs `T12C` (and T06C, as written). TF14 needs `T12A` and `T12I` in place of
  `T12`.
- **Size.** The build order's 8.5 / 7.8 thousand lines and 21 steps cover about half: the SCIM
  server, the move of the staff side's reach, the audit chain and the explain page were not counted. About 16 thousand
  lines of code and 13 thousand of tests.
- **Roadmap, F10:** "Labels on sensitive fields … keep them off the device" is met by `tags` in
  `SchemaView` for part 13 to use; the device side is part 13's. "Finer-grained rights" is met by
  named actions with `export` first (2.14).
- **Roadmap, F12 and decision 025:** erasure is by redaction in place through one narrow function,
  not per-record keys (2.33); decision 014's tenant-only identities are replaced by "verified
  domains only" (2.17); decision 011/012's staff principal with a role is replaced by "a member to
  act as, plus a level" (2.24).
- **`docs/plan/BUILD_ORDER.md`, part 12 row:** "Needs first: F1, F2, F11" should read "F1, F2,
  F9, F11, S2, and S5 with S8 (part 11) for its last two pieces". Its "What interrupts" row should add: staff
  configuration and audit screens of a tenant move behind grants.
- **`autobuild/audit/code-facts-and-contracts.md`:** F10 also changes records §2.1, §2.2, §3.4,
  §6.8, configuration §2.3, §2.8, §3.6 and the field-types test; F12 also changes tenancy §1.4,
  §1.5, §4.3, §6.1, §6.2, §6.7 and the write-path test, and adds a fourth login role.
