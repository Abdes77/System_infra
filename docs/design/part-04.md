# Design of part 4: one app per role (work group F9, track T04)

The requirements are in `autobuild/archive/T04/SPEC.md` (Q4.1 to Q4.22). Steps are `T04S01` to
`T04S26`. Migration and online-step numbers are 0400 to 0499. Words used below: an *object* is
one entry of a configuration document (a page, a role and so on); an *override* is a tenant's
entry that changes an object of a template; a *patch* is an override that stores only what the
tenant changed; a *unit* is the smallest piece of an object that is merged on its own.

## 1. What this part delivers, and what stays out

Every role gets its own app: a home page, its own navigation, pages and blocks, with no fixed
limit on the number of roles. A tenant's change to a template object is stored as the changed
units only, so a template upgrade and the tenant's change merge inside one page, and staff
review an upgrade item by item. Versions are stored per object, so a large configuration does
not copy itself with every publish. The builder gets five separate permissions, a preview that
uses the previewer's own permissions and is read-only until switched to live actions, a preview
"as a role", a role picker with search, "copy a role's app", a theme editor, pages opened in a
modal window (a window over the page), and an install manifest per hostname, so the installed
app carries the tenant's name and icon. Every tenant's existing overrides are converted by two
online steps; every version stays readable and any version can be rolled back.

Out: the rule "you may only delegate what you hold" and `USER_ROLES_MAX` (F10, part 12); a
confirmation when a rollback widens access (decision 009 lists it as a target, no F9 item);
print templates and translations editors; workflows (`config.edit.workflows` exists and gates
nothing yet); per-user preferences; restoring a single unit in the tenant builder (restore stays
per object); paging the builder's object list; a `user.roles` variable in expressions; writing
`platform.tenants.branding`; removing the storage-1 code path.

## 2. Design decisions

**2.1 Bodies stay as they are; the merge lives in the override.** Decision 009 decides sparse
overrides merged property by property, and assumed bodies made of keyed maps. Today's bodies
hold lists (`children`, `slots`, `options`), every page of every tenant is stored in that form,
and blocks and the editor read it. The design adapts: the body format is unchanged, and a patch
addresses block nodes and options by their permanent ids and stores order as "after sibling X".
That gives the merge of a keyed map without rewriting a stored body. Rejected: rewriting bodies
to maps (changes every stored page, the editor conversion and `resolveConfig` output for no
gain); merging whole bodies only at upgrade time without stored patches (the tenant's intent is
lost the first time, and a three-version merge would need the old template version forever).

**2.2 Format 2 reads every format-1 document unchanged.** `CONFIG_SCHEMA_VERSION` becomes 2.
Format 2 only adds: optional members, one object kind, one action and the patch entry. The
migration 1 to 2 changes nothing but `schemaVersion`. So no stored row is rewritten by the
format change (configuration.md §11.1), a legacy override with a whole `body` stays valid for
ever, and turning overrides into patches is separate work with its own proof (2.9). Rejected: a
migration function that converts overrides: it cannot, because a patch needs the layer below
and a migration sees one document.

**2.3 The API keeps sending whole bodies.** `builder.draftGet` returns every override with its
full body, as today (the stored patch is applied first, function `materialize`). `update` still
takes a whole body; the store computes the patch. Old builder builds keep working and the
editor is not rewritten. Rejected: sending patches to the browser.

**2.4 Versions are stored per object.** The roadmap asks for "per object or as changes". Rows
per object and version were chosen (3.1): a publish writes only the entries that changed, a
draft save writes only the entries it touched, and reading a version is one indexed query.
Rejected: change sets inside `tenant.config_versions.doc` (reading the newest version walks a
chain, and the draft would still be one large JSON value rewritten on every save).

**2.5 The old tables stay; a `storage` number says which form a tenant uses.**
`tenant.config_versions` rows can never be updated (insert-only grants), so the old documents
remain a permanent copy. `tenant.config_state.storage` is 1 (documents, today's code,
untouched) or 2 (rows). A dispatcher chooses under the state row's lock. Rejected: writing both
forms for ever (the full copy is what F9 removes); deciding by looking at the document.

**2.6 No fixed limits: four fair-use numbers per plan.** `CONFIG_OBJECTS_MAX`, `ROLE_LIST_MAX`,
`PAGE_NODES_MAX` and `NAV_DEPTH_MAX` stop being format rules. They become the limit keys
`config.objects` (default 5000), `config.rolesPerItem` (500), `config.pageNodes` (2000) and
`config.navDepth` (8) in the limits map that already carries `seats`
(`platform.plans.limits` merged with `platform.tenant_overrides.limits`); staff raise them per
tenant with the existing override procedure. They are checked where a tenant writes
(`applyOps` with owner `tenant`), never when a document is read, so a template, an upgrade or a
lowered plan can never make a stored configuration unreadable. The four constants stay
exported, marked deprecated, because `packages/config/src/contract.ts` never removes a member.
`PAGE_DEPTH_MAX`, `PAGE_PARAMS_MAX`, `PAGE_VARS_MAX`, `DRAFT_OPS_MAX`, `PINS_MAX` and
`TEXT_MAX` stay format rules. `USER_ROLES_MAX` is F10's. Rejected: larger constants (still a
fixed limit); no limit at all (one tenant could exhaust a shared server).

**2.7 A block is shown per role by a `roles` member on the node, trimmed on the server.**
`resolveConfig` drops a node whose `roles` name no held role, with everything under it, so a
hidden block never reaches the browser. Rejected: a `user.roles` variable in `visibleWhen`: it
changes the frozen expression contract (records.md §4.2, `expr-cases.json`), collides with F4,
and is evaluated in the browser, which would receive the hidden block. Block roles are layout,
not access control: record access stays with the permission rules.

**2.8 Five permissions, `customize` kept as the umbrella.** Decision 011 names the five keys.
`customize` stays a grant and implies all five, so no stored role changes and every tenant
works as before. Grant checks read the user's own grants in the **published** configuration.
Today `holdsGrant` reads `ctx.config.grants`, which under the preview header are the draft's:
harmless while one grant opened everything, an escalation once editing roles and publishing are
separate. Rejected: renaming `customize` in stored roles (a rewrite of tenant data for nothing).

**2.9 Preview (decision 011): own permissions, read-only, live actions need `config.publish`.**
§8.3 today takes the access policy from the draft because "whoever may preview may publish".
That stops being true. The design: a holder of `config.publish` previews the whole draft, as
today. Anyone else previews the published document with the draft's pages, navigation items and
theme laid over it (function `previewDoc`), so roles, record types and fields are the published
ones and nothing unpublished can widen access. Every preview is read-only unless the header
asks for live actions and the user holds `config.publish`. Rejected: intersecting a draft
policy with the published one per record type (a draft can re-add a removed type or field
under its old id and expose old rows; the kind rule above has no such case).

**2.10 Preview as a role never widens access.** The configuration is resolved as the named
roles. Record access is the intersection of the previewer's own policy and the named roles'
policy (new pure function `intersectPolicies`), always read-only. The previewer keeps their own
identity: "own records" means the previewer's records. Rejected: impersonating a member (shows
another person's data; that is support sign-in, not preview).

**2.11 The theme is a configuration object.** It gets draft, preview, publish and rollback for
free, and upgrades merge it per colour. Before sign-in the server reads the published theme
through one helper and falls back to `platform.tenants.branding`, which F9 never writes.
Rejected: copying the theme into `platform.tenants.branding` at publish (a second copy to keep
in step across two databases, with no rollback).

**2.12 The manifest is a server route.** A static file cannot differ per hostname. Rejected:
building the manifest in the browser as a blob (installability checks and iOS do not accept it
reliably).

**2.13 No new version source.** The conversion writes its version with `source: 'upgrade'` and
a fixed note. A new value would need a wider check constraint on `tenant.config_versions` for
nothing.

**2.14 Old client builds.** `tools/checks/contract.mjs` compares JSON types, and every change
here is an optional member, a new procedure or a new value of a string enum, so the check
passes against the exports of 6 December 2026 without being touched. A build older than part 4
ignores an action it does not know (`packages/runtime/src/actions.ts` warns and does nothing)
and draws a page from `/` as the welcome text. To keep that from reaching users, the release of
part 4 raises `MIN_CLIENT_BUILD` once: the one refresh prompt the build order announces.

**2.15 One track.** Everything after the permission work depends on format 2 and on
`packages/config`; two tracks would run one after the other and collide in the same files.

## 3. Data

### 3.1 Tables and migrations

`packages/db/migrations/tenant/0400_config_objects.sql`:

```sql
create table tenant.config_object_revs (
  tenant_id uuid not null,
  object_id uuid not null,
  from_version int not null,
  format smallint not null,
  entry jsonb,
  primary key (tenant_id, object_id, from_version),
  constraint config_object_revs_version_min check (from_version >= 1),
  constraint config_object_revs_format_min check (format >= 1),
  constraint config_object_revs_entry_object check (entry is null or jsonb_typeof(entry) = 'object')
);
select tenant_fn.protect('tenant.config_object_revs');
revoke all on tenant.config_object_revs from erp_client, erp_admin;
grant select, insert on tenant.config_object_revs to erp_client, erp_admin;

create table tenant.config_draft_entries (
  tenant_id uuid not null,
  object_id uuid not null,
  format smallint not null,
  entry jsonb,
  primary key (tenant_id, object_id),
  constraint config_draft_entries_format_min check (format >= 1),
  constraint config_draft_entries_entry_object check (entry is null or jsonb_typeof(entry) = 'object')
);
select tenant_fn.protect('tenant.config_draft_entries');
```

`packages/db/migrations/tenant/0401_config_state_storage.sql`:

```sql
alter table tenant.config_state add column storage smallint not null default 1;
alter table tenant.config_state add constraint config_state_storage_check check (storage in (1, 2));
```

Meaning. A row of `config_object_revs` says: from version `from_version` on, the tenant
document holds `entry` under `object_id` (null: no entry from then on). `format` is the
`schemaVersion` the entry was written in (§11.1 per row). Rows are never updated or deleted by
an app role. The document of version V is:

```sql
select distinct on (object_id) object_id, format, entry
  from tenant.config_object_revs
 where tenant_id = $1 and from_version <= $2
 order by object_id, from_version desc
```

without the null entries; the primary key serves it. `config_draft_entries` holds only the
entries in which the open draft differs from the published version (null: the draft has no
entry where the published version has one); the draft document is the published one with these
laid over it. The default grants of a tenant data table apply to it.

In storage 2, `tenant.config_versions` stays the list of versions (pins, source, note, author,
time). The `doc` of a version written in storage 2 is the marker
`{"schemaVersion": 2, "stored": "rows"}`; an open draft has the same marker in
`config_state.draft`, so `config_state_draft_whole` still holds. A build from before part 4
that meets a marker refuses it as `CONFIG_FORMAT` (it has no `objects`): it fails closed.

No column or table is dropped or renamed. `packages/db/src/schema/tenant.ts`,
`packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` and the registry
under `packages/server/test/isolation-inputs/` gain the two tables. `tenant_fn.purge_tenant`
and the tenant export read the table list from the catalog and need no change.

### 3.2 Format 2 (`packages/config/src/contract.ts`, `src/format/`)

- `CONFIG_SCHEMA_VERSION = 2`; `MIGRATIONS[1]` returns the document with `schemaVersion: 2`.
- `OBJECT_KINDS` gains `theme` (last). Body: `{ appName?, shortName?, colors?, logoFileId?,
  icons? }`; `appName` 1 to 60 characters, `shortName` 1 to 12, `colors` is
  `{ primary?, accent? }` with values `^#[0-9a-f]{6}$`, `logoFileId` a lower-case UUID, `icons`
  is `{ s192, s512, maskable512? }`, each a lower-case UUID. A stack has at most one live
  theme; `stackIssues` reports `duplicate_theme` at each but the one with the smallest id.
- `BlockNode` gains `roles?: string[]`: 1 or more different role ids; absent: everyone.
- `ACTION_KINDS` gains `openModal`, with the members of `openDrawer`.
- `RoleBody` gains `homePageId?: string` (a page) and `order?: number` (finite; absent counts
  as 0).
- An entry with `base` has exactly one of `body` (a whole replacement, the legacy form) or
  `patch` (tenant documents only). A patch entry is `{ id, kind, key, rev, base, patch }`.
- References (§4.3) gain: `roles` of a block node (roles), `pageId` of `openModal` (a page),
  `role.homePageId` (a page).
- `parseConfigDoc` no longer reports `too_large` for the number of objects, of roles in a list
  or of nodes; `stackIssues` no longer reports nesting deeper than 4 (a cycle stays
  `invalid_nesting`).

`ObjectPatch`:

```ts
interface ObjectPatch {
  set?: Record<string, Json>;      // unit path -> new value
  unset?: string[];                // unit paths removed
  nodes?: Record<string, null | NodePatch>;      // pages: block node id -> removed, or its changes
  options?: Record<string, null | OptionPatch>;  // fields: option id -> removed, or its changes
}
interface NodePatch {
  add?: { type: string; v: number; settings: JsonObject; on?: Record<string, Action>; visibleWhen?: Expr; roles?: string[] };
  place?: { parent: string; slot?: string; after: string | null };
  type?: string;
  settings?: { v: number; set?: Record<string, Json>; unset?: string[] } | { v: number; all: JsonObject };
  on?: { set?: Record<string, Action>; unset?: string[] };
  visibleWhen?: Expr | null;
  roles?: string[] | null;
}
interface OptionPatch { add?: true; label?: Record<string, string | null>; place?: { after: string | null } }
```

A unit path is a JSON pointer. The units, per kind:

| Kind | Units |
| --- | --- |
| every kind | each language of a `LocalizedText` member (`/name/en`, `/title/fr`, `/label/de`, `/pluralName/en`); every other member is one unit unless listed below |
| `record_type` | `/labelFieldId` |
| `field` | `/order`, `/required`, `/indexed`, `/targetTypeId`; `options` by option id: existence, each language of its label, its place |
| `nav_item` | `/order`, `/icon`, `/parentId`, `/pageId`, `/roles` |
| `page` | `/params`, `/vars`, `/roles`, `/feature` (each whole); the block tree by node id: existence, place, `type`, each top-level key of `settings` (the whole `settings` when `v` differs), each event of `on`, `visibleWhen`, `roles`. A root with another id replaces the tree whole (`set: { "/root": … }`) |
| `role` | `/grants/<key>`, `/rules/<typeId>` (a rule added or removed whole), `/rules/<typeId>/<action>`, `/rules/<typeId>/fields/<fieldId>`, `/homePageId`, `/order` |
| `theme` | `/appName`, `/shortName`, `/colors/primary`, `/colors/accent`, `/logoFileId`, `/icons` |

Order. Only an added or moved node (or option) carries a `place`. A node is *moved* when its
parent or slot changed, or when it is not in the longest common subsequence of the sibling ids
that the base and the edited body share under that parent and slot. `after` is the id of the
sibling before it in the edited body, null for the first. Removing a node is recorded at that
node only; what sat under it goes with it unless it carries its own `place`.

Pure functions in a new file `packages/config/src/merge.ts`, exported from `@erp/config`:

- `diffBody(kind, base, edited): ObjectPatch | null` (null: no difference).
- `applyPatch(kind, base, patch): { body, skipped: string[] }`: total. It starts from `base`,
  removes, changes, detaches every placed node, then inserts placed nodes in passes: a node
  goes in when its parent exists and its `after` sibling is there (or is null); when no pass
  makes progress, the rest go to the end of their parent in id order; a node whose parent does
  not exist is not placed. `skipped` names the units that could not be applied.
- `rebasePatch(kind, from, to, patch, choices?): { patch: ObjectPatch | null, units: MergeUnit[] }`:
  rewrites a patch written on `from` so that it applies to `to` (3.4).
- `materialize(layers, doc): ConfigDoc`: every patch entry becomes `{ …, base, body }`.

Laws, proven on generated cases (a seeded generator in `packages/config/test/gen.ts`; no new
dependency): L1 `applyPatch(k, b, diffBody(k, b, e)).body` deep-equals `e` and `skipped` is
empty; L2 `diffBody(k, b, b)` is null; L3 two patches that touch different units give the same
body in either order; L4 after `rebasePatch` with no choices every unit the tenant changed has
the tenant's value; L5 `applyPatch` never throws on a patch that passes the shape check.

Overlay (§3.2). A patch entry makes `applyPatch(kind, <body live below>, patch).body` the live
body, with the entry's `rev`. A non-empty `skipped`, or a result that fails the shape of its
kind, is the issue `stale_patch` at `objects.<id>` in `stackIssues`; the live body is then the
one below, unpatched. No version is ever written with that issue (§4.5), and every writer that
changes pins rebases patches first, so a published stack never has it.

### 3.3 Draft operations and limits

- `applyOps` target gains `limits?: ConfigLimits` (`{ objects, rolesPerItem, pageNodes,
  navDepth }`; `configLimitsOf(limits)` and `DEFAULT_CONFIG_LIMITS` in a new file
  `packages/config/src/limits.ts`). With owner `tenant` an operation is refused with
  `too_large` when: the tenant document would hold more entries than `objects`; a `roles` list
  the operation writes is longer than `rolesPerItem`; the page it writes has more nodes than
  `pageNodes`; the navigation item it writes, with the items under it, would sit deeper than
  `navDepth`. `message` names the limit key. Owner `template`: no size limit.
- The target gains `patches?: boolean`. The object store (storage 2) sets it; the storage-1
  store does not, so a tenant that is not moved yet behaves exactly as today. With it, `update`
  on an id that is live below writes a patch entry: `diffBody(kind, <body below>, body)`. When
  the entry is a legacy body override it becomes a patch the same way, `base.rev` becoming the
  `rev` of the object below. A null diff deletes the entry (the object follows the template
  again). `update` on an own object or an orphan replaces the body as today.
- `rev`, `add`, `remove`, `restore` and the errors are unchanged.

### 3.4 Upgrade with patches

For a patch override whose template object changes from `c` to `t`, `planUpgrade` calls
`rebasePatch(kind, c.body, t.body, patch, choices)`. Each unit the patch touches gets a status:

| Status | Meaning | Default (`take`) | Staff may choose |
| --- | --- | --- | --- |
| `tenant` | only the tenant changed it | `tenant` | `template` (give the change up) |
| `both` | the template changed the same unit (or raised a node's `v`) | `tenant` | `template` |
| `gone` | the template removed what the unit sits on | `tenant`: kept as the tenant's own | `drop` |

Kept as the tenant's own: a removed node the tenant had changed is added again as a tenant
node (`add`, with what it held under it in `c` plus the patch), under its old parent after the
nearest earlier sibling that survives; when the parent is gone too, at the end of the nearest
ancestor that survives. A removed rule or option is added again whole; a unit of that rule
staff `drop` takes the narrowest value (a field and a tag `hidden`, `export` refused, an action
absent), and a node that comes back keeps the tenant's `roles` and `visibleWhen`: what comes
back never gives more than the tenant had. A role both sides changed never gives more than the
tenant's or the template's did: where its units taken one by one could, the tenant's rule of the
type is kept whole and shown as one more unit, `/rules/<typeId>`, status `both` (likewise
`/tagRules`), which staff may give to the template (F-A3, docs/DECISIONS.md). When a node's `v`
differs between `c` and `t`, the tenant's settings are kept whole, as `{ v: c.v, all }`: the
block's own `migrate` brings them forward when it draws, as for any old settings. Anchors that
are gone move to the nearest earlier sibling that survives. The rewritten entry has
`base.rev = t.rev` and `rev + 1`. An object the template drops makes the patch entry a `body`
entry (an orphan, row 6 of §10.2). A legacy body override is treated as today (row 4).

`ChangeItem` gains `change: 'merged'` with `units: MergeUnit[]`,
`MergeUnit = { unit, status, take, base?, template?, tenant? }` (the three versions staff see).
Unit names: the path, or `node:<id>`, `node:<id>/place`, `node:<id>/type`,
`node:<id>/settings/<key>`, `node:<id>/settings`, `node:<id>/on/<event>`,
`node:<id>/visibleWhen`, `node:<id>/roles`, `option:<id>`, `option:<id>/label/<lang>`,
`option:<id>/place`. `planUpgrade(current, target, choices?)` with
`UpgradeChoices = Record<objectId, Record<unit, 'template' | 'drop'>>`; a choice that names no
unit of the plan, or that the status does not allow, throws `ConfigFormatError`
`{ path: 'choices', code: 'invalid_shape' }`. With no choices nothing a tenant changed is lost.

A draft. Whenever pins change (upgrade, rollback), the object store rebases each patch entry
the draft touched from the object below at the old pins to the object below at the new pins,
with the defaults. Entries the draft did not touch follow the new version, as §7.8 says. The
pure `rebaseDraft` and the storage-1 store do not change.

### 3.5 The two online steps

Both are thin files that call `tools/config/online.ts`, which calls
`packages/config/src/server/convert.ts` (the pattern of `0002_search_index.ts`). They open the
tenant with `tenantDbFor(tenantId, 'migrator', ctx.env)` and write through `commitChange`. Each
tenant is one transaction that locks the state row; a tenant that fails is rolled back,
recorded in the step's state as `{ tenantId, reason }` and does not stop the others.
`forEachTenant` resumes after the last finished tenant, so a step can be stopped and started
again; a tenant already done is left alone. The order of a release: `pnpm db:migrate`, deploy,
then `pnpm db:online` by hand.

**`packages/db/online/0400_config_object_rows.ts`** moves a tenant to storage 2. It reads every
version in order, writes a row for every entry that differs from the version before (the
entry as stored, `format` 1), moves an open draft into `config_draft_entries` and puts the
marker in `config_state.draft`, then reads every version back from the rows and compares it
with `config_versions.doc`, entry by entry, deep-equal. Only then it sets `storage = 2`.
`action` `config.storage`, audit `{ storage: 2, versions, rows }`, event
`config.storage.changed`, `{ storage: 2 }`. Nothing a user sees changes; the published version
number stays.

**`packages/db/online/0401_config_overrides.ts`** turns legacy overrides into patches, for
tenants in storage 2 (others are recorded as skipped). For each entry of the published
document with `base` and `body` whose id is live below as `l`: the new entry is
`{ id, kind, key, rev + 1, base: { layer, rev: l.rev }, patch: diffBody(kind, l.body, body) }`;
a null diff removes the entry. Orphans and tombstones stay. The patch is taken against the
template object as it is **now**, not as it was when the override was written: what people see
must not change, so a template change the tenant never received stays not received and shows
up as a unit staff may adopt at the next upgrade. Proof inside the transaction, before the
write: the live objects of the stack before and after have the same ids and deep-equal `kind`,
`key` and `body`, and `stackIssues` gives the same list. If not, nothing is written for that
tenant; its legacy overrides keep working. Then one new version is written (`source`
`upgrade`, same pins, note `format 2: tenant changes stored as changes`; `action`
`config.convert`, audit `{ version, converted, removed }`, event `config.published`), and the
draft's touched legacy entries are converted the same way with the same proof (`draft_rev`
rises). A tenant with nothing to convert gets no new version.

Nothing is lost: the rows of the versions before are never touched, `config_versions.doc` of
every old version is still there, and `rollback` to the version before the conversion brings
the legacy entries back exactly. The way back for a whole release:
`tsx tools/config/storage.ts --to-documents [--tenant <id>]` writes one new version that holds
the full document in `config_versions.doc`, moves the draft back and sets `storage = 1`.

New tenants are provisioned in storage 2 with the empty document
(`packages/server/src/provision.ts`).

## 4. Server, API and client

### 4.1 Stores (`packages/config/src/server/`)

- `tenant-store.ts`: unchanged; the storage-1 path.
- `object-store.ts` (new): the same eight functions (`getPublished`, `listVersions`,
  `getDraft`, `applyDraftOps`, `discardDraft`, `publish`, `rollback`, `commitVersion`) on the
  rows of 3.1, with the same inputs, results, refusals, audit details and events as §7.3 to
  §7.16. Publish inserts the draft entries as rows of the new version and deletes the draft
  rows; rollback and upgrade insert only the entries that differ.
- `store.ts` (new): the dispatcher. Each function reads `config_state.storage` (writes: in the
  transaction, after the lock) and calls one of the two. `index.ts` exports from it;
  `tools/search/backfill.ts` imports from it.
- `loader.ts`: `loadConfigInput` and `loadAccess` take
  `preview?: { stack: 'full' | 'pages'; readOnly: boolean; asRoles?: string[] }`. New
  `loadTheme(tenantId): Promise<ThemeBody | null>` (the live theme of the published version,
  kept with the published cache). New cache of resolved configurations: at most 500 entries
  per process, least recently used first out, key `tenant id | version | sorted feature keys |
  sorted held role ids`, value the `ResolvedConfig`; never used for a preview; a result larger
  than 2 MB as JSON is not kept.
- `convert.ts` (new): `toRows`, `toPatches`, `toDocuments` (3.5).
- `packages/config/src/preview.ts` (new, pure): `previewDoc(published, draft): ConfigDoc`: for
  every id whose entry, in either document, has kind `page`, `nav_item` or `theme`: the
  draft's entry (or none); for every other id: the published entry (or none).

### 4.2 `resolveConfig`

- After §5.6: in every kept page, a node with `roles` of which none is held is removed with
  what is under it; a page whose root is removed is dropped. The member `roles` is removed from
  every node of the result.
- `homePageId?`: the held roles sorted by `order` (absent 0), then key, then id; the
  `homePageId` of the first one that names a page kept for this user.
- Nothing else changes. Equal role sets give deep-equal results whoever the user is (a test
  proves it; it is what the cache relies on).

### 4.3 Permissions (`packages/permissions/src/`)

- `GRANT_KEYS = ['customize', 'manageMembers', 'config.edit.pages', 'config.edit.data',
  'config.edit.workflows', 'config.edit.roles', 'config.publish']`.
- `grantsOf(roles)`: a `config.*` key is `true` when a role has it or has `customize`.
- New pure `intersectPolicies(a, b): AccessPolicy`: per record type and action, allowed when
  both allow, conditions joined with the `and` operator of the expression format; `hidden`
  and `readonly` are the unions; a type that one side lacks is absent; a policy with `all`
  gives `all` for a type it has no entry for.
- New pure `readOnlyPolicy(p): AccessPolicy`: `create`, `update` and `delete` are
  `{ allow: false }` everywhere.

### 4.4 Request path (`packages/server/src/context.ts`, `packages/api-contract/src/meta.ts`)

- `ProcedureMeta.grant` is one `GrantKey` or a list (any of them).
- `RequestContext` gains `grants: Grants`: the user's own grants from the published
  configuration (a staff context: all `true`). `holdsGrant` reads it and nothing else.
  `me.get` returns it.
- Preview. Header `x-config-preview`: `1` or `live`. Header `x-config-preview-roles`: 1 to 50
  role ids separated by commas. A request is a preview when the header is `1` or `live`, the
  tenant has the feature `builder`, and `ctx.grants` has one of the five `config.*` keys.
  Otherwise both headers are ignored without an error.
  - stack: `full` when `ctx.grants['config.publish']`, else `pages` (`previewDoc`);
  - read-only unless the header is `live` and `ctx.grants['config.publish']`;
  - the roles header counts only in a preview and with the feature `builder.role_preview`;
    ids that name no live role of the preview stack are ignored; with none left the header is
    ignored. Then the configuration is resolved as those roles, the policy is
    `readOnlyPolicy(intersectPolicies(<own policy on the preview stack>, <policy of those
    roles on the preview stack>))`, and `live` has no effect.
  - A read-only preview refuses every record write through the policy (`FORBIDDEN`).

### 4.5 Procedures

| Procedure | Feature | Grant after part 4 |
| --- | --- | --- |
| `builder.draftGet`, `builder.versions` | `builder` | any of the five |
| `builder.draftApply` | `builder` | any of `config.edit.pages`, `.data`, `.workflows`, `.roles`; then per operation |
| `builder.draftDiscard`, `builder.publish`, `builder.rollback` | `builder` | `config.publish` |
| `builder.themeUpload` (new) | `builder.theme` (and `builder`) | `config.edit.pages` |
| `domains.*`, member procedures | unchanged | unchanged (`customize`, `manageMembers`) |

- `builder.draftApply` checks each operation against the kind of the object it touches (for
  `update`, `remove` and `restore`: the kind of the entry in the draft or of the object below):
  `page`, `nav_item`, `theme` need `config.edit.pages`; `record_type`, `field` need
  `config.edit.data`; `role` needs `config.edit.roles`. One operation without its grant refuses
  the whole call with `FORBIDDEN`; nothing is applied.
- Feature checks in the same handler, `VALIDATION` `{ path: 'ops.<index>', code: 'feature_off' }`:
  without `builder.role_apps` an operation may not change the `roles` of a block node, or
  `homePageId` or `order` of a role, compared with the object as the draft had it before the
  call (pure helper `roleAppUnits(kind, body)` in `@erp/config`); without `builder.theme` it
  may not touch a `theme` object. What a template already carries stays editable around it.
- `builder.draftGet` and `builder.draftApply` return the materialized document (2.3) and the
  new optional member `limits: { objects, rolesPerItem, pageNodes, navDepth }`. Schemas in
  `packages/api-contract/src/schemas/config.ts` follow format 2 (`theme`, `openModal`,
  `roles` on nodes, `homePageId`, `order`, the five grants).
- `builder.themeUpload`: input `{ purpose: 'logo' | 'icon192' | 'icon512' | 'iconMaskable512',
  contentType, data }` (`data` base64, at most 512 kB decoded); output `{ fileId }`. It stores
  through `storeFile` with kind `logo` or `app_icon`. An icon must be a PNG whose header says
  192 by 192 or 512 by 512 pixels; anything else is `VALIDATION`. `GET /api/files/:id` also
  serves kind `app_icon`.
- `config.resolved`: `config.homePageId?` (4.2). `branding.get`: optional `shortName`,
  `iconUrl` are added; name, logo and colours come from `brandingOf`.
- New `packages/server/src/branding.ts`: `brandingOf(tenant): Promise<{ name, shortName,
  logoFileId?, colors, icons? }>`: the published theme's members where present, else
  `tenant.name` and `tenant.branding`. Used by `branding.get`, by `/api/branding/colors`
  (`apps/client/server/index.ts`) and by the manifest route.
- New route `packages/server/src/routes/manifest.ts`, stage `host`, registered in
  `routes/index.ts`: `GET /api/manifest.webmanifest`, `content-type:
  application/manifest+json`, `cache-control: public, max-age=300`. Body: `id: '/'`,
  `start_url: '/'`, `scope: '/'`, `display: 'standalone'`, `background_color: '#ffffff'`
  (today's values), `name` and `short_name` from `brandingOf` (`Workspace` on a host without a
  tenant), `theme_color` = `colors.primary` or `#0f172a`, `icons` = the tenant's
  (`/api/files/<id>`, sizes 192 and 512, the maskable one with `purpose: 'maskable'`) or the
  three static files of today.
- Staff: `upgrades.plan` returns items with `units`; `upgrades.apply` takes optional
  `choices: Record<tenantId, UpgradeChoices>`; `applyUpgrade(tenantIds, target, actor,
  choices?)`. Files: `packages/api-contract-admin/src/contract.ts`,
  `packages/server-admin/src/procedures/upgrades.ts`, `src/config/upgrade.ts`. The staff
  procedures `tenantConfig.*` keep calling the tenant handlers with a staff context.
- Feature keys, all off until a plan or an override turns them on
  (`packages/config/src/features.ts`): `builder.role_apps`, `builder.role_preview`,
  `builder.theme`. They gate editing only: what a published configuration holds is always
  drawn.
- Jobs: none. Events: `config.storage.changed` (3.5); the others as today.

### 4.6 Client

- `packages/runtime`: `actions.ts` gains `openModal` (`ActionEnv.openModal`);
  `render/location.ts` gains `modal=<pageId>` with `modal.<name>` and `modalHref`;
  new `render/ModalHost.tsx` draws the page in the dialog of `@erp/ui` (full screen on a narrow
  screen; Escape closes the modal before the drawer); `render/reach.ts` counts `openModal`
  targets and `config.homePageId` as pages that open.
- `apps/client`: new `src/views/home.tsx` (`Home`: on a tenant host, a redirect to
  `/p/<homePageId>` when the resolved configuration has one, else the welcome text as today);
  `src/router.tsx` uses it for the index route (one line); new `src/views/builder-access.ts`
  (`canOpenBuilder(grants)`: any of the five) used by `views/shell.tsx` and
  `views/builder.tsx` in place of `grants.customize`; `src/api.ts`: `previewApiFor({ live,
  roles })` builds the headers (`previewApi` stays as `previewApiFor({})`); new
  `src/pwa/install-meta.ts` sets `apple-touch-icon`, the `theme-color` meta and the document
  title from the branding; `index.html` gains `<link rel="manifest"
  href="/api/manifest.webmanifest">`; `vite.config.ts`: `manifest: false`.
- `packages/builder`: `DraftSource` gains `grants`, `features` and `limits`; sections show by
  grant (pages, navigation, theme: `config.edit.pages`; data: `config.edit.data`; roles:
  `config.edit.roles`; versions: any; publish, discard and rollback: `config.publish`). New
  `forms/RolePicker.tsx` (chips of the chosen roles, a search box, a keyboard-usable list),
  used by `page-editor/PageMeta.tsx`, `nav-editor/NavEditor.tsx` and the new
  `page-editor/BlockRoles.tsx`. `roles-editor`: role order (move earlier, move later), a home
  page picker, and `copy.ts`: `copyRoleOps(effective, sourceRoleId, newRole): DraftOp[]`: the
  new role with the source's grants, rules, home page and order, plus an `update` of every
  page, navigation item and block node whose `roles` name the source, adding the new id; no
  page is copied; sent in batches of at most 200 operations. `preview/Preview.tsx`: a bar
  with "View as" (the role picker, feature `builder.role_preview`), "Live actions" (only with
  `config.publish`, off at first) and a read-only mark. New `theme-editor/ThemeEditor.tsx`:
  name, short name, two colours with their contrast against the text colour shown, logo
  upload, icon upload (one square image of at least 512 pixels, drawn to 192 and 512 pixel
  PNGs on a canvas in the browser). The action form offers "open in a window". The limit
  constants in `page-editor/tree.ts`, `nav-editor/tree.ts`, `PageMeta.tsx` and
  `roles-editor/model.ts` are replaced by `limits` and `GRANT_KEYS` from the packages.
- `apps/admin`: `src/routes/upgrades/review.tsx` (new): one tenant's plan, each merged object
  with its units, the three versions side by side, and the choice per unit; `page.tsx` and
  `change-list.tsx` link to it. `src/views/tenants/plan.tsx` lists the four limit keys.
  `src/routes/templates/source.ts` passes all grants and features.
- Blocks: no block changes. A block still gets data only through the hooks of `@erp/blocks`.
- Text: every new label is a catalog key in `packages/i18n/locales/` (namespaces `builder`,
  `shell`, `admin`); directions are logical.

## 5. Isolation, sign-in and permissions

Sign-in does not change. What changes: two tenant tables and a new store; a cache keyed per
tenant; an online step that writes every tenant's configuration; a public route and a public
file kind; seven grants where there were two; the rule where grants are read; three preview
modes; trimming of pages per role.

Attack cases for the isolation suite (K1, `packages/server/test/isolation`, registries in
`packages/server/test/isolation-inputs/`):

1. Tenant B reads, inserts into, updates or deletes rows of `config_object_revs` and
   `config_draft_entries` of tenant A: nothing, through the client role and through the API.
2. The client role updates or deletes a row of `config_object_revs`: refused by the grants.
3. Two tenants pinned to one template, with the same version number and the same role ids,
   and different tenant documents: `config.resolved` of each never returns the other's (the
   cache key).
4. A preview request right after a published one, same user, and the reverse: the published
   answer never contains anything of the draft (the cache is not used for a preview).
5. `GET /api/manifest.webmanifest` and `branding.get` on tenant A's hostname never carry B's
   name, colours or icon; `/api/files/<id of B's icon>` on A's hostname is `404`; a file of
   another kind stays `404`.
6. `builder.themeUpload` from tenant A writes only A's rows; a file that is no PNG, JPEG or
   WebP, or an icon of the wrong size, is refused.
7. The online steps: after 0400 and 0401 on a database with two customized tenants, each
   tenant's versions hold only its own entries (compared with the documents before).

Cases for the permission matrix (K2) and its two new suites:

1. `packages/permissions/test/preview-matrix.test.ts`: for every ordered pair of roles of the
   frozen matrix and every case of it, the decision under `intersectPolicies` equals "both
   allow"; hidden and read-only fields are the unions; under `readOnlyPolicy` every write is
   refused. `tools/kpi/k2.mjs` runs this suite beside the frozen one.
2. `packages/server/test/permissions/builder-grants.test.ts`: every builder procedure against
   a user with no grant, each single grant, and `customize`; every operation kind against
   every object kind. A user with only `config.edit.pages` cannot touch a role, a record type
   or a field, cannot publish, discard or roll back.
3. The escalation: a user with only `config.edit.roles` adds `config.publish` and a wider
   rule to their own role in the draft, then sends `x-config-preview: live` and calls
   `builder.publish`, a record write and a record read of a type they may not read: all
   refused; `me.get` shows the published grants.
4. A non-publisher's preview ignores the draft's roles, record types and fields, including a
   field that was removed from the published configuration and is added again in the draft
   under its old id: its old values are not returned.
5. `x-config-preview-roles` naming a role with wider access than the previewer: no record,
   field or action beyond the previewer's own; naming a narrower role: what that role sees;
   every write refused, also with `live`; without the feature key, without a builder grant or
   without the preview header: ignored.
6. A block limited to role X, at the root, in `children` and in a slot: absent from
   `config.resolved` for a user without X; `homePageId` never names a page the user does not
   keep.
7. Feature keys off: the three kinds of write of 4.5 are refused.

What the independent reviewer (an agent that did not see the work; the review of the step
named) must examine:

- Permissions and preview (T04S01 to T04S04, T04S10): `withAccess` and every reader of grants
  (no path reads grants from a preview); the per-operation check (kind taken from the stored
  entry, not from the request); `previewDoc` (no id can change kind to slip through);
  `intersectPolicies` and `readOnlyPolicy` (including `all`, absent types and conditions that
  name hidden fields); that no write path ignores the read-only policy; the trimming in
  `resolveConfig`; the changed clauses of permissions.md and configuration.md §8.
- Storage (T04S05 to T04S08): the two tables (primary key, `tenant_fn.protect`, grants), every
  query of `object-store.ts` (tenant handle only, no raw connection), the dispatcher under the
  lock, step 0400 as the migrator, the marker failing closed, the cache key and its bypass,
  the reverse tool.
- Conversion and upgrade (T04S16, T04S17): the equality proof and what happens when it fails,
  rollback across the conversion, the defaults of `rebasePatch` (nothing of a tenant lost
  without a choice), `applyUpgrade` given choices that name another tenant's objects.
- Public surface (T04S21): the manifest route and `brandingOf` answer only for the host's
  tenant, the upload checks, the file kinds served before sign-in.

## 6. Frozen contract clauses changed

The head of configuration.md says a clause is never edited by a build step. The owner's
standing consent (D11, `docs/DECISIONS.md`) is later and wider: the clauses are edited in
place, each changed file gets its record line, and "Deviations" gains one line naming part 4.

`docs/contracts/configuration.md`:

| Clause | New wording (in short) | Why |
| --- | --- | --- |
| §1.1 | `CONFIG_SCHEMA_VERSION` = 2; the empty document has `schemaVersion: 2`; "at most 2000 objects" is replaced by the fair-use limit of §6.7 | format 2; no fixed limit |
| §1.2 | kinds gain `theme`; an entry with `base` has exactly one of `body` and `patch`; `ConfigObject` may have `patch` | theme; sparse overrides |
| §2.4, §2.5 | a `roles` list has 1 or more different role ids; the limit is §6.7's | roles without a fixed limit |
| §2.6 | `BlockNode` gains `roles?`; "at most 500 nodes" goes to §6.7; depth 12 stays | blocks per role |
| §2.7 | six actions; `openModal` has the members of `openDrawer`; a modal is a page opened with `openModal` | modal pages |
| §2.8 | `role` gains `homePageId?`, `order?`; grant keys are the seven of `GRANT_KEYS` | home page per role; five permissions |
| §2.9 (new) | `theme` body (3.2 above) | theme |
| §3.2 | a patch entry is applied to the body below (`applyPatch`); a `body` entry replaces it whole | merge inside an object |
| §3.3 | an override is a `body` or a `patch` entry; an orphan is always a `body` entry | same |
| §4.1 | `too_large` only for depth, params and vars; patch shape is `invalid_shape` | limits moved |
| §4.2 | `invalid_nesting` is a cycle only; new `stale_patch`, `duplicate_theme` | limits moved; patches; theme |
| §4.3 | references gain block `roles`, `openModal`, `role.homePageId` | new members |
| §5.5, §5.10 | grants are the seven keys; the builder exception is "one of the five `config.*` grants" | five permissions |
| §5.9 | nodes hidden by `roles` are removed and `roles` is not sent; `homePageId` | blocks per role; home page |
| §6.2 | with `patches`, `update` on a template object writes a patch; a null diff deletes the entry | sparse overrides |
| §6.7 | `too_large` by the limits of the target (four keys, defaults), owner `tenant` only | fair-use limits |
| §7.1 to §7.3 | storage 2: the two tables, the marker, `config_state.storage`; the functions behave the same; the caller checks the grants of 4.5 | versions per object |
| §7.8 | in storage 2, after a change of pins the draft's touched patches are rebased | patches |
| §8.2, §8.3 | preview conditions, the two stacks, read-only, live actions, preview as roles (4.4 above) | decision 011 |
| §10.2, §10.4, §10.5 | row 4 for a patch entry is `merged` with units; `doc` holds the rebased entries; the draft's patches are rebased | merge at upgrade |
| §10.3 | "an override replaces a whole body" holds for `body` entries only | same |
| §10.7 | `applyUpgrade` takes `choices` | review item by item |
| §11.2, §11.5 | versions 1 and 2 are known, 3 is refused; folder `v2`; `v1` unchanged | format 2 |
| §12 | the rows name the changed files | follows |

`docs/contracts/permissions.md`: §1.2 (`grants` has the seven keys; what each opens;
`customize` implies the five) and §2.8 (`grantsOf` returns seven keys; the implication). New
§2.9: `intersectPolicies`, `readOnlyPolicy`.

Frozen tests changed, each with its record line: `packages/config/test/contract/format.test.ts`
(version 2 known, 3 refused; limits; patch shape), `fixtures.test.ts` (folder `v2`),
`lifecycle.test.ts` and `helpers.ts` (both storages; patches from `update`),
`resolve-cases.json` and `resolve.test.ts` (seven grants; new cases), `upgrade-cases.json` and
`upgrade.test.ts` (merged items), `packages/server-admin/test/contract/apply-upgrade.test.ts`
(choices), and any frozen test under `packages/permissions/test/contract/` that compares a
whole grants object. `matrix.test.ts` is not changed. records.md and `expr-cases.json` are not
changed.

## 7. What people using the app notice, and how it is kept small

- One refresh prompt when the release raises `MIN_CLIENT_BUILD`.
- People who build: the preview no longer changes data until "Live actions" is switched on.
  Everything else in the builder works as before for a holder of `customize`.
- Nobody else notices anything until a tenant uses a new feature: the three feature keys are
  off, `/` shows the welcome text until a role has a home page, branding is today's until a
  theme is published, the installed app keeps its identity (`id: '/'`) and gets the tenant's
  name and icon at the browser's next manifest check.
- The online steps run tenant by tenant, a short transaction each; a tenant's builder waits
  for that moment at most. What every user sees is proven equal before anything is written.

## 8. Stand-ins and `docs/HUMAN_TODO.md`

No account is needed and nothing is stood in for. Lines to add:

- Section 6 (deployment): "After the release of part 4 is live, run `pnpm db:online` (steps
  `0400_config_object_rows`, `0401_config_overrides`) and read its last lines: tenants listed
  as skipped keep working in the old form; report them."
- Section 5 (environment): "With the release of part 4 set `MIN_CLIENT_BUILD` to its build
  id (one refresh prompt for everyone)."
- Section 12 (before the first paying customer): "Decide the plan values of `config.objects`,
  `config.rolesPerItem`, `config.pageNodes`, `config.navDepth` and which plans get
  `builder.role_apps`, `builder.role_preview`, `builder.theme`. Until then the defaults
  (5000, 500, 2000, 8) apply and the keys are off."
- Section 9 (live checks skipped): "Install the app from a tenant hostname on an Android
  phone and an iPhone: the home-screen name and icon are the tenant's."

## 9. Tests and measurements

- Pure: `packages/config/test/merge-laws.test.ts` (L1 to L5, 2000 generated cases per kind,
  fixed seed), `merge.test.ts` (hand-written cases per unit), `limits.test.ts`,
  `preview-doc.test.ts`, `resolve-roles.test.ts` (trimming, home page, equal role sets).
- Stores: the frozen lifecycle suite on both storages; `packages/config/test/server/
  object-store.test.ts` (what a publish writes), `resolve-cache.test.ts`, `convert.test.ts`.
- Conversion rehearsal: `packages/config/fixtures/convert/*.json`, one customized tenant per
  file (`{ about, on, versions: [{ pins, source, doc }], draft? }`), at least: every tenant
  fixture of `fixtures/v1/`, a tenant with overrides of all five kinds, one whose override is
  older than its template object, one with an orphan and a tombstone, one with an open draft,
  one with 30 versions. For each: 0400 then 0401; every version reads back equal; live objects
  and `resolveConfig` for three role sets equal before and after; rollback to the version
  before the conversion gives the legacy entries; `--to-documents` gives storage 1 back.
  `tools/kpi/k7.mjs` runs this suite beside `fixtures.test.ts`.
- Permissions and isolation: section 5.
- Browser (`pnpm test:e2e`): `e2e/builder-permissions.spec.ts`, `e2e/builder-preview.spec.ts`
  (read-only, live actions, view as a role), `e2e/builder-many-roles.spec.ts` (60 roles:
  search, copy a role's app, block roles, home page), `e2e/builder-theme.spec.ts`,
  `e2e/modal.spec.ts`, `e2e/admin/upgrade-review.spec.ts`; `e2e/a11y` scans the theme editor,
  the role picker, the modal and the review screen. `pnpm test:pwa`: the manifest on a tenant
  hostname carries the tenant's name and icon; the app stays installable before sign-in.
- KPIs: K1, K2, K4 (`pnpm rehearse:upgrade`, with `pnpm db:online` run in the rehearsal
  database while the load runs), K7 (v1, v2 and the conversion fixtures, 100 %), K3, K5 and K6
  not worse. Track KPIs: KF9a merge laws 100 %; KF9b conversion equality 100 % of fixtures;
  KF9c a publish of one changed page in a tenant of 5000 objects inserts 1 row into
  `config_object_revs` and 1 into `config_versions` (`doc` under 200 bytes); KF9d
  `config.resolved` with 5000 objects and 300 roles: under 1500 ms on a cold cache and under
  20 ms on a warm one, `resolveConfig` called once for two requests of one role set.
- Acceptance: `pnpm verify`; `pnpm test:e2e`; `pnpm test:a11y`; `pnpm test:pwa`;
  `pnpm kpi:k1`; `pnpm kpi:k2`; `pnpm kpi:k7` (each with `--gate` once T00 is merged);
  `pnpm rehearse:upgrade`; `pnpm check:contract`; `pnpm check:migrations`;
  `node tools/checks/frozen.mjs --reviewed` (once T00 is merged);
  `pnpm test packages/config/test/merge-laws.test.ts packages/config/test/server`.

## 10. Interfaces other parts rely on, and assumptions

Stable from part 4 on:

- Format 2 as in 3.2; `diffBody`, `applyPatch`, `rebasePatch`, `materialize`, `previewDoc`,
  `roleAppUnits`, `configLimitsOf`, `DEFAULT_CONFIG_LIMITS` from `@erp/config`.
- `@erp/config/server`: the eight store functions, unchanged in shape; `loadAccess` with
  `preview`; `loadTheme`. Nobody reads `config_versions.doc` or `config_state.draft` directly.
- The seven `GRANT_KEYS`; `ctx.grants` as the only place a grant is read; `ProcedureMeta.grant`
  as one key or a list; `intersectPolicies`, `readOnlyPolicy`.
- Headers `x-config-preview` (`1`, `live`) and `x-config-preview-roles`.
- `brandingOf`; `GET /api/manifest.webmanifest`; file kind `app_icon`.
- Limit keys `config.objects`, `config.rolesPerItem`, `config.pageNodes`, `config.navDepth`;
  feature keys `builder.role_apps`, `builder.role_preview`, `builder.theme`.
- `ResolvedConfig.homePageId`; the action `openModal`; the address `modal=<pageId>`.

Shared files. F9 **rewrites** these; other designers should stay out of them:
`packages/config/src/**`, `packages/builder/src/**`, `packages/server/src/context.ts`,
`packages/server/src/procedures/builder.ts`, `packages/api-contract/src/contract/builder.ts`,
`packages/api-contract/src/schemas/config.ts`, `packages/runtime/src/actions.ts`,
`packages/runtime/src/render/{location.ts,reach.ts,DrawerHost.tsx}`,
`packages/server-admin/src/config/upgrade.ts`, `packages/server-admin/src/procedures/upgrades.ts`,
`apps/admin/src/routes/upgrades/**`, `apps/client/src/views/builder.tsx`, and the frozen files
of section 6.

F9 makes **small, local edits** in these: `apps/client/src/router.tsx` (the index route's
component), `apps/client/src/views/shell.tsx` (the one condition of the builder menu entry),
`apps/client/src/api.ts` (the preview client), `apps/client/index.html` (one link),
`apps/client/vite.config.ts` (the `manifest` option), `apps/client/server/index.ts` (the
colours route calls `brandingOf`), `packages/permissions/src/contract.ts` (`GRANT_KEYS`) and
the file that holds `grantsOf`, `packages/api-contract/src/meta.ts`,
`packages/api-contract/src/contract/{branding,config,me}.ts`,
`packages/api-contract-admin/src/contract.ts` (`upgrades.*` only),
`packages/server/src/middleware/{rpc,context}.ts`, `packages/server/src/procedures/{branding,me}.ts`,
`packages/server/src/routes/{index,files}.ts`, `packages/server/src/provision.ts`,
`packages/config/src/features.ts`, `packages/db/src/schema/tenant.ts`,
`packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json`,
`packages/server/test/isolation-inputs/*`, `tools/kpi/k2.mjs`, `tools/kpi/k7.mjs`,
`tools/search/backfill.ts` (one import), `apps/admin/src/views/tenants/plan.tsx`,
`packages/i18n/locales/*` (new keys only), `e2e/pwa/pwa.spec.ts`, `docs/DECISIONS.md` and
`docs/HUMAN_TODO.md` (new lines at the end of a section).

Assumed about parts not built:

- T00 (the frozen-contract guard) may not be merged when T04 starts. A step that changes a
  frozen file writes its record line in the form of `docs/design/part-00.md` either way, with
  `pnpm contract:record` when the command exists and by hand (`sha256sum`) when it does not.
- T01's read-only banner and staff-access list and T00's search box live in
  `apps/client/src/views/shell.tsx` and their own files; F9 touches one condition there.
- T03 (F2, files) may replace the file adapter; F9 uses only `storeFile`, `readFile` and the
  kind names `logo` and `app_icon`.
- F10 (part 12) builds the delegation rule on the five grants and on `ctx.grants`, and owns
  `USER_ROLES_MAX`. F14 (TF14) builds on format 2 and the object store.
- The automations part gives `config.edit.workflows` its object kinds and adds them to the
  kind table of `builder.draftApply`.

## 11. Corrections

- `autobuild/tracks.json`, T04: `steps_estimate` 13 is too low; the outline has 26 small steps,
  12 of them with an independent Fable review. `needs: []` is right. No split
  (2.15). The build order's 5.8 / 4.5 thousand lines is low by about half: the merge, the
  second store and the conversion were not counted.
- `autobuild/tracks.json`, T12 (F10, F12): add `T04` to `needs`. F10's delegation rule is
  written over the five builder permissions and `ctx.grants`, and both tracks change
  `GRANT_KEYS` and `packages/server/src/context.ts`.
- `docs/plan/BUILD_ORDER.md`, "What interrupts people": add for part 4 that the builder's
  preview becomes read-only until "Live actions" is switched on.
- `docs/plan/ROADMAP.md`, F9: the four limit constants are not removed (the contract file
  never removes a member); they stop being enforced. "Tenant changes to pages are converted"
  covers overrides of every kind, not only pages.
- `autobuild/audit/code-facts-and-contracts.md` misses these clauses for F9: configuration.md
  §1.2, §4.3, §5.5, §5.9 (named there) with §5.10, §7.1 to §7.3, §7.8, §8.2, §8.3, §10.5,
  §10.7, §11.5 and the new §2.9; permissions.md gains §2.9. records.md §4.2 is not changed
  (2.7).
- Later cleanup, not in any track yet: remove the storage-1 path once every tenant is in
  storage 2; page the builder's object list for very large configurations.
