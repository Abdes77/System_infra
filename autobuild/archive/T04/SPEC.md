# Spec of track T04: one app per role

Part 4 of `docs/plan/BUILD_ORDER.md`, work group F9 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-04.md`; it holds the full shapes (the patch format, the unit table, the SQL)
and this spec points at its sections. Step ids are `T04S01` to `T04S26`. Migration and
online-step block: `0400` to `0499`. Words: an *override* is a tenant's entry that changes an
object of a template; a *patch* is an override that stores only what the tenant changed; a
*unit* is the smallest piece of an object that is merged on its own.

## Where the track starts

The MVP is built and merged. The track needs no other track, so T00 and T01 may or may not be
merged when it starts:

- If `pnpm contract:record` and `tools/checks/frozen.mjs` exist, use them. If not, a step that
  changes a frozen file still appends its record line to `docs/DECISIONS.md` in the form of
  `docs/design/part-00.md` (hash from `sha256sum`), so the guard passes after the merge.
- The audit of 7 December 2026 found 4 failing browser tests and 4 failing accessibility scans
  with one cause, the search box; T00 repairs them. T04 does not. If T00 is not merged when
  the acceptance step runs, those tests, listed by name, are the only failures allowed.
- `--gate` on `pnpm kpi:k<n>` exists only after T00.

Readings of the audit: `pnpm verify` passes; K1 0 leaks in 343 cases; K2 737 of 737.

What the code is today (read it before planning):

- `packages/config/src/contract.ts`: `CONFIG_SCHEMA_VERSION = 1`; kinds `record_type`,
  `field`, `nav_item`, `page`, `role`; limits `CONFIG_OBJECTS_MAX` 2000, `ROLE_LIST_MAX` 20,
  `PAGE_NODES_MAX` 500, `NAV_DEPTH_MAX` 4; five actions. An override replaces a whole body
  (`ops.ts`, `resolve.ts`, `diff.ts`).
- `packages/config/src/server/tenant-store.ts`: every version is a full document in
  `tenant.config_versions.doc` (insert-only); the draft is one JSON value in
  `tenant.config_state.draft`. `loader.ts` keeps published documents per tenant.
- `packages/permissions/src/contract.ts`: `GRANT_KEYS = ['customize', 'manageMembers']`.
- `packages/server/src/context.ts`: the preview header `x-config-preview: 1` is honoured for a
  holder of `customize` in the published configuration; the preview then takes configuration,
  schema, policy **and grants** from the draft (`holdsGrant` reads `ctx.config.grants`).
- `packages/api-contract/src/contract/builder.ts`: six procedures, all
  `{ feature: 'builder', grant: 'customize' }`.
- `apps/client/vite.config.ts`: one static install manifest (`name: 'Workspace'`);
  `branding.get` reads `platform.tenants.branding`.
- `tools/checks/contract.mjs` compares JSON types against the exports in `contracts/` of
  6 December 2026: an optional addition and a new value of a string enum pass.

## Requirements

- **Q4.1 Five builder permissions.** `GRANT_KEYS` gains `config.edit.pages`,
  `config.edit.data`, `config.edit.workflows`, `config.edit.roles`, `config.publish`
  (decision 011). `customize` stays and implies the five: `grantsOf` gives a `config.*` key
  `true` when a held role has it or has `customize`. No stored role changes.
  `ProcedureMeta.grant` is one key or a list (any of). `builder.draftGet` and
  `builder.versions` need any of the five; `builder.draftApply` any of the four `config.edit.*`
  and then, per operation, the grant of the kind of the object it touches (`page`, `nav_item`,
  `theme`: pages; `record_type`, `field`: data; `role`: roles; the kind is read from the stored
  entry); one operation without its grant refuses the whole call with `FORBIDDEN` and applies
  nothing. `builder.draftDiscard`, `builder.publish`, `builder.rollback` need `config.publish`.
  The client shows the builder entry and each builder section by these grants.
  `config.edit.workflows` gates nothing yet. Tested by
  `packages/server/test/permissions/builder-grants.test.ts` (every builder procedure and every
  operation kind against no grant, each single grant and `customize`).
- **Q4.2 A grant is read from the published configuration only.** `RequestContext.grants` is
  the user's own grants in the published configuration (a staff context: all `true`).
  `holdsGrant` and `me.get` read it; no code path reads a grant from a draft. Test: a user with
  only `config.edit.roles` gives their role `config.publish` in the draft, sends the preview
  header and is still refused by `builder.publish`.
- **Q4.3 Preview uses the previewer's own permissions and is read-only by default.** Header
  `x-config-preview` is `1` or `live`. A request is a preview when the tenant has `builder`
  and `ctx.grants` has one of the five; otherwise the header is ignored without an error. A
  holder of `config.publish` previews the whole draft. Anyone else previews
  `previewDoc(published, draft)`: the published document with the draft's entries of kinds
  `page`, `nav_item` and `theme` (so roles, record types and fields are the published ones).
  Every preview refuses record writes (`readOnlyPolicy`, `FORBIDDEN`) unless the header is
  `live` and the user holds `config.publish`. The builder's preview bar has "Live actions",
  off at first, shown only with `config.publish`. A request that is not a preview never
  contains anything of a draft.
- **Q4.4 Preview the app as a role.** Header `x-config-preview-roles` (1 to 50 role ids,
  comma-separated) counts only in a preview and with the feature `builder.role_preview`; ids
  that name no live role of the preview stack are ignored. The configuration is resolved as
  those roles; record access is `readOnlyPolicy(intersectPolicies(own policy, policy of those
  roles))`, both on the preview stack; `live` has no effect; the previewer keeps their own
  user id. `intersectPolicies` and `readOnlyPolicy` are pure functions of `@erp/permissions`.
  `packages/permissions/test/preview-matrix.test.ts` proves, for every ordered pair of roles
  and every case of the frozen matrix, that the decision equals "both allow", that hidden and
  read-only fields are the unions and that every write is refused; `tools/kpi/k2.mjs` runs it
  beside the frozen suite. The builder's preview bar has "View as".
- **Q4.5 Versions are stored per object.** Migrations
  `packages/db/migrations/tenant/0400_config_objects.sql` (tables `tenant.config_object_revs`
  and `tenant.config_draft_entries`, SQL in design 3.1: primary keys start with `tenant_id`,
  `tenant_fn.protect`, `config_object_revs` select and insert only) and
  `0401_config_state_storage.sql` (`tenant.config_state.storage smallint not null default 1`,
  1 or 2). `packages/config/src/server/object-store.ts` implements the eight store functions on
  the rows with the same inputs, results, refusals, audit details and events as
  configuration.md §7.3 to §7.16; `store.ts` dispatches on `storage` under the state row's
  lock; `tenant-store.ts` is the storage-1 path and does not change. A version written in
  storage 2 has the marker `{"schemaVersion": 2, "stored": "rows"}` in `config_versions.doc`,
  an open draft the same marker in `config_state.draft`. New tenants are provisioned in
  storage 2. The frozen lifecycle suite passes on both storages. A publish of one changed page
  in a tenant of 5000 objects inserts 1 row into `config_object_revs` and 1 into
  `config_versions` (KF9c).
- **Q4.6 Existing tenants are moved without losing anything.** Online step
  `packages/db/online/0400_config_object_rows.ts` (a thin file calling `tools/config/online.ts`
  and `packages/config/src/server/convert.ts`): per tenant, one transaction through
  `commitChange` as the migrator; every version's entries copied to rows; the draft moved;
  every version read back from the rows and compared deep-equal with `config_versions.doc`
  before `storage` becomes 2. A tenant that fails is rolled back, recorded in the step's state
  and does not stop the others. The step can be stopped and resumed; a second run changes
  nothing. `tsx tools/config/storage.ts --to-documents [--tenant <id>]` brings a tenant back
  to storage 1 by writing one new version with the full document. No row of
  `config_versions` is ever changed.
- **Q4.7 The resolved configuration is kept per tenant, version and role set.** In
  `packages/config/src/server/loader.ts`: at most 500 entries per process, least recently used
  out first; key: tenant id, version, sorted feature keys, sorted held role ids; never used
  for a preview; a result over 2 MB is not kept. Tests: two tenants on one template with the
  same version number and role ids never get each other's result; a preview right after a
  published request and the reverse; two users with one role set get deep-equal results and
  `resolveConfig` runs once (KF9d).
- **Q4.8 Format 2 reads every format-1 document.** `CONFIG_SCHEMA_VERSION = 2`; the migration
  1 to 2 changes only `schemaVersion`; version 3 is refused. New in format 2 (shapes in design
  3.2): kind `theme`; `roles?` on a `BlockNode`; action `openModal`; `homePageId?` and
  `order?` on a role; an entry with `base` has exactly one of `body` and `patch`
  (`ObjectPatch`, tenant documents only); issues `stale_patch` and `duplicate_theme`;
  references for block `roles`, `openModal` and `role.homePageId`. Folder
  `packages/config/fixtures/v2/` with at least nine documents (two template versions; tenant
  documents: empty, a page patch, patches of every kind, a legacy body override, block roles
  with a home page, a theme with a modal, 60 roles with an item naming 40). `fixtures/v1/` is
  not changed and still opens.
- **Q4.9 A block is shown or hidden per role.** `resolveConfig` removes, in every kept page, a
  node whose `roles` name no held role, with everything under it; a page whose root is removed
  is dropped; the member `roles` is not sent. A tenant may change the `roles` of a node only
  with the feature `builder.role_apps` (`VALIDATION`, `ops.<index>`, `feature_off`, decided by
  comparing with the object as the draft had it, helper `roleAppUnits`). Block roles are
  layout, not access control.
- **Q4.10 No fixed limits; four fair-use numbers.** Limit keys `config.objects` (default
  5000), `config.rolesPerItem` (500), `config.pageNodes` (2000), `config.navDepth` (8), read
  from `ctx.limits` (`configLimitsOf`), raised per tenant by the existing staff override.
  Checked only in `applyOps` with owner `tenant` (`too_large`, the message names the key);
  `parseConfigDoc` and `stackIssues` no longer enforce them, so no stored document, template
  or upgrade is ever refused for size. `builder.draftGet` returns `limits`; the builder uses
  them in place of its constants; `apps/admin/src/views/tenants/plan.tsx` lists the four
  keys. A tenant with 300 roles and a page naming 200 of them publishes and resolves.
- **Q4.11 A home page per role, in an order the tenant sets.** `ResolvedConfig.homePageId?`:
  the held roles sorted by `order` (absent 0), then key, then id; the `homePageId` of the
  first that names a page the user keeps. On a tenant hostname `/` goes to `/p/<homePageId>`
  when there is one and shows the welcome text otherwise (`apps/client/src/views/home.tsx`).
  The home page always opens (`packages/runtime/src/render/reach.ts`). Changing `homePageId`
  or `order` needs `builder.role_apps`.
- **Q4.12 The merge functions keep their laws.** `packages/config/src/merge.ts`: `diffBody`,
  `applyPatch`, `rebasePatch`, `materialize` (design 3.2, 3.4; the unit table there is the
  rule). `packages/config/test/merge-laws.test.ts` proves L1 to L5 of the design on 2000
  generated cases per kind with a fixed seed and no new dependency (KF9a).
- **Q4.13 A tenant's change to a template object is stored as a patch.** In storage 2
  (`applyOps` target `patches: true`), `update` on a template object writes
  `diffBody(kind, <body below>, body)`; a legacy body override becomes a patch at its next
  `update`; a null diff deletes the entry. The overlay applies a patch to the body below.
  The API keeps whole bodies in both directions: `builder.draftGet` and `builder.draftApply`
  return the materialized document. When pins change (upgrade, rollback) the object store
  rebases the patches the draft touched. Storage 1 behaves exactly as before.
- **Q4.14 An upgrade merges inside an object.** `planUpgrade(current, target, choices?)`: a
  patch override whose template object changed is listed as `merged` with `units`
  (`{ unit, status: 'tenant' | 'both' | 'gone', take, base?, template?, tenant? }`); with no
  choices the tenant's value wins on `both` and a `gone` unit is kept as the tenant's own, so
  nothing a tenant changed is lost; staff may choose `template` or `drop` per unit; a choice
  the plan does not offer is refused (`choices`, `invalid_shape`). A legacy body override is
  treated as today. `applyUpgrade(tenantIds, target, actor, choices?)`; `upgrades.plan`
  returns the units; `upgrades.apply` takes `choices: Record<tenantId, UpgradeChoices>` and
  ignores nothing silently: a choice for an object the tenant does not have refuses that
  tenant's upgrade.
- **Q4.15 Every existing override is converted, and what people see does not change.** Online
  step `packages/db/online/0401_config_overrides.ts`: per tenant in storage 2, each legacy
  override of the published document becomes a patch against the template object as it is
  now; before anything is written the live objects before and after are compared (same ids;
  `kind`, `key`, `body` deep-equal; the same `stackIssues`); if they differ nothing is written
  for that tenant and it is reported. One new version (`source: 'upgrade'`, same pins, note
  `format 2: tenant changes stored as changes`); the draft's touched entries converted with
  the same proof. Rollback to the version before brings the legacy entries back exactly.
  Stoppable and resumable. Rehearsed on `packages/config/fixtures/convert/*.json` (the tenant
  fixtures of `v1`, overrides of all five kinds, an override older than its template object,
  an orphan and a tombstone, an open draft, 30 versions): 100 % of fixtures convert with
  equal results for three role sets each (KF9b), and `tools/kpi/k7.mjs` counts them in K7.
- **Q4.16 Staff review an upgrade item by item.** `apps/admin/src/routes/upgrades/review.tsx`:
  one tenant's plan; each merged object with its units, the three versions (template before,
  template after, tenant) and the choice; applying sends the choices.
- **Q4.17 The builder works with many roles.** `packages/builder/src/forms/RolePicker.tsx`
  (search, chips, keyboard) in the page settings, the navigation editor and the new block
  panel "Visible to roles"; role order and home page in the roles editor; "Copy this role's
  app" (`roles-editor/copy.ts`, `copyRoleOps`): a new role with the source's grants, rules,
  home page and order, added to every `roles` list that names the source; no page is copied.
  Proven with 60 roles in `e2e/builder-many-roles.spec.ts`.
- **Q4.18 A page opens in a modal window.** Action `openModal` (members of `openDrawer`);
  address `modal=<pageId>` with `modal.<name>`; `packages/runtime/src/render/ModalHost.tsx`
  on the dialog of `@erp/ui`; Escape closes the modal before the drawer; focus is kept inside
  and returns to the opener; the builder's action form offers it.
- **Q4.19 A theme the tenant edits, versioned like the rest.** One `theme` object (name, short
  name, two colours, logo, app icons) with draft, preview, publish and rollback.
  `packages/server/src/branding.ts` `brandingOf(tenant)` gives the published theme's values
  and falls back to `tenant.name` and `platform.tenants.branding`; `branding.get` and
  `/api/branding/colors` use it; F9 never writes `platform.tenants.branding`.
  `builder.themeUpload` (feature `builder.theme` and `builder`, grant `config.edit.pages`)
  stores a logo or an icon through `storeFile`; an icon is a PNG of 192 or 512 pixels square,
  checked on the server; `GET /api/files/:id` also serves kind `app_icon`. The theme editor
  (`packages/builder/src/theme-editor/ThemeEditor.tsx`) shows the contrast of each colour.
- **Q4.20 The installed app carries the tenant's name and icon.** `GET
  /api/manifest.webmanifest` (`packages/server/src/routes/manifest.ts`, before sign-in, per
  hostname): `id`, `start_url`, `scope`, `display` and `background_color` as today; `name`,
  `short_name`, `theme_color` and `icons` from `brandingOf`, the static defaults otherwise.
  `apps/client/index.html` links it; `vite.config.ts` has `manifest: false`;
  `apps/client/src/pwa/install-meta.ts` sets the Apple icon, the theme colour and the title.
  `pnpm test:pwa`: installable before sign-in, and the manifest on a tenant hostname carries
  that tenant's name and icon, never another's.
- **Q4.21 Nothing changes for a tenant that uses none of it.** Feature keys
  `builder.role_apps`, `builder.role_preview`, `builder.theme` start off and gate editing
  only. With no home page, no block roles, no theme and no patch, `config.resolved`,
  `branding.get` and every page are as before, except that the builder's preview is read-only
  until "Live actions". `pnpm check:contract` passes against the exports of 6 December 2026
  without a change to the check.
- **Q4.22 Every frozen change is recorded and every isolation or permission change is
  independently reviewed.** Each step that changes a file under `docs/contracts/` or
  `packages/*/test/contract/` appends the record lines (file, hash, clause, reason, review
  report) to `docs/DECISIONS.md` in that step. The steps marked `fable` in the outline are
  reviewed by an agent that did not see the work; design section 5 lists what it examines and
  the attack cases each step adds to K1 and K2.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table and procedure covered, with `config_object_revs`, `config_draft_entries`, `builder.themeUpload` and the cases of design section 5 | `pnpm kpi:k1` |
| K2 permission matrix | 100 %, the frozen matrix and `preview-matrix.test.ts` | `pnpm kpi:k2` |
| K4 requests failed during an upgrade | 0, with `pnpm db:online` run on the rehearsal database under load | `pnpm kpi:k4` |
| K7 saved configuration still opens | 100 % of the fixtures of `v1`, `v2` and `convert` | `pnpm kpi:k7` |
| K3, K5, K6 | not worse than on `main` | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6` |
| KA browser suite | 100 % pass, none skipped | `pnpm test:e2e`, `pnpm test:pwa` |
| KB accessibility | 0 serious or critical findings, the new screens scanned | `pnpm test:a11y` |
| KF9a merge laws | 100 % of 2000 generated cases per kind | `pnpm test packages/config/test/merge-laws.test.ts` |
| KF9b conversion equality | 100 % of conversion fixtures, 0 differing objects | `pnpm test packages/config/test/server/convert.test.ts` |
| KF9c what a publish writes | 1 row in `config_object_revs`, 1 in `config_versions` (`doc` under 200 bytes) for one changed page among 5000 objects | `pnpm test packages/config/test/server/object-store.test.ts` |
| KF9d resolved configuration | 5000 objects, 300 roles: cold under 1500 ms, warm under 20 ms, `resolveConfig` once per role set | `pnpm test packages/config/test/server/resolve-cache.test.ts` |

## What changes for people using the app

- One refresh prompt: the release raises `MIN_CLIENT_BUILD` (a line for
  `docs/HUMAN_TODO.md`).
- People who build: the preview does not change data until "Live actions" is switched on.
- Nothing else until a tenant uses a new feature. The two online steps run tenant by tenant
  after the release; what each user sees is proven equal before a tenant is written.

## Frozen clauses changed

Full table with the new wording: design section 6. Edited in place under the owner's standing
consent (D11), one record line per changed file, "Deviations" gains one line naming part 4.

- `docs/contracts/configuration.md`: §1.1, §1.2, §2.4, §2.5, §2.6, §2.7, §2.8, new §2.9, §3.2,
  §3.3, §4.1, §4.2, §4.3, §5.5, §5.9, §5.10, §6.2, §6.7, §7.1 to §7.3, §7.8, §8.2, §8.3,
  §10.2 to §10.5, §10.7, §11.2, §11.5, §12.
- `docs/contracts/permissions.md`: §1.2, §2.8, new §2.9.
- `packages/config/test/contract/`: `format.test.ts`, `fixtures.test.ts`, `lifecycle.test.ts`,
  `helpers.ts`, `resolve.test.ts`, `resolve-cases.json`, `upgrade.test.ts`,
  `upgrade-cases.json`.
- `packages/server-admin/test/contract/apply-upgrade.test.ts`.
- Any frozen test under `packages/permissions/test/contract/` that compares a whole grants
  object. `matrix.test.ts`, records.md and `expr-cases.json` are not changed.

## Out of scope

- "You may only delegate what you hold" and `USER_ROLES_MAX` (F10, part 12).
- Workflows, print templates, translation editors; a `user.roles` variable in expressions.
- A confirmation when a rollback widens access; restoring a single unit in the tenant
  builder; paging the builder's object list.
- Writing `platform.tenants.branding`; changing the file adapter beyond the kind `app_icon`.
- Removing the storage-1 path, the four old limit constants or any table or column.
- Deploys and hosted databases: none exists. Running the online steps on real tenants is a
  line of `docs/HUMAN_TODO.md`.
- T00's search box, T01's read-only banner and staff-access list: `apps/client/src/views/
  shell.tsx` gets one changed condition from this track and nothing else.

## Decisions taken by default

- Bodies keep their lists; a patch addresses nodes and options by id and stores order as
  "after sibling X" (design 2.1). Order uses the longest common subsequence of sibling ids.
- The conversion takes each patch against the template object as it is now, so nothing a user
  sees changes; a template change the tenant never received shows as a unit at the next
  upgrade.
- The conversion version has `source: 'upgrade'`; no new source value.
- A non-publisher's preview takes only pages, navigation and the theme from the draft.
- Preview as a role keeps the previewer's identity and is always read-only.
- `builder.draftDiscard` needs `config.publish` (it discards every editor's changes).
- Feature keys gate editing, never the drawing of what is published; a template may carry
  block roles, home pages and a theme whatever the tenant's keys are.
- `openModal` has no feature key; old builds are handled by `MIN_CLIENT_BUILD`.
- Icons are resized in the browser; the server checks the PNG header only.
- Track KPIs are named KF9a to KF9d, because K8 and KA to KG are taken.
- New text is catalog text in every language file; directions are logical.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review; `fable` marks a
change to isolation or permissions. No step builds on Fable. The steps with a Fable review
come first as far as dependencies allow (T04S01 to T04S08, T04S10); T04S16, T04S17 and T04S21
need the format and the merge. Each step leaves `pnpm verify` green and writes the record
lines of the frozen files it changes.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T04S01 | Seven grants in the permission package | build | `GRANT_KEYS`, `grantsOf` with the umbrella, `ProcedureMeta.grant` as key or list, schemas of `packages/api-contract/src/schemas/config.ts`; permissions.md §1.2, §2.8, configuration.md §2.8, §5.5; frozen tests that compare whole grants objects (`resolve-cases.json` and others) with record lines. Proven by `pnpm test packages/permissions packages/config/test/contract` | sonnet, high | fable, high | Q4.1, Q4.22 |
| T04S02 | Grants read from the published configuration; builder gates | build | `RequestContext.grants`, `holdsGrant`, `me.get`; the grant table of Q4.1 on the builder procedures; the per-operation kind check; `apps/client/src/views/builder-access.ts`, the one condition in `shell.tsx` and `views/builder.tsx`; `DraftSource.grants` and sections by grant in `packages/builder`; §5.10, §7.3; `builder-grants.test.ts`; `e2e/builder-permissions.spec.ts`; `e2e/builder-gates.spec.ts` still passes | opus, high | fable, high | Q4.1, Q4.2 |
| T04S03 | Preview: own permissions, read-only, live actions | build | `packages/config/src/preview.ts` (`previewDoc`), `readOnlyPolicy`, the `preview` option of `loadConfigInput` and `loadAccess`, `withAccess` with `1` and `live`; `previewApiFor` in `apps/client/src/api.ts`; "Live actions" in `preview/Preview.tsx`; §8.2, §8.3; attack cases 3 and 4 of the K2 list (design 5); `e2e/builder-preview.spec.ts` | opus, high | fable, high | Q4.3 |
| T04S04 | Preview as a role | build | `intersectPolicies`; header `x-config-preview-roles`; feature key `builder.role_preview`; `preview-matrix.test.ts` and its entry in `tools/kpi/k2.mjs`; "View as" in the preview bar; permissions.md §2.9; attack case 5. Proven by `pnpm kpi:k2` | opus, high | fable, high | Q4.4 |
| T04S05 | The two tables and the storage column | build | Migrations `0400`, `0401`; `packages/db/src/schema/tenant.ts`; row factories, `client-role.extras.json`, isolation inputs; K1 cases 1 and 2. Proven by `pnpm db:migrate`, `pnpm check:migrations`, `pnpm kpi:k1` | sonnet, medium | fable, high | Q4.5 |
| T04S06 | The object store and the dispatcher | build | `object-store.ts`, `store.ts`, exports; provisioning in storage 2; the lifecycle suite on both storages (`helpers.ts`, §7.1 to §7.3); `object-store.test.ts` (KF9c); `tools/search/backfill.ts` import | opus, high | fable, high | Q4.5 |
| T04S07 | Online step 0400 and the way back | build | `packages/db/online/0400_config_object_rows.ts`, `tools/config/online.ts`, `convert.ts` (`toRows`, `toDocuments`), `tools/config/storage.ts`; `fixtures/convert/` and `convert.test.ts`, first half (copy, read back, stop and resume, a failing tenant, way back); K1 case 7. Proven by `pnpm db:online` twice on the dev target | opus, high | fable, high | Q4.6 |
| T04S08 | The resolved-configuration cache | build | The cache in `loader.ts`; `resolve-cache.test.ts` (KF9d, K1 cases 3 and 4) | sonnet, high | fable, high | Q4.7 |
| T04S09 | Format 2 | build | `CONFIG_SCHEMA_VERSION = 2`, the migration, schemas and types of every new shape (theme, node `roles`, `openModal`, `homePageId`, `order`, patch entry), references, `duplicate_theme`; `fixtures/v2/`; `format.test.ts`, `fixtures.test.ts`, §1.1, §1.2, §2.4 to §2.9, §4.3, §11.2, §11.5, §12 with record lines; api-contract schemas. Proven by `pnpm kpi:k7`, `pnpm check:contract` | opus, high | opus, high | Q4.8 |
| T04S10 | Blocks shown per role | build | Trimming in `resolve.ts`; `roleAppUnits`; feature key `builder.role_apps` and the `feature_off` check in `builder.draftApply`; `resolve-roles.test.ts`, new cases in `resolve-cases.json`; §5.9; K2 cases 6 and 7 | opus, high | fable, high | Q4.9 |
| T04S11 | Integrate the reviewed work | integrate | `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1`, `pnpm kpi:k2`, `pnpm kpi:k7`; repairs of what the steps broke between them | opus, high | none | Q4.1 to Q4.9 |
| T04S12 | Fair-use limits | build | `packages/config/src/limits.ts`; checks in `applyOps`; out of `parseConfigDoc` and `stackIssues`; `limits` in the draft view; builder constants replaced; `plan.tsx`; §2.6, §4.1, §4.2, §6.7; `limits.test.ts` with the 300-role tenant | sonnet, high | opus, high | Q4.10 |
| T04S13 | Home page per role | build | `homePageId` in `resolve.ts` and the contract; `apps/client/src/views/home.tsx`, the index route; `reach.ts`; tests; part of `e2e/builder-many-roles.spec.ts` comes with T04S19 | sonnet, high | opus, high | Q4.11 |
| T04S14 | The merge functions | build | `packages/config/src/merge.ts`, `test/gen.ts`, `merge.test.ts`, `merge-laws.test.ts` (KF9a) | opus, high | opus, high | Q4.12 |
| T04S15 | Patches in the overlay, the operations and the object store | build | `effectiveConfig` and `stackIssues` (`stale_patch`), `applyOps` with `patches`, `materialize` in the draft view, rebase of draft patches on a change of pins; §3.2, §3.3, §6.2, §7.8; lifecycle cases for storage 2 | opus, high | opus, high | Q4.13 |
| T04S16 | Upgrade with patches and choices | build | `planUpgrade` with `merged` items and `choices`; `applyUpgrade`; `upgrades.plan`, `upgrades.apply`; §10.2 to §10.5, §10.7; `upgrade-cases.json`, `apply-upgrade.test.ts` with record lines; a case with a choice naming another tenant's object | opus, high | fable, high | Q4.14 |
| T04S17 | Online step 0401 and the rehearsal | build | `packages/db/online/0401_config_overrides.ts`, `toPatches`; `convert.test.ts`, second half (KF9b); `tools/kpi/k7.mjs` runs it; `pnpm db:online` inside `tools/rehearse/upgrade.mjs` under load. Proven by `pnpm kpi:k7`, `pnpm kpi:k4` | opus, high | fable, high | Q4.15 |
| T04S18 | Staff review an upgrade item by item | build | `apps/admin/src/routes/upgrades/review.tsx`, links, catalog text; `e2e/admin/upgrade-review.spec.ts` | sonnet, high | opus, high | Q4.16 |
| T04S19 | The builder for many roles | build | `forms/RolePicker.tsx` in three places, `page-editor/BlockRoles.tsx`, role order and home page in the roles editor, `roles-editor/copy.ts`; `e2e/builder-many-roles.spec.ts` (60 roles) | sonnet, high | opus, high | Q4.17, Q4.9, Q4.11 |
| T04S20 | Modal pages | build | `openModal` in `actions.ts`, `location.ts`, `ModalHost.tsx`, `reach.ts`; the action form; `e2e/modal.spec.ts` | sonnet, high | opus, high | Q4.18 |
| T04S21 | Theme and manifest on the server | build | `loadTheme`, `packages/server/src/branding.ts`, `branding.get`, the colours route, `builder.themeUpload` with feature key `builder.theme`, `routes/files.ts`, `routes/manifest.ts`; K1 cases 5 and 6; isolation inputs for the new procedure | sonnet, high | fable, high | Q4.19, Q4.20 |
| T04S22 | The theme editor | build | `theme-editor/ThemeEditor.tsx`, the section, the preview's colours; `e2e/builder-theme.spec.ts` | sonnet, high | opus, high | Q4.19 |
| T04S23 | The manifest in the client build | build | The link in `index.html`, `manifest: false`, `install-meta.ts`; `e2e/pwa/pwa.spec.ts`. Proven by `pnpm test:pwa` | sonnet, medium | opus, high | Q4.20 |
| T04S24 | Integrate | integrate | `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y` (scans of the theme editor, the role picker, the modal, the review screen), `pnpm test:pwa`, `pnpm check:contract`, `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`; repairs | opus, high | none | Q4.21, all |
| T04S25 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and of the KPI table above, recorded; `node tools/checks/frozen.mjs --reviewed` when it exists | opus, high | none | all |
| T04S26 | Acceptance: documents | docs | `docs/ARCHITECTURE.md`, `docs/BLOCKS.md`, `docs/HOWTO.md` (a limit key, a builder grant, a theme), `docs/RUNBOOK.md` (the two online steps, the way back, `MIN_CLIENT_BUILD`), `docs/BUILD_REPORT.md`, the four `docs/HUMAN_TODO.md` lines of design section 8; added lines only | opus, high | none | all |

Order and dependencies: T04S01 to T04S04 in that order; T04S05 to T04S07 in that order;
T04S08 after T04S06; T04S09 after T04S01 (both change the schemas); T04S10 after T04S09 and
T04S02; T04S12 and T04S13 after T04S09; T04S14 after T04S09; T04S15 after T04S14 and T04S06;
T04S16 after T04S15; T04S17 after T04S16 and T04S07; T04S18 after T04S16; T04S19 after T04S10,
T04S12 and T04S13; T04S20 and T04S21 after T04S09; T04S22 after T04S21 and T04S02; T04S23
after T04S21.
