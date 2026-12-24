# Design of part 48: industry packs and the unit record

Design of 24 December 2026 (chain A). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-48.json`, their specs `autobuild/specs/TIP*/SPEC.md`. Nine parts (49 to 57) and part 58 stand on this one: **what they may rely on is section 10**, and the answers to every point they assumed are in 10.1.

Words used here. A **unit** is one identifiable thing a company buys, holds, sells, rents or services. An **industry pack** (short: pack) is versioned data that gives the words, the fields and classes of a unit, and which modules a company starts with. A **module** is the work of one of the parts 49 to 57 (buying, work, rental and so on). A **base** is the template a workspace is made from today (`crm`). A **layer** is a published template version that lies under a company's own changes; a **pin** names one layer and its version. A **composed** layer is a layer after the pack's words and classes were filled in. A **holding** is one period in which somebody owned a unit. An **identifier** is a serial or registration number. A **supplier** here is an outside service that answers questions about a unit. A **stand-in** is code that answers like an outside supplier, for tests.

## 1. What this part delivers, and what stays out

A company gets an industry. From then on its screens, messages and AI texts use that industry's words, a unit has that industry's classes and fields, and the industry's modules are in its app. The parts: the pack format with its checks and three packs (vehicles, boats, services without units); the way in which record types, roles and pages of a module reach a workspace; the words in every built-in text; the unit record with identifiers, ownership, life cycle, readings, moves, costs, price and equipment, and its screens; choosing and changing an industry with a preview and a way back; the pack editor for staff; signup links; scanning and reading papers on a phone; suppliers named by the pack, and risk checks that hold a unit.

**Two companies, to keep in mind.** *A dealer of cars and boats* uses all of it: the pack `vehicles`, with the classes of `boats` offered too. *A cleaning company* has the pack `services`, whose `unit` is empty: it gets words ("visit" for a work order), the modules it needs and no unit at all. The module layers, the words, the change of industry and the signup link work the same for both.

**Out.** Buying, preparation, pictures and listings, agreements and reservations, financing, work orders, rental, the showroom and figures (parts 49 to 57); the tax on a margin and every tax rate (parts 15 and 18, TFIN5; interface in 10.6); the general import (part 40); a second list of outside connections (T08A's connections are used); posting (part 58). **No PDF of the owner's two documents is in this repository and nothing is quoted from them**; `docs/research/dealership/` is all that was used.

## 2. Decisions

### 2.1 How a module's record types reach a workspace

**D1. A workspace has several pinned layers: one base, one per module, one per pack, and the company's own document on top.** This is the fork that A48-54-1, A48-49-1, A48-53-1, A48-55-1 and order 90 (3) ask about.

The contract was made for it: `docs/contracts/configuration.md` 3.1 says "a tenant runs an ordered list of pinned layers", and "today at most one pin (`PINS_MAX`); the pure functions take any number". Only the stores refuse a second one. So the overlay, the checks, the upgrade plan, the draft, rollback and the version rows need no new idea, and T15D's rule (only a layer below the company's own document brings a type on a typed table that is mapped in full) holds as it stands: **a module's layer is a template layer**. Nothing about T15D has to change.

- A layer is a row of `platform.templates` with a new column `kind`: `base`, `module` or `pack`. Its versions are `platform.template_versions`, immutable as today.
- **Order of the pins** (lowest first): the base; the modules by `rank`, then key; the packs, the **active pack last**. The store refuses any other order (`pins`, `invalid_order`). At most 40 pins (`PINS_MAX`).
- So the list of pins says everything: which modules, which pack is active, which earlier packs stay. Version rows never change, so rollback, restore of a tenant, the preview and the caches (keyed by tenant and version) are right without a second place that must agree.
- **Module layers and packs hold only objects of their own.** No layer changes an object of another layer. Ids are different in all layers; two bases may share ids, because one workspace never has two (D4).

What was weighed:

| Question | Several pins (chosen) | Copies in each industry's template | One "composed template" per combination |
| --- | --- | --- | --- |
| A module gets a new version | one layer is upgraded, by the fleet tools that exist | every industry's template is published again, each then rolled out | every combination is published again |
| A company changes its industry | a pack is added on top; types and data stay | it would have to leave its template; `planUpgrade` cannot, and the ids differ | the same |
| A company adds a module later | one pin more | only if its industry's template has it, else staff make a template for one company | another combination: 2 to the power of 11 |
| Existing companies (`crm`) | get a module at once | never, without putting modules into `templates/crm` (forbidden by rule 7 of the owner's plan) | through a move of template |
| The company's own changes | untouched: they lie on top, patches included | lost or merged by hand at a change of industry | the same |
| Frozen contract | clauses 3.1, 7.16, 9, 10 grow | none | none |

**Rejected as well:** (a) *switching record types on by feature keys, everything in one big template*: every company would carry every type, and a new module would be an upgrade of the base for all; (b) *writing the module's objects into the company's own document*: T15D forbids it with reason, every upgrade would be a merge, and keys would need the prefix `x_`; (c) *a small extra layer for each pair of modules*: D3 does it without.

**D2. A module is only ever added or upgraded, never taken out.** "Off" is a matter of feature keys: its pages, menu items and procedures are gone within 30 seconds, as for every key today, and its records stay. Taking the layer out would hide records from exports and from history and could be refused half-way (a company that added its own field to the module's type keeps that type alive; on a typed table the adopted type is `invalid_storage`). The one way out is the rollback of the version that added it, while nothing was written after it.

**D3. A layer is composed when it is read, at one door.** `layersOf(pins)` in `packages/config/src/server/tenant-store.ts` is the only place that turns pins into documents. It now calls the pure `composeLayers(raw)`, which does three things, decided by the pins alone:

1. **Leave out what is about a module that is not there.** A module's file `module.json` names, under `when`, objects and block nodes that need another module (the field `unit` of a work order needs `unit`). Without it the object or node is not in the composed layer, and so are a role's rules for a type of the missing module, and a pack's field on a type of the missing module. An installer without units has work orders without a field for a unit.
2. **Fill in the choices that come from packs.** `module.json` names, under `options`, fields whose options are a list of the pack: `unit.class` (classes) and `unit.state` (the pack's words over the neutral states). The list is that of the active pack, then those of the earlier packs, so every class ever used keeps its name.
3. **Put in the words.** `$t(words:unit.many)` in any text of a layer becomes the active pack's word (2.2).

A composed layer is kept in memory under template, version and what it was composed from; thousands of companies with one pack share one copy. The company's own document is never composed: what an admin typed stays as typed. Because every reader goes through the door (`upgrade.ts` and three tools have a copy of `layerOf` today; TIP8 removes them), patches are made and rebased against the same text everywhere. A layer without words, `when` or `options` (the `crm` of today) is handed on as the same object: no cost and no change for the companies that exist.

*Rejected:* patches in the pack's layer over texts of other layers: a pack author would have to know every text of every module, and each new text would need a new version of every pack; replacing words in the browser: PDFs, e-mails, exports and the AI would keep the neutral ones.

**D4. The base stays; an industry is not a template.** All modules stand on `company` and `contact` of the base. Staff can make other bases with `templates.copy`, which keeps the ids of the objects (it is the same object in another base; no workspace ever has two), so modules fit on every copy. A base made from nothing has neither type; the plan then says `missing_ref` in words ("this template has no companies and contacts; these modules need them") and nothing is written. Changing the base of a workspace is not offered.

**D5. A module brings roles of its own; people hold several.** A layer cannot change a role of the base, and need not: rights are the union of a person's roles (`docs/contracts/permissions.md` 2.2), a hidden field is hidden only while every role that lets the person read hides it. So a module has, for example, `unit_manager`, `unit_stock`, `unit_viewer`. `module.json` marks roles `for: 'admins'`: when the module is added, everybody whose role may manage members gets them, so an admin is never locked out of what was just added. A module's role has no `grants` (no builder, no member management; refused at publishing). For everybody else the pack names **role sets**: "Seller" is `sales`, `unit_stock` and `agreement_writer`; the member form and the install page offer sets, and give the roles. *Known limit:* a set is given, not followed: when a set changes, people who have it keep what they were given. *Rejected:* writing rules into the company's roles (they would miss every type of a later version), and "a role includes a role" (a change of what a role is, for every reader of `tenant.user_roles`).

**D6. A plan for any change of pins.** `planLayers(current, targets, choices?)` in `@erp/config` is `planUpgrade` for a list of targets: each a pack or module to add or a layer to bring to a newer version. It compares what is live below the company's document before and after, by the rows of 10.2 that exist. `planUpgrade` becomes the call with one target and answers as before. All targets of one release go in one version of the company, so module A can need what module B brought in the same release; `module.json` says `requires: { unit: 3 }` and a plan that would break it answers `requires` with both names.

**D7. A module's layer is code's twin and is kept in the repository; a pack is staff's and is kept in the database.** `templates/modules/<key>/` holds `module.json` and `objects/*.json` with permanent ids; the seed that publishes `crm` publishes modules the same way. Staff see modules in the admin app and roll them out; they change them only through a company's own configuration or a base. Packs: the three of this part are files, published once when their key is new; from then on the database is the truth and staff change it. When a file of the repository changes later, staff see "the starter has changes" and take them as a draft; nothing is overwritten.

### 2.2 Packs and words

**D8. A pack is one JSON document, checked by one function, published under a version together with its layer.** The layer (pack fields as `field` objects) is made from the pack by `packObjects(pack)` at publishing; nobody edits it. Format in section 4.1. The check runs in the editor, at publishing, at every load and in `pnpm check` for the files.

**D9. A word is a set of forms per language.** English and Swedish are required (the app itself is English only at launch, but a message to a customer can be in another language), others optional. The forms: `one`, `many`, `a` ("a car", "an excavator", "en bil"), `the`, `theMany`; each also with a capital (`oneCap` …, made by the code). A word that is missing in a language falls back to the neutral one **of that language**, then to English. Rule for whoever writes a text: never put an adjective or a pronoun next to a word (Swedish would need its gender); the check of the catalog refuses a word that follows directly after `a`, `an` or `the`.
In catalogs the i18next form `$t(words:unit.one)` is used, which the library resolves by itself; the server's `catalogText` and layers read the same form with 20 lines of their own. *Rejected:* one catalog per industry (10 modules times every industry).

**D10. The registry of words and the registry of sections are two lists in `@erp/industry-packs`.** A module adds its words with their neutral default, and its section with a Zod schema, by one file and one line. A pack with an unknown word or section, or a section that does not fit its schema, is refused, by the same function everywhere. Rejected: schemas registered by the server at start; a pack could then be valid in one process and not in another, and the editor in the browser could not check.

**D11. What a pack can never do.** It holds no formula, no condition, no code, no address of a server, no right, no feature key, no price, no tax rate, and nothing about the marketplace between companies (section 24: no pack can turn it on). The schema has no place for them; a test feeds 40 packs that try.

**D12. Which modules are on: the pack proposes, the plan and staff decide.** Applying a pack pins the layers of its modules. Whether they work is decided by the feature keys, as for everything, and keys still start off. A module that is pinned but whose key is not in the company's plan is shown with a lock (section 23, TUI01). The preview says for each module: "in your plan", "not in your plan" or, for staff, "switch on for this company" (an override with a reason, the procedure that exists).

**D13. Several industries in one company.** One pack is active and gives the words. Others can be *offered*: their classes and fields can be used too (a dealer of cars and boats). A class has a name of its own, so a boat is called a boat on its page whatever the general word is.

**D14. Nothing a pack ever published is taken away.** A field or class can only be *retired* in a later version: not offered any more, still shown where it has a value. The check compares with the version before (`removed_field`, `removed_class`, `type_changed`).

### 2.3 The unit

**D15. A unit is a record on a typed table, `tenant.rt_unit`, mapped in full, brought by the module layer `unit`.** Typed, because it has columns that only the system may write (state, owner, totals), indexes that must hold at a million units, and nine parts that read the same columns whatever a company renamed. Fields of packs and of the company are in `extra`, as in every typed table. *Rejected:* a `json` type that the platform moves to a table of its own when it is large (part 33): that is made for types nobody's code knows, one table per company; and one table per class or industry.

**D16. What belongs to a unit but is no field is in tables of its own, without roles of their own:** identifiers, holdings, readings, moves, states, costs, equipment, checks. Who may read the unit may read them, except costs (D21). They are reached only through `packages/server/src/units/`, which asks the record store first whether the caller may read the unit. This is what comments and part 50's checklists do.

**D17. The usual way of the record store stays open, and a hook keeps the side tables right.** A person can create and change a unit in a form, in a list or by an import, as any record. `afterSave` in `packages/records/src/store/after-write.ts` gets one more step: a list of functions per typed table (`registerTableHook('rt_unit', …)`), run in the write's own transaction. For units it writes the main identifier, the first holding, the move between branches and the price row. So a CSV import of stock gives complete units, without a second way in.

**D18. An identifier is unique in a company while it is in use.** Per kind and normalised value (upper case, letters and digits only, the pack may name a stricter rule), with a unique index on the ones not released, because a registration number can pass to another unit. Everybody who creates a unit or gives it an identifier first takes one advisory lock per normalised value (`lockIdentifiers`, sorted), so two people at the same moment get one unit and one clear refusal `identifier_taken` with a link when they may read it.

**D19. Owned or not is a holding, never a second type.** A customer's unit, a consigned one and stored goods are units with a holding that says so. `holding` on the unit has five values: `own`, `consigned`, `customer`, `stored`, `none`. Own stock is `holding = own`; every count of stock, value and age uses that and nothing else. A unit bought back gets a new holding and keeps the old one, its costs and its sale.

**D20. Nine neutral states; the pack gives their words, hides some and can forbid moves.** `expected`, `received`, `in_preparation`, `ready`, `for_sale`, `reserved`, `sold`, `delivered`, `archived`. Finer steps ("on the lift", "at the painter") are the stages of part 50, not states. The state is a system column: it changes only through `moveUnitState`, which knows the allowed moves (3.2). *Rejected:* free states per pack: parts 49 to 57 decide by the state, and would have to guess.

**D21. A cost belongs to a holding, and the totals are kept, not added up when read.** Entries are only added; a mistake is taken back by an entry with the opposite amount. The totals on the unit are those of its current own holding (else its last). All cost fields carry one field tag, `unit_cost`; a role hides the tag and with it the totals, the margin, the entries, the history and every export, by the rules that exist. Amounts are in minor units with a currency; the total is in the currency of the unit's legal entity, converted once, when the entry is written, with the day's rate of `platform.fx_rates` (T14R); without a rate the entry stays and the unit says `cost_incomplete` until a job finds one.

**D22. The margin is one calculation, and it says when it is before tax.** `unitMargin` is selling price without tax less costs. How much of a price is tax is asked through one interface (10.6), which part 15 answers for ordinary tax and TFIN5 for the tax on a margin. Until one of them has answered, the figure is shown with "tax not yet taken off", never a guess.

**D23. A check can hold a unit.** A supplier's answer or a person can place a hold with a reason. While one is open the unit cannot go to `for_sale`, `reserved`, `sold` or `delivered`; someone with the named action `decide_check` releases it with a written reason. This is not the reservation for a buyer, which is part 52's.

**D24. The unit's page takes panels of other modules without being changed by them.** The page has a block `module_panels` with `on: 'unit'`. A module registers a panel in code (`registerRecordPanel`): type, key, feature, block, order. The block shows the panels whose feature is on. A company that rearranged its page still gets a new module's panel, and can hide or order them in the block's settings.

**D25. The first interface is code without a database.** `@erp/units` (states, moves, identifiers, holdings, margin, types) and the pack format start today, so that parts 49 to 57 can compile and test against them before the record exists.

## 3. Data

Migrations: tenant and platform files `4800` to `4879`, online steps `4880` to `4899`. All additive. Every tenant table starts its primary key with `tenant_id`, is protected with `tenant_fn.protect` and has its line in the restore manifest.

### 3.1 Platform (TIP8, TIP5, TIP7)

`platform/4800_template_layers.sql` (TIP8):

- `platform.templates`: `kind text not null default 'base'` (`base`, `module`, `pack`), `archived_at timestamptz`.
- `platform.template_versions`: `manifest jsonb` (modules: the checked `module.json`; null for others), `pack jsonb` (packs: the pack document). Checks: a manifest only on a module, a pack only on a pack, by a trigger, since the kind is on the other table. The existing guard refuses a change of a published row, so both are immutable.
- `platform_api.layer_versions(p_pins jsonb)` returns kind, key, version, `doc`, `manifest`, `pack` for up to 40 pins in one call. `template_version` stays.
- `platform_api.latest_layer(p_key text)`: as `latest_template`, with kind and manifest.

`platform/4830_signup_links.sql` (TIP5): `platform.signup_links`: `id`, `code text unique` (12 characters, lower-case letters and digits without look-alikes), `label`, `base_template_id`, `pack_template_id null`, `modules text[]`, `plan_key`, `trial_offer_id null`, `language null`, `headline jsonb` (language map), `status` (`active`, `stopped`), `valid_until null`, `max_uses null`, `uses int default 0`, `created_by`, `created_at`. `platform.signups`: `link_id uuid null`. Functions `signup_link_resolve(code)` (only what the public page needs), `signup_set_link(signup, link)` (checks again under a lock; counts the use at provisioning, not at the visit).

`platform/4850_unit_suppliers.sql` (TIP7): `platform.supplier_switches (supplier_key primary key, stopped_at, reason, by)`: one supplier off for all.

### 3.2 The unit (TIP2, TIP3, TIP7)

`tenant/4810_unit.sql` creates `tenant.rt_unit`: the ten system columns and `extra` as every typed table, and

| Column | Field type | Who writes | Notes |
| --- | --- | --- | --- |
| `title` | text, label | people | empty: made from maker, model, variant and year |
| `class` | choice | people | options from the packs; required |
| `identifier` | text | people | the main one; its kind is the class's |
| `branch` | orgUnit | people, `moveUnitToBranch` | default the creator's unit |
| `legal_entity` | legalEntity | people | default the company's default entity |
| `maker`, `model`, `variant` | text | people | |
| `model_year` | number | people | |
| `first_use_on`, `expected_on` | date | people | |
| `colour` | text | people | |
| `pictures` | attachment (up to 20) | people | the first is the cover, until part 51's library |
| `asked_price` | money | people | |
| `asked_price_changed_on` | date | system | |
| `state` | choice | system | default `expected` |
| `state_since` | dateTime | system | |
| `holding` | choice | system | D19 |
| `holder_person`, `holder_company` | reference to contact, company | system | at most one; both empty when own |
| `holding_id` | (no field) uuid | system | the present holding |
| `acquired_on`, `disposed_on` | date | system | of the present or last own holding, in the entity's zone |
| `days_held` | number | system | set when disposed of |
| `for_sale_since` | date | system | |
| `sale_price` | money, with tax | system | of the last sale |
| `sold_on` | date | system | |
| `sold_internally` | boolean | system | between own entities |
| `usage_amount`, `usage_at` | number, date | system | the last accepted reading |
| `usage_measure` | choice: `distance`, `hours`, `count` | system | from the class |
| `on_hold` | boolean | system | D23 |
| `cost_total`, `cost_expected`, `cost_over` | money, tag `unit_cost` | system | D21 |
| `cost_incomplete` | boolean, tag `unit_cost` | system | |

Registered in `packages/records/src/model/typed-tables/units.ts` with `mapAll: true`. A trigger `unit_system_guard` refuses a change of a system column outside a system write, with T15D's setting. Indexes, each `(tenant_id, …) where deleted_at is null`: `(state, state_since, id)`, `(holding, acquired_on, id)`, `(branch, state, id)`, `(class, id)`, `(legal_entity, holding, id)`, `(disposed_on, id)`, `(asked_price_changed_on, id)`, `(holder_person)`, `(holder_company)`, `(identifier)`.

`tenant/4811_unit_sides.sql`:

- `tenant.unit_identifiers`: `id`, `unit_id`, `kind`, `value`, `value_norm`, `main boolean`, `released_at null`, `source`, `created_at`, `created_by`. Unique `(tenant_id, kind, value_norm) where released_at is null`; one `main` per unit.
- `tenant.unit_holdings`: `id`, `unit_id`, `kind` (`own`, `consigned`, `customer`, `stored`), `holder_type_id null`, `holder_id null`, `legal_entity_id null` (own), `from_on date`, `to_on date null`, `source_type_id`, `source_id`, `key unique`. One open holding per unit (unique index); no two of one unit overlap: checked under the lock of the unit's row.
- `tenant.unit_readings`: `id`, `unit_id`, `measure`, `amount numeric`, `at`, `lower boolean`, `source_type_id`, `source_id`, `key null`.
- `tenant.unit_moves`: `id`, `unit_id`, `from_unit`, `to_unit`, `at`, `source_type_id`, `source_id`.
- `tenant.unit_states`: `id`, `unit_id`, `from_state`, `to_state`, `at`, `by`, `source_type_id`, `source_id`, `reason null`.

`tenant/4820_unit_money.sql` (TIP3):

- `tenant.unit_costs`: `id`, `unit_id`, `holding_id`, `kind`, `expected boolean`, `amount bigint`, `currency`, `amount_base bigint null`, `base_currency`, `rate numeric null`, `rate_on date null`, `legal_entity_id`, `on_date`, `note null`, `source_type_id`, `source_id`, `source_line null`, `key`, `reverses null`, `at`, `by`. Unique `(tenant_id, key)`. Rows are only inserted (`SELECT, INSERT`, and `UPDATE` of the four conversion columns while `amount_base` is null, by a trigger).
- `tenant.unit_prices`: `id`, `unit_id`, `price`, `currency`, `at`, `by`, `reason null`.
- `tenant.unit_sale_periods`: `id`, `unit_id`, `holding_id`, `from_on`, `to_on null`, `end_reason` (`sold`, `withdrawn`, `other`), `first_price`, `last_price`, `sale_price`, `currency`, `sold_on`, `internal boolean`, `source_type_id`, `source_id`, `key`. One open period per unit.
- `tenant.unit_equipment`: `id`, `unit_id`, `position`, `item_key null`, `text`, `group_key`, `important boolean`, `source` (`typed`, `pasted`, `set`, `supplier`). `tenant.unit_equipment_sets`: `id`, `name`, `class_key null`, `org_unit_id null`, `items jsonb`.

`tenant/4850_unit_checks.sql` (TIP7): `tenant.unit_lookups` (`id`, `unit_id null`, `purpose`, `supplier_key`, `connection_id null`, `asked jsonb` without secrets, `answer jsonb null`, `state` (`waiting`, `answered`, `nothing_found`, `failed`, `unclear`), `asked_at`, `answered_at`, `by`, `key`, `cost jsonb null`); `tenant.unit_holds` (`id`, `unit_id`, `reason_key`, `text null`, `lookup_id null`, `opened_at`, `opened_by`, `decided_at null`, `decided_by null`, `decision null` (`released`, `confirmed`), `decision_text null`); `tenant.supplier_bindings` (`purpose`, `org_unit_id null`, `supplier_key`, `connection_id`, unique by purpose and unit).

**Allowed moves of the state** (`UNIT_MOVES` of `@erp/units`; a pack can forbid, never add):

| From | To |
| --- | --- |
| `expected` | `received`, `archived` |
| `received` | `in_preparation`, `ready`, `for_sale`, `archived` |
| `in_preparation` | `ready`, `received`, `for_sale` (someone advertises early), `archived` |
| `ready` | `for_sale`, `in_preparation`, `archived` |
| `for_sale` | `reserved`, `sold`, `ready`, `in_preparation`, `archived` |
| `reserved` | `for_sale`, `sold`, `ready` |
| `sold` | `delivered`, `for_sale`, `ready` (a sale that fell through) |
| `delivered` | `received` (it comes back), `archived` |
| `archived` | `received`, `expected` |

`for_sale`, `reserved` and `sold` need the holding `own` or `consigned`. Part 52 alone moves to `reserved`, `sold` and `delivered`; without part 52 a person does.

### 3.3 The company's industry (TIP8, TIP4)

`tenant/4840_industry.sql` (TIP4): `tenant.industry_state` (one row: `offered uuid[]`, the packs whose classes are offered; the active pack is the last pin and is not stored twice). `tenant/4801_industry_changes.sql` (TIP8, because a module can be added before TIP4 exists): `tenant.industry_changes` (`id`, `at`, `by_user`, `by_staff`, `kind` (`apply`, `change`, `add_modules`, `undo`), `from_version`, `to_version`, `pack_before`, `pack_after`, `modules_added text[]`, `overrides jsonb`, `roles jsonb`, `state` (`planned`, `written`, `done`, `undone`), `command_id unique`).

### 3.4 Existing companies

Nothing happens to them at a release. Their pins, documents and pages stay; their one layer has no words and is not composed. A module or an industry comes only when staff add it (or the company's admin, where staff allowed it). There is no online step for existing data; the numbers `4880` to `4899` stay free for parts of this design that need one later.

## 4. The pack, the layers, the server

### 4.1 The pack document

```jsonc
{ "format": 1,
  "key": "vehicles",                    // ^[a-z][a-z0-9_]{0,29}$, permanent
  "prefix": "veh",                      // 2 to 5 letters, one per pack, permanent; every key of a class and field starts with it
  "name": { "en": "Vehicles", "sv": "Fordon" },
  "description": { "en": "…", "sv": "…" },
  "words": { "unit": { "en": { "one": "car", "many": "cars", "a": "a car", "the": "the car", "theMany": "the cars" },
                       "sv": { "one": "bil", "many": "bilar", "a": "en bil", "the": "bilen", "theMany": "bilarna" } } },
  "ai": { "about": { "en": "…" },       // at most 600 characters: what companies of this industry do
          "avoid": { "en": ["…"] } },   // at most 20 terms the AI does not use
  "modules": ["unit", "buying", "listings", "sales", "work"],
  "roleSets": [ { "key": "seller", "name": { … }, "roles": ["crm.sales", "unit.unit_stock"] } ],
  "unit": {                             // null: this industry has no units
    "identifiers": [ { "key": "veh_chassis", "name": { … }, "pattern": "^[A-HJ-NPR-Z0-9]{17}$", "scan": true } ],
    "classes": [ { "key": "veh_car", "name": { … }, "namePlural": { … }, "icon": "car", "measure": "distance", "measureUnit": "km",
                   "identifiers": ["veh_chassis"], "main": "veh_chassis", "fields": ["veh_fuel", "veh_gearbox"],
                   "required": ["veh_fuel"], "publicFields": ["maker", "model", "veh_fuel"], "storable": false } ],
    "states": { "words": { "in_preparation": { "en": "In the workshop", "sv": "I verkstaden" } }, "hidden": [], "forbidden": [["received", "for_sale"]] },
    "equipment": [ { "key": "veh_towbar", "name": { … }, "group": "outside", "important": true } ] },
  "fields": [ { "id": "<uuid>", "on": "unit", "key": "veh_fuel", "type": "choice", "name": { … }, "order": 210, "group": "engine",
                "options": [ { "id": "petrol", "label": { … } } ], "unitOf": null, "indexed": true, "retired": false } ],
  "sections": { "suppliers": { "register": ["…"] }, "buying": { … } } }
```

**What `checkPack` refuses** (each with a path and a code): a member that is not in the schema (`unknown_member`); a word, section, module, icon, role or type nobody defined (`unknown_word`, `unknown_section`, `unknown_module` …); a missing English or Swedish form; a key without the prefix; a class, field, identifier or equipment key named and not defined; the same key or id twice; a word's form longer than 40 characters; a field type outside `text`, `longText`, `number`, `money`, `date`, `boolean`, `choice`, `multiChoice`, `url` (no reference, no user: a pack knows no data); an `on` whose type is not `extensible`; hiding `expected`, `received`, `sold` or `archived` (a hidden state cannot be moved to: `moveUnitState` answers `not_allowed`); a pattern longer than 100 characters or one that is not of the small grammar below; more than 1 MB, 200 classes, 400 fields, 60 fields per class, 2,000 equipment lines; and against the version before (D14) `removed_field`, `removed_class`, `removed_identifier`, `type_changed`, `key_changed`.

- **Patterns** are matched against the normalised value by a function of our own: character classes, literal characters and `{n}`, `{n,m}`; no groups, no `|`, no `*` or `+`. So a pattern can never make the server hang, and is never handed to `RegExp` unparsed (`CLAUDE.md`: filters are data, never code). For the vehicle identification number and the boat's hull number a check digit has a name (`"check": "iso3779"`), its code is in `@erp/units`.
- **`packObjects`** gives one `field` object per field: `typeId` from the manifest of the module, `showWhen` made by our code from the classes that list the field (`class` is one of …), `required` never (a required field is judged by the unit's own check at the move to `ready` and `for_sale`, so that an import with gaps is possible), `indexed` as given but at most 10 per type.
- **The size of a screen** does not follow the size of a pack: a unit shows the fields of its class.
- The version of the pack is the version of its layer. `packs/<key>.json` are the files of the repository; `fixtures/` holds broken packs for the checks.

**The three packs** (TIP1; TIP4 proves them in a workspace):

| Pack | For | Has | Proves |
| --- | --- | --- | --- |
| `vehicles` | a dealer with a workshop | classes car, van, motorcycle, camper; distance; chassis and registration number; register and risk purposes | the whole road |
| `boats` | a boat yard and dealer | motor boat, sailing boat, outboard engine, trailer; hours or none; hull number and engine number; storable | another measure, two identifiers of equal weight, "the boat" in Swedish, storage |
| `services` | a cleaning or installation company | `unit: null`; visit, customer's site, team; modules `work` and `figures` | nothing about units appears anywhere |

### 4.2 The layers (TIP8)

- **`composeLayers(raw: RawLayer[]): ConfigLayer[]`** in `packages/config/src/compose.ts`, pure. `RawLayer = { templateId, version, kind, key, doc, manifest, pack }`. Steps in the order of D3; the third walks only members that are language maps and the strings inside page `settings`, and only when the layer was marked at publishing as holding words (`manifest.words`). A word without a form is refused at publishing. So is a text that would be longer than the 200 characters of a language map once each word has its longest form: a form has at most 40 characters, and the check counts 40 for each word, because `effectiveConfig` refuses a longer text and the app of every company with that pack would stop. So composing cannot fail; if it does (a bug), the neutral word is used and an error is reported once. **Text put in by composing is not looked at again** (a pack's word that contains `$t(` stays text; `checkPack` refuses it too).
- **`layersOf(pins)`** loads the raw layers in one call (`layer_versions`), composes, and keeps the result: 500 composed layers, oldest use out first. Key: template, version, and for a layer with words the active pack; with `options` all packs; with `when` the set of modules. `packages/server-admin/src/config/upgrade.ts`, `tools/records/index-fill.ts`, `backfill-links.ts`, `tools/search/backfill.ts` and `tools/rehearse/overrides.ts` call it instead of their own copy; a check (`one-layer-door`) refuses `template_version(` anywhere else.
- **`planLayers(current, targets, choices?): LayersPlan`** in `diff.ts` (D6). The rows of configuration.md 10.2 with `c` and `t` read from the two whole stacks. `LayersPlan` is `UpgradePlan` with `targets`, `added: string[]` (layers) and `requires: { module, needs, version }[]`.
- **Stores.** `commitVersion` takes up to 40 pins and refuses `invalid_order`, two bases, a version lower than the pinned one, and a pin that leaves (`pin_removed`) unless the source is `rollback`. The draft's rebase works on composed layers as it does today on documents. A change of the pack raises `draft_rev`, so an editor who has a page open with the old words gets `CONFLICT` and never saves the old words as his own.
- **`installLayers(tenantId, actor, { add, pack?, roles, expectedVersion, commandId })`** in `packages/server-admin/src/config/layers.ts` (used by staff) and `packages/server/src/industry/apply.ts` (used at signup and by an admin who may): one `commitVersion`, then the roles (`setUserRoles` per person), then the overrides; each step can be run again, the row of `industry_changes` says how far it got, and the job `industry.finish` ends what a crash left.
- **Upgrades and rollouts.** `upgrades.plan`, `upgrades.apply` and the rollouts of T11E take a list of targets with 1 to 10 entries; one target works as before. A deployment that publishes several module layers makes one rollout of them together.
- **`templates.copy`** (D4), `templates.list` with `kind`.
- **`pnpm seed:templates`** reads `templates/<name>` and `templates/modules/<key>` in the order of `rank`, then the packs. Publishing happens at a deployment as today.
- **Tests' own door**: `composeStack(modules, pack?)` of `@erp/config/testing`, from the files.

### 4.3 Where the words are put in

| Text | How | Track |
| --- | --- | --- |
| Names of types, fields, options, pages, menu items, roles, texts in pages | `composeLayers` | TIP8 |
| Built-in texts in the browser | the answer of `config.resolved` has a member `words` (the person's language and English, about 2 kB); `@erp/i18n` lays it over the namespace `words` before the first paint of the app; without it the neutral words of the catalog | TIP11 |
| Texts of the server: e-mails, notices, PDFs, exports, refusals | `catalogText` gets `words` in its values; `serverText(ctx, key, lang, values)` fetches them once per request | TIP11 |
| What the AI writes | `industryPrompt(ctx)`: at most 1,500 characters, made from `ai` and the words, put into the system part of every task of `AI_TASKS` that writes or talks, in one place (`packages/server/src/ai/tasks.ts`, a flag `industry: true` per task). A pack is written by staff, but its text still stands there as data under its own heading | TIP11 |
| The portal, a company's website, the chat on it | the same two functions | TIP11 |
| The staff app | always neutral words; the tenant's page shows which pack it has | |

**`neutral-words`** (the check of rule 1 of the owner's plan; TIP1). `tools/checks/neutral-words.mjs`, run by `pnpm check`. The list is `tools/checks/neutral-words.json`: car, cars, vehicle, vehicles, automobile, boat, boats, vessel, yacht, motorcycle, moped, bike, truck, lorry, caravan, camper, trailer, tractor, excavator, tyre, tire, wheelset, chassis, hull, odometer, mileage, garage, workshop, dealership, dealer, showroom floor, number plate, license plate, licence plate, registration plate, test drive, trade-in car, fleet car, engine hours, and their Swedish forms (bil, bilar, fordon, båt, båtar, däck, verkstad, bilhandlare, registreringsnummer, provkörning).
Where it looks: identifiers (cut at capitals and underscores), strings and file names in `packages/*/src` and `apps/*/src`; keys and texts of the catalogs; `templates/**`; names of tables, columns and constraints in `packages/db/migrations`; feature keys; block types. Whole words only, so "carrier" and "card" pass. Comments, tests, `docs/` and `autobuild/` are not read.
What is exempt: `packages/industry-packs/packs/` and `fixtures/`; `packages/country-packs/packs/` (a chart of accounts has an account "Vehicles"). For what is there today and is no slip (examples in `packages/ai-evals`, a word list in `packages/knowledge/src/rank.ts`), `neutral-words-allow.json` with file, word and reason; the check fails for an entry that no longer matches. A new part that needs a word for its own use adds it to the *list*, not to the exceptions.

### 4.4 Procedures

`units.*`, `industry.*` in `packages/api-contract/src/contract/{units,industry}.ts`; staff ones in `packages/api-contract-admin`. "Class" is the class for the assistant (part 46). Named actions of the type `unit`: `move_state`, `change_holder`, `decide_check`; costs follow the tag.

| Procedure | Does | Right | Class | Track |
| --- | --- | --- | --- | --- |
| `units.intake` | takes in one unit, or takes one back; answers `identifier_taken` with the unit when it may be read | `create` on `unit` | write | TIP2 |
| `units.find` | by identifier, at most 10 | `read` | read | TIP2 |
| `units.sides` | identifiers, holdings, readings, moves, states of one unit | `read` of the unit | read | TIP2 |
| `units.identifiers.set` | add, correct, release, choose the main one | `update` of the unit | write | TIP2 |
| `units.move` | state of 1 to 200 units; answers per unit moved or why not | `move_state` | write | TIP2 |
| `units.moveBranch` | 1 to 200 units | `update` | write | TIP2 |
| `units.setHolder` | a holding by hand, with a reason | `change_holder` | always | TIP2 |
| `units.reading.add` | | `update` | write | TIP2 |
| `units.classes` | the classes offered, with fields, measure, identifiers | `read` on the type | read | TIP2 |
| `units.money.get` | entries, totals, prices, sale periods, margin; what is hidden is absent | `read`; costs by the tag | read | TIP3 |
| `units.cost.add`, `.reverse` | by hand, real or expected | `update`, and the tag not hidden or read-only | write | TIP3 |
| `units.price.set` | asked price with a reason | `update`, `asked_price` writable | write | TIP3 |
| `units.equipment.get`, `.set`, `.parse` | list; whole list; pasted text to lines | `read`; `update` | read; write; read | TIP3 |
| `units.equipmentSets.*` | sets per class and branch | `customize` or `config.edit.data` | always | TIP3 |
| `units.lookup.ask`, `.get` | asks a supplier for a purpose; the answer, with source and time | `update` | always when it costs, else write | TIP7 |
| `units.lookup.apply` | puts chosen values of an answer into the fields | `update` | write | TIP7 |
| `units.holds.place`, `.decide` | | `move_state`; `decide_check` | write; always | TIP7 |
| `units.suppliers.list`, `.bind` | which supplier and connection per purpose and branch | `config.edit.workflows` | read; always | TIP7 |
| `units.papers.read` | a picture of a label or paper to proposed values | `create` or `update` | read | TIP6 |
| `industry.get` | the active pack, offered classes, modules with state and lock, role sets | member; a limited answer without `customize` | read | TIP4 |
| `industry.plan`, `.apply`, `.undo` | only for a company where staff allowed it (setting `industry.selfService`, off) | `customize` | read; always; always | TIP4 |
| staff `industry.plan`, `.apply`, `.undo`, `.offer` | for any tenant | `tenants.write` and `config.edit` | | TIP4 |
| staff `packs.list`, `.get`, `.save`, `.check`, `.preview`, `.publish`, `.copy`, `.starter` | the pack editor | `templates.write`; read `templates.read` | | TIP13 |
| staff `signupLinks.list`, `.save`, `.stop` | | `plans.write` | | TIP5 |
| public `signup.link` | what the page of a link shows: headline, name of the pack, plan, offer | none, rate-limited by address | never | TIP5 |

The names of staff permissions are those of `STAFF_PERMISSIONS`; the first step of a track looks up the exact name and never adds a wider one.

**Feature keys**, all new and off: `industry.packs` (the procedures `industry.*`, role sets, the paragraph for the AI), `units.core`, `units.money`, `units.suppliers`, `units.papers`. The staff procedures stand under `admin.core`. The words, classes and fields follow the pins alone and no key: a composed layer must not depend on anything the version does not hold (D3). Neutral words come back with the way back of 12.1, screen 9.

**Jobs** (each registered with its isolation case, note 4 of the designer's prompt): `industry.finish` (4.2), `units.cost.rates` (daily: entries without a rate), `units.lookup.run` (asks a supplier; an answer lost after asking is `unclear` and is not asked again by itself when a question costs money), `units.expected.late` (daily: a notice for units expected before today).

**Files that write as the system**: `packages/server/src/units/system.ts` only.

### 4.5 Scale and reliability (`autobuild/COORDINATION.md` section 15)

| Question | Answer |
| --- | --- |
| 5,000 companies | Composed layers are shared by all companies with the same pack and modules; the memory holds 500. No job per company runs hourly; the two daily ones start with one query per database over an index |
| A company with a million units | Every list and count uses an index of 3.2; totals are stored |
| Killed half-way, run twice | Everything of a unit is in one transaction and has a key. `installLayers` is three repeatable steps with a row that says where it stands (KIP4) |
| Cost to normal pages | A company without modules: nothing (same objects, no query). With them: KIP3 |
| Off | The keys (30 s) for one company; staff take a key out of all plans, or use the general stop of TBUY6 or TWRK6 when it exists; one supplier for all by `platform.supplier_switches` |

## 5. Isolation, sign-in and permissions

What changes: a company can have several layers (nothing of one company reaches another through them: layers are platform data, the composed copies hold no company text); new roles are given to people when a module is added; tables beside the record store; an open page for signup links.

**Cases added to K1** (the isolation suite), tenant A attacking tenant B:

| # | Track | Attack | Expected |
| --- | --- | --- | --- |
| 1 | TIP8 | A's composed layers hold a text of B's own document, or the memory gives A a layer composed for B's pins | never; the key has no tenant because the content has none, proven by composing for 200 random pin lists and comparing with an empty memory |
| 2 | TIP8 | `installLayers` for B with A's session; a staff member without the right | `FORBIDDEN`, nothing written |
| 3 | TIP2 | every function of 10.2 and every `units.*` procedure in A with a unit, holder, branch, entity or source of B | `NOT_FOUND` or refused; no row in either |
| 4 | TIP2 | `identifier_taken` for an identifier only B has | A's intake succeeds |
| 5 | TIP2 | `identifier_taken` for a unit of A the caller may not read | refused without its id and title |
| 6 | TIP3 | costs, margin, history, export, totals, search, events, workflows, PDFs and AI as a person to whom `unit_cost` is hidden | no amount, and no sign that there are entries |
| 7 | TIP7 | a supplier's late answer for B delivered with A's key | dropped |
| 8 | TIP5 | guessing codes; a stopped or used-up link; a link's id of another in `signup.create` | nothing about other links; limited to 20 tries an hour per address; the signup goes on without the link or is refused in words |
| 9 | jobs | each job of 4.4 for A touching rows of B | none |

**K2** (the matrix): the three roles of the module `unit`, the three named actions with and without conditions, the tag `unit_cost` for every procedure of 4.4, and a person with a base role and a module role (union).

**What the independent reviewers must look at** (on `fable`, as `autobuild/COORDINATION.md` 13 says): *TIP8*: whether a module's layer can widen a right of a base role; who gets which role at install and that `exceeds_own_rights` is not bypassed; that the preview and the draft use the same composed text as the published app. *TIP2*: every path to the side tables asks for the unit first; system writes. *TIP3*: money: totals under concurrency, taking back, currencies, and every way a hidden cost could show. *TIP4*: the self-service of an admin. *TIP5*: the open page, and that a link cannot give more than its plan and offer. *TIP7*: that a hold cannot be gone round, and no secret in a lookup's row.

**The marketplace between companies** (section 24) is not touched and cannot be reached from here: a pack has no member for it, `installLayers` refuses an override of a key that starts with `market.`, and a signup link takes no keys at all. TIP4 has a test for each.

## 6. Frozen contract clauses changed

| File and clause | New wording in short | Why | Track |
| --- | --- | --- | --- |
| configuration.md 3.1 | "A tenant has at most `PINS_MAX` = 40 pins: one base, then modules by rank and key, then packs, the active one last." The kinds of layer | D1 | TIP8 |
| configuration.md 3.3, 3.4 | a module's and a pack's layer hold only objects of their own, as a lowest layer does; `base` occurs only in the tenant document | D1 | TIP8 |
| configuration.md, new 3.7 | what "the document of a pin" is: the composed one; the three steps; no error; words are not looked at again | D3 | TIP8 |
| configuration.md 7.5, 7.16 | pins change by `commitVersion` and `rollback` as today; the refusals `invalid_order`, `pin_removed`, `older_version`; "more than one pin" is no longer refused | D1, D2 | TIP8 |
| configuration.md 9.1, 9.3, 9.4 | templates have a kind; a module and a pack are published with `manifest` or `pack` and checked on the stacks of 10.3; `templates.copy` | D4, D7 | TIP8 |
| configuration.md 10.1, 10.2, 10.4, 10.7 | a plan and an upgrade take a list of targets, a target may be new; `not_pinned` only for a base | D6 | TIP8 |
| permissions.md 1.1 | one sentence: a role of a module's layer has no `grants` | D5 | TIP8 |
| permissions.md 6.1, 6.2 | the list of importers gets `packages/server/src/units/system.ts` | | TIP2 |
| records.md 1.5, 1.8 | the table `rt_unit`; the side tables are written by its hook inside the record's write | D15, D17 | TIP2 |
| records.md 6.8, 6.9, 6.10 | one sentence: a table's hook runs after the row and before the history row, and can refuse with a `ValidationError` | D17 | TIP2 |
| tenancy.md 1.4 | no `DELETE` on the unit's side tables, no `UPDATE` on `unit_states`, `unit_moves`, `unit_readings`, `unit_prices` | they are history | TIP2, TIP3 |

Tests under `test/contract` that change with them: `packages/config/test/contract/lifecycle.test.ts`, the case of two pins refused with `out_of_range` (it becomes "two bases"); nothing else is expected.

## 7. What people using the app notice

Nothing until staff put a module or an industry into their company. Then, at the next page they open: new menu items, their industry's words, new fields. The change is one published version: nobody is signed out, an open form is kept, and its save is refused only if the form's type changed (it did not: types are only added). A person who has the page editor open is told that the app changed and sees his draft rebased. A change of industry writes no unit and no record.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

- `packages/server/src/units/suppliers/stand-in.ts`: a pretended register, a risk check and a trade system with 200 invented units; it answers late, twice, not at all, "nothing found", and wrongly shaped, on demand. Used in tests and in development; never in production (refused at start, as the other stand-ins).
- The reading of papers runs on the stand-in model of part 40 in tests.

Lines to add (by the track named):

1. **12.TIP-1** (owner, before TIP7's features are switched on for anybody): a contract and a key per official register and data supplier wanted first; for each: what may be stored, for how long, what a question costs, whether answers may be shown to customers. Until then the purposes have the stand-in and the feature is off. (TIP7)
2. **12.TIP-2** (owner): say which industry is wanted next after the three examples; a pack is written by staff in the admin app or by the assistant from a description, no build needed. (TIP13)
3. **12.TIP-3** (a Swedish speaker): read the Swedish words of the three packs and of the neutral list once. (TIP1)
4. **12.TIP-4** (Claude, after TIP10): try the code reader on one iPhone and one Android phone with a printed code. (TIP10)

## 9. Tests and measurements

`node tools/kpi/industry.mjs --only <KPI> --gate`; it exits 1 on a miss. One file per KPI in `tools/kpi/industry/`.

| KPI | Measures | Target | Track |
| --- | --- | --- | --- |
| KIP1 | 200 broken packs (made by changing one thing of a good one) accepted; the three good ones refused | 0; 0 | TIP1 |
| KIP2 | industry words outside packs (`node tools/checks/neutral-words.mjs`) | 0 | TIP1 |
| KIP3 | `config.resolved` with 12 module layers and a pack beside the base alone, warm, p95; the first request of a company in a process; bytes and queries added for a company without modules | at most 1.25 times; at most 200 ms; 0 and 0 | TIP8 |
| KIP4 | 1,000 generated histories (install, upgrade, change of pack, edit, publish, rollback, a kill at every step, two at once): a company's own change lost; a state that is neither before nor after when all has ended | 0; 0 | TIP8, TIP4 |
| KIP5 | 500 times 8 intakes of one identifier at the same moment, by form, import and `receiveUnit`: units made beyond one; unclear errors | 0; 0 | TIP2 |
| KIP6 | the list of units with state, branch and class, 1,000,000 units in one company among 5,000, p95; `units.find`, p95 | at most 300 ms; at most 100 ms | TIP2 |
| KIP7 | 10,000 cost entries by 8 writers with taking back, two currencies, retries: totals that differ from the sum; amounts seen by a role without the tag over every path of section 5, case 6 | 0; 0 | TIP3 |
| KIP8 | change of industry of a company with 100,000 units: time; rows of units rewritten; fields or values lost after a change and back | at most 5 s; 0; 0 | TIP4 |
| KIP9 | 100 signups at once through a link with 50 uses: workspaces made with it; time to a ready app, p95 | exactly 50; at most 60 s | TIP5 |
| KIP10 | 60 pictures of codes (square and bar, tilted, in shade): read; read wrongly; bytes added to the app's start | at least 95 %; 0; 0 | TIP10 |
| KIP11 | 60 pictures of labels and papers with invented data: fields right among those proposed; saved without a person's press | at least 90 %; 0 | TIP6 |
| KIP12 | 5,000 questions to the stand-in with lost, late and double answers: asked twice where a question costs; units past a hold | 0; 0 | TIP7 |
| KIP13 | every screen of the module `unit` and every server text, in three packs and two languages: a placeholder shown; the neutral word where the pack has one | 0; 0 | TIP11, TIP12 |
| KIP14 | 40 AI texts per pack: a word of `avoid`, or a word of another pack | at most 2 %; 0 | TIP11 (`pnpm ai:eval --task industry.words`) |

Suites: K1 and K2 as in section 5; `pnpm accept:run --only industry,units --strict`; `pnpm test:e2e`; `pnpm test:a11y`; K3 (record store) and K6 (first load) not worse.
**Every track that adds a module later runs one shared suite**, `packages/config/test/layers/modules.test.ts` (TIP8): all modules in all pairs, each with each pack, composed and sound.

## 10. What other parts may rely on

`c` is a change that is already open: `{ tx: TenantWriteTx; db: TenantDb; schema: SchemaView; store: RecordStore; actor: Actor }`. A function that takes `c` writes in the caller's transaction, all or nothing. A function that takes `ctx` (`{ db; store; features; now }`) only reads, with the rights of the person in `ctx`. `Subject` is `{ typeId: string; id: string }`; a module's own word is allowed as `typeId` where it is only an identity (as in part 50). `Money` is `{ amount: number; currency: string }`, minor units.

### 10.1 The answers

**Yes** means as written there. Where it says "yes, but", the difference is in the last column and the asker's port file absorbs it.

| Point | Asked | Answer | What is built, and what differs |
| --- | --- | --- | --- |
| A48-1 | A unit is a record of the type with key `unit`, only through the record store, normal rights | **Yes** | D15 |
| A48-2 | Class, several identifiers, title, neutral state, branch, legal entity, readings, first use, ownership periods | **Yes** | 3.2. The class key is the option id of the field `class` |
| A48-3 | A unit of somebody else is still a `unit`, never own stock | **Yes** | D19 |
| A48-4 | Cost entries real and expected, asked price with history, one margin; one function writes; can be hidden per role | **Yes** | D21, D22; tag `unit_cost` |
| A48-5 | Versioned pack; a module declares a named section with a Zod schema; neutral defaults without one | **Yes, but** | the schema's file lies in `packages/industry-packs/src/sections/<key>.ts`, not in the module, so that the editor and `pnpm check` can use it. The module's own `pack.ts` reads the section with `packSection(ctx, '<key>')` |
| A48-6 | Built-in texts use words the pack replaces | **Yes** | `$t(words:<word>.<form>)`, D9, 10.4 |
| A48-7 | The pack says which modules are on; the keys decide and start off | **Yes** | D12 |
| A48-8 | TIP7's registry of suppliers; other adapters follow the platform's pattern and do not wait for it | **Yes** | the pack's section `suppliers` maps any purpose to a supplier's key |
| **A48-54-1**, **A48-49-1**, **A48-53-1**, **A48-55-1**, order 90 (3) | How a module's record types reach a workspace | **Yes: a pinned layer of their own per module** | files with fixed ids in `templates/modules/<key>/objects/`, plus one `module.json` (10.3). T15D's rule stays as it is. Part 53's folder `templates/sale-money` becomes `templates/modules/sale_money` |
| A48-54-2 | `findUnits(ctx, { identifier })` | **Yes** | at most 10, only what the caller may read, every kind of identifier; released ones last |
| A48-54-3 | `unitHolder(ctx, unitId, at)` | **Yes** | exactly that form; `unitHolders(ctx, unitIds, at)` for up to 200 |
| A48-54-4 | `addUnitReading(c, …)`; lower is kept and marked | **Yes** | |
| A48-54-5 | `addUnitCost(c, …)` with a key; negative takes back; needs no right to see costs | **Yes** | more kinds, 10.2; `source` may have a `line` |
| A48-54-6 | Part 54 never writes a unit's state | **Yes** | it may call `moveUnitState` if it ever needs to |
| A48-54-7 | The purpose `technical_data` | **Yes** | purposes are a list anybody extends by one line |
| A48-50-1 | One event `unit.received { unitId, classKey, orgUnitId }` per intake, also on return | **Yes** | |
| A48-50-2 | `branch`, `class`, `title`, `identifier` are ordinary, filterable, searchable fields with these keys | **Yes** | |
| A48-50-3 | `moveUnitState(c, …)` to `in_preparation` and `ready`; not allowed answers `false` | **Yes** | for every state; the answer also has `reason` |
| A48-50-4 | `moveUnitToBranch(c, …)` | **Yes** | |
| A48-50-5 | Section `preparation`; three blocks on the unit's page | **Yes, but** | the page is not edited: each block is registered as a panel (D24, 10.5) |
| A48-49-2 | `receiveUnit(c, …)` with a given id, inside the caller's change; normalising; the same lock for units made by hand | **Yes** | so part 49's two halves become one, its job stays as the safety net |
| A48-49-3 | Periods on sale with end and reason, sale price with tax, day, sold between own entities, an event on change | **Yes** | `unitSales(ctx, unitIds)`; written by `openSalePeriod` and `closeSalePeriod`, which part 52 calls; event `unit.sale.changed` |
| A48-49-4 | The type is known by its key `unit` | **Yes** | `unitType(schema)` finds it by the table |
| A48-53-2 | The change of owner is one server function, others can write in the same transaction | **Yes** | `changeUnitHolder(c, …)` |
| A48-53-3 | An event per cost entry, with its source and, for a bill, the line | **Yes** | `unit.cost.added { unitId, costId }`; read the entry with `unitCostEntries` |
| A48-55-2 | A pack can add fields to a module's record type, by class | **Yes** | for types that `module.json` lists under `extensible` |
| A48-55-3 | A filterable field for "own or not, and who"; a list; the cost kind `goods` | **Yes** | `holding`, `holder_person`, `holder_company` |
| A48-55-4 | A server function that takes in a unit with a `commandId` | **Yes** | `intakeUnit(ctx, { commandId, … })` |
| A48-55-5 | The camera reader as a component of `@erp/ui` with `onCode(text)` | **Yes** | `CodeReader`, track TIP10, which needs nothing and can start today |
| A48-57-1 | Groupable, indexed: `holding`, `acquired_on`, `disposed_on`, `class`, `org_unit`, `legal_entity` | **Yes, but** | the field for the branch has the key `branch` |
| A48-57-2 | Stored `cost_total`, `cost_expected`, `cost_over`, `days_held`; one tag on the three | **Yes** | they are those of the present or last own holding |
| A48-57-3 | `unitCostEntries(ctx, unitIds)`, at most 200 ids, with the source | **Yes** | |
| A48-57-4 | What the sections `figures` and `help` hold | **Yes** | part 57 writes both schemas |
| A48-57-5 | Stored, indexed `asked_price` and `asked_price_changed_on` | **Yes** | |
| Part 58 | `postKinds: PostKind[]` checked by `checkPostKind`; keys begin `pack.<pack>.` | **Yes** | a section named `postKinds`; its schema calls `checkPostKind` of `@erp/posts` (pure). TPO9 or TIP1, whichever merges second, adds the line |
| Part 58 | The fields of a class that may be public (`publicFields`); whether a unit is for sale | **Yes** | `publicUnitFields(pack, classKey)`, `unitForSale(ctx, unitId)` |
| Order 94 | "A unique, locked identifier" | **Yes** | D18: unique while in use, `lockIdentifiers`. It can still be corrected by whoever may change the unit; the change is in the history |

### 10.2 The unit: `packages/server/src/units/index.ts`

```ts
// reading
unitType(schema: SchemaView): RecordTypeDef | null;                      // null: this workspace has no units
findUnits(ctx, i: { identifier: string }): Promise<{ id: string; title: string; classKey: string | null }[]>;
unitHolder(ctx, unitId: string, at: Date): Promise<UnitHolder>;           // unitHolders(ctx, ids <= 200, at): Map
type UnitHolder = { kind: 'own' } | { kind: 'other'; ownerTypeId: string; ownerId: string } | { kind: 'unknown' };
unitForSale(ctx, unitId): Promise<{ forSale: boolean; reason: null | 'state' | 'on_hold' | 'not_ours' | 'not_found' }>;
unitCostEntries(ctx, unitIds: string[]): Promise<UnitCostEntry[]>;        // [] for a caller to whom costs are hidden
unitSales(ctx, unitIds: string[]): Promise<UnitSalePeriod[]>;
unitMargin(ctx, unitId): Promise<UnitMargin | null>;                      // null: costs hidden or no price
canSeeUnitCosts(ctx): boolean;

// writing, in the caller's change
lockIdentifiers(tx, values: { kind: string; value: string }[]): Promise<void>;
receiveUnit(c, i: { unitId: string; profile: UnitProfile; identifiers: { kind: string; value: string; main?: boolean }[];
  branchId: string | null; legalEntityId: string; holder: 'own' | { kind: 'consigned' | 'customer' | 'stored'; party: Subject };
  onDate?: string; source: Subject; key: string }): Promise<{ unitId: string; repeated: boolean; returned: boolean }>;
changeUnitHolder(c, i: { unitId; to: 'own' | { kind; party: Subject } | null; legalEntityId?; onDate: string; source: Subject; key: string }): Promise<{ holdingId: string | null; repeated: boolean }>;
moveUnitState(c, i: { unitId; to: UnitState; source: Subject; reason?: string }): Promise<{ moved: boolean; reason: null | 'same' | 'not_allowed' | 'on_hold' | 'not_ours' }>;
moveUnitToBranch(c, i: { unitId; orgUnitId; at: Date; source: Subject }): Promise<{ moved: boolean }>;
addUnitReading(c, i: { unitId; value: string; at: Date; source: Subject; key?: string }): Promise<{ accepted: true; lowerThanLast: boolean }>;
addUnitCost(c, i: { unitId; kind: UnitCostKind; expected?: boolean; amount: { minor: number; currency: string }; legalEntityId; date: string;
  source: Subject & { line?: string }; key: string; note?: string }): Promise<{ id: string; repeated: boolean }>;
openSalePeriod(c, i: { unitId; onDate: string; source: Subject; key: string }): Promise<{ id: string; repeated: boolean }>;
closeSalePeriod(c, i: { unitId; onDate: string; reason: 'sold' | 'withdrawn' | 'other'; price?: Money; internal?: boolean; source: Subject; key: string }): Promise<{ closed: boolean }>;
placeUnitHold(c, i: { unitId; reasonKey: string; text?: string; lookupId?: string }): Promise<{ id: string }>;
// with a commit of its own
intakeUnit(ctx, i: { commandId: string; …as receiveUnit without unitId and key }): Promise<{ unitId: string; repeated: boolean }>;
```

- `UnitCostKind`: `purchase`, `work`, `part`, `outside`, `goods`, `transport`, `fee`, `cover`, `storage`, `commission`, `other`. A new kind is one line in `@erp/units` and a word. `amount.minor` may be negative.
- `receiveUnit` with a `unitId` that exists takes the unit back: a new holding, state `received`, the class and fields it had, and `returned: true`. A unit with an open own holding is refused (`already_ours`), one identifier in use at another unit is refused (`identifier_taken`, with its id when the caller may read it).
- None of the writing functions asks whether the person may do it: the module that calls has judged its own act. They never return what the caller may not read. The procedures `units.*` (section 4) judge the person.
- **Locks.** Always in this order: identifiers (sorted), then the unit's row, then the rest. A caller that changes several units goes by ascending id.
- **Events**: `unit.received { unitId, classKey, orgUnitId }` (once per intake), `unit.state.changed { unitId, from, to }`, `unit.holder.changed { unitId, holdingId }`, `unit.branch.changed { unitId, from, to }`, `unit.reading.added { unitId, lower }`, `unit.cost.added { unitId, costId }`, `unit.price.changed { unitId }`, `unit.sale.changed { unitId, periodId }`, `unit.hold.opened`, `unit.hold.decided { unitId, holdId }`. None holds an amount: an event is read by workflows that may run with other rights.

### 10.3 A module's layer: `templates/modules/<key>/module.json`

```jsonc
{ "id": "<uuid>", "key": "work", "name": { "en": "Work orders", "sv": "Arbetsorder" },
  "rank": 40,                                  // 10 unit, 20 buying, 30 preparation, 35 pictures, 38 listings, 40 work, 50 sales, 55 sale_money, 60 rental, 70 storage, 80 showroom, 90 figures, 95 suppliers
  "requires": {},                              // other modules this one cannot be without, with the least version: { "unit": 1 }
  "features": ["work.core", "work.billing"],   // the keys that make it work; for the preview and the lock
  "roles": [{ "id": "<role>", "for": "admins" }, { "id": "<role>", "for": "choose" }],
  "when": { "<object id or block node id>": ["unit"] },     // only there while these modules are
  "types": { "<type id>": "work_order" },      // its record types by neutral key
  "options": {},                               // field id -> list of the pack ("unit.classes", "unit.states")
  "extensible": ["work_order", "work_line"] }  // types a pack may add fields to
```

- `objects/*.json` as in `templates/crm`. Objects have fixed ids made with `newId()` once, and keys without `x_`. All are the module's own; none has `base`. Role objects have no `grants`.
- A field on a typed table that points at a type of an optional module has its column marked `optional: true` in T15D's registry, else the type is `invalid_column` without that module.
- At publishing the layer is checked on `crm` with the modules it requires; then with every optional module, and once more without each. `pnpm check` (`module-layers`) does the same for the files, and refuses an id used in two layers.
- **Until TIP8 is merged** a module's track tests with `composeStack(['unit', 'work'])` of `@erp/config/testing`, which TIP8 delivers in its first step.

### 10.4 Words and packs: `@erp/industry-packs`

```ts
defineWord(key: string, neutral: { en: WordForms; sv: WordForms }): void      // src/words/<module>.ts, one line in src/words/index.ts
defineSection<T>(key: string, module: string, schema: (refs: PackRefs) => z.ZodType<T>, neutral: T): Section<T> // src/sections/<key>.ts, one line in src/sections/index.ts
checkPack(input: unknown, before?: IndustryPack): PackIssue[];                // [] is good
packObjects(pack: IndustryPack): ConfigObject[];
wordsFor(pack: IndustryPack | null, language: string): Words;                 // total: every word has every form
publicUnitFields(pack, classKey): string[];
// server, packages/server/src/industry/index.ts
activePack(ctx): Promise<IndustryPack | null>;  packSection(ctx, key): Promise<T>;  // the neutral value without a pack or section
wordsOf(ctx, language): Promise<Words>;         industryPrompt(ctx): Promise<string>;  // the paragraph every AI task that writes gets
```

`PackRefs` gives a section's schema the pack's class keys and field keys, so a section that names a class that does not exist is refused. Section keys known today, each written by the part that owns it: `buying` (49), `preparation` (50), `pictures`, `listings` (51), `sales` (52), `financing` (53), `work` (54), `rental`, `storage` (55), `showroom` (56), `figures`, `help` (57), `postKinds` (58), and `suppliers` (TIP7: purpose to supplier key; parts 49, 53, 54 and 57 add their purposes: `market_value`, `lender`, `cover`, `maker`, `technical_data`, `statistics`).
Words of this part: `unit`, `seller`, `buyer`, `owner`, `branch`, `identifier`, `intake`, `usage`, `price`, `equipment`. The other parts add theirs (`work_order`, `listing`, `rental` …).

### 10.5 The unit's page

`registerRecordPanel({ typeKey: 'unit', key: 'checklists', feature: 'preparation.checklists', labelKey, order: 30, Component, needs? })` of `@erp/blocks` (TIP8), one line per module. `Component` gets `{ typeId, recordId }` and its data through the hooks of `@erp/blocks`. The panels of this part have the orders 10 (overview), 20 (costs and price), 60 (equipment), 70 (checks), 90 (files), 95 (timeline). Any module may register panels for its own types too.

### 10.6 What this part asks of others

| Of | Asked | Until then |
| --- | --- | --- |
| T15D | `writeSystemColumns` and `insertSystemRows` work on a table with system columns that is no document table, and `insertSystemRows` runs `afterSave` | TIP2 step 1 proves it on the merged code and adds it in `packages/records/src/store/documents.ts` if it is missing |
| T15K (ordinary tax), TFIN5 (tax on a margin) | one reader each: `saleNet(ctx, { unitId, gross: Money, onDate }): Promise<{ net: Money; scheme: string } \| null>`, registered with `registerSaleNet(scheme, reader)`; first the margin scheme, then the ordinary one | the margin says "tax not yet taken off" |
| TUI01 | the locked entry of a module in the menu, fed by the pinned modules and the plan | pages of a module without its key are not shown |
| Part 52 | `openSalePeriod`, `closeSalePeriod`, `changeUnitHolder` and the moves to `reserved`, `sold`, `delivered` | people do them on the unit's page |
| Part 51 | TLST1's library takes over the cover picture of the unit | the field `pictures` |
| Part 46 (TAS8) | the classes of section 4.4 | |

## 11. Corrections

1. **The tracks.** The first cut had 7 tracks and 81 steps with the screens left out and without the module layers, on which everything rests. Now 13 tracks, 164 steps. TIP1 to TIP7 keep their subjects; TIP8 to TIP13 were cut out so that several can be built side by side:

| Track | What | Needs | Steps |
| --- | --- | --- | --- |
| TIP1 | The pack: format, words, sections, checks, three packs, neutral words | nothing | 14 |
| TIP8 | Module layers: several pins, composing, the plan, installing, panels | TIP1 | 18 |
| TIP9 | `@erp/units`: the pure rules of a unit | nothing | 8 |
| TIP10 | The code reader of `@erp/ui` | nothing | 6 |
| TIP2 | The unit record on the server, with its module layer | TIP8, TIP9, T15D | 17 |
| TIP11 | The words in every built-in text and in what the AI writes | TIP8 | 11 |
| TIP12 | The unit's screens: list, cards, intake, page, moves | TIP2, TIP11, TUI01 | 13 |
| TIP3 | Costs, price, sales, margin, equipment, with their panels | TIP2 | 16 |
| TIP13 | The pack editor for staff | TIP8 | 11 |
| TIP4 | Choosing and changing an industry, proven with three packs | TIP2, TIP11 | 15 |
| TIP5 | Signup links | TIP4, TOF1 | 10 |
| TIP6 | On a phone: scan, read papers, order pictures | TIP10, TIP12, TIMPU3 | 9 |
| TIP7 | Suppliers, risk checks and holds, a connection per branch | TIP2 | 16 |

2. **What can start today**: TIP1, TIP9, TIP10. Then TIP8, which is what the other parts wait for: TIP1 delivers in its first two steps what TIP8 needs, so TIP8 may start with `--early` after them.
3. **TIP2 needs T15D** (typed tables with system columns). This was missing. T15D is being built; TIP2 may start early on its branch, as it is the only thing it takes from the invoice part. It carries T14F (records point at a legal entity) and T14N.
4. **TIP5 does not need TOF3.** The offers exist (`trials.*` in main); a link picks one. It needs TOF1, which changes the same signup pages. If TOF3 is built later, its list of offers shows the links that use one.
5. **TIP6 does not need TAS2.** Reading a paper into a unit is a button of the unit's screen; the assistant uses the same procedure when TAS2 exists.
6. **What the nine other parts need of this one**, for their catalogs: a module with record types needs TIP8 and, when it names units, TIP2; whoever adds costs needs TIP3; TRNT4 needs TIP10 for the reader and not TIP6; TFIG5 needs TIP4; TPREP tracks need TIP2 only for the steps made for units. No track of parts 49 to 57 waits for TIP4, TIP5, TIP6, TIP7, TIP12 or TIP13 but where this line names it.
7. **`docs/plan/OWNER_PLAN_2026-12-23.md`, rule 7**, says "an industry's template in `templates/<name>`". An industry has no template (D4): it has a pack; the modules lie in `templates/modules/<key>`. The rule's meaning, nothing in `templates/crm`, holds.
8. **Part 53** puts its record types into `templates/sale-money`: that becomes `templates/modules/sale_money`.
9. **`docs/HOWTO.md`** gets from this part: "Add a module", "Add a word", "Add a section to the pack", "Add a pack", "Add a panel to a record's page", "Add a supplier for units".

**Side by side, and shared files.** TIP3, TIP7 and TIP12 build on TIP2 at the same time. The unit's page in `templates/modules/unit/` is not touched by them: panels are registered in code. Each adds one line in: `packages/blocks/src/standard.ts`, `packages/config/src/features.ts`, `packages/db/src/tenant-tables.ts`, `packages/server/src/jobs/index.ts`, `packages/server/src/units/index.ts` (one export line per file), `packages/i18n/locales/en.json` (namespace `units`: TIP12 owns `units.list`, `units.page`, `units.intake`; TIP3 `units.money`, `units.equipment`; TIP7 `units.checks`; TIP6 `units.phone`), `tools/kpi/industry/` (one file per KPI), the K1 and K2 lists. The columns of all of them are in TIP2's migration `4810`, so that nobody changes the table twice.

**Who builds the field for a unit on the deal of `crm`?** Nobody here: part 52 brings the link between a sale and a unit. Until then the unit's page shows records that point at it, by the reference fields that exist.

## 12. Screens

By `docs/REQUIREMENTS.md` section 23, in the look of `autobuild/designs/vanyre/`; nothing is invented for one screen. **Each track builds the screens of its feature.** The rules of section 14.1 of `docs/design/part-58.md` hold here too (blocks for the everyday screens, routes for settings and staff pages, `can` from the server, the five states, phone from 360 px, keyboard and screen reader, WCAG 2.2 AA, texts from the catalog, tests in English and `ar-XB`), and are written into each spec. In every text below "unit" stands for the pack's word.

### 12.1 The company's app

**1. Units, the list** (TIP12). Page `units` of the module's layer, menu item with the pack's word. *Who*: `read` on `unit`. *Blocks*: `list` (board 13) with a new way of showing, `cards`: a grid of cards with the cover picture, title, main identifier, state as a badge with icon and word, branch, price, days in stock; 4 across, 1 on a phone. The person's choice of table or cards is kept by the view. `cards` is general: any type with an attachment field can use it. Filters above: state, branch, class, "ours / customers'", search by title and any identifier (`units.find` when the text looks like one). *Buttons*: *New unit*, *Move …* and *Change branch …* for ticked ones (up to 200, the answer names the ones that could not be moved and why). *Empty*: "No cars yet. Take in the first one." *Calls*: `records.list`, `units.find`, `units.move`, `units.moveBranch`. *Test*: `e2e/units-list.spec.ts`.

**2. Take in a unit** (TIP12). A drawer (board 25), at most three questions before the unit exists: the identifier (or "It has none"), the class (cards with icon when there are 8 or fewer, else a select), whose it is (*Ours*, *A customer's*). Then the fields of the class, grouped, required ones first; everything can be left for later. While the identifier is typed: "You already have this car" with *Open it* or *Take it back in*. *Calls*: `units.classes`, `units.find`, `units.intake`. *Phone*: full screen, with *Scan* beside the identifier when TIP6 is merged. *Errors*: `identifier_taken` under the field; what was typed stays. *Test*: `e2e/units-intake.spec.ts`.

**3. A unit** (TIP12; boards 24 and 17). Head: picture, title, class, state, branch, main identifier with a copy button, and one main button: the next usual state ("Mark as ready"); others under *More*. Below, the block `module_panels` as page tabs: Overview (the fields of the class; "From before" folded, for values of an earlier industry; identifiers; whose it was and is; readings), then the panels of other modules, Files, Activity. A hold is a band above the tabs with the reason and, for who may decide, *Decide*. *Units of somebody else* say so in the head: "Belongs to Elena Marsh". *Locked, not found, hidden fields*: as every detail page. *Test*: `e2e/units-page.spec.ts`.

**4. Costs and price** (TIP3), a panel. Three figures: costs so far, expected, margin, each with its sentence ("tax not yet taken off"). Table of entries: date, kind, text, from where (a link to the bill or job when it may be read), expected and real, amount. *Add a cost*, *Take back*. Price: asked price, *Change price …* with a reason, the history as a list. Who does not see costs sees the price and nothing that hints at costs. *Phone*: entries as cards. *Test*: `e2e/units-money.spec.ts`.

**5. Equipment** (TIP3), a panel. Groups with ticks, important ones first; *Paste a list* shows how each line was understood before it is saved; *Use a set*. Order by drag or by the keys. *Settings*: `/settings/units/equipment`, sets per class and branch.

**6. Checks** (TIP7), a panel. What was asked, of whom, when, the answer in words; *Ask the register* (says the cost first, when there is one); proposed values beside the present ones, each with a tick, *Use the ticked ones*. *Place a hold*, *Decide* with a reason. *Not connected*: "No register is connected yet" and, for an admin, the way to the setting. *Test*: `e2e/units-checks.spec.ts`.

**7. Where answers come from** (TIP7): `/settings/units/suppliers`. A row per purpose: which supplier, which connection, for all branches or per branch, *Try it*. Only suppliers that are switched on; none: a sentence that says who switches them on.

**8. Your industry** (TIP4): `/settings/industry`. *Who*: `customize`. Shows the industry, what it changed in this company, the modules (on, locked with what they cost, not used), the role sets. With `industry.selfService` on: *Change industry* and *Add a module*, which open screen 9. Else: "Ask us to change it".

**9. What will change** (TIP4), the same part in the app and in the staff app. Four short lists: words (six examples, before and after), fields and classes that come, what stays from before (with the number of units that have it), modules (in the plan or not) and who gets which rights. Then *Apply*. Issues that stop it stand above in words. Afterwards: "Done. You can go back until somebody changes the app again", with *Go back*; later *Go back* becomes "choose the former industry", which loses nothing (D2, D14).

**10. On a phone** (TIP6). *Scan* in screens 1 and 2, in the search of the app and in screen 11: the camera opens inside a frame, a found code is shown and used after a short sound and a word for screen readers; without a camera or permission a field to type in, and a hand scanner works because it types. *Read a paper or label*: take a picture, see the values beside the picture with those the reader was unsure of marked, correct, *Use these*. Nothing is saved before that press, and the picture is kept only when the person ticks "Keep with the car". *Test*: `e2e/units-phone.spec.ts` with a pretended camera.

**11. Order of pictures** (TIP6): in the overview, drag or *Move forward* and *Move back*; the first is the cover.

### 12.2 The staff app (`apps/admin`, board 27)

**12. Industries** (TIP13): `/industries`. A list of packs: name, version, draft open or not, how many companies use it. *New*, *Copy*, *The starter has changes*. **13. A pack**: `/industries/<key>`, tabs: Words (a table: word, neutral, English, Swedish, all five forms; a sentence next to it shows the form in use), Unit (classes, fields, identifiers, states), Modules and roles, Text for the AI, Sections (a form made from the section's schema, by the same part that draws module settings), and *Issues*. On the side a preview of three real screens with these words. Saving is a draft; *Publish* shows what changes and for how many companies, then a rollout as for templates. Two editors: the second save is refused with the names of what differs. *Test*: `e2e/admin-industries.spec.ts`.

**14. Industry of a company** (TIP4): a tab of the tenant's page: active pack and version, others offered, modules with their versions, history of changes with *Go back*, *Change …* to screen 9.

**15. Signup links** (TIP5): `/signup-links`. List: name, template, industry, plan, offer, uses, state, *Copy link*, *Stop*. The form in a drawer: template, industry, modules (those of the pack ticked), plan, offer, language, headline, until when, how many times. *Try it* opens the page of the link without counting. **16. The page of a link**: `app.<domain>/start/<code>`, no sign-in: headline, what the company gets in three lines, the offer, *Start*; then the signup that exists, with nothing left to choose. A stopped, used-up or unknown link: "This link does not work any more" and the way to the ordinary signup. *Test*: `e2e/signup-link.spec.ts`, from the link to a unit taken in.

### 12.3 What is asked of the shell (track TUI01)

R1, entries of Settings are one line each (QU01.2): *Your industry*, *Units*. R2, the locked module (QU01.4): the server's answer for the menu includes modules that are pinned and whose key is off; TIP8 gives `lockedModules(pins, features)`, TUI01's list of locks reads it. R3, the main button above the bottom bar (QU01.6). R4, the search of the app offers *Scan* when a module registers it. Nothing else of the shell is touched.

### 12.4 What the assistant can do

Every procedure of 4.4 is an action with its class, so "take in a boat, hull number …", "which cars have been here longer than 90 days" and "change the price to 129,000" work when part 46 is there; `industry.*` and a new holder always ask.
