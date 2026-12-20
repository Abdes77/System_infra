# Spec of track T20B: portal roles and data

Part 20 of `docs/plan/BUILD_ORDER.md`, work group V2 of `docs/plan/ROADMAP.md`: the second of
five tracks. Portal users hold portal roles and see the tenant's own pages, blocks and records
through the same runtime and the same permission engine: "invoices whose customer is my
company". The design is `docs/design/part-20.md` (sections 2.9 to 2.17, 4.3 to 4.5, 4.7, 4.8,
5, 6, 9, 10); it holds the exact names. Step ids `T20BS01` to `T20BS11`. No migration, no online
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
  member nothing. `members.setRoles` and `members.invite` refuse a portal role
  (`{ path: 'roleIds', code: 'portal_role' }`).
- **Q20.21 Portal resolution, deny by default.** `resolveConfig(input, roles, user, { audience:
  'portal' })` as design 2.12: held roles are the live portal roles among `roles`; a page or a
  navigation item (a group included) without `roles` naming a held role is dropped; block nodes as
  part 4; `homePageId` as part 4; `roles` of the result lists the held roles only. Equal inputs
  give deep-equal results; a test proves the default audience gives today's result for every
  fixture of `packages/config/test`.
- **Q20.22 The variable `user.portalRecord`.** `ROLE_VARIABLES` gains it (a scalar, where
  `user.primaryOrgUnit` may stand; null makes its comparison false); `PolicyUser.portalRecord`;
  `parseRoleCondition` accepts it; rows in `packages/permissions/test/vars.test.ts` (set, null,
  inside `not`, on the left of `in`, refused as a list entry).
- **Q20.23 The portal's access.** `loadPortalAccess` in `packages/config/src/server/portal.ts`
  (design 2.13): published stack only, audience `portal`, the same internal policy path as
  `loadAccess` (tag expansion, variables, `via`), `user = { id, portalRecord }`, the cache key with
  the audience. `withPortalAccess(ctx)` in `packages/server/src/portal/access.ts` fills
  `config`, `schema`, `policy`, `store` (actor = the portal user, request id `p-…`) and the
  portal `permissionsVersion` (role ids, configuration version, linked record id,
  `portal_users.version`). Preview headers are never read on a portal host. A portal context's
  grants are all false.
- **Q20.24 Portal data procedures.** `portal.config`, `portal.records.list`, `get`, `totals`,
  `labels`, `create`, `update`, `remove`, `portal.files.info`, `portal.files.download` exactly as
  design 4.3, each one call of `ctx.store` (files: T03's helpers over it); the store's errors map
  as in the member API. `portal.me` now fills `record.label` (through the portal user's own store;
  null when they cannot read it), `configVersion` and `permissionsVersion`; `features` is cut to
  `core`, the `portal*` keys and `PORTAL_BLOCK_FEATURES`. The bootstrap takes name, logo and
  colours from `brandingOf`.
- **Q20.25 Portal roles on portal users.** `portalUsers.invite` and `portalUsers.update` accept
  `roleIds`: live portal roles only (`not_portal_role`), at most the limit `portal.rolesPerUser`
  (default 20, from the tenant's limits; `out_of_range`), each role added or removed covered by
  the caller (`covers`, `exceeds_own_rights`); stored in `portal_users.role_ids` sorted, without
  duplicates; a change raises `version`. The settings page shows portal roles as chips in the
  invite and edit dialogs.
- **Q20.26 Blocks for the portal.** `BlockDefinition.audiences?: readonly ('members' |
  'portal')[]` in `packages/blocks/src/contract.ts`; the nine standard blocks declare
  `['members', 'portal']`; `chat` and others keep the default. A test compares the features of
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
| K1 isolation leaks | 0; the ten new portal procedures covered; the T20B cases of design 5.2 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the portal suite (at least 300 cases) included | `pnpm kpi:k2 --gate` |
| K3, K5, K6, K7 | not worse than at the start; 0 extra statements for a member request of a tenant without portal roles | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KP3 portal matrix | 100 % of at least 300 cases | `pnpm kpi:k2 --gate` |
| KP5 portal size | gzipped shell at most 250 kB with the runtime; no `@erp/builder` file and no staff marker in `apps/portal/dist` | `pnpm bundle:report -- --app portal`; `pnpm check:markers` |
| KP7 portal list | p95 at most 300 ms over one `via` step on the K3 data set (report only) | `node tools/perf/portal-list.mjs` |
| KA browser suite | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings (existing screens) | `pnpm test:a11y` |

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
| `docs/contracts/configuration.md` | §2.8 (audience; `portal_role_grant`, `audience_changed`) | T20BS01 |
| `docs/contracts/configuration.md` | §5.5, §5.6, §5.7, new clause of §5 "The portal audience" | T20BS01 |
| `docs/contracts/permissions.md` | §1.5, §2.1 (`user.portalRecord`), new clause of §1 "Portal roles" | T20BS02 |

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

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T20BS01 | Audience in the configuration | build | `RoleBody.audience`, the checks, `packages/config/src/portal.ts`, `resolveConfig` option, the member filter in `resolveConfig` and in every policy built for a member; `packages/config/test/portal-audience.test.ts`, `portal-resolve.test.ts`; configuration.md clauses with record lines. Proven by those tests, `pnpm test:contract`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q20.19, Q20.20, Q20.21, Q20.32 |
| T20BS02 | The variable `user.portalRecord` | build | `vars.ts`, `PolicyUser`, `parseRoleCondition`, test rows; permissions.md clauses with record lines. Proven by `pnpm test packages/permissions/test`, `pnpm test:contract` | opus, high | fable, high | Q20.22, Q20.32 |
| T20BS03 | Members never hold portal roles | build | `members.setRoles` and `members.invite` refuse portal roles; tests in `packages/server/test/procedures/members*.test.ts`; K1 case "portal role in `user_roles`". Proven by those tests, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q20.20 |
| T20BS04 | The portal's access | build | `loadPortalAccess`, `withPortalAccess`, `portalRpcStage` calling it, the portal `permissionsVersion`, the bootstrap through `brandingOf`; `packages/config/test/server/portal-access.test.ts`, `packages/server/test/portal/access.test.ts` (no draft, no preview header, grants false, cache key, statement count). Proven by those tests | opus, high | fable, high | Q20.23 |
| T20BS05 | Portal data procedures | build | `portal.config`, `portal.records.*`, `portal.files.*` in the portal contract and handlers; `portal.me` filled; `packages/server/test/portal/{records,files}.test.ts`; isolation inputs and the T20B cases. Proven by those tests, `pnpm kpi:k1 --gate`, `pnpm check:contract` | opus, high | fable, high | Q20.24, Q20.30 |
| T20BS06 | Portal roles on portal users | build | `roleIds` in `portalUsers.invite` and `update` with the checks of Q20.25; the limit key; tests in `packages/server/test/procedures/portal-users.test.ts`. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q20.25 |
| T20BS07 | The portal matrix | test | `packages/permissions/test/matrix/portal.test.ts` and its reference model. Proven by `pnpm kpi:k2 --gate` | opus, high | opus, high | Q20.29 |
| T20BS08 | Blocks for the portal | build | `audiences` in the block contract, the nine standard blocks, `packages/blocks/test/audiences.test.ts` with the comparison to `PORTAL_BLOCK_FEATURES`. Proven by it, `pnpm check` | sonnet, high | opus, medium | Q20.26 |
| T20BS09 | Harden and measure | harden | Every T20B case of design 5.2 and point of design 5.4 present and passing; `tools/perf/portal-list.mjs` and its reading; `docs/THREAT_MODEL.md` lines; repairs of what earlier reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/perf/portal-list.mjs`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q20.20 to Q20.25, Q20.31 |
| T20BS10 | Acceptance: run and record | accept | Suite `portal:matrix` in `tools/accept/suites.json`; `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,portal:signin,portal:containment,portal:matrix --strict`; K3, K5, K6, K7 compared with the start | sonnet, medium | none | all |
| T20BS11 | Documents | docs | The added lines of Q20.34 | sonnet, medium | sonnet, medium | Q20.34 |

Order and dependencies: T20BS01 and T20BS02 (independent); T20BS03 after T20BS01; T20BS04 after
T20BS01 and T20BS02; T20BS05 after T20BS04; T20BS06 after T20BS01 (and T20BS03 for the shared
refusal codes); T20BS07 after T20BS02; T20BS08 after T20BS01; T20BS09 after T20BS05, T20BS06, T20BS07 and T20BS08; then T20BS10, T20BS11. `docs/contracts/configuration.md` is
changed in T20BS01 only, `docs/contracts/permissions.md` in T20BS02 only.

## Note from TDEP (11 December 2026, chain session)

The portal API must use `server/hosted.ts` and the function build of TDEP (`pnpm check:deploy-build`) instead of `apps/portal/api/index.ts`, so the committed repository deploys as it is.
