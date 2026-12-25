# Spec of track T20B: portal roles and data

Part 20 of `docs/plan/BUILD_ORDER.md`, work group V2 of `docs/plan/ROADMAP.md`: the second of
five tracks. Portal users hold portal roles and see the tenant's own pages, blocks and records
through the same runtime and the same permission engine: "invoices whose customer is my
company". The design is `docs/design/part-20.md` (sections 2.9 to 2.17, 4.3 to 4.5, 4.7, 4.8,
5, 6, 9, 10); it holds the exact names. Step ids `T20BS01` to `T20BS11`, some with a letter
("Step outline"). No migration, no online
step. Branch `claude/final-build-t20b`.

Words: a *portal role* is a role of the tenant's configuration with `audience: 'portal'`; a
*member role* is any other role. The *linked record* is the record a portal user stands for
(`portal_users.record_id`); role conditions reach it through the role variable
`user.portalRecord`. *Deny by default*: in the portal, a page or a navigation item shows only
when its `roles` name a portal role the person holds.

## Where the track starts

Merged before it: T20A (the portal API `createPortalApp`, `PortalContext` with `config`,
`schema`, `policy`, `store` still null, `portalContract` with `portal.me` and
`portal.profileSet`, `tenant.portal_users.role_ids` unused so far, `portalUsers.*` without
`roleIds`, `apps/portal` with sign-in and an empty home, the settings page
`apps/client/src/views/settings/portal.tsx`), and T12D with what it brings: T12C (role variables
in `packages/permissions/src/vars.ts`, `expandRoleVars`, `PolicyUser` attributes, link rules
`via`, the scope picker of the role editor, `permissionsVersion` with an attribute hash), T04
(configuration format 2, `homePageId`, `order`, `roles` on block nodes, `readOnlyPolicy`,
`brandingOf`, the resolved-configuration cache, the role editor in
`packages/builder/src/roles-editor/`), T03 (`files.info`, `files.download`, `signDownload`), and
T12D's own `covers` (`packages/permissions/src/delegation.ts`), `expandTagRules`, named actions
with `export`, `store.allows`. The planner compares design section 10 ("Assumed about parts not
built") with the code first; where a name differs, the code on `main` is right.

What is true before it: every role is a member role; `resolveConfig(input, roles, user)` keeps a
page or a navigation item without `roles` for everyone; `loadAccess` builds a member's policy from
`tenant.user_roles`; the portal shows no data.

## Requirements

- **Q20.19 Audience on roles.** `RoleBody.audience?: 'members' | 'portal'` in `packages/config`
  (format and body check); refused at `objects.<id>`: `portal_role_grant` (a portal role with a
  `true` grant) and `audience_changed` (the audience differs from the published body, or from the
  layer below for an override), by `builder.draftApply` and by publish; templates and upgrades
  carry the member unchanged. `isPortalRole(body)` and `PORTAL_BLOCK_FEATURES` in the new
  `packages/config/src/portal.ts`.
- **Q20.20 Members never hold portal roles.** `resolveConfig` with the default audience leaves
  portal roles out of the held roles, and so does every policy built for a member (`loadAccess`
  and whatever T12C/T12D route roles through); a portal role id in `tenant.user_roles` gives a
  member nothing, wherever raw role ids are compared (`workflows.start` included). `members.setRoles` and `members.invite` refuse a portal role
  (`{ path: 'roleIds', code: 'portal_role' }`). A workflow that runs as a portal role is refused with the
  existing code `missing_ref` by `workflows.check` and at publish. A copied portal role stays one.
- **Q20.21 Portal resolution, deny by default.** `resolveConfig(input, roles, user, { audience:
  'portal' })` as design 2.12: held roles are the live portal roles among `roles`; a page or a
  navigation item (a group included) without `roles` naming a held role is dropped; a view without such a role is dropped too; block nodes as
  part 4; `homePageId` as part 4; `roles` of the result lists the held roles only. Equal inputs
  give deep-equal results; a test proves the default audience gives today's result for every
  fixture of `packages/config/fixtures`, against a golden file written by the unchanged code.
- **Q20.22 The variable `user.portalRecord`.** `ROLE_VARIABLES` gains it (a scalar, where
  `user.primaryOrgUnit` may stand; null makes its comparison false); `PolicyUser.portalRecord`;
  `parseRoleCondition` accepts it; rows in `packages/permissions/test/vars.test.ts` (set, null,
  inside `not`, on the left of `in`, as an entry of `in`: it stands wherever `user.primaryOrgUnit` does).
  `covers`: a target rule that names it, and each rule with `via` of such a target or of a portal role, is held only
  by an actor rule with neither `when` nor `via`. With the feature `portal` on, a portal role may use role variables and `via`
  without `access.rules`; for member roles nothing changes.
- **Q20.23 The portal's access.** `loadPortalAccess` in `packages/config/src/server/portal.ts`
  (design 2.13): published stack only, audience `portal`, the same internal policy path as
  `loadAccess` (tag expansion, variables, `via`), `user = { id, portalRecord }`, the cache key with
  the audience, the configuration judged by one feature set (`portalConfigFeatures`: `core`, the `portal*` keys,
  `PORTAL_BLOCK_FEATURES`, and `views.core` for views). `withPortalAccess(ctx)` in `packages/server/src/portal/access.ts` fills
  `config`, `schema`, `policy`, `store` (actor = the portal user, request id `p-…`) and the
  portal `permissionsVersion` (role ids, configuration version, linked record id,
  `portal_users.version`). Preview headers are never read on a portal host; a member's preview as portal roles is drawn with the audience `portal`. A portal context's
  grants are all false.
- **Q20.24 Portal data procedures.** `portal.config`, `portal.records.list`, `get`, `totals`,
  `labels`, `computed`, `create`, `update`, `remove`, `portal.files.info`, `portal.files.download` as
  design 4.3 (`computed` added; `totals` without `convert`), each one call of `ctx.store` (files: T03's helpers over it, and only
  while the tenant has `files.attachments`); a create at a full `records.count` is `QUOTA_EXCEEDED` without numbers, after the right to
  create was judged; the store's errors map
  as in the member API. `portal.me` now fills `record.label` (through the portal user's own store;
  null when they cannot read it), `configVersion` and `permissionsVersion`; `features` is cut to
  `core`, the `portal*` keys and `PORTAL_BLOCK_FEATURES`. (The bootstrap takes name, logo and
  colours from `brandingOf` since T20A.)
- **Q20.25 Portal roles on portal users.** `portalUsers.invite` and `portalUsers.update` accept
  `roleIds`: live portal roles only (`not_portal_role`), at most the limit `portal.rolesPerUser`
  (default 20, from the tenant's limits; `out_of_range`), each role added or removed covered by
  the caller (`covers`, `exceeds_own_rights`); a new address or any change of the linked record judges the roles kept as if
  they were added and drops every id that is no live portal role; stored in `portal_users.role_ids` sorted, without
  duplicates; a change raises `version`. The chips on the settings page are deferred with the screens.
- **Q20.26 Blocks for the portal.** `BlockDefinition.audiences?: readonly ('members' |
  'portal')[]` in `packages/blocks/src/contract.ts`; the nine standard blocks of design 2.15 declare
  `['members', 'portal']`; `chat`, `calendar` and others keep the default. A test compares the features of
  the blocks whose audiences include `portal` with `PORTAL_BLOCK_FEATURES`. The registry of the
  portal app (`apps/portal/src/registry.ts`) is deferred with the portal app's screens
  (UI_DEFERRED.md, owner 9 December 2026).
- **Q20.27 The portal draws pages.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept
  for the screens built later: `apps/portal/src/runtime-api.ts` (design 2.16: `me.get` from
  `portal.me` in the member shape, `records.*` and the file procedures to `portal.*`, every
  other method rejecting `NOT_FOUND`), `AppRuntime` with the portal registry on `/p/$pageId`
  (drawers and modals as on the client), `/` redirecting to `homePageId`, else the first
  navigation page, else the "nothing shared" text, the navigation of `portal.config` in the
  shell (a top bar that folds into a menu on a narrow screen). No change to `@erp/runtime` or to
  the hooks of `@erp/blocks`.
- **Q20.28 The builder.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: With the feature `portal`: an "Audience" choice when a role is created,
  read-only afterwards; no grants section for a portal role; the scope picker gains "The portal
  user's own record" (`id eq user.portalRecord` on the chosen type) beside "Linked through
  <reference field>"; role pickers of pages, navigation items and block nodes mark portal roles;
  the page and navigation editors say that the portal shows only items naming a portal role.
- **Q20.29 The permission matrix grows.** `packages/permissions/test/matrix/portal.test.ts`
  (design 5.3) with its own reference model, at least 300 cases on both storage settings; K2
  reads it.
- **Q20.30 Isolation.** The T20B cases of design 5.2; the isolation world gains
  `portalRecordId` and `portalRoleId`; every new portal procedure has its case.
- **Q20.31 Large types.** A report-only reading: `node tools/perf/portal-list.mjs` times a portal
  list over one `via` step (invoices of one customer) on the K3 data set; p95 written into the
  step report and `docs/KPI_LOG.md` (target 300 ms); K3 itself not worse than at the start.
- **Q20.32 Frozen clauses.** Each clause of design section 6 marked T20B changed in the step named
  below, with its `- CONTRACT` line and the step's review report.
- **Q20.33 Browser suites.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/portal/data.spec.ts`: two portal users linked to two companies see
  only their own invoices, open one, create a ticket that a member then sees, and never see a
  members-only page; `e2e/builder-portal-roles.spec.ts`: an admin creates a portal role with
  "The portal user's own record" and a link rule, a portal page and navigation item for it,
  publishes, invites; the portal pages in `e2e/a11y/portal.spec.ts`.
- **Q20.34 Documents.** Added lines only: `docs/ARCHITECTURE.md` (§7 and §8: audience, portal
  resolution, `loadPortalAccess`), `docs/BLOCKS.md` (`audiences`), `docs/HOWTO.md` ("make a block
  available in the portal"), `docs/THREAT_MODEL.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the eleven new portal procedures covered; the T20B cases of design 5.2; inside the suite's 240 s (a time-out is red) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the portal suite (at least 300 cases) included; inside the suite's 100 s | `pnpm kpi:k2 --gate` |
| K3, K5, K6, K7 | not worse than at the start; 0 extra statements for a member request of a tenant without portal roles | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KP3 portal matrix | 100 % of at least 300 cases | `pnpm kpi:k2 --gate` |
| KP5 portal size (not measurable in this track: the portal app has no screen and no bundle; deferred with its screens) | gzipped shell at most 250 kB with the runtime; no `@erp/builder` file and no staff marker in `apps/portal/dist` | `pnpm bundle:report -- --app portal`; `pnpm check:markers` |
| KP7 portal list | p95 at most 300 ms over one `via` step on the K3 data set (report only) | `node tools/perf/portal-list.mjs` |
| KA browser suite | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings (existing screens) | the cases of `e2e/a11y` in the run of `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing for members; every existing role stays a member role and every page
shows as before. With the feature `portal`: the role editor offers "Audience: portal" for a new
role, with its own scope choices; pages and menu items can be given to portal roles; the portal
users page gives portal roles. Portal users see the pages and records their portal roles allow,
and nothing a tenant built for its members.

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step (design section 6 has the
wording; a new clause takes the next free number of its section).

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/configuration.md` | §2.8 (audience), §3.6 (`rolesOf` and its audience), §4.2 and §4.4 (`portal_role_grant`, `audience_changed`), §4.5 (`builder.draftApply` refuses both), §5.1 (the option), §5.5, §5.6, §5.7, §5.9, §5.11, new §5.13 "The portal audience" (written as §5.12, renumbered at the merge of main) | T20BS01 |
| `docs/contracts/configuration.md` | §8.3 (a preview as portal roles) | T20BS04 |
| `docs/contracts/permissions.md` | §1.5, §2.1 (`user.portalRecord`), §2.14 (`covers`), new clause of §1 "Portal roles" | T20BS02 |
| `docs/contracts/tenancy.md` | §9 (`seedPortalUser` writes `roleIds`) | T20BS04 |

Expected to pass unchanged: the frozen configuration and permissions tests (the default
audience changes nothing for a document without `audience`). A needed change is recorded the
same way and named in the step report.

## Out of scope

- Public links (T20D); fair-use limits on portal requests (T20C).
- Uploads from the portal, public forms, a record's PDF in the portal.
- Previewing the portal as a given portal user (preview as a portal role works as part 4 built
  it, with `user.portalRecord` null).
- Portal content in the CRM template.
- AI chat in the portal; blocks other than the nine standard ones.

## Decisions taken by default

Each is decided in the design with its reason.

- Portal roles are ordinary roles with `audience: 'portal'`, permanent once published, without
  grants.
- Deny by default: portal pages and navigation items must name a portal role.
- One scalar variable, `user.portalRecord`, through part 12's variable list; no change to the
  expression language.
- Portal users' writes carry their own id as actor; request ids `p-…`; no change to `Actor`.
- The delegation rule covers portal roles; the inviter must read the linked record.
- `portal.rolesPerUser` default 20 (owner, through the limits).
- The runtime is reused through an adapter in `apps/portal`; `@erp/runtime` is unchanged.

## Departures from the design

Decided in the plan and its review (`autobuild/PLAN_REVIEW.md`); each gets its line in `docs/DECISIONS.md` in its step.

- Views without a portal role are dropped in the portal, like pages (design 2.12 names pages and items only). Two effects: a
  portal page's block that names a role-less view finds none; a view that gets a portal role is hidden from members whose
  role is not named too.
- `covers` never lets a member hand out a rule that names `user.portalRecord`, or a link rule of a portal role, on the strength of
  the same rule of their own (design 2.17 took the delegation rule as it stood).
- A new address or a changed linked record re-judges the roles kept.
- A portal create meets the quota `records.count`; `portal.files.*` need `files.attachments`; `portal.records.computed` is added;
  `formulas.plans` and `convert` have no portal form yet.
- `portal.rolesPerUser` lives in `packages/config/src/portal.ts`, not in `fair-use.ts` (T20C's file).
- A preview as portal roles is drawn with the audience `portal`.
- The bootstrap needed no change; the portal's function is built from `server/hosted.ts`.
- Reviews: each step on Opus; the one Fable review section 13 of `autobuild/COORDINATION.md` requires reads the whole track after T20BS09
  (`autobuild/steps/T20B-fable.md`), and T20BS09b answers it.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T20BS06 (part) | Portal role chips for portal users on the client's portal settings page | `portalUsers.invite`, `portalUsers.update` (`roleIds`) |
| old T20BS08 (part), T20BS09 | Portal app draws pages: `apps/portal/src/registry.ts` (blocks whose audiences include `portal`), `runtime-api.ts` (`me.get` from `portal.me`, `records.*` and file procedures to `portal.*`, others `NOT_FOUND`), `AppRuntime` on `/p/$pageId`, home redirect, navigation in the shell, "nothing shared" text | `portal.config`, `portal.me`, `portal.records.list` and the other `portal.records.*`, `portal.files.info`, `portal.files.download` |
| old T20BS10 | Builder with feature `portal`: "Audience" choice when a role is created (read-only afterwards), no grants section for a portal role, the scope "The portal user's own record", portal roles marked in the role pickers of pages, navigation items and block nodes, notes in the page and navigation editors | `builder.draftApply` (refusals `portal_role_grant`, `audience_changed`) |
| old T20BS11 | `e2e/portal/data.spec.ts` (two portal users see only their own invoices, a ticket a member then sees, never a members-only page), `e2e/builder-portal-roles.spec.ts`, the portal pages in `e2e/a11y/portal.spec.ts` | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T20BS12 → T20BS09, T20BS13 → T20BS10, T20BS14 → T20BS11; removed: T20BS09, T20BS10, T20BS11.

## Step outline

Tier and effort by section 13 of `autobuild/COORDINATION.md`; every review runs on Opus at high. Each step leaves
`pnpm verify` green. The plan is `autobuild/plan.json`; the design's older step numbers are in "Screens for later".

| Step | Title | Kind | Build | Covers |
| --- | --- | --- | --- | --- |
| T20BS01 | Audience on roles, and what each audience resolves to | build | opus, high | Q20.19, Q20.20, Q20.21, Q20.32 |
| T20BS02 | The variable `user.portalRecord` and who may hand it out | build | opus, high | Q20.22, Q20.32 |
| T20BS03a | The isolation world is built faster | build | opus, high | Q20.30 |
| T20BS03 | Members never hold portal roles; the builder keeps an audience whole | build | opus, high | Q20.19, Q20.20, Q20.22 |
| T20BS04 | The access of a portal user | build | opus, high | Q20.23, Q20.32 |
| T20BS05a | Store errors and held files as shared modules | build | sonnet, medium | Q20.24 |
| T20BS05b | What a portal user reads | build | opus, high | Q20.24, Q20.30 |
| T20BS05c | What a portal user writes, and their files | build | opus, high | Q20.24, Q20.30 |
| T20BS06 | Giving portal roles to portal users | build | opus, high | Q20.25, Q20.30 |
| T20BS07 | The portal's permission matrix | test | opus, high | Q20.29 |
| T20BS08 | Which blocks a portal may draw, and the timing of a portal list | build | sonnet, medium | Q20.26, Q20.31 |
| T20BS09 | Harden portal roles and data; the suite `portal:matrix` | harden | opus, high | Q20.20 to Q20.25, Q20.30 |
| (by hand) | The Fable review of the whole track | review | fable, high | all rules |
| T20BS09b | Repairs of the Fable review | harden | opus, high | Q20.20 to Q20.25, Q20.30 |
| T20BS10 | Acceptance: run and record | accept | sonnet, medium | all |
| T20BS11 | Documents | docs | sonnet, medium | Q20.34 |

## Note from TDEP (11 December 2026, chain session)

The portal API must use `server/hosted.ts` and the function build of TDEP (`pnpm check:deploy-build`) instead of `apps/portal/api/index.ts`, so the committed repository deploys as it is.
