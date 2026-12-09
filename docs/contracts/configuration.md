# Contract: configuration layers, versions, templates and upgrades

Pins R15, R16, R17, R38 and R39, and the configuration side of R12, R18, R33 and R40. Types, limits and error classes: `packages/config/src/contract.ts` (server side: `src/server/contract.ts`). This document builds on records.md (`SchemaView`, expressions) and permissions.md (the rule format): where it says nothing, they hold as written. The frozen files in `packages/config/test/contract/` cite the clauses below (§12); the code is built to satisfy them. A clause is never edited by a build step; a later step may only append a section "Deviations".

## 1. Documents and objects

- **1.1** A configuration document is `ConfigDoc = { schemaVersion, objects }`, exactly these members (R39). One format serves two uses: a *template document* (`platform.template_versions.doc`) and a *tenant document* (`tenant.config_versions.doc` and the draft, §7). A document is written with `schemaVersion` = `CONFIG_SCHEMA_VERSION` = 2 (format 2, §11); a document of format 1 is still read (§11.2). The order of `objects` carries no meaning; every function and store of this contract writes them in ascending order of `id`. The number of objects is no format rule: a tenant document may hold as many as its fair-use limit `config.objects` lets a tenant write (§6.7); nothing refuses to read a document for its size. The *empty document* is `{ schemaVersion: 2, objects: [] }`.
- **1.2** Record types, fields, navigation items, pages, roles and the theme are separate objects (R38): `ConfigObject = { id, kind, key, rev, base?, removed?, body }`, no other member. `kind` is one of `OBJECT_KINDS`: `record_type`, `field`, `nav_item`, `page`, `role`, `theme` (the last one since format 2); `body` has the form of its kind (§2). `base = { layer, rev }` and `removed: true` occur only on an entry that replaces or hides an object of a lower layer (§3.3). An entry with `removed: true` is a *tombstone*: it has `base` and no `body`. Every other entry has no `removed` and exactly one of `body` and `patch`. Since format 2 a tenant document may hold a *patch entry* `{ id, kind, key, rev, base, patch }`: an override stored as only the units the tenant changed (`ObjectPatch`, design part 4, 3.2), which the overlay applies to the body live below (§3.2). A patch entry always has `base`; it has the `kind` and `key` of the object below, so it can never give an id another kind (§4.2). Since part 8 `OBJECT_KINDS` also holds `workflow`, after `theme` (design part 8, 2.22): format 2 gained the kind without a new format version, so no stored document changes and every stored document of format 2 still opens; a build from before part 8 refuses a document that holds a workflow as `invalid_shape` (§4.1), failing closed.
- **1.3** Ids. `id` is a lower-case UUID (`ID_PATTERN`) made with `newId()`. It is permanent (R38): an object keeps its id in every version and in every layer, an id never names a second object, and it occurs once in a document. Every reference inside a body and every block node id is a lower-case UUID too.
- **1.4** Short keys. `key` matches `^[a-z][a-z0-9_]{0,39}$` (`KEY_PATTERN`) and never changes. Among the live objects of a stack (§3.2) a key is unique per kind, and for fields per record type. Keys starting with `x_` (`TENANT_KEY_PREFIX`) belong to tenants: an object first written in a tenant document has such a key, an object of a template never has one. A later template version can therefore never collide with the key of something a tenant added.
- **1.5** `rev` is a positive integer owned by the layer that holds the entry; §6.6 says how it rises. On an override, `rev` is the tenant's and `base.rev` the template's.

## 2. Bodies

Every body has exactly the members listed; `?` marks an optional one, which is absent when it does not apply (never `null`).

- **2.1** `LocalizedText` (R26) is an object from language tag (`^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`) to text: `en` is always present, every text has 1 to 200 characters (`TEXT_MAX`).
- **2.2** `record_type`: `{ name, pluralName, storage, table?, labelFieldId? }`. `name` and `pluralName` are `LocalizedText`. `storage`, `table` and `labelFieldId` are those of `RecordTypeDef` (records.md §3.1); `storage` and `table` never change.
- **2.3** `field`: `{ typeId, type, name, order, required?, indexed?, column?, options?, targetTypeId? }`. `typeId` is the record type the field belongs to; a field is always its own object, also when a tenant adds it to a template's record type (R38). `type` is a `FieldTypeKey`; `typeId`, `type` and `column` never change. `name` is `LocalizedText`; `order` is a finite number; `required` and `indexed` are booleans; `options` is `{ id, label: LocalizedText }[]` with ids as records.md §3.2 demands; `column`, `options` and `targetTypeId` follow `FieldDef`.
- **2.4** `nav_item` (R12): `{ label, order, icon?, parentId?, pageId?, roles? }`. `label` is `LocalizedText`; `order` a finite number; `icon` matches `^[a-z][a-z0-9-]{0,39}$`; `parentId` names the item it sits under (absent: top level of the sidebar); `pageId` names the page it opens, and an item without it is a *group*; an item with a page under an item with a page is a subpage. `roles` limits the item to these roles: 1 or more different role ids, at most as many as the fair-use limit `config.rolesPerItem` lets a tenant write (§6.7); absent means everyone.
- **2.5** `page` (R13, R40): `{ title, params, vars, root, roles?, feature? }`. `title` is `LocalizedText`. `params` (at most 20): `{ name, type, required? }`, the values a page is opened with, `page.<name>` in expressions. `vars` (at most 50): `{ name, type, initial? }`, the state of an open page, `vars.<name>` in expressions. `name` matches `^[A-Za-z][A-Za-z0-9_]{0,63}$` and is unique among the params, and among the vars, of the page; `type` is one of `PARAM_TYPES`: `text`, `number`, `boolean`, `date`, `id`; `required` is a boolean; `initial` is a value of the type (a string, a finite number, a boolean, a real `YYYY-MM-DD`, a lower-case UUID). `root` is a `BlockNode`. `roles` is as in §2.4. `feature` is a feature key (`^[a-z][a-z0-9_.]{0,39}$`), not checked against any list.
- **2.6** `BlockNode = { id, type, v, settings, on?, visibleWhen?, roles?, children?, slots? }`. This is the platform's own page format; no editor library's format is ever stored (R39), an editor converts to and from it. `id` is unique within the page; `type` matches `^[a-z][A-Za-z0-9_.-]{0,63}$` and is checked against no registry, so a new block type needs no change here (R40); `v` is a positive integer, the version of the block type the settings were written for. `settings` is a JSON object and **opaque**: `@erp/config` stores it and hands it on exactly as it is and never reads, compares by meaning, validates or migrates it (the block's own `migrate` does). `on` maps an event name (`^[a-z][A-Za-z0-9]{0,39}$`) to an `Action`. `visibleWhen` is an expression that `parseExpr` accepts; nothing more of it is checked. `roles` (format 2) limits the node to these roles, a list as in §2.4; absent means everyone. `children` is `BlockNode[]`; `slots` maps a slot name (`^[a-z][A-Za-z0-9_-]{0,39}$`) to `BlockNode[]`; a node has one of the two or neither. A page has depth 12 at most (`PAGE_DEPTH_MAX`; `root` is depth 1); the number of its nodes is the fair-use limit `config.pageNodes` of §6.7, which no reader checks. Tabs are a container block whose active tab is a page variable; a drawer is a page opened with `openDrawer`.
- **2.7** `Action` binds an event to one of seven actions (`ACTION_KINDS`, R40; `openModal` since format 2, `runWorkflow` since part 8), each with exactly these members; an operand is that of records.md §4.2. A modal is a page opened with `openModal`:

  | `do` | Members |
  | --- | --- |
  | `openPage`, `openDrawer`, `openModal` | `pageId`, `params?`: param name to operand |
  | `createRecord` | `typeId`, `values`: field id to operand |
  | `updateRecord` | `typeId`, `id`: operand, `values`: field id to operand |
  | `setVariable` | `name`: a variable of the same page, `value`: operand |
  | `runWorkflow` | `workflowId` (a workflow), `recordId?`: operand |

- **2.8** `role`: `{ name, grants, rules, homePageId?, order? }`. `name` is `LocalizedText`; `grants` and `rules` are exactly those of permissions.md §1.2 to §1.5, and `{ id: <object id>, grants, rules }` is the `RoleDef` that `buildAccessPolicy` takes. Since format 2: `homePageId` names a page, the one the role's app opens on; `order` is a finite number, roles are listed by `order` (absent counts as 0), then id. The shape check that permissions.md §1.6 leaves to this contract: `grants` has only keys of `GRANT_KEYS` (the seven of permissions.md §1.2) with boolean values; `rules` has record type ids as keys and `TypeRule`s with only `read`, `create`, `update`, `delete` (`{ allow: boolean, when? }`, `when` accepted by `parseExpr`) and `fields` (field id to `hidden` or `readonly`).
- **2.9** `theme` (format 2): `{ appName?, shortName?, colors?, logoFileId?, icons? }`, the look of the tenant's app. `appName` has 1 to 60 characters, `shortName` 1 to 12; `colors` is `{ primary?, accent? }`, each value matching `^#[0-9a-f]{6}$`; `logoFileId` is a lower-case UUID (a file); `icons` is `{ s192, s512, maskable512? }`, each a lower-case UUID (a file). A stack has at most one live theme (§4.2).
- **2.10** `workflow` (part 8): the body is `WorkflowBody` of `@erp/workflow`, `{ name, description?, enabled, trigger, runAs, start?, steps }`, its shape checked by `workflowBodySchema` of that package (exported by `@erp/config` as `workflowObjectBodySchema`); any departure from that shape is `invalid_shape` at `objects.<id>` (§4.1). The format document is `docs/WORKFLOWS.md`. A workflow is configuration (draft, publish, rollback, templates) and never reaches a browser through `resolveConfig` (§5.9).

## 3. Layers

- **3.1** A tenant runs an ordered list of pinned layers plus its own document (R38). `pins: Pin[]`, `Pin = { templateId, version }`, lowest layer first, each naming a published template version, no template twice. Today a tenant has at most one pin (`PINS_MAX`; the stores refuse more); the pure functions take any number. A *stack* is `ConfigStack = { layers, doc }`: `layers` are `ConfigLayer = { templateId, version, doc }`, the documents of the pins in their order, and `doc` is the tenant document on top. A template on its own is the stack of its one layer under the empty document.
- **3.2** Overlay. Start with nothing live. Take each layer in order and then the tenant document; for each of its entries: a tombstone removes its id from the live objects; a patch entry (§1.2) makes `applyPatch(kind, <body live below>, patch).body` the live body of its id, with the entry's `id`, `kind`, `key`, `rev` and `base`; any other entry becomes the live object of its id, replacing the one from below **whole**. A patch entry that does not apply (no live object below, one of another kind, a unit `applyPatch` skips, or a result that fails §4.1 for its kind) changes nothing: the object below stays live, unpatched, never half-applied, and `stackIssues` reports it (§4.2). What remains are the *live objects* of the stack, each belonging to the layer its entry came from.
- **3.3** In a document that has layers below it, an entry is one of:
  - an *own object*: its id is not live below. It has no `base`. A field a tenant adds to a template's record type is an own `field` whose `typeId` is that type's id (R38);
  - an *override*: its id is live below. It records the id and version of the object it replaces (R38): `base = { layer: <templateId of the layer that object belongs to>, rev: <that object's rev when the override was written> }`, and it has that object's `kind` and `key`. It is a `body` entry (a whole replacement, the legacy form) or a patch entry (§1.2, tenant documents only);
  - a *tombstone* (§1.2), which hides the object below (`removed`);
  - an *orphan*: an entry with `base` whose id is no longer live below, because the template dropped the object. An orphan override counts as an own object in everything that follows; an orphan tombstone hides nothing. Neither is an error. An orphan override is always a `body` entry: every writer that changes pins turns a patch entry whose object is gone into the whole body it made (§7.8); a patch entry with nothing live below is `stale_patch` (§4.2).
- **3.4** A template document (a lowest layer) has only own objects: no entry has `base` or `removed`.
- **3.5** `effectiveConfig(stack): EffectiveConfig` reads every document with `parseConfigDoc` (§11.3) and returns `{ objects }`: the live objects, ordered by kind in the order of `OBJECT_KINDS`, then by id. It is the same for every user, pure as §5.1 says, and total: only a document that does not parse makes it throw.
- **3.6** `toSchemaView(effective): SchemaView` gives what the record store takes, hidden fields included: one `RecordTypeDef` `{ id, key, storage, table?, labelFieldId?, fields }` per live record type, in ascending order of key, then id; `fields` are the live fields whose `typeId` is the type, by `order`, then id, each `{ id, key, type, required?, indexed?, column?, options?, targetTypeId? }` with `options` reduced to `{ id }`. A field whose `typeId` names no live record type is in no type. `rolesOf(effective, roleIds): RoleDef[]` gives `{ id, grants, rules }` for each live role whose id is in `roleIds`, ascending by id; an id that names no role is ignored and an id given twice counts once (permissions.md §7.1).

## 4. What a document and a stack must satisfy

An issue is `ConfigIssue = { path, code, message? }`; tests and callers rely on `path` and `code` only. Every list of issues holds each pair of `path` and `code` once, sorted by `path`, then `code`; where two functions are named for one list, it is their issues together, in that same form.

- **4.1** Format: one document alone. `parseConfigDoc(input)` returns the document or throws `ConfigFormatError` (`code` `CONFIG_FORMAT`, `issues`) with all of:
  - `{ path: 'schemaVersion', code: 'invalid_shape' }`: not an object, or `schemaVersion` is missing or not an integer; `unsupported_version` at the same path: an integer that is no known version (§11.2). Nothing else is reported then;
  - `{ path: 'objects', code }`: `invalid_shape` (`objects` is not an array, or the document has another member);
  - `{ path: 'objects.<index>', code: 'invalid_id' }`: the entry is not an object or its `id` is no lower-case UUID; nothing else is reported for it;
  - `{ path: 'objects.<id>', code }` for every other entry: `duplicate_id` (the id occurred earlier in the document; nothing else is reported for the later entry; also: two block nodes of the page have one id), `invalid_key` (§1.4 pattern), `invalid_condition` (`parseExpr` refuses a `when` or a `visibleWhen`), `too_large` (a page deeper than 12, §2.6; the params and vars of §2.5), `invalid_shape` (any other departure from §1.2, §1.3, §1.5 and §2: a member that is missing, unknown, of the wrong type or outside its pattern or limit, a `setVariable` that names no variable of its page, a tombstone with a body or a patch; a `patch` without `base`, an entry with both `body` and `patch`, or a `patch` that `isObjectPatch` refuses for the entry's kind). A patch entry's body is judged where it is applied (§3.2, §4.2), not here.
- **4.2** Soundness: a whole stack. `stackIssues(stack): ConfigIssue[]` is empty for a sound stack; every path is `objects.<id>`. It reads documents as §3.5 does. Rules on entries, where `l` is the object that is live below an entry `o` under the same id (§3.2):
  - `invalid_base`: `l` exists and `o.base` is absent or `o.base.layer` is not the `templateId` of the layer `l` belongs to; or `o.base` is present and names no layer below `o` (so any `base` in a lowest layer, §3.4);
  - `kind_changed`, `key_changed`, `type_changed`, `storage_changed`: `o` is an override or tombstone that differs from `l` in something permanent (§4.4); a patch entry is judged by the object it makes of `l` (by its own `kind` and `key` when it does not apply), so one whose `kind` is not `l`'s is `kind_changed` and is never applied;
  - `stale_patch`: a patch entry that does not apply (§3.2): no live object below it, a unit `applyPatch` skips, or a patched body that fails §4.1 for its kind. The live object is then the one below, unpatched. No version is ever written with it (§4.5): every writer that changes pins rebases the patches first (§7.8);
  - `reserved_key` (§1.4): an entry of a layer whose key starts with `x_`; an entry of the tenant document without `base` whose key does not.

  Rules on the live objects:
  - `duplicate_key`: two live objects of one kind have one key (fields: two fields of one `typeId`); reported at each of them but the one with the smallest id;
  - `duplicate_theme`: more than one live theme; reported at each of them but the one with the smallest id;
  - `invalid_storage`, `invalid_column`, `invalid_options`, `invalid_target`, `invalid_label`: the issues `schemaIssues(toSchemaView(effective))` gives with these codes (records.md §3.2), at the type or field they name. `targetTypeId` and `labelFieldId` are checked here and nowhere else;
  - `missing_ref`: a reference of §4.3 names no live object of the kind it must name, or a field that does not belong to the record type it must belong to; reported at the object that holds the reference;
  - `invalid_nesting`: a navigation item that is its own ancestor (a cycle); how deep the navigation goes is the fair-use limit `config.navDepth` of §6.7, which no reader checks;
  - `invalid_condition`: the `when` of a rule whose record type is live is refused when checked as `evaluate` checks an expression (records.md §4.6) on a record of that type without values: an unknown or foreign field, an operator the type lacks, a mismatch. The result does not depend on the scope.
  - at a live workflow (part 8): `invalid_formula` (a formula or a template placeholder that fails the check of the formula language with the purposes `condition` and `value`, a name the workflow does not give where it stands, a field hidden from the checker included), `invalid_workflow` (any other issue of `treeIssues` of `@erp/workflow`: shape, step ids, branches, reachability, names, trigger events, texts), `run_as_required` (a `schedule` or `webhook` trigger whose `runAs` is not a role), `start_missing` (no `start`, also with no steps) and `trigger_needs_type` (a `record` trigger whose record type is not live; that is a `missing_ref` too). Each pair once.
- **4.3** References. `referencedIds(object): string[]` returns the ids an entry names through the members below, each once, ascending; `[]` for a tombstone.

  | Member | Must name |
  | --- | --- |
  | `field.typeId` | a record type |
  | `field.targetTypeId`, `record_type.labelFieldId` | checked by the schema rule of §4.2 |
  | `nav_item.parentId` | a navigation item |
  | `nav_item.pageId`; `pageId` of an `openPage`, `openDrawer` or `openModal` action anywhere in a page; `role.homePageId` | a page |
  | `workflowId` of a `runWorkflow` action anywhere in a page | a workflow |
  | `roles` of a navigation item, a page or a block node anywhere in a page | roles |
  | `typeId` of a `createRecord` or `updateRecord` action | a record type |
  | the keys of such an action's `values` | fields of that record type |
  | the keys of a role's `rules` | record types |
  | the keys of a rule's `fields`; the field operands of its `when` that are no system field name | fields of the rule's record type (a `when` is reported by `invalid_condition`, not `missing_ref`) |
  | a workflow's `trigger.typeId` (a record or button trigger); the `typeId` of a `createRecord` step and the `target.typeId` of an `updateRecord` step whose target is a formula | a record type |
  | a record trigger's `fields` | fields of the trigger's record type |
  | the keys of a `createRecord` or `updateRecord` step's `values` | fields of that step's record type (of the trigger's or a saved record's type for an `updateRecord` step; any field while that type is not known) |
  | a workflow's `runAs.roleId`, a button trigger's `roles`, the `roles` of a step's recipients (`to`, `approvers`, `escalateTo`) | roles |

  Not references, and checked by nobody here: anything inside `settings`, the field operands of a `visibleWhen` and of an action's operands, and the keys of an action's `params`. A workflow's references are what `workflowRefs(body)` of `@erp/workflow` lists of the kinds `record_type`, `field` (of the record type in its `typeId`) and `role`, the rows above; the users and connections it names are tenant data and no references; a body the schema refuses names nothing.
- **4.4** Permanence. `changeIssues(before: ConfigStack, after: ConfigStack): ConfigIssue[]` compares the objects that are live in both stacks under one id, at `objects.<id>`: `kind_changed` (the kind differs), `key_changed` (the key), `type_changed` (a field's `type` or `typeId`), `storage_changed` (a record type's `storage` or `table`, a field's `column`). Objects that are live in one stack only, and every other difference, are no issue (R35, records.md §3.3).
- **4.5** Who refuses what. A document that fails §4.1 is never stored and never read successfully. No version, of a tenant or of a template, is ever written whose stack has an issue of §4.2, or that has an issue of §4.4 against the version it replaces (§7.14, §7.16, §9.4). A draft may have such issues: draft operations do not check §4.2 or §4.4 (§6.7), `DraftView.issues` lists them, the preview still draws the draft (§5.2), and publishing is refused while one remains.

## 5. `resolveConfig`

- **5.1** `resolveConfig(input: ConfigInput, roles: readonly string[], user: PolicyUser): ResolvedConfig` is the one function that produces what a user sees (R38). `input` is a stack plus `features`, the feature keys that are on for the tenant; `roles` are the ids of the roles assigned to the user (permissions.md §7); `user` is `{ id }`, null when nobody is signed in. It is pure: no I/O, no clock, no randomness; no argument is changed; equal arguments give deep-equal results; and the order of `roles`, of `features` and of the `objects` of a document changes nothing. The result is plain JSON data. It is computed in these steps:
- **5.2** Read. Every document of `input` goes through `parseConfigDoc` (R39). A document that fails makes `resolveConfig` throw that `ConfigFormatError`. Nothing else makes it throw: a stack with issues of §4.2 resolves by the rules below.
- **5.3** Layers. `effective = effectiveConfig(input)` (§3.2 to §3.5, R38).
- **5.4** Features (R18). A page whose `feature` is not in `features` is dropped.
- **5.5** Roles. The *held* roles are `rolesOf(effective, roles)` (§3.6): the live roles among the assigned ids. With `user.id` null no role is held. `policy = buildAccessPolicy(held, user)` and `grants = grantsOf(held)` (permissions.md §2): seven keys, with the implication of permissions.md §2.8; `heldRoleIds` are the held ids, ascending.
- **5.6** Pages (R12). A page with `roles` is dropped unless one of them is held. No grant overrides this. Then the blocks: in every kept page, a block node with `roles` of which none is held is removed with everything under it (its `children` and its `slots`, at any depth); a page whose `root` is removed so is dropped as well. With `user.id` null, or no held role, only nodes without `roles` are kept. Block roles are layout, not access control: record access stays with §5.8.
- **5.7** Navigation (R12). An item is dropped when it has `roles` and none is held, when its `pageId` names no page that is left after §5.4 and §5.6, or when its `parentId` names no item that is itself kept; so a dropped item takes everything below it along, and items whose chain of parents is a cycle or leads nowhere are dropped. After that, a group without a kept child is dropped, and this is repeated until no such group is left. `navigation` holds the kept items without `parentId`; an item is `{ id, key, label, icon?, pageId?, children }`, `children` being the kept items whose `parentId` it is. Siblings, and the top level, are ordered by `order`, then id.
- **5.8** Record types and fields (R10). Let `P = policy.types[<type id>]`. A record type is dropped when `P` is absent or none of its four actions has `allow: true`. A kept type is `{ id, key, name, pluralName, storage, table?, labelFieldId?, fields, access }`:
  - `fields`: the live fields whose `typeId` is the type and whose id is not in `P.hidden`, each `{ id, key, readonly }` plus the members of its body as they are; `readonly` is `true` when the id is in `P.readonly`, else `false`; ordered by `order`, then id;
  - `labelFieldId` is left out unless it names one of these `fields`;
  - `access` has the four actions. `{ allow: false }` and `{ allow: true }` are as the policy has them; a conditional rule is `{ allow: true, when }`, unless `when` has a field operand whose id is in `P.hidden`: then it is `{ allow: true, opaque: true }` without `when`, and the server alone decides.

  So no definition, id or condition of a hidden field is in `recordTypes`. A field whose `typeId` names no live record type is in no type.
- **5.9** The rest. `pages`: each kept page as `{ id, key, title, params, vars, root }`; `root` is as stored, except that the nodes §5.6 removes are not in it and no node has the member `roles` (a hidden block never reaches the browser); nothing else inside it is filtered or changed. `roles`: every live role as `{ id, key, name }`, without grants or rules. `grants` as §5.5. `homePageId?`: the held roles (§5.5) sorted by `order` (absent counts as 0), then key, then id, and the `homePageId` of the first one that names a page kept for this user (§5.4, §5.6, so a page dropped by its feature, its `roles` or the removal of its root is passed over); when no held role names such a page, the member is absent, never `null`. `recordTypes`, `pages` and `roles` are ordered by key, then id. Strings are compared by code unit, as `<` does. Workflows (§2.10) are not part of the result: nothing of a workflow is in it, and a stack with workflows resolves exactly as the same stack without them.
- **5.10** The server sends only this result to the browser. The exception is the builder: a user who holds one of the five `config.*` grants (`config.edit.pages`, `config.edit.data`, `config.edit.workflows`, `config.edit.roles`, `config.publish`; `customize` implies them) in the **published** configuration may be given the draft and the documents of its layers (§7.11).

## 6. Draft operations

A draft is changed only by `DraftOp`s, for a tenant document and a template document alike. `applyOps(target, ops): ConfigDoc` is pure and applies them in order, each seeing the result of the ones before. `target = { owner, layers, base, doc, limits? }`: `owner` is `'tenant'` (the document on top of `layers`) or `'template'` (`layers` is empty); `base` is the document of the version the draft is based on (the empty document when there is none); `doc` is the draft before the operations. Below, *below* means live in `layers` (§3.2).

- **6.1** `{ op: 'add', object: { id, kind, key, body } }` writes a new own object. Refused with `duplicate_id` when `doc` holds an entry with that id (a tombstone or an orphan included) or the id is live below.
- **6.2** `{ op: 'update', id, body }` replaces a body whole. When `doc` holds an entry with a body under `id`, only its body changes. When `doc` holds no entry and the id is live below as `l`, it writes the override `{ id, kind: l.kind, key: l.key, base: { layer, rev: l.rev }, body }` (§3.3). Otherwise (no such object, or a tombstone in `doc`): `not_found`. With `target.patches` (storage 2; the storage-1 store does not set it, so nothing changes there), an `update` of an id that is live below as `l` (with no entry, a `body` override or a patch entry of `l`'s kind in `doc`) writes the patch entry `{ id, kind, key, rev, base: { layer, rev: l.rev }, patch: diffBody(kind, l.body, body) }`, so a legacy `body` override becomes a patch at its next update and `base` names `l` as it is now; a null difference deletes the entry, and the object follows the layers again. It is refused exactly as the whole override would be: the checks of §6.5 and §6.7 look at the body the operation supplies. An `update` of an own object or an orphan replaces the body as above. `materialize(layers, applyOps(<target with patches>, ops))` is the document `applyOps(target, ops)` gives, except that an entry whose body is the body below is absent. The store's views of the draft (`getDraft`, `applyDraftOps`, `discardDraft`, §7.11) show the materialized document, every override with its whole body; `getStoredDraft(db)` gives the open draft as stored, for the upgrade and the conversion only, never to a browser.
- **6.3** `{ op: 'remove', id }`. When the id is live below: the entry of `doc`, or a new one, becomes the tombstone `{ id, kind, key, base, removed: true }` (`base` as §6.2, kept when the entry had one); a tombstone that is already there: `not_found`. When it is not live below and `doc` holds an entry with a body (an own object or an orphan override): that entry is deleted. Otherwise `not_found`.
- **6.4** `{ op: 'restore', id }` deletes the entry of `doc` that has `base` (an override, a tombstone or an orphan), so that what is live below shows again as the template has it; for an orphan nothing is left. Without such an entry: `not_found`.
- **6.5** Every entry an operation writes must pass §4.1 for its kind, and its key must be free of `reserved_key` for the `owner` (§1.4). `id`, `kind`, `key` and `base` of an existing entry never change through an operation, except the `base` of an override that an `update` with `patches` writes as a patch entry (§6.2).
- **6.6** `rev`. An entry an operation writes gets `rev` = 1 + the `rev` of the entry with that id in `base`, or 1 when `base` has none. So an object keeps its `rev` from version to version until a draft changes it. Template versions follow one another without rollback, so between two versions of one template an object that was changed has a greater `rev` (R16).
- **6.7** Errors. `applyOps` throws `ConfigFormatError` with exactly one issue. `{ path: 'ops', code: 'out_of_range' }`: `ops` is empty or longer than 200 (`DRAFT_OPS_MAX`). Otherwise `{ path: 'ops.<index>', code }` for the first operation that is refused, with the first of these that applies: `invalid_shape` (the operation is none of the four forms); `invalid_id` (the `id` of an `add` is no lower-case UUID); `duplicate_id` or `not_found` (§6.1 to §6.4); the code §4.1 gives for the entry the operation would write (`invalid_shape`, `duplicate_id` for block nodes, `invalid_key`, `invalid_condition`, `too_large`; of several the first in this order); `reserved_key`; `too_large` by the fair-use limits of `target.limits` (absent: the defaults), owner `tenant` only (owner `template` has no size limit); the issue's `message` names the limit key: `config.objects` (the tenant document would hold more than `objects` entries; default 5000), `config.rolesPerItem` (a `roles` list the operation writes, of a page, a navigation item or a block node, is longer than `rolesPerItem`; default 500), `config.pageNodes` (the page it writes has more than `pageNodes` nodes; default 2000), `config.navDepth` (the navigation item it writes, with the items under it, would sit deeper than `navDepth` levels counting the live items of the stack; default 8; a top-level item is level 1). The limits are those of `ConfigLimits` (`configLimitsOf`, `DEFAULT_CONFIG_LIMITS`); they come from the plan and the override of the request, never from a document, and are checked only here, when a tenant writes: never when a document is read (`parseConfigDoc`, `stackIssues`, `resolveConfig`, `planUpgrade`), so no template, upgrade or lowered plan makes a stored document unreadable. They look at the body the operation supplies. Nothing is applied then. Operations never check §4.2 or §4.4: removing a page a navigation item still names is accepted and shows as an issue of the draft (§4.5).

## 7. Tenant versions and the draft (`@erp/config/server`)

- **7.1** Versions (R15) are immutable rows, numbered 1, 2, 3 … per tenant; the newest is the published one.

  ```sql
  create table tenant.config_versions (
    tenant_id uuid not null,
    version int not null,
    doc jsonb not null,
    pins jsonb not null,
    source text not null,
    note text,
    created_by uuid,
    created_at timestamptz not null default now(),
    primary key (tenant_id, version),
    constraint config_versions_version_min check (version >= 1),
    constraint config_versions_source_check check (source in ('provision', 'publish', 'rollback', 'upgrade')),
    constraint config_versions_doc_object check (jsonb_typeof(doc) = 'object'),
    constraint config_versions_pins_array check (jsonb_typeof(pins) = 'array')
  );
  select tenant_fn.protect('tenant.config_versions');
  revoke all on tenant.config_versions from erp_client, erp_admin;
  grant select, insert on tenant.config_versions to erp_client, erp_admin;
  ```

  Storage 2 (rows per object, `tenant.config_state.storage` = 2, §7.2): `tenant.config_versions` stays the list of versions (pins, source, note, author, time), and the `doc` of a version written in storage 2 is the marker `{"schemaVersion": 2, "stored": "rows"}` (`ROWS_MARKER`, the same literal whatever the current format is). Its entries are rows: a row of `tenant.config_object_revs` says that from version `from_version` on the tenant document holds `entry` under `object_id` (null: no entry from then on); `format` is the `schemaVersion` the entry was written in, and an entry of an older format is brought forward with `migrateConfigDoc` when read. The document of version V is, per object, the newest row with `from_version <= V`, without the null entries, in the current format. The form is decided per version: a version whose `doc` is the marker is read from the rows, any other version is its `doc`, in either storage (`readVersionDoc`). A build that does not know the marker refuses it as `CONFIG_FORMAT` (it has no `objects`). Rows of `config_object_revs` are never updated or deleted by an app role.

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
  ```

- **7.2** One state row per tenant, written together with its first version; the default grants of a tenant data table.

  ```sql
  create table tenant.config_state (
    tenant_id uuid not null,
    published_version int not null,
    draft jsonb,
    draft_pins jsonb,
    draft_base_version int,
    draft_rev int not null default 0,
    draft_updated_by uuid,
    draft_updated_at timestamptz,
    primary key (tenant_id),
    constraint config_state_draft_whole check
      ((draft is null) = (draft_pins is null) and (draft is null) = (draft_base_version is null)),
    constraint config_state_rev_min check (draft_rev >= 0)
  );
  select tenant_fn.protect('tenant.config_state');
  alter table tenant.config_state add column storage smallint not null default 1;
  alter table tenant.config_state add constraint config_state_storage_check check (storage in (1, 2));
  ```

  `storage` says how the tenant's versions and draft are stored: 1 whole documents (`doc` and `draft` hold the documents), 2 rows per object (§7.1). `commitVersion` with `source: 'provision'` takes `storage` (absent: 1); nothing else of §7 changes it. In storage 2 an open draft has the marker of §7.1 in `draft` (so `config_state_draft_whole` holds), and `tenant.config_draft_entries` holds only the entries in which the draft differs from its base version (null: the draft has no entry where the base has one); the draft document is the base document with these laid over it. The default grants of a tenant data table apply to it.

  ```sql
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

  `pins` and `draft_pins` are `Pin[]` as JSON. `created_by` and `draft_updated_by` are `actor.userId` of the write, null for a staff or system write (the audit row has both identities). No app role can update or delete a version (tenancy.md §1.4, §1.5).
- **7.3** Every write below is one `commitChange` (R33) with `object: { kind: 'config', id: <tenant id> }`; it locks the state row first, so writers follow one another, and a refused write leaves no row, no audit entry and no event. The functions behave the same in both storages: the same inputs, results, refusals, audit details and events. A writer decides the form from `storage` as read under that lock, in the write's transaction, so a write never lands half in each form; in storage 2 a draft write writes only the entries it touched, a publish inserts the draft's entries as rows of the new version, and a rollback or an upgrade inserts only the entries that differ from the published version. A read takes the form and the state it answers from in one statement on the state row. `authorize` is empty: the caller checks the feature `builder` and the user's grants in the **published** configuration, or the staff permission. The grants: reading the draft and the versions, any of the five `config.*` grants; `applyDraftOps`, any of `config.edit.pages`, `config.edit.data`, `config.edit.workflows`, `config.edit.roles`, and then each operation the grant of the kind it touches (`page`, `nav_item`, `theme`: `config.edit.pages`; `record_type`, `field`: `config.edit.data`; `role`: `config.edit.roles`; `workflow`: `config.edit.workflows`; any other kind refused), the kind being that of the new object for `add` and otherwise that of the draft's entry or, without one, of the live object below (an entry over a live object of another kind needs the grants of both kinds), never one the request states, judged on the draft the write applies to; one operation without its grant refuses the whole call and nothing is applied; `discardDraft`, `publish` and `rollback`, `config.publish`.

  | Function | `action` | Audit `detail` | The one event |
  | --- | --- | --- | --- |
  | `applyDraftOps` | `config.draft.apply` | `{ baseVersion, rev, ops: [{ op, id }] }` | `config.draft.changed`, `{ rev }` |
  | `discardDraft` | `config.draft.discard` | `{ baseVersion, rev }` | `config.draft.changed`, `{ rev }` |
  | `publish` | `config.publish` | `{ version, baseVersion, note }` | `config.published`, `{ version, source: 'publish' }` |
  | `rollback` | `config.rollback` | `{ version, toVersion, note }` | `config.published`, `{ version, source: 'rollback' }` |
  | `commitVersion` | `config.provision`, `config.upgrade` | `{ version, pins, note }` | `config.published`, `{ version, source }` |

  `rev` is `draft_rev` after the write; the `id` of an `add` is its object's; `note` is null when none was given.

The draft rules:

- **7.4** A tenant has at most one draft (R15). An open draft records the version it is based on (`draft_base_version`) and that version's pins (`draft_pins`); `draft` is the tenant document as it would be published. With no open draft the three columns are null. `draft_rev` rises by 1 with every write that touches the draft (§7.12 to §7.16) and never goes back.
- **7.5** Publish never changes pins (R16): the new version has the pins of the version it replaces, which are `draft_pins`. Pins change only through `commitVersion` and `rollback`.
- **7.6** Publish from a base that is no longer the current version is refused with `CONFLICT` (R15): `ConfigConflictError`, `reason` `stale_base`, when `input.baseVersion` or `draft_base_version` is not `published_version`.
- **7.7** An upgrade (`commitVersion` with `source: 'upgrade'`) and a rollback each write a new version and, in the same transaction, rebase an open draft onto it (R15, R17): `draft_base_version` becomes the new version, `draft_pins` its pins, `draft` becomes `rebaseDraft(<document of the old base>, <document of the new version>, draft)`, and `draft_rev` rises. The draft stays open. A publish closes the draft. So the base of an open draft is always the published version, and an editor who still names the old base or the old `draft_rev` gets `CONFLICT` and must look at the rebased draft first.
- **7.8** `rebaseDraft(oldBase, newBase, draft): ConfigDoc` is pure and keeps the draft's own operations. For every id: when the draft's entry is deep-equal to the entry of `oldBase` (or both have none), the draft did not touch it and the result has the entry of `newBase` (or none). Otherwise the draft touched it and the result has what the draft has: its entry exactly as it is, `rev` included, or no entry. In storage 2, when the pins change (`rollback` to a version with other pins, `commitVersion` with `upgrade`), the store then rebases each patch entry the draft touched, inside the same locked `commitChange` that writes the version: `rebasePatch(kind, <body below at the old pins>, <body below at the new pins>, patch)` without choices gives its new `patch` and `base` names the object at the new pins (`rev` stays the draft's); a patch that becomes null leaves no entry; when the new pins have no object of its kind under the id, the entry becomes the whole body it made at the old pins (an orphan, §3.3). Entries the draft did not touch follow the new version as above. `rebaseDraft` itself is pure and unchanged.
- **7.9** What a rebased draft shows when an operation's object no longer exists. Nothing is dropped and nothing is repaired:
  - an override whose template object the new pins no longer have is an orphan and shows as an object of the tenant's own (§3.3);
  - a tombstone for such an object, or an entry the draft deleted that the new version does not have either, changes nothing;
  - an entry the draft changed that the new version no longer has is in the draft again, as the draft has it;
  - an entry that names an object that is gone stays, and `DraftView.issues` lists it (`missing_ref`, §4.2). The preview draws such a draft by §5.2, and publishing is refused until the editor has removed or changed the entry.

The functions; `db` is a `TenantDb`, `actor` an `Actor` of `@erp/db`. Template documents are read with `platformApi().template_version` and may be kept for the life of the process, as a published one never changes (§9.1).

- **7.10** `getPublished(db): Promise<PublishedConfig | null>`: the newest version, `{ version, source, note, pins, createdBy, createdAt, doc }` (`createdAt` an ISO string in UTC), `doc` through `parseConfigDoc`; null before the tenant has a configuration. `listVersions(db): Promise<VersionInfo[]>`: every version without `doc`, newest first. Neither ever contains anything of a draft.
- **7.11** `getDraft(db): Promise<DraftView | null>`: `{ open, baseVersion, pins, doc, rev, updatedBy, updatedAt, issues }`; null before the tenant has a configuration. With an open draft: its columns. Without: `open: false`, `doc` and `pins` of the published version, `baseVersion` = `published_version`, `rev` = `draft_rev`, `updatedBy` and `updatedAt` null. `issues` are those of `stackIssues` of `{ layers: <documents of pins>, doc }` and of `changeIssues(<published stack>, <that stack>)`, in one list (§4).
- **7.12** `applyDraftOps(db, actor, { expectedRev, ops }): Promise<DraftView>`. In this order: no configuration → `ConfigConflictError` `not_provisioned`; `expectedRev` is not `draft_rev` → `draft_rev`; `applyOps({ owner: 'tenant', layers, base: <published document>, doc }, ops)`, where a draft that is not open is first opened from the published version (§7.4); its `ConfigFormatError` becomes a `ValidationError` with the same issue. Then the draft is stored with `draft_rev` + 1, `draft_updated_by` and `draft_updated_at`, and returned as `getDraft` gives it.
- **7.13** `discardDraft(db, actor, { expectedRev }): Promise<DraftView>`: `not_provisioned`; no open draft → `no_draft`; `draft_rev`; then the three columns become null, `draft_rev` rises, and the view of §7.11 is returned.
- **7.14** `publish(db, actor, { baseVersion, expectedRev, note? }): Promise<VersionInfo>`. In this order: `not_provisioned`; `no_draft`; `stale_base` (§7.6); `draft_rev`; `note` longer than 500 characters → `ValidationError` `{ path: 'note', code: 'too_long' }`; `DraftView.issues` not empty → `ValidationError` with those issues. Then version `published_version + 1` is inserted with `doc` = the draft, `pins` = `draft_pins`, `source` `publish`; `published_version` moves to it; the draft is closed (columns null, `draft_rev` + 1). An earlier version is never touched.
- **7.15** `rollback(db, actor, { toVersion, note? }): Promise<VersionInfo>` writes a new version that copies an earlier one (R15, R17): `doc` and `pins` of `toVersion`, `source` `rollback`, then §7.7. `toVersion` is any version below `published_version`; anything else → `ValidationError` `{ path: 'toVersion', code: 'unknown_version' }`. Nothing of §4 is checked again. Rolling back a template upgrade is this function with the version before the upgrade.
- **7.16** `commitVersion(db, actor, { source, expectedVersion, pins, doc, note? }): Promise<VersionInfo>` writes a version with given pins. `source: 'provision'` with `expectedVersion: null` writes version 1 and the state row of a tenant that has none; `source: 'upgrade'` with the published version the caller planned from writes the next version, then §7.7. Refusals, in this order: `source` and `expectedVersion` do not go together → `ValidationError` `{ path: 'source', code: 'invalid_shape' }`; `expectedVersion` is not `published_version` (null: no configuration) → `ConfigConflictError` `stale_base`; more than one pin → `{ path: 'pins', code: 'out_of_range' }`; a pin that names no published template version → `{ path: 'pins', code: 'unknown_template_version' }`; `note` → `too_long`; `doc` fails §4.1, the new stack has issues of §4.2, or (upgrade) `changeIssues(<published stack>, <new stack>)` is not empty → `ValidationError` with those issues.

## 8. Preview

- **8.1** A preview is the app drawn from the draft instead of the published version, for its editor only (R15). The draft leaves the store only through `getDraft`. Whatever a request that is not a preview is answered from never contains anything of a draft, whoever asks and whether or not a draft is open.
- **8.2** A request is a preview only when all three hold: it carries the header `x-config-preview` with the value `1` or `live`; the tenant has the feature `builder`; and the roles the user holds give at least one of the five `config.*` grants (`config.edit.pages`, `config.edit.data`, `config.edit.workflows`, `config.edit.roles`, `config.publish`) in the **published** configuration. Otherwise the header is ignored without an error and the published version answers; any other value of the header is ignored the same way. Whether a request is a preview, and which of §8.3 answers it, is decided from the published grants only, never from a draft.
- **8.3** A preview is answered from one of two stacks. A user who holds `config.publish` (§8.2) previews the whole draft, `full`: `{ layers: <documents of DraftView.pins>, doc: DraftView.doc }`; the configuration (§5), the schema (`toSchemaView`) and the access policy all come from it, so a field or a rule that exists only in the draft works in the preview. Anyone else previews `pages`: `{ layers: <documents of the published pins>, doc: previewDoc(<published document>, DraftView.doc) }`, where `previewDoc` (`@erp/config`, pure) takes, for every id whose entry in either document has the kind `page`, `nav_item` or `theme`, the draft's entry when it has one of those kinds and otherwise none, and for every other id the published entry or none, in ascending order of id. So roles, record types and fields are the published ones and nothing unpublished widens access: a page or navigation item limited to roles that exist only in the draft is not shown, a block or action naming a record type or field that exists only in the draft is drawn as one the user cannot read, and a record call for such a type answers `NOT_FOUND`. Every preview is read-only: its access policy is `readOnlyPolicy` (permissions.md §2.9) of the user's policy on its stack, so every record write is refused (`FORBIDDEN`), unless the header is `live` and the user holds `config.publish`; then the policy is the user's policy on the `full` stack and writes work as they would after publishing. With no open draft a preview is the published version. A preview as roles: the header `x-config-preview-roles` holds 1 to 50 role ids (lower-case UUIDs) separated by commas, with optional space around each. It counts only for a request that is a preview (§8.2) of a tenant with the feature `builder.role_preview`; ids that name no live role of the preview stack are ignored, and with none left, with more than 50 ids or with a malformed value the header is ignored without an error. Otherwise the configuration (§5) is `resolveConfig(<preview stack>, <those role ids>, user)`, the schema is that of the preview stack, and the access policy is `readOnlyPolicy(intersectPolicies(<the user's own policy on the preview stack>, <the policy of those roles on the preview stack>))` (permissions.md §2.9, §2.10), whatever the header `x-config-preview` says: such a preview never reads more than the user's own policy allows and refuses every record write. The user keeps their own id, so own records (`OWN_RECORDS`) are the user's, and the grants of the request stay the user's published ones (§8.2).

## 9. Templates (staff only, `packages/server-admin/src/config/template-store.ts`)

- **9.1** A template is a row of `platform.templates (id, key, name)`; its versions are rows of `platform.template_versions`, numbered 1, 2, 3 …. A `published` row never changes (the table's trigger refuses it): template versions are immutable (R16). A template has at most one `draft` row; its version is the newest published one + 1 (1 when none), and its `doc` starts as a copy of the newest published document (the empty document when none).
- **9.2** Publishing a template version changes no tenant (R16): it writes nothing in any tenant database, a tenant reads only the versions its pins name, and pins change only by §7.16 and §7.15.
- **9.3** The store, entry `@erp/server-admin/config`. `conn` is one dedicated connection to the platform database as `erp_admin` (an `SqlRunner` of `@erp/db`; in tests `withConn('admin', 'platform', …)`), which no client code has. Every write runs in one transaction on it (`begin` … `commit`, `rollback` on a throw) and inserts one `platform.staff_audit` row in that transaction: `id` from `newId()`, `staff_id` = `actor.staffId`, `target` = `template:<templateId>`.

  ```ts
  interface TemplateInfo { id: string; key: string; name: string }
  interface TemplateVersionInfo { templateId: string; version: number; status: 'draft' | 'published'; publishedAt: string | null; publishedBy: string | null }
  interface TemplateDraft { templateId: string; version: number; baseVersion: number | null; open: boolean; doc: ConfigDoc; issues: ConfigIssue[] }
  createTemplate(conn: SqlRunner, actor: Actor, input: { id?: string; key: string; name: string }): Promise<TemplateInfo>
  getTemplateDraft(conn: SqlRunner, templateId: string): Promise<TemplateDraft>
  saveTemplateDraft(conn: SqlRunner, actor: Actor, templateId: string, ops: readonly DraftOp[]): Promise<TemplateDraft>
  publishTemplateVersion(conn: SqlRunner, actor: Actor, templateId: string): Promise<TemplateVersionInfo>
  listTemplateVersions(conn: SqlRunner, templateId: string): Promise<TemplateVersionInfo[]>
  ```

- **9.4** Behaviour. An unknown `templateId` → `ValidationError` `{ path: 'templateId', code: 'not_found' }` from each of the four.
  - `createTemplate`: `id` defaults to `newId()`; `key` matches `KEY_PATTERN` (`invalid_key`) and is free (`duplicate_key`); `name` has 1 to 200 characters (`invalid_shape`); issues at `key` and `name`. It writes the `templates` row and no version. Audit `action` `template.create`, `detail` `{ key, name }`.
  - `getTemplateDraft`: with a draft row `open: true`, its `version` and `doc`; without one `open: false`, the version and document a draft would start with (§9.1). `baseVersion` is the newest published version or null. `issues`: those of `stackIssues` of the document as a template on its own (§3.1) and of `changeIssues` against the newest published version on its own, in one list (§4).
  - `saveTemplateDraft`: locks the template row, creates the draft row when there is none, and stores `applyOps({ owner: 'template', layers: [], base: <newest published document, or the empty document>, doc }, ops)`; a `ConfigFormatError` becomes a `ValidationError`. There is no `draft_rev` for templates: two saves are applied one after the other. Audit `template.draft.save`, `{ version, ops: [{ op, id }] }`.
  - `publishTemplateVersion`: no draft row → `ConfigConflictError` `no_draft`; `TemplateDraft.issues` not empty → `ValidationError` with them; then the row gets `status` `published`, `published_at` now and `published_by` = `actor.staffId`. Audit `template.publish`, `{ version }`.
  - `listTemplateVersions`: every row, newest first; `publishedAt` is an ISO string in UTC.

## 10. Upgrade

- **10.1** `planUpgrade(current, target, choices?): UpgradePlan` in `@erp/config` is pure, as §5.1 says, and returns the change list staff see before an upgrade (R17). `current = { layers, doc, draft? }` is the stack of the tenant's published version, plus the document of its draft when one is open; `target` is a `ConfigLayer`, a published version of a template. Every document is read with `parseConfigDoc`. `from` is the pin of `target.templateId` among `current.layers`; without one it throws `ConfigFormatError` `{ path: 'target', code: 'not_pinned' }`, and when `target.version` is not greater than `from.version`, `{ path: 'target', code: 'not_newer' }`. `to` is the pin of `target`; `pins` are the current pins with `from` replaced by `to`. `choices` (`UpgradeChoices = Record<objectId, Record<unit, 'template' | 'drop'>>`) are staff's decisions on the units of `merged` items (§10.2): `template` gives a unit of status `tenant` or `both` up, `drop` lets a unit of status `gone` go. A key of `choices` that names no `merged` item of this plan, a unit that item does not list, or a choice its status does not allow throws `ConfigFormatError` `{ path: 'choices', code: 'invalid_shape' }`; nothing is ignored.
- **10.2** The change list. For an id, let `c` be the object in the current version of the template, `t` the one in `target`, and `e` the entry of the tenant's published document. An id is listed only when `c` and `t` are not deep-equal (one of them may be absent). Their `rev` then differs as a rule (§6.6), but it is the whole objects that are compared, not `rev`.

  | Row | `c` | `t` | `e` | `change` | `reason` | What the tenant has afterwards |
  | --- | --- | --- | --- | --- | --- | --- |
  | 1 | absent | present | none | `added` | | the new object |
  | 2 | present | present, differs | none | `changed` | | the template's new version of it |
  | 3 | present | absent | none, and the id is not needed (§10.3) | `removed` | | nothing: the object is gone |
  | 4 | any | present | an override with a body | `kept` | `overridden` | its own object, unchanged; `base.rev` stays and is older than `t.rev` |
  | 4 | present | present, differs | a patch entry that applies to `c` | `merged` | | the patch rebased onto `t` unit by unit (below); `base.rev` = `t.rev` |
  | 5 | any | present | a tombstone | `kept` | `hidden` | the object stays hidden |
  | 6 | present | absent | an override | `kept` | `overridden` | its own object, now an orphan (§3.3); a patch entry becomes the `body` entry of the body it made on `c` |
  | 7 | present | absent | none, and the id is needed (§10.3) | `kept` | `extended` | the object as `c` had it, adopted into the tenant document |
  | 8 | present | absent | a tombstone | not listed | | nothing changes; the tombstone stays |

  An item is `{ id, kind, key, change, reason?, fromRev?, toRev?, draft?, units? }`: `kind` and `key` of the template object, `fromRev` = `c.rev` and `toRev` = `t.rev` where they exist, `reason` only with `kept`, `units` only with `merged`. Items are ordered by kind in the order of `OBJECT_KINDS`, then key, then id.

  Row 4 for a patch entry `e` (design part 4, 3.4): the object below `e` changes from `c` to `t` (both of the kind of `e`) and `e` applies to `c` (§3.2). `rebasePatch(kind, c.body, t.body, e.patch, choices[id])` gives each unit the patch touches a status, `tenant` (only the tenant changed it), `both` (the template changed it too, or a node's `v`) or `gone` (the template removed what it sits on), and the value it takes (`take`); `units` lists them as `{ unit, status, take, base?, template?, tenant? }` with the unit's value in `c`, `t` and the tenant's body where it has one. Without a choice every unit takes the tenant's value: what the template removed under a tenant's change is added again as the tenant's own, so nothing a tenant changed is lost. A patch entry that does not apply to `c` (`stale_patch`) is not rebased and stays as it is; its item is `kept` with `overridden`, as for a body entry.
- **10.3** What happens when the template removes an object the tenant extended. Nothing a tenant relies on is taken away. The *needed* ids are the smallest set such that an id with `c` present, `t` absent and `e` none is in it when:
  - an entry with a body of the tenant's published document names it (`referencedIds`, §4.3), or an object `c` whose id is itself needed names it; or
  - `c` is a field and its `typeId` is absent from `target` and is either needed or held with a body by the tenant's published document (the fields of a kept record type are kept with it).

  Here the tenant's document is the one after its patch entries are rewritten (§10.4), and a patch entry names what the object it makes on the new layers names.

  Each needed id is *adopted*: the tenant document gets the entry `{ id, kind, key, rev: 1, base: { layer: <templateId>, rev: c.rev }, body: c.body }`, an orphan override from the start. A consequence, accepted: an override with a body replaces a whole body, so it can keep alive an object that only the inherited part of its body names. This holds for `body` entries only: a patch entry follows the template's body, except in the units the tenant changed.
- **10.4** `doc` is the tenant's published document with its patch entries rewritten, plus the adopted entries; no other entry is added, changed or dropped. A patch entry of row 4 `merged` becomes `{ id, kind, key, rev: e.rev + 1, base: { layer: <the layer of t>, rev: t.rev }, patch: <the rebased patch> }`, or no entry when the rebased patch is null (the tenant then has `t`); one of row 6 becomes the `body` entry `{ id, kind, key, rev, base, body }` of the body it made on `c`, `rev` and `base` unchanged. `issues` are those of `stackIssues` of the stack `{ layers: <current layers with target in the place of the pinned version>, doc }` and of `changeIssues(<current stack>, <that stack>)`, in one list (§4); an upgrade whose plan has issues is refused for that tenant (§10.7).
- **10.5** An open draft. With `current.draft` (the draft as stored, its patch entries as patches): `draft` is `rebaseDraft(current.doc, doc, current.draft)` (§7.8), whose patch entries the draft touched are then rebased from the object below at the current pins to the one at the new pins, with the defaults (no choice), as the store does it when the pins change (§7.8): what the store will hold after the upgrade. `draftIssues` are `stackIssues` of it on the new layers; they refuse nothing (§7.9). An item gets `draft: 'kept'` when the draft document holds an entry under the id that is not deep-equal to `e` (or `e` is none), and `draft: 'restored'` when `e` exists and the draft holds none: the rebased draft keeps its own version of the object, or will show the template's. Without an open draft `draft` is null, `draftIssues` is empty and no item has `draft`.
- **10.6** The scenario of R17: a field the tenant added and a page the tenant edited survive, even when the new template version adds a field to the same record type and changes the same page. The tenant's field is an own object and no template object, so it is not in the list and stays in `doc`; the template's new field is row 1; the page is row 4, and the live page of the upgraded stack is the tenant's.
- **10.7** `applyUpgrade(tenantIds: readonly string[], target: Pin, actor: Actor, choices?: Record<string, UpgradeChoices>): Promise<UpgradeOutcome[]>` in `packages/server-admin/src/config/upgrade.ts` (staff only, entry `@erp/server-admin/config`) upgrades one tenant or several at once (R17).

  ```ts
  type UpgradeOutcome =
    | { tenantId: string; ok: true; version: number; plan: UpgradePlan }
    | { tenantId: string; ok: false; code: string; message: string; issues?: ConfigIssue[] }
  ```

  The whole call is refused with `ValidationError` when `tenantIds` is empty or holds more than 100 ids (`{ path: 'tenantIds', code: 'out_of_range' }`) or `platformApi().template_version` finds no published version for `target` (`{ path: 'target', code: 'unknown_template_version' }`), and when `choices` is no object or has a key that is not one of `tenantIds` (`{ path: 'choices', code: 'invalid_shape' }`). Otherwise there is one outcome per different tenant id, in the order of first occurrence. Per tenant, through `getTenantDb(tenantId)`: read `getPublished`, `getDraft` and, with an open draft, `getStoredDraft` (no configuration: `ConfigConflictError` `not_provisioned`), build `current`, `planUpgrade(current, target, choices[tenantId])` (each tenant with its own choices only); a plan with `issues` fails with `code` `VALIDATION` and those issues; else `commitVersion(db, actor, { source: 'upgrade', expectedVersion: <the version read>, pins: plan.pins, doc: plan.doc })`, which also rebases an open draft (§7.7). A tenant that fails, for any reason, does not stop the others: its outcome has `ok: false`, the `code` of the error (`VALIDATION`, `CONFLICT`, `CONFIG_FORMAT`, `TENANT_NOT_FOUND`, else `ERROR`), its message and its issues; nothing of that tenant was written. The upgrade is rolled back per tenant with `rollback` to the version before it (§7.15).

## 11. Formats

- **11.1** Every stored document carries its `schemaVersion` (R39). Documents are written in `CONFIG_SCHEMA_VERSION` and migrated when they are read; a stored row is never rewritten by a read.
- **11.2** `migrateConfigDoc(input: unknown): ConfigDoc` is pure. A document of the current version is returned as it is (deep-equal); one of an older known version goes through the migrations `n → n + 1` in turn, each a pure function of a migration table keyed by `schemaVersion`. A `schemaVersion` that is no integer from 1 to `CONFIG_SCHEMA_VERSION` is refused as §4.1 says, never read on a best effort. Versions 1 and 2 are known and 3 is refused. Format 2 only adds optional members, the kind `theme` and the action `openModal`, so the migration 1 → 2 changes nothing but `schemaVersion`.
- **11.3** `parseConfigDoc(input: unknown): ConfigDoc` is `migrateConfigDoc` followed by the format rules of §4.1 for the current version. Every reader of a document, pure or not, goes through it; nothing else in this contract looks at `schemaVersion`.
- **11.4** A new format `n + 1` adds its schema and the migration from `n`, and changes neither the older migrations nor any stored row or fixture.
- **11.5** The fixture rule (R39). Every published format version `n` keeps fixtures in `packages/config/fixtures/v<n>/*.json`: documents with `schemaVersion` `n`, exactly as a store of that format wrote them. A fixture file is `{ about, templateId, version, doc }` for a template document, or `{ about, on, doc }` for a tenant document, `on` being the file names of the template fixtures of the same folder it sits on, lowest first. A fixture *opens* when `parseConfigDoc(doc)` returns and `stackIssues` of its stack is empty (a template on its own, §3.1; a tenant document on the layers `on` names). The fixture suite opens every file of every folder. Once `n + 1` is the current version, the folder `v<n>` is never changed again: `v1` holds the documents of format 1 and stays as it is, `v2` those of format 2.

## 12. Frozen files

In `packages/config/test/contract/` unless a path says otherwise. The tests are listed in `tools/contract-pending.json` until the implementing step removes its entry. The first two rows are written with this contract (S028): both case tables carry their own documents and name the clause each case pins. The other rows are written from this document by S104.

| File | Pins | Implemented by |
| --- | --- | --- |
| `resolve-cases.json`, `resolve.test.ts` | §3.2, §3.3, §5 through `resolveConfig` (R10, R12, R18, R38, R39) | S030, on the formats of S029; the unknown version is 3 since T04S09 |
| `upgrade-cases.json`, `upgrade.test.ts` | §10.1 to §10.6 through `planUpgrade` (R17) | S033; its documents in format 2: T04S09 |
| `format.test.ts` | §1, §2, §3.5, §3.6, §4, §11.2, §11.3 (R38, R39) | S029; format 2: T04S09 |
| `fixtures.test.ts` with `packages/config/fixtures/v1/` and `v2/` | §11.5 (R39, K7) | S029; `v2`: T04S09 |
| `lifecycle.test.ts`, `helpers.ts` | §6, §7, §8.1 (R15, R33) | S031; documents read back in format 2: T04S09 |
| `packages/server-admin/test/contract/templates.test.ts` | §9 (R16) | S032; the empty document of format 2: T04S09 |
| `packages/server-admin/test/contract/apply-upgrade.test.ts` | §10.7 with §7.7 and §7.15 (R17) | S033; documents read back in format 2: T04S09 |

Who builds what in `@erp/config`: S029 `migrateConfigDoc`, `parseConfigDoc`, `effectiveConfig`, `toSchemaView`, `rolesOf`, `referencedIds`, `stackIssues` and `changeIssues`; S030 `resolveConfig`; S031 `applyOps`, `rebaseDraft` and the tenant store of §7; S033 `planUpgrade`.

## Deviations

Appended by S036 (integration of S029 to S035). No clause above changed; these are the readings the code took where a clause leaves a choice open, and the additions it makes around them.

- §3.6, §4.3: `referencedIds` leaves out `field.targetTypeId` and `record_type.labelFieldId` (the schema rule of §4.2 checks them). It includes the field operands of a rule's `when` that are no system field; those are reported as `invalid_condition`, never as `missing_ref`.
- §2.5, §2.7, §2.8: the keys of an action's `params` follow the page parameter name pattern, and the keys of `values` and of a rule's `fields` must be lower-case UUIDs. A `visibleWhen` or `when` that is not an object is `invalid_shape`; an object `parseExpr` refuses is `invalid_condition`.
- §7.7, §7.15: a rollback or upgrade that rebases an open draft raises `draft_rev` and leaves `draft_updated_by` and `draft_updated_at` as they were.
- §7.16: two concurrent provisions of one tenant: the second fails on the primary key of the state row and is refused as `ConfigConflictError` `stale_base`.
- §7.10, §10.7: the template-layer cache is kept per package. `@erp/config/server` and `packages/server-admin/src/config/upgrade.ts` each keep their own process-lifetime cache of published template versions, both read through `platformApi().template_version`.
- §10.7: tenants are upgraded one after another. A tenant id that is no UUID gives that tenant an `ERROR` outcome. An open draft whose base is not the published version read just before gives `CONFLICT` `stale_base`.
- §5, §8.3: `@erp/config/server` also exports a loader that the contract does not name. `loadConfigInput(tenantId, { preview })` returns the stack with `version`, `pins` and `draft`. `loadAccess({ tenantId, user, features, preview?, roles? })` returns `{ config, schema, policy }`. The caller of `loadAccess` checks the three conditions of §8.2 before it passes `preview`, which is `{ stack: 'full' | 'pages'; readOnly: boolean }` (§8.3): the stack that answers, and whether the policy returned is `readOnlyPolicy` of the user's policy on it. Without `preview` the published version answers.
- Part 4 (track T04) edits clauses in place under the owner's standing consent (D11, `docs/DECISIONS.md`); every changed file has its record line there.
