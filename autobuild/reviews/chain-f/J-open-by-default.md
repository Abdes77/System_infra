# Review J: open by default

A search of main `5353a068b` for the pattern behind F-A3 of review A
(`autobuild/reviews/chain-f/A-isolation.md`): a place where an absent entry is the widest value,
or where an unknown or failed read is taken as allowed. By reading and by pure runs only: no
database, no vitest, no product file, no test and no git state changed. The two scripts are in
`/tmp/claude-0/s/418002599696/scratchpad/review-j/` (`j1-upgrade-tag.ts`, `j2-defaults.mts`).

For each place the questions were: what does an absent entry mean, who can make it absent
without saying "open this" (an upgrade, a restore, a delete, a rollback, a plan change, a
deployment that lacks a variable), and does that open something.

Result: 28 places looked at. **2 new proven findings, both low** (J-1, J-2). **3 places open
by design whose effect a run shows** and that nobody is told about when it happens (J-3, J-4,
J-5): they are decisions for the owner, not defects of the code. F-A3 of review A is the same
pattern and is not repeated. 12 more places are open by design and say so where they are
edited. 11 places fail closed.

## 1. How the search was made

- Idioms, over `packages/*/src`, `apps/*/src`, `templates/*/src` without tests: `!== false`
  (26 lines), `?? true` (13), `=== undefined) return true` (12), `allow: true` (39),
  `Infinity` (7), and the comments that say "absent / null / empty / without ...: every, all,
  any, everyone" (41). Every line was read; the ones about access are in the tables below.
- The checks that are skipped when a feature key is off (16 lines).
- The `catch` blocks of the files on the way of a request to its rights: `middleware/*.ts`,
  `network-policy.ts`, `context.ts`, `role-access.ts`, `delegation.ts`, `staff-access.ts`,
  `tenant-admins.ts`, `portal/access.ts`, `auth/index.ts` (14 blocks).
- By area, the function that decides: `buildAccessPolicy`, `expandTagRules`, `namedRule`
  (`packages/permissions/src`), `ruleOf` and `allows` of the record store
  (`packages/records/src/store/actions.ts`), `rolesOf` and `resolve.ts` of
  `packages/config/src`, `roleDelegationIssues`, the rpc gate
  (`packages/server/src/middleware/rpc.ts`), `allowance.ts`, `effectivePolicy`,
  `networkRefuses`, `fairUseOf`, `quotaLimit`, `withKeyAccess`, the webhook payload,
  `dataSourceKept`, the offline settings, the inbox AI settings, the restore kinds of every
  tenant table (`packages/db/src/tenant-tables.ts`).

## 2. Proven findings

### J-1 (low): a template upgrade can take away the tag a tenant's rule hides by, and says nothing

- **Where.** `packages/permissions/src/tags.ts:91-123` (`expandTagRules`: "An unknown tag ...
  changes nothing"), `packages/config/src/diff.ts` (`planUpgrade`),
  `packages/server-admin/src/config/upgrade-check.ts` (the check of an upgrade looks at
  workflows only: "An upgrade has no author").
- **Scenario.** A template field carries the tag `pii`. A tenant gives one of its roles the tag
  rule `pii: hidden` (the way the design recommends for hiding a class of fields). A later
  template version takes the tag off the field, or renames it. The tenant changed nothing of
  the field, so the merge has no unit to show; the tenant's role is unchanged as stored. After
  the upgrade the role sees the field.
- **Who makes the entry absent.** Staff, by publishing a template version; they do not see
  the tenant's own tag rules. The same change made by a tenant's own publisher is judged by the
  publish check (`packages/config/src/delegation-check.ts`, "any change of a field's tags");
  an upgrade is judged by nothing.
- **Proof.** `j1-upgrade-tag.ts`, case A, through `planUpgrade`, `rolesOf` and
  `buildAccessPolicy` on the fixture `packages/config/fixtures/v2/apps-template-v1.json`:
  before `hidden: [subject]`; the plan has no issue and no item for the role; after
  `hidden: []`; `stackIssues` of the result is empty.
- **Smallest repair.** In the plan of an upgrade, compare for each live role of the tenant the
  expanded field access before and after (the comparison the publish check already has,
  `roleDefChanged` with both schemas) and report a role that reads or writes more as an item
  staff must accept, per tenant. It touches permissions: independent review.
- **Related, by design.** Case B of the same script: when a template replaces a field by a
  new one, a tenant's entry `fields: { <old id>: hidden }` stays on the old id without an
  issue and the new field is visible. A new field is visible to every role that reads its type
  (`packages/permissions/src/contract.ts:62`); only a tag rule covers fields that do not exist
  yet.

### J-2 (low): a limit of 0 is "no limit" for three quotas and "the default" for the others

- **Where.** `packages/config/src/fair-use.ts:64-92` and
  `packages/server/src/limits/quota.ts:73-86` (a value counts only when it is a whole number
  above zero); `packages/server-admin/src/procedures/plans.ts:270` and `overrides.ts:294`
  (refuse only a value below 0).
- **Scenario.** Staff set `ai.tokens_month`, `records.count` or `storage.bytes` to 0 for a
  plan, a trial or one tenant, to switch the thing off. 0 is stored and read as "no quota":
  unlimited. For `api.keys_max`, `api.calls_month`, `webhooks.deliveries_month`,
  `imports.schedules`, `rate.*` a 0 gives the default (10 keys, 100,000 calls, ...). Other
  limits read 0 as nothing allowed (`aiRequests`, `seats`, a trial's `email.external`), so the
  same input means opposite things by key. `docs/RUNBOOK.md:2194-2197` says "a whole number
  above zero"; the two procedures do not hold staff to it.
- **Proof.** `j2-defaults.mts`: `quotaLimit` of the three keys at 0 is `null`, at 1 is 1;
  `fairUseOf` at 0 gives 10, 100,000, 50,000 and 300.
- **Smallest repair.** Refuse 0 in the two staff procedures for the keys of `FAIR_USE`
  (`out_of_range`), or read 0 as "nothing" for the three quotas. No tenant data is opened; it
  is cost.

## 3. Open by design, with an effect nobody is told about (for the owner)

### J-3: the saved sign-in policy and the network list stop counting when the key leaves the plan

- **Where.** `packages/server/src/auth/signin-policy.ts:106-163` ("the row only counts with
  `signin.policy`"), `packages/server/src/network-policy.ts:82-87` ("tenants without the
  feature are never refused").
- **Who makes the key absent.** A change of plan by the workspace's billing user
  (`billing.change`), a plan edited by staff, an override taken off. Not a trial and not an
  unpaid bill for the network list: `allowance.ts` keeps `signin.network` in both, on purpose
  ("must not open a workspace to every network"). The sign-in policy reads the plan's keys
  without the billing state, so those two do not touch it either.
- **Effect, run in `j2-defaults.mts`.** A workspace with passkey only, second factor required,
  15 minutes idle, 8 hours at most and company sign-on required: on a plan without
  `signin.policy` it accepts the emailed code, password and passkey, the second factor is
  optional, idle is 12 hours, the longest session 90 days, company sign-on is not required. On
  a plan without `signin.network` no address is refused. Nothing warns the admins who set the
  policy; the rows stay stored and count again when the key returns.
- **Also in that run.** With the key, on a deployment whose `SIGNIN_METHODS` holds neither
  `totp` nor `passkey`, "required" becomes "optional" and a policy of passkey only falls back
  to the emailed code. The runbook warns about removing `totp`; a project that lacks the
  variable is silent.
- **For the owner.** The other restriction-like keys were decided the other way: `access.rules`
  ("what is published applies whatever the key"). A like rule here would be: a saved policy
  and a saved list keep applying without the key; only editing them needs it.

### J-4: a rule with `not` over a member's groups or org units reads everything for a member in none

- **Where.** `packages/permissions/src/vars.ts:310-346` ("an absent list is empty, an absent
  id null"); the risk is written down for service roles (`service.ts:57-62`, "under a `not`
  an empty list allows every record") and for unusable attributes (`policy.ts:55-62`).
- **Who makes the list empty.** An admin who takes a member out of every group or org unit,
  the directory feed, the delete of a group, a tenant restore (`user_groups`,
  `user_group_members`, `user_org_units` are rewound).
- **Effect, run in `j2-defaults.mts`.** A read rule `not (ownerId in user.groups)`: for a
  member of one group the condition stays; for a member of no group it becomes `not (or [])`,
  true for every record.
- **For the owner.** It is the documented meaning of the expression. A hint in the role
  editor for `not` over a list variable would cost little.

### J-5: a tenant restore puts the role definitions back while keys, portal users and endpoints stay

- **Where.** `packages/db/src/tenant-tables.ts`: `config_versions` and `config_state` are
  `restore`; `api_keys`, `portal_users`, `portal_sessions`, `webhook_endpoints` are `keep`.
- **Effect, by reading only (no run without a database).** A role narrowed after the restore
  point is wide again after the restore, for every member, API key, portal user and webhook
  endpoint that holds it. The report's `access` part lists the members whose assignments
  change (`packages/server-admin/src/restore/count.ts:15-18`), not the roles whose rules do.
- **What is right already.** The security settings themselves are never rewound
  (`signin_policy`, `network_policy`, SSO, SCIM tokens, API keys, `offline_settings`,
  `device_settings` are all `keep`), and a key whose role no longer exists is refused
  (`role_gone`).

## 4. Open by design and said where it is edited

| Place | Absent means | Who can make it absent | Opens |
| --- | --- | --- | --- |
| `TypeRule.fields`, `tags`, role `tagRules` (`permissions/src/contract.ts:57-78`) | the field is visible and editable | the role's editor; an upgrade with the choice `drop` (F-A3); a template that drops a tag (J-1) | yes, see F-A3 and J-1 |
| `actions.export` (`policy.ts:255-267`, `records/src/store/actions.ts:31-47`) | as `read` | the role's editor; F-A3 | export of what is read anyway |
| several roles of one member (`policy.ts:326-334`) | hidden only when every reading role hides it | an admin who gives a second role | by design: roles add up; the publish check judges role changes, an assignment is judged by the delegation rule |
| `roles` of a page, navigation item, view, block (`config/src/resolve.ts:81-90`) | every member; nobody of the portal | the builder (unticking the last role writes no list); the list merges as one unit, so no merge empties it by halves | what is drawn only; records stay under the policy |
| `roles` of a data source (`resolve.ts:663-674`) | every member of a tenant with `datasources.core` | the same | rows of an outside system: this list is the only gate, so it deserves the same care as a role rule |
| role `audience` (`format/stack.ts:225-229`) | a member role | nobody afterwards: the audience is permanent | no |
| webhook endpoint `recordTypes` null (`webhooks/store.ts:230`) | every type its role reads | the endpoint's editor | no more than the role |
| offline `roleIds` null, `filter` null (`offline/settings.ts:56-67`) | every member; every readable record | the settings' editor; a deleted role leaves a list that matches nobody | no more than the member reads |
| billing policy `readonlyFeatures` null (`allowance.ts:60-70`) | every feature stays on while unpaid | staff | by design |
| limits mode absent (`limits/mode.ts:13-20`) | `observe`: nothing is refused | a deployment without `LIMITS_ENFORCE=1` | cost; the owner's recorded step (`docs/HUMAN_TODO.md` 12.T06C-5) |
| quota key absent (`fair-use.ts`) | no quota for records, storage and AI tokens | a plan without the key | cost; J-2 for the value 0 |
| company sign-on `jit` absent (`sso/connections.ts:357`) | first sign-on makes a member with the connection's default roles | the connection's editor | by design, seat limit and directory rules apply |

## 5. Places that fail closed

- A record type without a rule, an absent action, a malformed `via`, a refused condition, a
  malformed `actions` map, an unexpanded or malformed tag rule: nothing (`policy.ts`).
- A policy without an entry for a type: nothing, unless it is the system policy, whose
  importers are a fixed list (`records/src/system.ts`).
- A feature key that is absent: the procedure is not found (`rpc.ts:291`). New keys start off.
- A tenant without a configuration: empty access, no grant (`context.ts:260-263`,
  `portal/access.ts:67-70`). A tenant state that cannot be read: not found.
- An API key whose role is gone: refused. A webhook endpoint whose role is gone: paused.
- The portal: a page or view without `roles` is not given, features are cut to the portal's.
- The inbox AI with a broken stored setting: off.
- An origin that cannot be parsed: foreign. A billing webhook without a secret: refused.
- The hidden-field rule of workflows: a type without an entry is hidden (`publish-check.ts:96-105`).
- A rollback: the same publish check as a publish (`procedures/builder.ts:404-416`).
- A copied role keeps its tag rules and audience (`builder/src/roles-editor/copy.ts:76-84`).

## 6. Not looked at

- The 1,300 `catch` blocks outside the files named in section 1, and the 385 `return true`
  lines, were not read one by one.
- The browser side (what the builder and the client draw), the staff application, the ad and
  intake packages, the money and tax packages.
- J-5 and the restore of group memberships were read, not run: they need a database.
- The `tags` case of F-A3 and the role editor's handling of a stale field id were not run.
- Whether the plan picker warns before a plan change that drops `signin.policy` or
  `signin.network` (browser code).
