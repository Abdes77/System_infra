# Spec of track TLFC: Lead finding: feature key, binding, CRM fields and bundle

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 2 (R1, R12, R26, F3), 3.4, 4.11 (store), 4.12 (feature key),
5 (attack case 10, the review of TLFC), 10 (TINB4) and "Tracks" (TLFC); the rulings of
`autobuild/specs/part-39/DESIGN_REVIEW.md` 2.3, 2.10, 3.3 and 3.7. Step ids `TLFCS01` to
`TLFCS12`. Migrations: none. Branch `claude/final-build-tlfc`. Suggested priority 3.

Needs, all merged: TVSP (`pnpm verify` back under its limit; nothing of this track uses its code).
Nothing else: TLFC and TLFA start first. Port source: none (the design marks TLFC "leadrank:
none"), so there is no step that attaches leadrank.

Words: the *bundle* is the file of draft operations that adds the module's own fields to `lead`;
only a template layer can carry it. The *binding* is the module's lookup, by keys, of the record
types and fields it writes and reads, resolved from the tenant's published configuration. A tenant
*has the module* (is *included*) exactly when the binding resolves. The *CRM map* is the data file
that says which CRM records are customers, open deals and existing leads. The *test template* is a
template composed from the CRM folder and the bundle, published only in test databases.

## Where the track starts

- `packages/server/src/inbox/binding.ts`: `INBOX_TYPE_KEYS`, `INBOX_FIELD_KEYS`,
  `resolveBinding(schema)` (the key-to-id lookup with the codes `inbox_type_missing`,
  `inbox_field_missing`, `inbox_field_type`), `publishedSchema(tenantId)`, `staleKeys`,
  `readBinding`, `bindInbox`, `typeIdsOf`. `publishedSchema` is imported by
  `inbox/records.ts`, `procedures/inbox.ts`, `test/isolation/world.ts` and five test files under
  `packages/server/test/inbox/`; `binding.test.ts` imports `resolveBinding` and `publishedSchema`
  from `../../src/inbox/binding.ts`.
- `FEATURES` in `packages/config/src/features.ts`; `pnpm check` runs `feature-keys`.
- `templates/crm/objects/lead.json`: type `lead` (`0190f200-0000-7000-8000-000000036003`) with
  `name`, `email`, `phone`, `channels`, `last_message_at`, `last_message_preview`,
  `last_channel`, `assignee` (ids `…036301` to `…036308`, orders 10 to 80). No `status`,
  `website`, `city` or `country`, unless TINB4 (prepared, waits for TINB3) merged first.
  `company.json` has `name`, `website`, `phone`, `email`; `deal.json` has `stage` (options
  `lead`, `qualified`, `proposal`, `negotiation`, `won`, `lost`) and `company` (reference to
  `company`).
- `tools/seed/templates.mjs`: `readTemplate(folder)` reads `template.json` and every file of
  `objects/`; `seedTemplate(conn, actor, folder)` publishes a new version when the document
  differs, under an advisory lock; `templateFolders()` lists every folder under `templates/`.
  Files in other subfolders of a template folder are ignored.
- `@erp/config`: `applyOps`, `DraftOp`, `stackIssues`, `parseConfigDoc`, `ConfigFormatError`;
  configuration.md §1.4 and §6.5: an object a tenant writes has a key that starts with `x_`, any
  other key is `reserved_key`.
- Tests make CRM tenants as `packages/server/test/inbox/support.ts` does: `seedTemplate`,
  `seedTenant` (`packages/server/src/testing.ts`), `commitVersion` with `source: 'provision'`, a
  feature granted through `platform.tenant_overrides`.
- The isolation world (`packages/server/test/isolation/world.ts`) pins the CRM template through
  `crmPin()`; its plan `isolation` holds every key of `FEATURE_KEYS` but `admin.core` and `staff`.
- `.dependency-cruiser.cjs` has rules per package only; fixtures of `pnpm check:imports` live in
  `tools/checks/fixtures/imports/<case>/` with `expect.txt`.
- No `packages/server/src/leadfinder/`, no `@erp/leadfinder` (TLFA builds it beside this track).

## Requirements

- **Q39.41 Feature key.** `{ key: 'leadfinder.core', description: 'Lead finding: plans,
  runs, sources and learning of the lead finding module; off unless granted' }` appended to
  `FEATURES`. It is on no plan; `docs/HUMAN_TODO.md` gets the line of design section 8 "Switch on
  `leadfinder.core` for every tenant at go-live, and set `leadfinder.monthCapMinor` and
  `leadfinder.runCapMinor` on the platform plans".
- **Q39.42 Six folders and their boundary.** `packages/server/src/leadfinder/{store,budget,
  sources,planner,runner,learning}/index.ts` exist (`store/index.ts` exports this track's names;
  `runner/index.ts` holds the one stand-in line `export function stepKinds(): string[] { return
  ['filter']; }`, which TLFD, TLFS and TLFP read and TLFR replaces with its registry's export;
  the others are empty modules with a one-line comment naming their owner track). The contract
  entry `leadfinder` is made here in both index files: `leadfinder: {}` in
  `packages/api-contract/src/contract/index.ts` and in `packages/server/src/procedures/index.ts`
  (an empty member, or with a first member if the contract code refuses an empty one); TLFB and
  TLFD add their members to it and neither creates it. A rule
  `leadfinder-folders` in `.dependency-cruiser.cjs`: a file under
  `packages/server/src/leadfinder/<a>/` may import a file under
  `packages/server/src/leadfinder/<b>/` (b ≠ a) only when it is `<b>/index.ts`
  (dependency-cruiser group match: `from.path`
  `^packages/server/src/leadfinder/([^/]+)/`, `to.path` `^packages/server/src/leadfinder/[^/]+/`,
  `to.pathNot` `^packages/server/src/leadfinder/($1/|[^/]+/index\.ts$)`). Fixture
  `tools/checks/fixtures/imports/leadfinder-folders/` (a runner file importing
  `store/binding.ts` directly) fails with the rule's name; `pnpm check:selftest` proves it.
- **Q39.43 The binding lookup moves (R26).** A pure move to `packages/server/src/config-binding.ts`:
  `publishedSchema(tenantId): Promise<SchemaView>` (moved as it is) and
  `bindByKeys(schema, rules): { bindings: Record<string, { typeId: string; fields:
  Record<string, string> }> | null; issues: { code: 'type_missing' | 'field_missing' |
  'field_type'; key: string }[] }`, where `rules` is `Record<typeKey, Record<fieldKey, { type:
  FieldTypeKey; target?: typeKey }>>` (the lookup and the `fits` check of today's
  `resolveBinding`, keys and order unchanged). Added beside them:
  `publishedSchemaVersion(tenantId): Promise<{ schema: SchemaView; version: number | null }>`, one
  read of `loadConfigInput` (version null when not provisioned). `inbox/binding.ts` calls them:
  its `resolveBinding(schema)` maps the codes to `inbox_type_missing`, `inbox_field_missing`,
  `inbox_field_type` and keeps its output; it re-exports `publishedSchema`. Every other export of
  `inbox/binding.ts` keeps its name and shape. `git diff origin/main --stat --
  packages/server/test/inbox` is empty and the inbox tests pass.
- **Q39.44 The CRM template fields (3.4, R12).** `templates/crm/objects/lead.json` gains, for
  every CRM tenant:

  | Key | Id | Type | Order | Body |
  | --- | --- | --- | --- | --- |
  | `status` | `0190f200-0000-7000-8000-000000039101` | choice | 90 | options `new`, `attempted`, `reached`, `qualified`, `meeting`, `proposal`, `won`, `lost`, `not_a_fit`, `opt_out`, `merged` (labels `{ en }`); `indexed: true` |
  | `website` | `…039102` | url | 100 | |
  | `city` | `…039103` | text | 110 | |
  | `country` | `…039104` | text | 120 | ISO 3166-1 alpha-2 by convention of the writers |

  `status` is not `required` (decision 1). If TINB4 merged first and `lead` already has a field
  of key `status`, TLFC adds no second one: it adds to that field's `options` the ones of the
  eleven it lacks, in the order above, and keeps its id. The other three are added only when no
  field of that key exists. Test `packages/config/test/templates/crm-lead-fields.test.ts`: the
  four keys are on `lead` with these types and options; `planUpgrade` from the CRM document as on
  `main` before this step to the new one has no issue, lists the four fields `added` (or `status`
  `changed`) and keeps a tenant's own field on `lead`.
- **Q39.45 The bundle (F3).** `templates/crm/leadfinder/bundle.json` is `{ "ops": DraftOp[] }`,
  only `add` operations, of these fields on `lead`, ids `0190f200-0000-7000-8000-0000000393NN`:

  | Key | Id | Type | Order | Body |
  | --- | --- | --- | --- | --- |
  | `leadfinder_score` | `…039301` | number | 200 | `indexed: true` |
  | `leadfinder_reasons` | `…039302` | longText | 210 | |
  | `leadfinder_source` | `…039303` | text | 220 | |
  | `leadfinder_plan` | `…039304` | text | 230 | |
  | `leadfinder_queue` | `…039305` | choice | 240 | options `queue`, `random`, `audit`, `pilot`, `none` |
  | `leadfinder_found_at` | `…039306` | dateTime | 250 | `indexed: true` |

  Labels are `{ en }` maps. The file is never under `templates/crm/objects/`, so `readTemplate`
  of `templates/crm` and every CRM tenant never get it (a test asserts no `leadfinder_` key in the
  CRM document). It is the exact input of `templates.draftApply` (`ops`).
- **Q39.46 `composeTemplateDoc` (F3).** Pure, `packages/config/src/compose.ts`, exported from
  `@erp/config` with `type TemplateBundle = { ops: DraftOp[] }`:
  `composeTemplateDoc(base: ConfigDoc, bundles: readonly TemplateBundle[]): ConfigDoc`. It applies
  each bundle in order with `applyOps({ owner: 'template', layers: [], base: <the empty
  document>, doc: <result so far> }, bundle.ops)` and returns the result with objects in ascending
  order of id; objects of `base` are unchanged (deep-equal). Refusals, `ConfigFormatError`: an
  operation other than `add` → `{ path: 'bundles.<i>.ops.<j>', code: 'invalid_shape' }`; an issue
  of `applyOps` → the same issue with its path prefixed by `bundles.<i>.`; issues of `stackIssues`
  of the result as a template on its own → those issues. Same inputs, same output, byte for byte.
- **Q39.47 The CRM map (3.4).** `templates/crm/leadfinder/crm-map.json`:

  ```json
  { "schemaVersion": 1,
    "lists": [
      { "code": "EXISTING_LEAD", "typeKey": "lead", "match": null, "via": null,
        "keys": { "name": "name", "phone": "phone", "email": "email", "website": "website",
                  "city": "city", "country": "country" } },
      { "code": "OPEN_DEAL", "typeKey": "deal",
        "match": { "field": "stage", "in": ["lead", "qualified", "proposal", "negotiation"] },
        "via": { "field": "company", "typeKey": "company" },
        "keys": { "name": "name", "phone": "phone", "email": "email", "website": "website" } },
      { "code": "CUSTOMER", "typeKey": "deal", "match": { "field": "stage", "in": ["won"] },
        "via": { "field": "company", "typeKey": "company" },
        "keys": { "name": "name", "phone": "phone", "email": "email", "website": "website" } } ] }
  ```

  Meaning: the records of `typeKey` whose choice field `match.field` holds one of `match.in` (all
  records when `match` is null) are of list `code`; their keys are read from the record that
  `via.field` references (from the record itself when `via` is null); `keys` maps a key kind
  (`name`, `phone`, `email`, `website`, `city`, `country`) to a field key. Its zod schema
  `crmMapSchema` (in `store/binding.ts`) refuses any other member, a `code` outside the three, and
  a `keys` kind outside the six. The server imports the file as JSON (`with { type: 'json' }`); no
  CRM word appears in server code (`no-crm-code` passes).
- **Q39.48 The binding (3.4, 4.11).** `packages/server/src/leadfinder/store/binding.ts`, exported
  through `store/index.ts`:
  - `LEADFINDER_BINDING`: rules for `lead`: `name` text, `email` email, `phone` phone, `assignee`
    user, `status` choice, `website` url, `city` text, `country` text, and the six bundle fields
    with the types of Q39.45; plus the rules the CRM map implies (for each list: `match.field`
    choice on `typeKey`; `via.field` reference to `via.typeKey`; each `keys` field on the keyed
    type: `name`, `city`, `country` text, `phone` phone, `email` email, `website` url).
  - `resolveBinding(db: TenantDb): Promise<Binding | { missing: Key[] }>` reads
    `publishedSchemaVersion(db.tenantId)`, calls `bindByKeys(schema, LEADFINDER_BINDING)`, then
    checks options: every option of Q39.44 on `lead.status`, of Q39.45 on `lead.leadfinder_queue`
    and every `match.in` value on its field. `missing` lists, sorted, each key that failed:
    `<type>` for a type, `<type>.<field>` for a field missing or of another type,
    `<type>.<field>:<option>` for a missing option.

  ```ts
  type Binding = {
    configVersion: number;
    lead: { typeId: Id; fields: Record<LeadfinderLeadField, Id> }; // the 14 keys above
    crm: {                                         // one per list of the CRM map, in file order
      code: 'CUSTOMER' | 'OPEN_DEAL' | 'EXISTING_LEAD';
      typeId: Id;
      match: { fieldId: Id; optionIds: string[] } | null;
      via: { fieldId: Id; typeId: Id } | null;
      keys: Partial<Record<'name' | 'phone' | 'email' | 'website' | 'city' | 'country', Id>>;
    }[];
  };
  ```

  Nothing is stored: the runner stores the result on its run (TLFR). Test
  `packages/server/test/leadfinder/binding/binding.test.ts` (on a tenant of `leadfinderTenant()`,
  and on a plain CRM tenant).
- **Q39.49 Presence (R12, attack case 10).** In `store/binding.ts`: `class
  LeadfinderNotIncludedError extends Error { code = 'leadfinder_not_included'; missing: Key[] }`
  and `requireIncluded(db): Promise<Binding>`, which throws it when `resolveBinding` answers
  `missing`. Every procedure and step type of part 39 calls `requireIncluded` first and answers
  `CONFLICT` `leadfinder_not_included` with `data: { missing }` (the procedure tracks map it).
  The workflow error code `leadfinder_not_included` is added here to `RUN_ERROR_CODES`
  (`packages/server/src/workflows/codes.ts`) with its catalog text under `workflows.errors.`;
  TLFP and TLFR, which run beside each other, use it and add only their own codes.
  Catalog: `leadfinder.store.errors.not_included` in `packages/i18n/locales/en.json` and
  `ar-XB.json`; `'leadfinder'` is added to `NAMESPACES` (`packages/i18n/src/init.ts`) and to the
  ordered list of namespaces in `packages/i18n/test/i18n.test.ts` when absent (TLFA, beside this
  track, has the same rule). A tenant document cannot add a field of key `leadfinder_score`:
  `applyDraftOps` of an `add` with that key refuses `reserved_key` (test through the tenant
  store).
- **Q39.50 The test-template helper.** `tools/seed/templates.mjs` gains one export,
  `seedTemplateDoc(conn, actor, { id, key, name, doc })`: the body of `seedTemplate` after
  `readTemplate`, under the same advisory lock; `seedTemplate(conn, actor, folder)` becomes
  `seedTemplateDoc(conn, actor, readTemplate(folder))` and behaves as before.
  `packages/server/test/leadfinder/helpers.ts` exports:
  - `LEADFINDER_TEST_TEMPLATE = { id: '0190f200-0000-7000-8000-000000039901', key:
    'leadfinder_test', name: 'CRM with lead finding (test)' }`;
  - `leadfinderTestPin(): Promise<Pin>`: `composeTemplateDoc` of `readTemplate(templates/crm).doc`
    and `templates/crm/leadfinder/bundle.json`, seeded with `seedTemplateDoc` (a second call
    publishes nothing);
  - `leadfinderTenant(opts?: { monthCapMinor?: number; runCapMinor?: number }) → Promise<{
    tenantId, ownerUserId, actor }>`: `seedTenant` (plan `standard`, one owner), the first
    configuration version pinned to `leadfinderTestPin()` (`commitVersion`, `source:
    'provision'`), the owner given the template's `admin` role, `leadfinder.core` granted and the
    caps given (as `platform.tenant_overrides.limits` keys `leadfinder.monthCapMinor` and
    `leadfinder.runCapMinor`) when present. The `settings` option of the design's helper is added
    by TLFD (decision 4).
  - `crmTenant()`: the same on the plain CRM template, without the feature, for the "not
    included" cases.
- **Q39.51 The isolation world has the module.** `crmPin()` of
  `packages/server/test/isolation/world.ts` pins `leadfinderTestPin()` instead of the CRM
  template (a superset: every CRM id stays), so both tenants of the K1 world are included and the
  procedure tracks of part 39 can add their entries. `pnpm kpi:k1 --gate` passes unchanged in
  every other case.
- **Q39.52 Reviewed and written down.** An independent review (presence, binding, template fields,
  the world change); `docs/ARCHITECTURE.md` (part 39: the six folders and their rule, presence by
  binding, the bundle and the CRM fields), `docs/HOWTO.md` ("Bind a module to the CRM by keys":
  `bindByKeys`, a rules table, a presence error), `docs/BUILD_REPORT.md`. No screen, no file under
  `e2e/`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; the world on the test template | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 %, unchanged | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes (no migration of this track) | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Inbox unchanged | its tests untouched and passing | `git diff --stat origin/main -- packages/server/test/inbox` empty; `pnpm test packages/server/test/inbox` |
| Test time | at most 15 s added | vitest per-file durations in the acceptance report |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

No measure of the part (KLF1 to KLF6) reads code of this track.

## What changes for people using the app

Every CRM tenant gets four plain fields on leads (status, website, city, country) at its next
template upgrade. Nothing else: no tenant has the bundle until TLFX is merged and staff move it.
No screen changes.

## Frozen clauses changed

None. The tenant key rule (configuration.md §1.4) is used as it is.

## Out of scope

The composed template `crm_leadfinder`, provisioning with a template key and the move of a tenant
(TLFX). The limit keys and their reader (TLFB). The settings and plan documents (TLFD). Storing a
binding (the runner stores it on its run, TLFR). Any change of the inbox's behaviour.

## Decisions taken by default

1. `status` is not `required`. On `main` the inbox creates `lead` records without it
   (`inbox/ingest.ts`, `inbox/outbound.ts`), and a required field makes every such create fail
   `required` (`packages/records/src/model/values.ts`). The field body has no default member
   (configuration.md §2.3), so "default `new`" is kept by the writers: every part-39 writer sets
   `new` on create. TINB4 may make it required when it changes the inbox to give `new`.
2. Ids of the four CRM fields `…0391NN`, of the test template `…039901`; orders 90 to 120 and 200
   to 250 (after the inbox's 10 to 80 and clear of TINB4's).
3. The design names `crm-template.test.ts`, which does not exist on `main`; the test is
   `packages/config/test/templates/crm-lead-fields.test.ts`.
4. `leadfinderTenant` has no `settings` option here: `TenantSettings` (TLFA) and `saveSettings`
   (TLFD) are not on `main` when this track runs. TLFD adds `settings?: Partial<TenantSettings>`.
5. The CRM map's shape (Q39.47) is chosen here; the design names only its content. "Customer" is a
   company with a `won` deal; open deals are the four stages before `won` and `lost`.
6. Any missing key means "not included" (`requireIncluded`), not only a missing `leadfinder_`
   field: a binding that does not resolve cannot run.
7. `publishedSchemaVersion` is added beside the two names of R26, so the binding and its
   configuration version come from one read.
8. The isolation world is moved onto the test template in this track (Q39.51), not by the first
   track with a procedure, because TLFB and TLFD run beside each other.
9. The test template is published by the helper, not by `pnpm seed:templates`: it is no folder
   under `templates/`, so no product database ever has it.
10. This track owns two things later tracks only add to (second review, rulings C1.4 with C3.8
    and C1.15j): the stand-in `stepKinds()` of `runner/index.ts`, and the `leadfinder` entry of
    both contract index files.

## Screens for later

None.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFCS01 | Feature key and the six folders | build | `FEATURES` entry; `packages/server/src/leadfinder/*/index.ts` (the `stepKinds()` stand-in in `runner/index.ts`); the empty `leadfinder` entry of `packages/api-contract/src/contract/index.ts` and `packages/server/src/procedures/index.ts`; rule `leadfinder-folders`; fixture `tools/checks/fixtures/imports/leadfinder-folders/`; `docs/HUMAN_TODO.md` line. Proven by `pnpm check`, `pnpm check:selftest` | sonnet, high | opus, medium | Q39.41, Q39.42 |
| TLFCS02 | The binding lookup moves | build | `packages/server/src/config-binding.ts`; `inbox/binding.ts` calling it; `packages/server/test/config-binding.test.ts`. Proven by `pnpm test packages/server/test/inbox packages/server/test/config-binding.test.ts`, the empty diff of `packages/server/test/inbox` | opus, medium | opus, medium | Q39.43 |
| TLFCS03 | The CRM template fields | build | `templates/crm/objects/lead.json`; `packages/config/test/templates/crm-lead-fields.test.ts`. Proven by `pnpm test packages/config/test/templates`, `pnpm seed:templates` | sonnet, high | opus, medium | Q39.44 |
| TLFCS04 | Bundle and `composeTemplateDoc` | build | `templates/crm/leadfinder/bundle.json`; `packages/config/src/compose.ts`, export; `packages/config/test/compose.test.ts` (order, refusals, byte equality, no `leadfinder_` key in the CRM document). Proven by `pnpm test packages/config` | opus, medium | opus, medium | Q39.45, Q39.46 |
| TLFCS05 | CRM map and the binding | build | `templates/crm/leadfinder/crm-map.json`; `store/binding.ts` (`crmMapSchema`, `LEADFINDER_BINDING`, `resolveBinding`); `store/index.ts`. Proven by `pnpm check` (`no-crm-code`) and the unit cases of `binding.test.ts` on schema views | opus, high | opus, medium | Q39.47, Q39.48 |
| TLFCS06 | Test-template helper | build | `seedTemplateDoc` in `tools/seed/templates.mjs`; `packages/server/test/leadfinder/helpers.ts`. Proven by `pnpm test packages/server/test/leadfinder/binding packages/config/test/templates` | opus, medium | opus, medium | Q39.50 |
| TLFCS07 | Presence | build | `LeadfinderNotIncludedError`, `requireIncluded`; `leadfinder_not_included` in `RUN_ERROR_CODES` of `packages/server/src/workflows/codes.ts`; catalog lines (`leadfinder.store.`, `workflows.errors.`); `'leadfinder'` in `NAMESPACES` and in `i18n.test.ts` when absent; `binding.test.ts` on `leadfinderTenant()` and `crmTenant()`; the `reserved_key` case through `applyDraftOps`. Proven by `pnpm test packages/server/test/leadfinder/binding packages/i18n`, `pnpm i18n:test-language` | opus, high | opus, high, independent (permissions: presence; Fable owed) | Q39.48, Q39.49 |
| TLFCS08 | The isolation world on the test template | build | `crmPin()` in `packages/server/test/isolation/world.ts`. Proven by `pnpm kpi:k1 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q39.51 |
| TLFCS09 | Hardening | harden | Attack cases in `binding.test.ts`: a tenant without the bundle; a tenant that hid a bundle field (tombstone) or a CRM map field; a renamed label (still resolves by key); a `status` with an option missing; tenant A's binding read through `getTenantDb(A)` only, B's configuration changed in between. Proven by `pnpm test packages/server/test/leadfinder/binding`, `pnpm kpi:k1 --gate` | opus, high | opus, medium | Q39.48, Q39.49 |
| TLFCS10 | Independent review | review | An agent on `opus` at `high` that saw none of the work: presence by binding and the `x_` rule, the bundle kept out of `crm`, the CRM fields and their upgrade, the pure move, the world change; findings into `autobuild/FINDINGS.md`; a line in `autobuild/FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TLFCS10` | opus, high | — | Q39.52 |
| TLFCS11 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/server/test/leadfinder/binding packages/server/test/inbox packages/config`; the two empty diffs; test durations | opus, medium | opus, medium | all |
| TLFCS12 | Documents | docs | Added lines: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Bind a module to the CRM by keys"), `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q39.52 |

Order: TLFCS01 first; TLFCS02 and TLFCS03 after it, beside each other; TLFCS04 after TLFCS03;
TLFCS05 after TLFCS02 and TLFCS04; TLFCS06 after TLFCS04; TLFCS07 after TLFCS05 and TLFCS06;
TLFCS08 after TLFCS06; TLFCS09 to TLFCS12 last, in that order. Independent reviews: `opus` at
`high`, an agent that did not see the work, a line in `autobuild/FABLE_OWED.md`; no step runs on
`fable`. Shared files this track appends to: `packages/config/src/features.ts`,
`.dependency-cruiser.cjs` (one rule), `packages/i18n/locales/en.json` and `ar-XB.json` (namespace
`leadfinder.store.` and the key `workflows.errors.leadfinder_not_included`),
`packages/server/src/workflows/codes.ts` (one code), `packages/i18n/src/init.ts` and
`packages/i18n/test/i18n.test.ts` (`'leadfinder'`, when absent),
`packages/api-contract/src/contract/index.ts` and
`packages/server/src/procedures/index.ts` (the `leadfinder` entry), `docs/HUMAN_TODO.md`,
`docs/HOWTO.md`; it creates the six `index.ts` files of `packages/server/src/leadfinder/`, which
later tracks append to.
