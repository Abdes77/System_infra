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

**D2. A module is only ever added or upgraded, never taken out.** "Off" is a matter of feature keys: its pages, menu items and procedures are gone within 30 seconds, as for every key today, and its records stay. Taking the layer out would hide records from exports and from history and could be refused half-way (a company that added its own field to the module's type keeps that type alive; on a typed table the adopted type is `invalid_storage`). The one way out is a rollback, and only while the layer has no data.

**A rollback never takes data out of sight.** `rollback` in both stores (`packages/config/src/server/object-store.ts:616`, `tenant-store.ts:581`) is the one door for the builder, the staff's undo of an upgrade, a rollout's rollback and `industry.undo`. It compares the pins and refuses `layer_has_data` when a layer that would leave has any: for a module, one row (deleted ones too) of a record type or of a table its `module.json` names; for a pack, one unit whose `class` is one of its classes, or one record with a value in one of its fields. It asks three times:

1. **Before the change is opened**, all of it, each leaving layer in a read of its own with a statement limit of 4 seconds (a tenant transaction of the app ends after 5, `packages/db/src/tenant-db.ts:75-76`): first the questions an index answers (a row of a type, a unit of a class), then, when they find nothing, the scan for values of the pack's fields. A read that runs into its limit is caught and counts as "has data"; the admin reads the same text without the number. Any other error is an error.
2. **Under the lock of the state row**, beside the caller's check, only the indexed questions again.
3. **After 60 seconds**, for a record saved in the same moment by a request that still knew the old version. Both stores write `config.published { version, source: 'rollback' }` in the change itself, whoever asked for it; its handler (TIP8) compares the pins of that version with those of the one before, both immutable, and when a layer has left, starts the job `industry.look` with that delay. The job asks everything once more; if there is data and the layer is still not pinned, it puts the layer back through `installLayers` (`by: { system: 'repair' }`, the version as `commandId`, so twice is once) and gives the company's admins a notice: "Work orders is back in your app: something was saved in it while you went back to an earlier version." No row of `industry_changes` is needed for the job to know, so a rollback in the builder is covered like any other.

The way back is then *not* the old version but **choosing the former industry again** (D6, `activate`), or switching the module off.

What the admin reads, in the pack's words:
- a module: "You cannot go back to this version. It is from before Work orders was added, and you have 12 work orders. You can choose any version from 24 December or later, or switch Work orders off. Nothing is deleted then."
- an industry: "Since the change you took in 14 boats. Going back would hide them. Choose **Vehicles** again instead: menus and messages get the former words back, and the boats keep their details." with the button *Choose Vehicles again*.

**D3. A layer is composed when it is read, at one door.** `layersOf(pins)` in `packages/config/src/server/tenant-store.ts` is the only place that turns pins into documents. It now calls the pure `composeLayers(raw)`, which does three things, decided by the pins alone:

1. **Leave out what is about a module that is not there.** A module's file `module.json` names, under `when`, objects and block nodes that need another module (the field `unit` of a work order needs `unit`). Without it the object or node is not in the composed layer, and so are a role's rules for a type of the missing module, and a pack's field on a type of the missing module. An installer without units has work orders without a field for a unit. **A layer of kind `base` may carry `when` too, for a workflow or a rule of a role** (part 52, A48-52-6): `templates/crm` moves a deal when its sale is won or lost, and a workspace without sales has no type `sale`.
2. **Fill in the choices that come from packs.** `module.json` names, under `options`, fields whose options are a list of the pack: `unit.class` (classes) and `unit.state` (the pack's words over the neutral states). The list is that of the active pack, then those of the earlier packs, so every class ever used keeps its name.
3. **Put in the words.** `$t(words:unit.many)` in any text of a layer becomes the active pack's word (2.2).

A composed layer is kept in memory under template, version and what it was composed from; thousands of companies with one pack share one copy. The company's own document is never composed: what an admin typed stays as typed. Because every reader goes through the door (`upgrade.ts` and three tools have a copy of `layerOf` today; TIP8 removes them), patches are made and rebased against the same text everywhere. A layer without words, `when` or `options` (the `crm` of today) is handed on as the same object: no cost and no change for the companies that exist.

*Rejected:* patches in the pack's layer over texts of other layers: a pack author would have to know every text of every module, and each new text would need a new version of every pack; replacing words in the browser: PDFs, e-mails, exports and the AI would keep the neutral ones.

**D4. The base stays; an industry is not a template.** All modules stand on `company` and `contact` of the base. Staff can make other bases with `templates.copy`, which keeps the ids of the objects (it is the same object in another base; no workspace ever has two), so modules fit on every copy. A base made from nothing has neither type; the plan then says `missing_ref` in words ("this template has no companies and contacts; these modules need them") and nothing is written. Changing the base of a workspace is not offered.

**D5. A module brings roles of its own; people hold several; and nobody gains by a module what the acting person may not give.** A layer cannot change a role of the base, and need not: rights are the union of a person's roles (`docs/contracts/permissions.md` 2.2), a hidden field is hidden only while every role that lets the person read hides it. So a module has, for example, `unit_manager`, `unit_stock`, `unit_viewer`. A module's role has no `grants` (no builder, no member management).

- **Roles `for: 'admins'`** are given by the system when the module is added, to everybody whose role may manage members, so an admin is not locked out of what was just added. Because nobody is asked, such a role may have rules **only for the types its own manifest names, and rules for tags only on fields of these types**. Publishing and `module-layers` refuse anything else (`foreign_type`). It can never show more of customers, contacts or another module. Types a module has just brought are nobody's yet: giving them to the admins takes nothing from anyone (the contract has the same rule for a type an admin makes himself, configuration.md 7.14).
- **Roles `for: 'choose'`** may name other types. They, and every role of a role set, the base's too, are only given in the name of **the acting person**, judged by `covers` (`permissions.md` 2.14) after the admins' roles were given, under the lock of role assignments (`withDelegation`, `packages/server/src/delegation.ts`). What he does not cover is refused by name and nothing of that person's set is given. Staff without a user are judged as today.
- **A new version of a layer** that widens a role people hold already is judged too: for an acting person who is no staff, `roleDelegationIssues` on the types that existed before; for staff, the plan lists each role that would get more.
- **The rule stands in one procedure**, `installLayers` (4.2), which the staff app, the self-service, the signup through a link and the job all use. No other code gives a role because of a layer.
- A person who becomes an admin later gets the admins' roles of the modules together with the role that has `manageMembers`, in the same change (`withAdminRoles`, used by the members' procedures and the invitation), as far as the acting person covers them.

For everybody else the pack names **role sets**: "Seller" is `sales`, `unit_stock` and `agreement_writer`; the member form and the install page offer sets, and give the roles. *Known limit:* a set is given, not followed: when a set changes, people who have it keep what they were given. *Rejected:* writing rules into the company's roles (they would miss every type of a later version), and "a role includes a role" (a change of what a role is, for every reader of `tenant.user_roles`).

**D6. A plan for any change of pins.** A change is a list of targets of three kinds: `add` a module or a pack, `upgrade` a layer to a newer version, `activate` a pack that is pinned already (going back to a former industry is only a new order of two pins that both stay). `pinsAfter(pins, targets)` (pure) gives the new list. `planLayers(current, next, choices?)` in `@erp/config` compares what is live below the company's document in two whole stacks, **both composed by `layersOf` for this company's own pins**, by the rows of 10.2 that exist; it never sees a raw layer. A target fetched once and used for every company would be wrong, because its text depends on the company's packs and modules: raw against composed would call every word "changed" and every optional part "missing". `planUpgrade` keeps its form and its frozen tests and is the case of one layer; its callers hand it the composed target. All targets of one release go in one version of the company, so module A can need what module B brought in the same release; `module.json` says `requires: { unit: 3 }` and a plan that would break it answers `requires` with both names.

**D7. A module's layer is code's twin and is kept in the repository; a pack is staff's and is kept in the database.** `templates/modules/<key>/` holds `module.json` and `objects/*.json` with permanent ids; the seed that publishes `crm` publishes modules the same way. Staff see modules in the admin app and roll them out; they change them only through a company's own configuration or a base. **Like a pack (D14), a module takes nothing back:** in a later version a type, field, role or option id may only be retired; `key`, `rank` and `types` never change (`removed_*`, `rank_changed`). Packs: the three of this part are files, the *starters*. A pack in the database that staff never changed (its published document is the starter it came from) takes a new starter by itself at the next seed, so words and sections that parts 49 to 58 add reach it without anybody's press. A pack that staff changed shows "the starter has changes", which staff take as a draft; nothing of theirs is overwritten.

### 2.2 Packs and words

**D8. A pack is one JSON document, checked by one function, published under a version together with its layer.** The layer (pack fields as `field` objects) is made from the pack by `packObjects(pack)` at publishing; nobody edits it. Format in section 4.1. The check runs in the editor, at publishing, at every load and in `pnpm check` for the files.

**D9. A word is a set of forms per language.** English and Swedish are required (the app itself is English only at launch, but a message to a customer can be in another language), others optional. The forms: `one`, `many`, `a` ("a car", "an excavator", "en bil"), `the`, `theMany`; each also with a capital (`oneCap` …, made by the code). A word that is missing in a language falls back to the neutral one **of that language**, then to English. Rule for whoever writes a text: never put an adjective or a pronoun next to a word (Swedish would need its gender); the check of the catalog refuses a word that follows directly after `a`, `an` or `the`.
In catalogs the i18next form `$t(words:unit.one)` is used, which the library resolves by itself; the server's `catalogText` and layers read the same form with 20 lines of their own. *Rejected:* one catalog per industry (10 modules times every industry).

**D10. The registry of words and the registry of sections are two lists in `@erp/industry-packs`.** A module adds its words with their neutral default, and its section with a Zod schema, by one file and one line. A pack with an unknown word or section, or a section that does not fit its schema, is refused, by the same function everywhere. Rejected: schemas registered by the server at start; a pack could then be valid in one process and not in another, and the editor in the browser could not check.

**D11. What a pack can never do.** It holds no formula, no condition, no code, no address of a server, no right, no feature key, no price, no tax rate, and nothing about the marketplace between companies (section 24: no pack can turn it on). The schema has no place for them; a test feeds 40 packs that try.
**This binds a module's section too, with two things a section may hold, each only through a helper of the package**, so that `checkPack` and a reader of a schema see them:

- **Starting values** (`startingAmount`, `startingPercent`): a cost per unit and day, a yearly rate and fees in a template of a financing plan. They are proposals, never figures in force. An amount has a currency and is offered only to a legal entity with that currency. The module shows it in its settings as "Starting value for your industry", and **it counts only after a person with the right for that setting has accepted or changed it**; from then on it is the company's own, and a later version of the pack changes nothing of it. Until then the module works as without a value: no plan is offered to a customer, no holding cost is in a figure or an advice. A tax rate is never a starting value. **A closed list of names is no condition**: a section may say which field of a set is compared with which of a unit and by one of four fixed words (part 55's `fits`), or name classes and fields of its pack; what our code does with it is written in our code.
- **Links a person opens** (`outsideLink`): name, an `https` address and at most `{maker}`, `{model}`, `{variant}` and `{year}` in its path or query, never in the host, each put in encoded. The browser opens it in a new tab when a person presses it, without a referrer; the screen shows the host. **The platform's servers never call it**, never check it and never preview it. No identifier, price, customer or company goes into it.

`checkPack` refuses anywhere else in a section a text that looks like an address (`address_not_allowed`), and in the schema's own test a number whose name says rate, price, amount, fee or cost outside the helpers. An address the platform calls stands in the code of a supplier's adapter, never in a pack.

**D12. Which modules are on: the pack proposes, the plan and staff decide.** Applying a pack pins the layers of its modules. Whether they work is decided by the feature keys, as for everything, and keys still start off. A module that is pinned but whose key is not in the company's plan is shown with a lock (section 23, TUI01). The preview says for each module: "in your plan", "not in your plan" or, for staff, "switch on for this company" (an override with a reason, the procedure that exists). A pack may name a module that is not published yet: the keys of all modules are a list of `@erp/industry-packs`; the plan says "not available yet" and pins nothing for it.

**D13. Several industries in one company.** One pack is active and gives the words. Others can be *offered*: their classes and fields can be used too (a dealer of cars and boats). A class has a name of its own, so a boat is called a boat on its page whatever the general word is. **What belongs to a class comes from the pack the class comes from**: `packSection(ctx, key, { classKey })` answers the section of the pack that brought that class (its prefix says which), at the version pinned, also when that pack is no longer offered; so a boat gets the buying profile, the storage pieces and the financing terms of the boats pack in a company that sells cars. Has that pack no such section, the module's neutral value holds, never the section of the active pack. Without a class (words, reasons for refusal, help) the active pack answers. A class the company added itself counts as the active pack's `'*'`. Both functions come with **TIP8**, since they need the pins and nothing of TIP4. A module that shows one list over all classes takes `packSections(ctx, key)`, the active pack first, and drops doubles by key.

**D14. Nothing a pack ever published is taken away.** A field or class can only be *retired* in a later version: not offered any more, still shown where it has a value. The check compares with the version before (`removed_field`, `removed_class`, `type_changed`).

### 2.3 The unit

**D15. A unit is a record on a typed table, `tenant.rt_unit`, mapped in full, brought by the module layer `unit`.** Typed, because it has columns that only the system may write (state, owner, totals), indexes that must hold at a million units, and nine parts that read the same columns whatever a company renamed. Fields of packs and of the company are in `extra`, as in every typed table. *Rejected:* a `json` type that the platform moves to a table of its own when it is large (part 33): that is made for types nobody's code knows, one table per company; and one table per class or industry.

**D16. What belongs to a unit but is no field is in tables of its own, and each of them mirrors a field of the unit.** Identifiers, holdings, readings, moves, states, costs, prices, sales, equipment, checks. They have no roles **and no rules of their own**: one reader, `readUnitSides(ctx, unitIds, wanted)` in `packages/server/src/units/read.ts`, asks the record store for the units with the mirrored fields and hands out a side table only where the caller sees the field:

| Side table | Shown to who sees |
| --- | --- |
| `unit_identifiers`, and `findUnits` at all | `identifier` |
| `unit_holdings` | `holding`; the party of each only with `holder_person` or `holder_company` |
| `unit_readings` | `usage_amount` |
| `unit_moves` | `branch` |
| `unit_states` | `state` |
| `unit_costs`, totals and margin | `cost_total` |
| `unit_prices` | the asked ones `asked_price`, those of a sale `sale_price` |
| `unit_sale_periods` | `for_sale_since`; its prices only with `sale_price` (the last one) and `asked_price` (the others) |
| `unit_equipment` | `equipment_count` |
| `unit_holds`, `unit_lookups` | `on_hold`; proposed values only for fields the caller sees |

The map is data in `@erp/units` (`SIDE_FIELDS`). A hidden field is hidden by a rule on the field or by a tag, it makes no difference here. Who may not see it gets the answer of a unit that has nothing there, without a sign. The check `unit-sides` refuses the name of a side table in SQL outside `packages/server/src/units/`; inside it, a `select` of one only in `read.ts` (answers to people) and `locked.ts` (what a write needs to know under its lock; takes a write transaction, and what it gives is never answered). Inserts and updates stand in the file of their subject, so TIP2, TIP3 and TIP7 do not meet in one file. The audit rows of `units.*` hold ids and kinds, never values. A job without a person reads with `unitsJobCtx(tx, why)` of `units/system.ts`; what it gets is never an answer to a person.

**D17. The usual way of the record store stays open, and a hook in three places keeps the side tables right.** A person can create and change a unit in a form, in a list or by an import, as any record. `registerTableHook('rt_unit', { locks, fill, after, removing })` in `packages/records/src/store/table-hooks.ts`. Where each runs (lines of `packages/records/src/store/write.ts` in this checkout; T15D moves them, the neighbours named are what counts):

| Order | What | Where | Why there |
| --- | --- | --- | --- |
| 1 | `locks(input)`: the locks of the identifiers sent, sorted | the first line of `authorize`: before line 243 (`create`), and before `step.authorize` locks the row, line 494 with 436 and 439 (`update`) | identifiers before the unit's row, on every path; one order, so no deadlock. The lock says nothing to anybody |
| 2 | the store locks the row, checks the right, the version, merges | as today, 439 and 519 | |
| 3 | `fill(tx, { before, values })`: values of system columns (`holding`, `holding_id`, `acquired_on`, `usage_measure`, `state_since`, `asked_price_changed_on` …) and an empty `title` | after the numbers and before the computed values: between 298 and 301 (`create`), between 525 and 538 (`update`) | rules and computed fields see them; they go into **the same statement** as the row (367, 577), so there is one row write, one version, one history row, and a right search index. T15D's `dropSystem` on the computed values (its lines 377 and 632) must drop only computed ones: what `fill` gave is laid over afterwards |
| 4 | search, index, links, then `newRowAllowed` | `after-write.ts:45` to `48`, as today | |
| 5 | `after(tx, id, changes)`: the side rows; may refuse (`identifier_taken`, `in_use`, `legal_entity_locked`) | `after-write.ts` between `48` and `49`, beside the unique keys | who may not save the row learns nothing of others, as records.md 6.8 has it for `not_unique` |
| 6 | unique keys, files, the history row | `49` to `57`, as today | |
| delete | `removing(tx, id)` refuses; the identifiers are released | beside `blockedBy`, 662; beside `freeUniqueKeys`, `after-write.ts:72` | |

A hook takes no lock of another module and is given for one table by one module. `insertSystemRows` and `writeSystemColumns` run no hook: `packages/server/src/units/system.ts` calls the same functions itself. A type without a hook costs one look into a map.

**D18. An identifier is unique in a company while it is in use.** Per kind and normalised value (upper case, letters and digits only, the pack may name a stricter rule), with a unique index on the ones not released, because a registration number can pass to another unit. Everybody who creates a unit or gives it an identifier first takes one advisory lock per normalised value (`lockIdentifiers`, sorted). The key of the lock is tenant and value **without the kind**, because the kind can depend on the stored class, which is not read yet; a caller with several units calls it once for all of them. Under the lock the value is *looked for* before it is written: a value still in use, also one that another change is just giving up, is refused at once (`identifier_taken`, with a link when the caller may read that unit), so nobody ever waits on the index while holding a lock. Only new values need the lock, never the one given up. A change of class that changes the *kind* of the main identifier is refused (`identifier_needed`) unless the identifier is sent with it, so that its value is locked and looked for too.

**D19. Owned or not is a holding, never a second type.** A customer's unit, a consigned one and stored goods are units with a holding that says so. `holding` on the unit has five values: `own`, `consigned`, `customer`, `stored`, and `none` when it has left us and nobody is named. **An ordered unit is `own` from the day it is ordered** (or `consigned`, when that is agreed), so that the supplier's bill, the transport and a sale before it came have a holding to belong to. Whether it is here is the date `received_on`.

- **In stock means `holding = own` and `received_on` set**; every count of stock, value and age uses that and nothing else (`inStock` of `@erp/units`). On its way means `own` without `received_on` and not `delivered` (a unit handed over before its holder changes is ours on paper and no longer here).
- **The age is a stored day**, `in_stock_since`: the later of `acquired_on` and `received_on` (a unit that stood here in a customer's name is old stock only from the day we bought it), written in the same statement as either of them, indexed, and empty when the unit is not in stock. So "in stock" is also simply `in_stock_since` not empty. `acquired_on` is the day of the order or purchase. `days_held` is from the later of the holding's first day and **its own copy** of `received_on` to `disposed_on` (the unit's is emptied at delivery), and 0 for a unit that never came.
- `received_on` stays when a unit that is here changes hands (it is bought from a customer, or passes to another company of ours), and is emptied when it is `delivered`. Each holding keeps its own copy.
- Archiving an own unit ends its holding (an order called off, a unit scrapped): it is no stock any more, its costs stay.
- A unit bought back, or ordered again (`orderUnit`), gets a new holding and keeps the old one, its costs and its sale.
- **A sale that is undone is no buy-back.** When a sale is credited in full and the unit comes back, the sold holding must go on, or its costs would stand without a sale and the unit in stock without its costs. `receiveUnit` takes `undoesSale: <id of the sale period>`. Under the unit's lock it demands that this is the last sale of our last own or consigned holding, sold and not yet undone, and that nobody but its buyer has held the unit since (`sale_not_last`; a sale between our own companies is `internal_sale` and is given back by a sale the other way); then it marks the period `undone_at`, empties the sale on the unit and, when the holder had changed, marks the buyer's holding `undone_at` and opens ours again. An undone holding stays in the history and counts for nothing: not for `unitHolder`, not for overlaps, not for costs. Without `undoesSale` a return never touches a sale.
- `changeUnitHolder` with `to: null` means it has left us and nobody is named: `received_on` is emptied, an open sale period ends as `withdrawn`, and the state becomes `archived` unless it is `sold` or `delivered`.

**D20. Nine neutral states; the pack gives their words, hides some and can forbid moves.** `expected`, `received`, `in_preparation`, `ready`, `for_sale`, `reserved`, `sold`, `delivered`, `archived`. Finer steps ("on the lift", "at the painter") are the stages of part 50, not states. The state is a system column: it changes only through `moveUnitState`, which knows the allowed moves (3.2). **The state says how far the sale is, once there is one:** a unit that is advertised, reserved or sold keeps that state while it is prepared, and while it is still on its way; whether it is in the house is the date `received_on`, and what is being done to it is part 50's card. So a move to `in_preparation` or `ready` asked by a module answers `stays` from `for_sale`, `reserved` and `sold`; a person may do it on purpose. *Rejected:* free states per pack: parts 49 to 57 decide by the state, and would have to guess; two state columns: every list would need both.

**D20a. A sale has one owner too.** A module registers in code as the owner of sales (`registerSaleOwner({ module: 'sales', isOn })`, one at most, in the form of `registerPurchaseOwner`). While it is on, a person gets `sale_has_owner`, with the way to the sale, from `units.move` for every move to or from `reserved` and `sold`, `back` included, and to `delivered`; and from `units.setHolder` for a change that would end an own or consigned holding with an open or a closed sale. Else somebody with `move_state` could undo a sale whose invoice still stands. The functions of 10.2 are for modules and are not refused by this; without part 52, or while it is off, a person does all of it by hand. The owner may also name `awaitsReturn(tx, unitIds): Promise<Set<string>>` (part 52, A48-52-3): units of a sale that was undone and that are still to come back; `units.intake` by a person refuses such a unit with `sale_awaits_return` and names the sale.

**D21. A cost belongs to a holding, and the totals are kept, not added up when read.** Entries are only added; a mistake is taken back by an entry with the opposite amount. The totals on the unit are those of its present holding when it is own or consigned, else of the last such one. All cost fields carry one field tag, `unit_cost`; a role hides the tag and with it the totals, the margin, the entries, the history and every export, by the rules that exist. Amounts are in minor units with a currency.

- **Which holding.** `addUnitCost` may name it (`holdingId`; `receiveUnit` and `changeUnitHolder` answer it, and the purchase cost must). Else the day decides, **among our own and consigned holdings only**: the one of that day; on a day after or between them, the one before, also when a customer holds the unit by then (a late bill of the sale that is over, never a cost of the buyer's); before the first, the first. Only a unit that was never ours takes the holding of the day whatever it is. A cost thus never waits and never lands nowhere, also when the bill is older than the order. A unit always has a holding when it is made, so there is no entry without one.
- **A holding that is over.** Modules may book onto it (a late bill, a repair under warranty). Work a customer pays for is never a cost of the unit and is never passed to `addUnitCost`. By hand (`units.cost.add`, `.reverse`) it needs the holding named (`holding_needed`), and is refused when the period of that day is closed for the holding's legal entity (`period_locked`, T15D's `assertPeriodOpen`, area `sales`); else anybody with `update` and the tag could move the margin of a sale that is closed, and the commission with it.
- **The currency of the totals is always that of the holding's legal entity.** Every holding names one: the owner when own, else the company of ours that has the unit. The argument `legalEntityId` of `addUnitCost` says which company bore the cost (a workshop of company B on a unit of company A); it is kept for the ledger and for part 57 and changes no total.
- An entry is converted once, when it is written, with the rate of its day from `platform.fx_rates` (T14R); without a rate it stands and the unit says `cost_incomplete` until a job finds one. **Taking back copies** the rate, its day and the negated converted amount of the entry it takes back, so both together are always zero; while the first has no rate, the job gives both the same. It goes to the same holding, also after a sale. An entry can be taken back once (a unique index on `reverses`), a taking back never.
- `cost_expected` is the sum of all expected entries, `cost_over` is `cost_total` less `cost_expected`, empty while nothing is expected. Expected entries are not used up by real ones.
- A consigned holding may carry a purchase cost (part 49's D21: in our own name it is written when the unit is sold), by the same function and the same limit of one.
- **One holding, one purchase cost.** The real cost of kind `purchase` is written by one function only, `setUnitPurchaseCost(c, { unitId, holdingId, amount, by, source, key })`. Under the lock of the unit it takes back the one that counts and writes the new amount (`null`: only takes back), so there is never a second one, whoever calls twice or in turn; an equal amount and source writes nothing. `addUnitCost` and `units.cost.add` refuse the kind (`purchase_has_its_own_way`) unless `expected`, `units.cost.reverse` refuses such an entry. **Who may call it:** a module registers as the owner in code (`registerPurchaseOwner({ module: 'buying', isOn })`, one at most). While it is on, only it may (`by: 'module'`); a person gets `purchase_has_owner` and the way to the purchase. Without it, or while it is off, a person sets the amount by hand (`units.purchase.set`, `by: 'person'`). Bringing in existing stock (`by: 'import'`) may also while it is on, and the function looks for itself instead of believing the caller: only on a holding that has no entry of the kind yet, taken back ones included (`purchase_exists`); the owner replaces that amount later and never adds to it. The check `purchase-callers` refuses a call with `by: 'module'` outside the owner's folder (`packages/server/src/buying/`) and any call outside it and `packages/server/src/units/`. This is part 49's proposal, held by the function and not by an agreement between modules.
- A unit that passes to another of the company's own legal entities gets a new holding, whose totals begin at zero and with that company's purchase cost; the old holding keeps its own. The field `legal_entity` cannot be changed by hand once the holding has costs (`legal_entity_locked`).

**D22. The margin is one calculation, and it says when it is before tax.** `unitMargin` is selling price without tax less costs, in the currency of the holding's legal entity: a price in another currency is converted with the rate of `sold_on` (of today while it is not sold); without a rate the answer is `incomplete` and shows no figure. Price and costs are always of **one** holding, the one the sale period belongs to, so a unit sold before it came and one bought back both come out right. Beside the margin so far it gives the expected one, where each kind of cost counts with the larger of real and expected. How much of a price is tax is asked through one interface (10.6), **in one order that stands in one place**, `SALE_NET_ORDER = ['margin', 'consignment', 'ordinary']` of `@erp/units`: TFIN5 for the tax on a margin, part 49 for a unit sold in its owner's name, part 15 for ordinary tax. The first answer that is not `null` counts; `null` means "not mine"; a reader that fails ends the asking and the figure is `tax_open`, never the next one's. **While a scheme that stands earlier in the list has no reader yet, an answer of a later one gives `tax_open` too**: the ordinary reader alone would take the tax off the whole price of a unit that is taxed on its margin, and the figure would look complete and be wrong. The one exception is a reader that says it read the scheme from the posted invoice of this very sale (`from: 'posted_invoice'`). A scheme that is not in the list, or registered twice, throws at the start. Until one of them has answered, the figure is shown with "tax not yet taken off", never a guess.

**D23. A check can hold a unit.** A supplier's answer or a person can place a hold with a reason. While one is open the unit cannot go to `for_sale`, `reserved`, `sold` or `delivered`; someone with the named action `decide_check` releases it with a written reason. This is not the reservation for a buyer, which is part 52's.

**D24. The unit's page takes panels of other modules without being changed by them.** The page has a block `module_panels` with `on: 'unit'`. A module registers a panel in code (`registerRecordPanel`): place, key, feature, block, order, needs. The block shows the panels whose feature is on and whose needs the person meets; the others are absent, not empty (10.5). A company that rearranged its page still gets a new module's panel, and can hide or order them in the block's settings.

**D25. The first interface is code without a database.** `@erp/units` (states, moves, identifiers, holdings, margin, types) and the pack format start today, so that parts 49 to 57 can compile and test against them before the record exists.

**D26. Existing stock comes in by a way of its own, with a right of its own.** The first customers bring hundreds of units from an old system. System columns cannot be sent by a form or an import, so the import offers extra columns for the type `unit`: state (`expected`, `received`, `in_preparation`, `ready`, `for_sale`), whose it is, day acquired or ordered, day received (needed for every state but `expected`; on or after the day acquired), day it went on sale, and purchase cost. It hands each page to `bringInUnits`, which writes unit, holding, sale period and cost in one change per unit, with a key, so that the same file twice makes nothing twice. The right is the named action `bring_in` on `unit` together with `create`; the cost column also needs the tag `unit_cost` not hidden and not read-only. The days may not be in the future; the cost is converted with the rate of the day acquired. Without the right the import still works and gives units that are `expected`. A sale that is already under way is not brought in: `reserved` and `sold` are part 52's.

**D27. `unit.received` says how.** The event is raised once whenever a unit comes into the house, by any path, with `how`: `intake` (taken in: by `receiveUnit`, `intakeUnit` or the screen), `arrival` (an ordered unit, whatever its sale, is there), `return` (one that had left us is back), `import` (D26). So a module can tell the day's work from two thousand old units: part 50 makes no card for `import` unless the company says so. A unit made with an ordinary form is `expected` and raises it when it is received.

## 3. Data

Migrations: tenant and platform files `4800` to `4879`, online steps `4880` to `4899`. All additive. Every tenant table starts its primary key with `tenant_id`, is protected with `tenant_fn.protect` and has its line in the restore manifest: `restore` for the unit, its side tables, `industry_state` and `industry_changes` (they belong to the records and the version they go back with); **`keep` for `unit_lookups`** (it says that an outside question was asked, perhaps paid; taking it back would ask again) **and `supplier_bindings`** (it names a live connection, as the calendars' links do). Both can then name a unit or a branch that went back with the restore; they are reached only through the unit's page or the setting, so such a row shows nothing; lookups go after their own `keepDays`.

### 3.1 Platform (TIP8, TIP5, TIP7)

`platform/4800_template_layers.sql` (TIP8):

- `platform.templates`: `kind text not null default 'base'` (`base`, `module`, `pack`), `archived_at timestamptz`, `offered_to text not null default 'staff'` (`staff`, `all`: whether a pack is shown to admins who may change their industry themselves).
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
| `acquired_on`, `disposed_on` | date | system | of the present or last own or consigned holding, in the entity's zone |
| `days_held` | number | system | set when disposed of |
| `in_stock_since` | date | system | the later of acquired and received while own and here, else empty (D19) |
| `for_sale_since` | date | system | |
| `sale_price` | money, with tax | system | of the last sale |
| `sold_on` | date | system | |
| `sold_internally` | boolean | system | between own entities |
| `received_on` | date | system | the day it came into the house; empty while on its way and after it was delivered (D19) |
| `equipment_count` | number | system | lines of equipment; whoever does not see it sees no equipment (D16) |
| `usage_amount`, `usage_at` | number, date | system | the last accepted reading |
| `usage_measure` | choice: `distance`, `hours`, `count` | system | from the class |
| `on_hold` | boolean | system | D23 |
| `cost_total`, `cost_expected`, `cost_over` | money, tag `unit_cost` | system | D21; over = total less expected |
| `cost_incomplete` | boolean, tag `unit_cost` | system | |

Registered in `packages/records/src/model/typed-tables/units.ts` with `mapAll: true`. A trigger `unit_system_guard` refuses a change of a system column outside a system write, with T15D's setting. Indexes, each `(tenant_id, …) where deleted_at is null`: `(state, state_since, id)`, `(holding, acquired_on, id)`, `(in_stock_since, id)`, `(branch, in_stock_since, id)`, `(branch, state, id)`, `(class, id)`, `(legal_entity, holding, id)`, `(disposed_on, id)`, `(asked_price_changed_on, id)`, `(holder_person)`, `(holder_company)`, `(identifier)`.

`tenant/4811_unit_sides.sql`:

- `tenant.unit_identifiers`: `id`, `unit_id`, `kind`, `value`, `value_norm`, `main boolean`, `released_at null`, `source`, `created_at`, `created_by`. Unique `(tenant_id, kind, value_norm) where released_at is null`; one `main` per unit.
- `tenant.unit_holdings`: `id`, `unit_id`, `kind` (`own`, `consigned`, `customer`, `stored`), `holder_type_id null`, `holder_id null`, `legal_entity_id` (always: who owns it, or which company of ours has it), `from_on date`, `to_on date null`, `received_on date null`, `undone_at null`, `source_type_id`, `source_id`, `key unique`. One open holding per unit (unique index); no two of one unit overlap, undone ones left out: checked under the lock of the unit's row.
- `tenant.unit_readings`: `id`, `unit_id`, `measure`, `amount numeric`, `at`, `lower boolean`, `source_type_id`, `source_id`, `key null`.
- `tenant.unit_moves`: `id`, `unit_id`, `from_unit`, `to_unit`, `at`, `source_type_id`, `source_id`.
- `tenant.unit_states`: `id`, `unit_id`, `from_state`, `to_state`, `at`, `by`, `source_type_id`, `source_id`, `reason null`.

`tenant/4820_unit_money.sql` (TIP3):

- `tenant.unit_costs`: `id`, `unit_id`, `holding_id`, `kind`, `expected boolean`, `amount bigint`, `currency`, `amount_base bigint null`, `base_currency`, `rate numeric null`, `rate_on date null`, `legal_entity_id`, `on_date`, `note null`, `source_type_id`, `source_id`, `source_line null`, `key`, `reverses null`, `at`, `by`. Unique `(tenant_id, key)`, and `(tenant_id, reverses)` where not null. Rows are only inserted (`SELECT, INSERT`, and `UPDATE` of the four conversion columns while `amount_base` is null, by a trigger).
- `tenant.unit_prices`: `id`, `unit_id`, `kind` (`asked`, `sale`), `period_id null` (of a sale price), `price`, `currency`, `at`, `by`, `reason null`, `key null unique`. A sale price is shown to who sees `sale_price`.
- `tenant.unit_sale_periods`: `id`, `unit_id`, `holding_id`, `from_on`, `to_on null`, `end_reason` (`sold`, `withdrawn`, `other`), `first_price`, `last_price`, `sale_price`, `currency`, `sold_on`, `internal boolean`, `undone_at null` (the sale fell through), `source_type_id`, `source_id`, `key`. One open period per unit.
- `tenant.unit_equipment`: `id`, `unit_id`, `position`, `item_key null`, `text`, `group_key`, `important boolean`, `source` (`typed`, `pasted`, `set`, `supplier`). `tenant.unit_equipment_sets`: `id`, `name`, `class_key null`, `org_unit_id null`, `items jsonb`.

`tenant/4850_unit_checks.sql` (TIP7): `tenant.unit_lookups` (`id`, `unit_id null`, `purpose`, `supplier_key`, `connection_id null`, `asked jsonb` without secrets, `answer jsonb null`, `state` (`waiting`, `answered`, `nothing_found`, `failed`, `unclear`), `asked_at`, `answered_at`, `by`, `key`, `cost jsonb null`); `tenant.unit_holds` (`id`, `unit_id`, `reason_key`, `text null`, `lookup_id null`, `opened_at`, `opened_by`, `decided_at null`, `decided_by null`, `decision null` (`released`, `confirmed`), `decision_text null`); `tenant.supplier_bindings` (`purpose`, `org_unit_id null`, `supplier_key`, `connection_id`, unique by purpose and unit). `supplier_bindings` is registered with `tableUse` in `packages/server/src/connectors/uses.ts`, so that a connection in use says so before it is removed; `unit_lookups` goes on the list of exceptions there, as the record of calls does.

**Allowed moves of the state** (`UNIT_MOVES` of `@erp/units`; a pack can forbid, never add):

| From | To |
| --- | --- |
| `expected` | `received`, `for_sale` (advertised before it came), `reserved`, `sold`, `archived` |
| `received` | `in_preparation`, `ready`, `for_sale`, `reserved`, `sold`, `archived` |
| `in_preparation` | `ready`, `received`, `for_sale`, `reserved`, `sold`, `archived` |
| `ready` | `for_sale`, `reserved`, `sold`, `in_preparation`, `archived` |
| `for_sale` | `reserved`, `sold`, `archived`; by a person also `ready`, `in_preparation`, `received`, `expected` (taken off sale) |
| `reserved` | `sold`, `for_sale`, and `back` |
| `sold` | `delivered`, and `back` (a sale that fell through) |
| `delivered` | `received` (it comes back), `archived`; `expected` by `orderUnit` alone (ordered again) |
| `archived` | `received`, `expected` |

`back` is the state before the reservation or the sale, from `unit_states`; one that was `expected` then and has come meanwhile goes to `received`. A module asking for `in_preparation` or `ready` from `for_sale`, `reserved` or `sold` gets `{ moved: false, reason: 'stays' }`: the unit stays on sale while it is prepared (D20). `for_sale`, `reserved` and `sold` need the holding `own` or `consigned`, which an ordered unit has (D19). When it arrives, a unit that is `for_sale`, `reserved` or `sold` keeps that state, one that is `expected` becomes `received`; `received_on` is written, the holding stays the one it has, and `unit.received` is raised with `how: 'arrival'`. `delivered` needs `received_on` (`not_arrived`). Leaving sale ends the open sale period, a move between `for_sale`, `reserved` and preparation does not. `back` from `sold` is refused once the holder has changed; else it marks the closed period `undone_at`, empties `sale_price`, `sold_on` and `sold_internally` on the unit, and going back to `for_sale` opens a new period, so no margin is shown for a sale that did not happen. Part 52 alone moves to `reserved`, `sold` and `delivered`, which D20a holds; without part 52 a person does.

### 3.3 The company's industry (TIP8, TIP4)

`tenant/4840_industry.sql` (TIP4): `tenant.industry_state` (one row: `offered uuid[]`, the packs whose classes are offered; the active pack is the last pin and is not stored twice). `tenant/4801_industry_changes.sql` (TIP8, because a module can be added before TIP4 exists): `tenant.industry_changes` (`id`, `at`, `by_user`, `by_staff`, `kind` (`apply`, `change`, `add_modules`, `undo`), `from_version`, `to_version`, `pack_before`, `pack_after`, `modules_added text[]`, `overrides jsonb`, `roles jsonb`, `offered_before uuid[]` (given back by an undo, since it is in no version), `state` (`planned`, `written`, `done`, `undone`), `command_id unique`).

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
  "playbook": "car-dealer",              // `^[a-z][a-z0-9-]{0,39}$` or null: the trade whose playbook (knowledge, TKNW2) fits; proposed, see below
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

**`checkPack(input, before?, refs?)`.** Without `refs` it judges what the package knows by itself: form, words, sections, module keys, icons, the version before. With `refs` (`{ modules: { key, types, extensible, roles }[] }`, read from the files by `pnpm check` and from `layer_versions` by the editor and at publishing) also roles of role sets and the types under `on` (`unknown_role`, `unknown_type`, `not_extensible`). A module that is in the list of keys but in no `refs` is no issue: its roles and types are not judged yet.

**What it refuses** (each with a path and a code): a member that is not in the schema (`unknown_member`); a word, section, module key or icon nobody defined (`unknown_word`, `unknown_section`, `unknown_module`, `unknown_icon`); a missing English or Swedish form; a key without the prefix; a class, field, identifier or equipment key named and not defined; the same key or id twice; a word's form longer than 40 characters; a field type outside `text`, `longText`, `number`, `money`, `date`, `boolean`, `choice`, `multiChoice`, `url` (no reference, no user: a pack knows no data); an `on` whose type is not `extensible` (with `refs`); hiding `expected`, `received`, `sold` or `archived` (a hidden state cannot be moved to: `moveUnitState` answers `not_allowed`); a pattern longer than 100 characters or one that is not of the small grammar below; more than 1 MB, 200 classes, 400 fields, 60 fields per class, 2,000 equipment lines; and against the version before (D14) `removed_field`, `removed_class`, `removed_identifier`, `type_changed`, `key_changed`.

- **Patterns** are matched against the normalised value by a function of our own: character classes, literal characters and `{n}`, `{n,m}`; no groups, no `|`, no `*` or `+`. So a pattern can never make the server hang, and is never handed to `RegExp` unparsed (`CLAUDE.md`: filters are data, never code). For the vehicle identification number and the boat's hull number a check digit has a name (`"check": "iso3779"` and `"check": "iso10087"`); the names are a list in `@erp/industry-packs`, the arithmetic is `@erp/units`' alone.
- **`packObjects(pack, modules)`** gives one `field` object per field: `typeId` from the manifest of the module, `showWhen` made by our code from the classes that list the field, when the type has a field for the class of its own (`extensible` names it, 10.3), else none, `required` never (a required field is judged by the unit's own check at the move to `ready` and `for_sale`, so that an import with gaps is possible), `indexed` as given but at most 10 per type.
- **`playbook`** joins the pack to the industry playbooks of the knowledge base (TKNW2, in `main`): they hold what a trade's customers ask and are kept per trade in `platform.knowledge_playbooks`; a pack holds words, fields and modules. Nothing is copied from one to the other. The plan of a change of industry (12.1, screen 9) proposes this trade for the inbox setting `playbook.trade` when that is empty and never changes one that is set; `industryPrompt` gives words and what the company does, the playbook the answers.
- **The size of a screen** does not follow the size of a pack: a unit shows the fields of its class.
- The version of the pack is the version of its layer. `packs/<key>.json` are the files of the repository; `fixtures/` holds broken packs for the checks.

**The three packs** (TIP1; TIP4 proves them in a workspace). TIP1 writes them with the ten words of this part, the module keys of the list, no role set and no section but `suppliers`. **Each later module's spec has as its own work "its words, its section, its role sets and its lines in the three packs"**; the table shows what they hold then:

| Pack | For | Has | Proves |
| --- | --- | --- | --- |
| `vehicles` | a dealer with a workshop | classes car, van, motorcycle, camper; distance; chassis and registration number; register and risk purposes | the whole road |
| `boats` | a boat yard and dealer | motor boat, sailing boat, outboard engine, trailer; hours or none; hull number and engine number; storable | another measure, two identifiers of equal weight, "the boat" in Swedish, storage |
| `services` | a cleaning or installation company | `unit: null`; visit, customer's site, team; modules `work`, `billing` and `figures` | nothing about units appears anywhere |

### 4.2 The layers (TIP8)

- **`composeLayers(raw: RawLayer[]): ConfigLayer[]`** in `packages/config/src/compose.ts`, pure. `RawLayer = { templateId, version, kind, key, doc, manifest, pack }`. Steps in the order of D3; the third walks only members that are language maps and the strings inside page `settings` (publishing refuses `$t(words:` anywhere else in a layer, `word_out_of_place`: a workflow's text or a number pattern would reach a customer with the placeholder), and only when the layer was marked at publishing as holding words (`manifest.words`). A word without a form is refused at publishing. So is a text that would be longer than the 200 characters of a language map once each word has its longest form: a form has at most 40 characters, and the check counts 40 for each word, because `effectiveConfig` refuses a longer text and the app of every company with that pack would stop. So composing cannot fail; if it does (a bug), the neutral word is used and an error is reported once. **Text put in by composing is not looked at again** (a pack's word that contains `$t(` stays text; `checkPack` refuses it too).
- **`layersOf(pins)`** loads the raw layers in one call (`layer_versions`), composes, and keeps the result: 500 composed layers, oldest use out first. Key: template, version, and for a layer with words the active pack **and its version**; with `options` all packs with their versions; with `when` the set of modules. Every reader of raw text goes through it: `packages/server-admin/src/config/upgrade.ts`, `packages/server-admin/src/procedures/upgrades.ts:90` (a `layerOf` of its own, handed in as `layerOfPin`), `packages/server-admin/src/fleet/rollouts/plan.ts:613` (one raw target for all companies: it now composes per company, cheap because of the memory), `packages/server/src/packs/schema.ts:17` (the applier of country packs would lack the options of `class`), `tools/records/index-fill.ts`, `tools/records/backfill-links.ts`, `tools/search/backfill.ts`, `tools/rehearse/overrides.ts`, `tools/perf/fleet-seed.ts:149`. The check `one-layer-door` refuses `template_version(` anywhere else but in the template store, which shows a template by itself.
- **`planLayers(current, next, choices?): LayersPlan`** and **`pinsAfter`** in `diff.ts` (D6). `LayersPlan` is `UpgradePlan` with `targets`, `added` (layers), `requires: { module, needs, version }[]`, `widened` (roles that would get more, D5) and `kept` items that show an old word because the company changed that text.
- **Stores.** `commitVersion` takes up to 40 pins and refuses `invalid_order`, two bases, a version lower than the pinned one, and a pin that leaves (`pin_removed`). `rollback` takes the pins of an earlier version only when no leaving layer has data (`layer_has_data`, D2; the counting before the change is `leavingLayersWithData(db, from, to)` in `packages/config/src/server/layer-data.ts`, called by both stores' `rollback`). The draft's rebase works on composed layers as it does today on documents. A change of the pack raises `draft_rev`, so an editor who has a page open with the old words gets `CONFLICT` and never saves the old words as his own.
- **`installLayers(c: { tenantId, by: { user } | { staff } | { system: 'signup' }, add, activate?, roles, expectedVersion, commandId })`** in **`packages/server/src/industry/install.ts`, built by TIP8**: one `commitVersion`, then the roles by the rules of D5, then the row of `industry_changes` is `done`. Each step can be run again; the job `industry.finish` (same file, so that the worker can run it) ends what a crash left. `packages/server-admin/src/config/layers.ts` calls it and adds the overrides, which only staff may make. TIP4 and TIP5 call it and build no other way.
- **Upgrades and rollouts.** `upgrades.plan`, `upgrades.apply` and the rollouts of T11E take a list of targets with 1 to 10 entries; one target works as before. For a rollout a company is a candidate when one of the targets is newer than its pin, and done when all are. A deployment that publishes several module layers makes one rollout of them together.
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

**`neutral-words`** (the check of rule 1 of the owner's plan; TIP1). `tools/checks/neutral-words.mjs`, run by `pnpm check`. The list is `tools/checks/neutral-words.json`: car, cars, vehicle, vehicles, automobile, boat, boats, vessel, yacht, motorcycle, moped, bike, truck, lorry, caravan, camper, trailer, tractor, excavator, tyre, tire, wheelset, chassis, vin, hull, keel, mast, sail, outboard, marina, berth, fuel, gearbox, towbar, plate, odometer, mileage, garage, workshop, dealership, dealer, showroom floor, number plate, license plate, licence plate, registration plate, test drive, trade-in car, fleet car, engine hours, and their Swedish forms (bil, bilar, fordon, båt, båtar, däck, verkstad, bilhandlare, registreringsnummer, provkörning).
Where it looks: identifiers (cut at capitals and underscores), strings and file names in `packages/*/src` and `apps/*/src`; keys and texts of the catalogs; `templates/**`; names of tables, columns and constraints in `packages/db/migrations`; feature keys; block types. Whole words, each also with `s` and `es`, so "tyres" is found and "carrier", "card" and "template" pass. The files of icon names in `@erp/ui` and `packages/industry-packs/src/icons.ts` (`ICON_NAMES`, what a class may name) are not read: an icon may be called `car`. Comments, tests, `docs/` and `autobuild/` are not read.
What is exempt: `packages/industry-packs/packs/` and `fixtures/`; `packages/site/src/examples/` (invented companies for the website engine); `packages/country-packs/packs/` (a chart of accounts has an account "Vehicles"). For what is there today and is no slip (examples in `packages/ai-evals`, a word list in `packages/knowledge/src/rank.ts`, "trailer" of a PDF in `packages/server/src/adapters/pdf.ts`), `neutral-words-allow.json` with file, word and reason; the check fails for an entry that no longer matches. A new part that needs a word for its own use adds it to the *list*, not to the exceptions.

### 4.4 Procedures

`units.*`, `industry.*` in `packages/api-contract/src/contract/{units,industry}.ts`; staff ones in `packages/api-contract-admin`. "Class" is the class for the assistant (part 46). Named actions of the type `unit`: `move_state`, `change_holder`, `bring_in`, `decide_check`; costs follow the tag.

| Procedure | Does | Right | Class | Track |
| --- | --- | --- | --- | --- |
| `units.intake` | takes in one unit, or takes one back; answers `identifier_taken` with the unit when it may be read | `create` on `unit` | write | TIP2 |
| `units.find` | by identifier, at most 10 | `read` | read | TIP2 |
| `units.sides` | identifiers, holdings, readings, moves, states of one unit | `read` of the unit, each part by its mirrored field (D16) | read | TIP2 |
| `units.bringIn` | up to 200 existing units with state, days and, with TIP3, purchase cost (D26); the import uses it | `create` and `bring_in` | always | TIP2 |
| `units.identifiers.set` | add, correct, release, choose the main one | `update` of the unit | write | TIP2 |
| `units.move` | state of 1 to 200 units; answers per unit moved or why not | `move_state` | write | TIP2 |
| `units.moveBranch` | 1 to 200 units | `update` | write | TIP2 |
| `units.setHolder` | a holding by hand, with a reason | `change_holder` | always | TIP2 |
| `units.reading.add` | | `update` | write | TIP2 |
| `units.classes` | the classes offered, with fields, measure, identifiers | `read` on the type | read | TIP2 |
| `units.money.get` | entries, totals, prices, sale periods, margin; what is hidden is absent | `read`; costs by the tag | read | TIP3 |
| `units.cost.add`, `.reverse` | by hand, real or expected | `update`, and the tag not hidden or read-only | write | TIP3 |
| `units.purchase.set` | the purchase cost by hand, while no module owns it (D21) | as `units.cost.add` | write | TIP3 |
| `units.price.set` | asked price with a reason | `update`, `asked_price` writable | write | TIP3 |
| `units.salePrice.set` | `{ unitId, price, was, reason, commandId }`: the sale price of a sold unit set right by a person, for an invoice that no module follows (asked by part 53, 4.6): `setSalePrice` with `was`; refused for a period that is not sold or is undone, for zero, another currency, and `price_changed` | `update`, `sale_price` writable | write | TIP3 |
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

**Jobs** (each registered with its isolation case, note 4 of the designer's prompt): `industry.finish` (4.2), `industry.look` (D2), `units.cost.rates` (daily: entries without a rate), `units.lookup.run` (asks a supplier; an answer lost after asking is `unclear` and is not asked again by itself when a question costs money), `units.expected.late` (daily: a notice for units expected before today).

**Programs with an API key and outgoing webhooks** (both in `main` since T09A and T09E). `records.*` serves units as every type, by the key's role: a unit made so is `expected`, has no owner, and meets the same hook and locks. No procedure of this part is marked `publicApi` in the first version; `units.find` is the first candidate. A key is no acting person: `installLayers` refuses it. Of the events of 10.2 `unit.received`, `unit.state.changed` and `unit.sale.changed` are given with `defineWebhookEvent`, whose payload is made by the store of the endpoint's role and is `null` when the mirrored field is hidden; the others are not defined there, `unit.cost.added` and `unit.price.changed` never.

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
| 6 | TIP2, TIP3, TIP7 | each mirrored field of D16 hidden, once by a rule on the field and once by a tag: side tables, find, margin, history, export, totals, search, events, workflows, webhooks, PDFs and AI | the answer of a unit that has nothing there; no sign |
| 10 | TIP2 | a lost race: A and B take in the same identifier at the same moment | both succeed; neither waits for the other (the tenant is in the lock's key) |
| 11 | TIP2 | a lost race inside A: the loser may not read the winner's unit; and a caller who may not save the row sends an identifier that is in use | `identifier_taken` without id and title; `FORBIDDEN`, never `identifier_taken` |
| 12 | TIP8 | an office manager with `manageMembers` whose role hides customers adds a module, by every path | reads no more of any type that was there before; a role set he does not cover is refused |
| 7 | TIP7 | a supplier's late answer for B delivered with A's key | dropped |
| 8 | TIP5 | guessing codes; a stopped or used-up link; a link's id of another in `signup.create` | nothing about other links; limited to 20 tries an hour per address; the signup goes on without the link or is refused in words |
| 9 | jobs | each job of 4.4 for A touching rows of B | none |

**K2** (the matrix): the three roles of the module `unit`, the four named actions with and without conditions, one row per side table of D16 with its field hidden, the tag `unit_cost` for every procedure of 4.4, a person with a base role and a module role (union), and a holder of `manageMembers` whose role hides a base type before and after an install.

**What the independent reviewers must look at** (on `fable`, as `autobuild/COORDINATION.md` 13 says): *TIP8*: whether a module's layer can widen a right of a base role; who gets which role at install and that `exceeds_own_rights` is not bypassed; that the preview and the draft use the same composed text as the published app. *TIP2*: every path to the side tables asks for the unit first; system writes. *TIP3*: money: totals under concurrency, taking back, currencies, and every way a hidden cost could show. *TIP4*: the self-service of an admin. *TIP5*: the open page, and that a link cannot give more than its plan and offer. *TIP7*: that a hold cannot be gone round, and no secret in a lookup's row.

**The marketplace between companies** (section 24) is not touched and cannot be reached from here: a pack has no member for it, `installLayers` refuses an override of a key that starts with `market.`, and a signup link takes no keys at all. TIP4 has a test for each.

## 6. Frozen contract clauses changed

| File and clause | New wording in short | Why | Track |
| --- | --- | --- | --- |
| configuration.md 3.1 | "A tenant has at most `PINS_MAX` = 40 pins: one base, then modules by rank and key, then packs, the active one last." The kinds of layer | D1 | TIP8 |
| configuration.md 3.3, 3.4 | a module's and a pack's layer hold only objects of their own, as a lowest layer does; `base` occurs only in the tenant document | D1 | TIP8 |
| configuration.md, new 3.7 | what "the document of a pin" is: the composed one; the three steps; no error; words are not looked at again | D3 | TIP8 |
| configuration.md 7.5, 7.15, 7.16 | pins change by `commitVersion` and `rollback` as today; the refusals `invalid_order`, `pin_removed`, `older_version`, and of `rollback` `layer_has_data`; "more than one pin" is no longer refused | D1, D2 | TIP8 |
| configuration.md 9.1, 9.3, 9.4 | templates have a kind; a module and a pack are published with `manifest` or `pack` and checked on the stacks of 10.3; `templates.copy` | D4, D7 | TIP8 |
| configuration.md 10.1, 10.2, 10.4, 10.7 | a plan and an upgrade take a list of targets (`add`, `upgrade`, `activate`); **a target is the composed layer for this tenant's new pins**; `not_pinned` only for a base | D6 | TIP8 |
| permissions.md 1.1 | one sentence: a role of a module's layer has no `grants` | D5 | TIP8 |
| permissions.md 6.1, 6.2 | the list of importers gets `packages/server/src/units/system.ts` | | TIP2 |
| records.md 1.5, 1.8 | the table `rt_unit`; the side tables are written by its hook inside the record's write | D15, D17 | TIP2 |
| records.md 6.8, 6.9, 6.10 | a table's hook: its locks before the row is locked; its values in the row's own statement, before the computed ones; its side rows and refusals after the permission check on the new row, before the unique keys | D17 | TIP2 |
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
| KIP4 | 1,000 generated histories (install, upgrade, change of pack, choosing the former one, edit, publish, records written in between, rollback, undo, a kill at every step, two at once): a company's own change lost; a state that is neither before nor after when all has ended; a record or value hidden by a rollback | 0; 0; 0 | TIP8, TIP4 |
| KIP5 | 500 times 8 intakes of one identifier at the same moment, by form, import and `receiveUnit`: units made beyond one; and 500 times a change of an identifier by the form against `units.identifiers.set`, swaps between two units included: errors other than `identifier_taken` | 0; 0 | TIP2 |
| KIP6 | the list of units with state, branch and class, 1,000,000 units in one company among 5,000, p95; `units.find`, p95 | at most 300 ms; at most 100 ms | TIP2 |
| KIP7 | 10,000 cost entries by 8 writers with taking back on days with other rates, two currencies, retries (an entry and its taking back give 0): totals that differ from the sum; amounts seen by a role without the tag over every path of section 5, case 6 | 0; 0 | TIP3 |
| KIP8 | change of industry of a company with 100,000 units: time; rows of units rewritten; fields or values lost or hidden after a change, 500 units taken in, and back | at most 5 s; 0; 0 | TIP4 |
| KIP9 | 100 signups at once through a link with 50 uses: workspaces made with it; time to a ready app, p95 | exactly 50; at most 60 s | TIP5 |
| KIP10 | 60 pictures of codes (square and bar, tilted, in shade): read; read wrongly; bytes added to the app's start | at least 95 %; 0; 0 | TIP10 |
| KIP11 | 60 pictures of labels and papers with invented data: fields right among those proposed; saved without a person's press | at least 90 %; 0 | TIP6 |
| KIP12 | 5,000 questions to the stand-in with lost, late and double answers: asked twice where a question costs; units past a hold | 0; 0 | TIP7 |
| KIP13 | every screen of the module `unit` and every server text, in three packs, English texts with the English and the Swedish words (the app itself is English only): a placeholder shown; the neutral word where the pack has one | 0; 0 | TIP11, TIP12 |
| KIP14 | 40 AI texts per pack: a word of `avoid`, or a word of another pack | at most 2 %; 0 | TIP11 (`pnpm ai:eval --task industry.words`) |

Suites: K1 and K2 as in section 5; `pnpm accept:run --only industry,units --strict`; `pnpm test:e2e`; `pnpm test:a11y`; K3 (record store) and K6 (first load) not worse.
**Browser time.** `pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). Each track has at most 60 seconds of it, one flow per file, states by component tests; the seconds per file are in its spec, and a file over its budget is made faster, never the limit raised.
**Every track that adds a module later runs one shared suite**, `packages/config/test/layers/modules.test.ts` (TIP8): all modules in all pairs, each with each pack, composed and sound.

## 10. What other parts may rely on

`c` is a change that is already open: `{ tx: TenantWriteTx; db: TenantDb; schema: SchemaView; store: RecordStore; actor: Actor }`. A function that takes `c` writes in the caller's transaction, all or nothing. A function that takes `ctx` (`{ db; store; features; now }`) only reads, with the rights of the person in `ctx`. `Subject` is `{ typeId: string; id: string }`; a module's own word is allowed as `typeId` where it is only an identity (as in part 50). `Money` is `{ amount: number; currency: string }`, minor units.

### 10.1 The answers

Changed after the independent review (marked ▲). **Yes** means as written there. Where it says "yes, but", the difference is in the last column and the asker's port file absorbs it.

| Point | Asked | Answer | What is built, and what differs |
| --- | --- | --- | --- |
| A48-1 | A unit is a record of the type with key `unit`, only through the record store, normal rights | **Yes** | D15 |
| A48-2 | Class, several identifiers, title, neutral state, branch, legal entity, readings, first use, ownership periods | **Yes** | 3.2. The class key is the option id of the field `class` |
| A48-3 ▲ | A unit of somebody else is still a `unit`, never own stock | **Yes** | D19; an ordered unit is `own` before it is here: in stock is `own` **and** `received_on` set, stored as `in_stock_since` |
| A48-4 | Cost entries real and expected, asked price with history, one margin; one function writes; can be hidden per role | **Yes** | D21, D22; tag `unit_cost` |
| A48-5 ▲ | Versioned pack; a module declares a named section with a Zod schema; neutral defaults without one | **Yes, but** | the schema's file lies in `packages/industry-packs/src/sections/<key>.ts`, not in the module, so that the editor and `pnpm check` can use it. The module's own `pack.ts` reads the section with `packSection(ctx, '<key>', { classKey })` when it is about a unit. It may hold starting values and links a person opens, by the helpers of D11 |
| A48-6 | Built-in texts use words the pack replaces | **Yes** | `$t(words:<word>.<form>)`, D9, 10.4 |
| A48-7 | The pack says which modules are on; the keys decide and start off | **Yes** | D12 |
| A48-8 | TIP7's registry of suppliers; other adapters follow the platform's pattern and do not wait for it | **Yes** | the pack's section `suppliers` maps any purpose to a supplier's key |
| **A48-54-1**, **A48-49-1**, **A48-53-1**, **A48-55-1**, order 90 (3) | How a module's record types reach a workspace | **Yes: a pinned layer of their own per module** | files with fixed ids in `templates/modules/<key>/objects/`, plus one `module.json` (10.3). T15D's rule stays as it is. Part 53's folder `templates/sale-money` becomes `templates/modules/sale_money` |
| A48-54-2 ▲ | `findUnits(ctx, { identifier })` | **Yes** | at most 10, only what the caller may read, every kind of identifier; `released` marks a unit that only once had it, and these come last: a caller that takes the first must look at the mark |
| A48-54-3 | `unitHolder(ctx, unitId, at)` | **Yes** | exactly that form; `unknown` also for a caller from whom the field is hidden; `unitHolders(ctx, unitIds, at)` for up to 200 |
| A48-54-4 | `addUnitReading(c, …)`; lower is kept and marked | **Yes** | |
| A48-54-5 ▲ | `addUnitCost(c, …)` with a key; negative takes back; needs no right to see costs | **Yes, but** | `amount` is `Money`, `{ amount, currency }`, as everywhere (not `minor`); the kind `purchase` is refused here, D21. Taking back the *whole* of an entry goes through `reverseUnitCost(c, { costId, key })`, which copies the rate, so nothing is left in another currency; a negative amount stays for a part. `legalEntityId` is who bore the cost and never the currency of the total. `holdingId` is optional: without it the day decides (D21). More kinds, 10.2; `source` may have a `line` |
| A48-54-6 | Part 54 never writes a unit's state | **Yes** | it may call `moveUnitState` if it ever needs to |
| A48-54-7 | The purpose `technical_data` | **Yes** | purposes are a list anybody extends by one line |
| A48-50-1 ▲ | One event `unit.received { unitId, classKey, orgUnitId }` per intake, also on return | **Yes, but** | it has one member more, `how`: `intake`, `arrival`, `return`, `import` (D27), and comes by every path, a form and an import included. Part 50 makes no card for `import` unless the company says so |
| A48-50-2 | `branch`, `class`, `title`, `identifier` are ordinary, filterable, searchable fields with these keys | **Yes** | |
| A48-50-3 ▲ | `moveUnitState(c, …)` to `in_preparation` and `ready`; not allowed answers `false` | **Yes, but** | a unit that is for sale, reserved or sold **stays so**: the answer is `{ moved: false, reason: 'stays' }`, which is no failure; the card runs beside it |
| A48-50-4 | `moveUnitToBranch(c, …)` | **Yes** | |
| A48-50-5 ▲ | Section `preparation`; three blocks on the unit's page | **Yes, but** | the page is not edited: each block is registered as a panel with `on: 'unit'` (D24, 10.5) |
| A48-49-2 ▲ | `receiveUnit(c, …)` with a given id, inside the caller's change; normalising; the same lock for units made by hand | **Yes** | so part 49's two halves become one, its job stays as the safety net. The lock's key is the normalised value alone (no kind); one call for all values of a change, before any row is locked. It answers `how` and `holdingId` instead of `returned`: a unit made with `orderUnit` when it is bought *arrives* and keeps its holding, costs and state. **The purchase cost is booked with that `holdingId`** through `setUnitPurchaseCost`, since a bill can be older than the intake; the buying module registers as its owner, and its own `setPurchaseCost` calls it in place of writing back and new by itself |
| A48-49-3 | Periods on sale with end and reason, sale price with tax, day, sold between own entities, an event on change | **Yes** | `unitSales(ctx, unitIds)`; written by `openSalePeriod` and `closeSalePeriod`, which part 52 calls; event `unit.sale.changed` |
| A48-49-4 | The type is known by its key `unit` | **Yes** | `unitType(schema)` finds it by the table |
| A48-53-2 | The change of owner is one server function, others can write in the same transaction | **Yes** | `changeUnitHolder(c, …)` |
| A48-53-3 ▲ | An event per cost entry, with its source and, for a bill, the line | **Yes, but** | `unit.cost.added { unitId, costId }` reaches jobs of the platform only: it is offered to no workflow, webhook or live update, since it would tell that costs exist. A module's own handler in the outbox, as part 53 has, is such a job and gets it. Read the entry with `unitCostEntries` |
| A48-55-2 ▲ | A pack can add fields to a module's record type, by class | **Yes, but** | for types that `module.json` lists under `extensible`; by class only when the type has a text or choice field for the class of its own, which `extensible` names. `rt_storage_piece` has none: part 55 adds a column `class_key`, copied from the unit when a piece is made, or shows all fields of the pack |
| A48-55-3 | A filterable field for "own or not, and who"; a list; the cost kind `goods` | **Yes** | `holding`, `holder_person`, `holder_company` |
| A48-55-4 | A server function that takes in a unit with a `commandId` | **Yes** | `intakeUnit(ctx, { commandId, … })` |
| A48-55-5 | The camera reader as a component of `@erp/ui` with `onCode(text)` | **Yes** | `CodeReader`, track TIP10, which needs nothing and can start today |
| A48-57-1 ▲ | Groupable, indexed: `holding`, `acquired_on`, `disposed_on`, `class`, `org_unit`, `legal_entity` | **Yes, but** | the field for the branch has the key `branch`; stock, its value and its age read **`in_stock_since`** (stored, indexed, empty when not in stock); `own` without it is on its way |
| A48-57-2 ▲ | Stored `cost_total`, `cost_expected`, `cost_over`, `days_held`; one tag on the three | **Yes** | `cost_over` is total less all expected, as part 57 reads it; `days_held` counts from the later of `acquired_on` and `received_on`; all are those of the present or last own (or consigned) holding, in its entity's currency |
| A48-57-3 ▲ | `unitCostEntries(ctx, unitIds)`, at most 200 ids, with the source | **Yes** | members in 10.2; a job without a person passes `unitsJobCtx` (D16) |
| A48-57-4 ▲ | What the sections `figures` and `help` hold | **Yes, but** | part 57 writes both schemas; `dayCost` is a `startingAmount`: it is in no figure before somebody accepted it (D11) |
| A48-57-5 | Stored, indexed `asked_price` and `asked_price_changed_on` | **Yes** | |
| Part 58 | `postKinds: PostKind[]` checked by `checkPostKind`; keys begin `pack.<pack>.` | **Yes** | a section named `postKinds`; its schema calls `checkPostKind` of `@erp/posts` (pure). TPO9 or TIP1, whichever merges second, adds the line |
| Part 58 | The fields of a class that may be public (`publicFields`); whether a unit is for sale | **Yes** ▲ | `publicUnitFields(pack, classKey)`, `unitForSale(ctx, unitId)`; a unit stays for sale while it is prepared and can be for sale before it has come: `arrived` in the answer says which; `not_ours` does not apply to an ordered unit, which is own |
| Order 94 | "A unique, locked identifier" | **Yes** | D18: unique while in use, `lockIdentifiers`. It can still be corrected by whoever may change the unit; the change is in the history |

### 10.2 The unit: `packages/server/src/units/index.ts`

```ts
// reading
unitType(schema: SchemaView): RecordTypeDef | null;                      // null: this workspace has no units
findUnits(ctx, i: { identifier: string }): Promise<{ id: string; title: string; classKey: string | null; kind: string; released: boolean }[]>;   // released: it once had it
unitHolder(ctx, unitId: string, at: Date): Promise<UnitHolder>;           // unitHolders(ctx, ids <= 200, at): Map
type UnitHolder = { kind: 'own' } | { kind: 'other'; ownerTypeId: string; ownerId: string } | { kind: 'unknown' };
unitForSale(ctx, unitId): Promise<{ forSale: boolean; arrived: boolean; expectedOn: string | null; reason: null | 'state' | 'on_hold' | 'not_ours' | 'not_found' }>;   // expectedOn: the day of the open expected holding (part 52, A48-52-4)
unitHoldings(ctx, unitIds: string[]): Promise<UnitHolding[]>;             // <= 200 ids, oldest first
unitCostEntries(ctx, unitIds: string[]): Promise<UnitCostEntry[]>;        // [] for a caller to whom costs are hidden: ask canSeeUnitCosts to tell
unitSales(ctx, unitIds: string[]): Promise<UnitSalePeriod[]>;
unitClass(ctx, classKey: string): Promise<UnitClass | null>;              // from the pack that brought it, retired ones too; null: unknown
unitMargin(ctx, unitId): Promise<UnitMargin | null>;                      // null: no price, or the costs or the price it needs are hidden
canSeeUnitCosts(ctx): boolean;

// writing, in the caller's change
lockIdentifiers(tx, values: string[]): Promise<void>;                     // all values of the change at once, before any row is locked
lockUnits(tx, ids: string[]): Promise<void>;                              // sorted, after the identifiers
receiveUnit(c, i: { unitId: string; profile: UnitProfile; identifiers: { kind: string; value: string; main?: boolean }[];
  branchId: string | null; legalEntityId: string; holder: 'own' | { kind: 'consigned' | 'customer' | 'stored'; party: Subject };
  onDate?: string; undoesSale?: string; source: Subject; key: string }): Promise<{ unitId: string; holdingId: string; how: 'intake' | 'arrival' | 'return'; repeated: boolean }>;
orderUnit(c, i: /* as receiveUnit, onDate is the day of the order */ & { expectedOn?: string }): Promise<{ unitId: string; holdingId: string; repeated: boolean }>;   // on its way: `expected`, own or consigned, no event
changeUnitHolder(c, i: { unitId; to: 'own' | { kind; party: Subject } | null; legalEntityId?; onDate: string; source: Subject; key: string }): Promise<{ holdingId: string | null; repeated: boolean }>;
moveUnitState(c, i: { unitId; to: UnitState | 'back'; source: Subject; reason?: string }): Promise<{ moved: boolean; reason: null | 'same' | 'stays' | 'not_allowed' | 'on_hold' | 'not_ours' | 'not_arrived' }>;
moveUnitToBranch(c, i: { unitId; orgUnitId; at: Date; source: Subject }): Promise<{ moved: boolean }>;
addUnitReading(c, i: { unitId; value: string; at: Date; source: Subject; key?: string }): Promise<{ accepted: true; lowerThanLast: boolean }>;
addUnitCost(c, i: { unitId; kind: UnitCostKind; expected?: boolean; amount: Money; legalEntityId; date: string;
  holdingId?: string; source: Subject & { line?: string }; key: string; note?: string }): Promise<{ id: string; repeated: boolean }>;
setUnitPurchaseCost(c, i: { unitId; holdingId: string; amount: Money | null; legalEntityId; date: string; by: 'module' | 'person' | 'import';
  source: Subject & { line?: string }; key: string }): Promise<{ costId: string | null; repeated: boolean }>;   // D21
reverseUnitCost(c, i: { costId: string; key: string; note?: string }): Promise<{ id: string; repeated: boolean }>;
openSalePeriod(c, i: { unitId; onDate: string; source: Subject; key: string }): Promise<{ id: string; repeated: boolean }>;
setSalePrice(c, i: { periodId: string; was: Money; price: Money; reason?: string; source: Subject; key: string }): Promise<{ changed: boolean }>;
closeSalePeriod(c, i: { unitId; onDate: string; reason: 'sold' | 'withdrawn' | 'other'; price?: Money; internal?: boolean; source: Subject; key: string }): Promise<{ closed: boolean }>;
placeUnitHold(c, i: { unitId; reasonKey: string; text?: string; lookupId?: string }): Promise<{ id: string }>;
// with a commit of its own
bringInUnits(ctx, i: { commandId: string; units: BringIn[] /* <= 200 */ }): Promise<{ row: number; unitId?: string; issues?: ValidationIssue[] }[]>;  // D26
intakeUnit(ctx, i: { commandId: string; …as receiveUnit without unitId and key }): Promise<{ unitId: string; repeated: boolean }>;
```

- **The members** (types of `@erp/units`; days are `YYYY-MM-DD`, times ISO in UTC):

```ts
Money = { amount: number; currency: string }                              // minor units; the one shape, addUnitCost included
UnitProfile = { classKey: string; title?; maker?; model?; variant?; colour?: string; modelYear?: number; firstUseOn?: string;
  usage?: { value: string; at: string }; fields?: Record<string, FieldValue> }        // by field id: fields of packs and of the company
UnitClass = { key; pack: string | null; name: LocalizedText; namePlural: LocalizedText; measure: 'distance' | 'hours' | 'count' | null; measureUnit: string | null;
  storable: boolean; retired: boolean; main: string | null; identifiers: string[]; fields: string[]; required: string[]; publicFields: string[] }   // null: made by the company
UnitHolding = { id; unitId; kind: HoldingKind; party?: Subject | null; legalEntityId; from: string; to: string | null; receivedOn: string | null; undone: boolean }
UnitCostEntry = { id; unitId; holdingId; kind: UnitCostKind; expected: boolean; amount: Money; base: Money | null;   // base null: no rate yet
  date: string; legalEntityId; source: Subject & { line?: string }; reverses: string | null; reversed: boolean; note: string | null; at: string }
UnitSalePeriod = { id; unitId; holdingId; from: string; to: string | null; endReason: 'sold' | 'withdrawn' | 'other' | null; internal: boolean;
  undone: boolean; soldOn: string | null; firstPrice?: Money | null; lastPrice?: Money | null; salePrice?: Money | null }                // prices with tax
UnitMargin = { holdingId; periodId: string | null; state: 'complete' | 'tax_open' | 'incomplete'; scheme: string | null;
  net: Money | null; costs: Money; margin: Money | null; expected: { costs: Money; margin: Money | null } | null }   // all in the holding's currency
```

- **What a reader without a right gets.** A member whose field is hidden from the caller is **absent**; it is `null` when the caller may see it and there is none. So the period itself comes back without its price: `salePrice` follows the field `sale_price`, `firstPrice` and `lastPrice` follow `asked_price`, `party` follows `holder_person` and `holder_company`; the period is not there at all when `for_sale_since` is hidden. Absent depends on the person's role alone and is the same for every unit, so it tells nothing about this one. **Who adds up treats an absent member as unknown and shows no sum, never as zero.** `unitMargin` answers `null` when the costs are hidden, or the price it would use (sold: `sale_price`, else `asked_price`), because each could be worked out from the rest.
- **Late bills.** `date` is the day of the work or delivery, not the day the bill came. For a unit that was sold and bought again a bill without `holdingId` goes by that day (D21): between the two times it is the former's. Whoever books a bill for a unit with more than one own holding reads `unitHoldings`, proposes that one, lets the person choose, **stores the holding with the line** and passes it; a credit note goes to the holding of the entry it credits (part 49's split lines, TFIN12's entries).
- `UnitCostKind`: `purchase`, `work`, `part`, `outside`, `goods`, `transport`, `fee`, `cover`, `storage`, `commission`, `other`. A new kind is one line in `@erp/units` and a word. `amount.amount` may be negative.
- **`receiveUnit` puts a unit into the house. Three cases, named by `how`:**
  - `intake`: a unit we did not have, or one that is here in somebody else's name and now changes hands (a customer's car in our workshop that we buy). A new holding from `onDate`; state `received`, or the one it has when it is here already.
  - `arrival`: it exists, has an open holding and is not here, and is `expected`, `for_sale`, `reserved` or `sold`. The holding, its costs and its sale stay; only `expected` becomes `received`. The holder and legal entity must be the ones it was ordered with, else `other_holder`: `changeUnitHolder` first.
  - `return`: it had left us (`delivered`, `archived`, or no open holding). State `received`, the class and fields it had. An open holding of the same holder goes on, ours too when the unit was delivered before its holder changed; else a new one begins. With `undoesSale` the sale is undone and the sold holding goes on (D19).
  Own and here already is refused (`already_ours`); the same `key` again changes nothing (`repeated`). An identifier in use at another unit is refused (`identifier_taken`, with its id when the caller may read it). In each case `received_on` is written and `unit.received` raised once.
- **`orderUnit` for a unit we already know**: one that has left us (`delivered`, `archived`, or no open holding of ours). It becomes `expected` with a new own or consigned holding from `onDate`, a customer's open holding ends that day, `expected_on` is written, class and fields stay, no event. When it comes, `how` is `arrival`, as for every ordered unit. Refused: ours already, here or on its way (`already_ours`); one that stands here in a customer's name (`is_here`: that is `receiveUnit`, it changes hands). An open sale of the old holding does not exist then: it was sold. **When the order is called off** (archived before it came) a customer who held the unit until then holds it again: our holding is marked `undone_at` and his goes on; if costs stand on ours already, ours ends in the ordinary way, so that they are not lost, and a new one of his begins that day.
- **A part credit lowers the price**: `setSalePrice`, only for a sold period that is not undone; the new price is the whole price that is left, not the difference, so twice is once; `was` is the price the caller worked it out from, compared under the unit's lock and refused as `price_changed` when another credit came between, so two at once never lose one: the caller reads again and repeats; the old one stays in `unit_prices`; `unit.sale.changed` is raised. An amount of zero or in another currency is refused: a full credit is `undoesSale` or `back`.
- None of the writing functions asks whether the person may do it: the module that calls has judged its own act. They never return what the caller may not read. Reading functions take `ctx` of a person; a job takes `unitsJobCtx(tx, why)`. The procedures `units.*` (section 4) judge the person.
- **Locks.** Always in this order: identifiers (all of the change in one call), then the units' rows by ascending id (`lockUnits(tx, ids)` takes them all at once; each function below locks its unit again, which costs nothing), then the rest. So a change that takes in one unit and books costs on others calls `lockIdentifiers` and `lockUnits` before the first of them. A caller that holds a lock of its own on its own record takes it before both; nothing of this part ever takes a lock of a caller.
- **Events**: `unit.received { unitId, classKey, orgUnitId, how }` (once whenever a unit comes into the house, D27), `unit.state.changed { unitId, from, to }`, `unit.holder.changed { unitId, holdingId }`, `unit.branch.changed { unitId, from, to }`, `unit.reading.added { unitId, lower }`, `unit.cost.added { unitId, costId }`, `unit.price.changed { unitId }`, `unit.sale.changed { unitId, periodId }`, `unit.hold.opened`, `unit.hold.decided { unitId, holdId }`. None holds an amount, since an event is read by workflows that may run with other rights. `unit.cost.added` and a write of the cost columns alone reach only jobs of the platform (no trigger list, no webhook, no live update, no `record.updated`). **A handler that a module registers in code for the outbox (`outboxHandlers`, as part 53's) is such a job of the platform and gets it**; it runs as the system and answers no person. The others carry nothing a mirrored field hides but that it changed, so a workflow, webhook or key gets them only when its role sees the field (`SIDE_FIELDS`).

### 10.3 A module's layer: `templates/modules/<key>/module.json`

```jsonc
{ "id": "<uuid>", "key": "work", "name": { "en": "Work orders", "sv": "Arbetsorder" },
  "rank": 40,                                  // 10 unit, 20 buying, 30 preparation, 35 pictures, 38 listings, 40 work, 45 billing, 48 agreements, 50 sales, 55 sale_money, 60 rental, 70 storage, 80 showroom, 85 campaigns, 90 figures, 95 suppliers
  "requires": {},                              // other modules this one cannot be without, with the least version: { "unit": 1 }
  "features": ["work.core", "work.billing"],   // the keys that make it work; for the preview and the lock
  "roles": [{ "id": "<role>", "for": "admins" }, { "id": "<role>", "for": "choose" }, { "id": "<role>", "for": "portal" }],
  "when": { "<object id or block node id>": ["unit"] },     // only there while these modules are
  "types": { "<type id>": "work_order" },      // its record types by neutral key
  "options": {},                               // field id -> list of the pack ("unit.classes", "unit.states")
  "extensible": { "work_order": { "class": null }, "work_line": { "class": null } },  // types a pack may add fields to; the field of the type that holds a class key, or null
  "tables": [] }                               // tables of its own that count as data at a rollback (D2)
```

- `objects/*.json` as in `templates/crm`. Objects have fixed ids made with `newId()` once, and keys without `x_`. All are the module's own; none has `base`. Role objects have no `grants`; one marked `for: "admins"` has rules only for the types of this file (D5). A later version retires and never removes (D7); new types, fields, roles and options may be added, also in `types`.
- **`for: "portal"`**: the role's body has `audience: 'portal'` (track T20B) and the two always go together. It is never given to a member, by no install and in no role set; the company gives it to its customers where T20B gives portal roles. It may have rules only for the types of this file, and **every rule that allows is tied to `user.portalRecord`**: its `when` is a comparison of a reference field with it by `eq`, or an `and` with such a comparison among its direct parts; or it has no `when` and only `via` entries whose types have, in the same role, a read rule that meets this. Any other condition, an `or` around it included, could open a whole type to customers and is refused (`portal_rule_open`). `audience` is no member of a role's body before T20B is in `main`: until then TIP8 refuses `for: "portal"` (`portal_not_available`); whichever of the two merges second takes the refusal out.
- **Keys are unique across all layers of a workspace**, per kind of object: two live roles, pages, types, views or menu items with one key are `duplicate_key` (configuration.md 4.2), and the install would be refused. So keys begin with the module's key where a clash is thinkable (`sale_money_incoming_customer`, `work_board`); `module-layers` compares all modules and `crm`. Keys of record types that parts have settled (`unit`, `work_order`) stay.
- **A screen that is a page needs a module; one that is a route of Settings needs none.** The module `billing` carries what is neutral about invoices and money: "Repeating invoices" (TRNT2), "Costs to pass on" (TRNT6), "Money held" (TFIN6), the bank statements (TFIN11), "To invoice" and "Invoice runs" (TFIN9), each page with its own feature key, so a company sees only what it has. It has no types of its own and requires nothing; `rental` requires it. The first of these tracks to merge makes `templates/modules/billing/module.json`, each has its own file in `objects/`. **TFIG1 has no page**: scheduled reports are a route of Settings behind its key, one line in TUI01's list, and work in a company without any module; the pages of part 57 are in `figures`.
- A field on a typed table that points at a type of an optional module has its column marked `optional: true` in T15D's registry, else the type is `invalid_column` without that module.
- At publishing the layer is checked on `crm` with the modules it requires; then with every optional module, and once more without each. `pnpm check` (`module-layers`) does the same for the files, and refuses an id used in two layers.
- **Until TIP8 is merged** a module's track tests with `composeStack(['unit', 'work'])` of `@erp/config/testing`, which TIP8 delivers in its first step.

### 10.4 Words and packs: `@erp/industry-packs`

```ts
defineWord(key: string, neutral: { en: WordForms; sv: WordForms }): void      // src/words/<module>.ts, one line in src/words/index.ts
defineSection<T>(key: string, module: string, schema: (refs: PackRefs) => z.ZodType<T>, neutral: T): Section<T> // src/sections/<key>.ts, one line in src/sections/index.ts
MODULE_KEYS: readonly string[];                                              // the list with ranks in 10.3
checkPack(input: unknown, before?: IndustryPack, refs?: { modules: ModuleRef[] }): PackIssue[];   // [] is good
packObjects(pack: IndustryPack, modules: ModuleRef[]): ConfigObject[];       // ModuleRef = { key, types, extensible, roles }
wordsFor(pack: IndustryPack | null, language: string): Words;                 // total: every word has every form
publicUnitFields(pack, classKey): string[];
startingAmount(): ZodType<{ amount; currency }[]>;  startingPercent(): ZodType<string>;  outsideLink(): ZodType<{ name; url }>;    // D11, for schemas of sections
// server, packages/server/src/industry/index.ts
activePack(ctx): Promise<IndustryPack | null>;  packSection(ctx, key, of?: { classKey }): Promise<T>;  packSections(ctx, key): Promise<{ pack: string; value: T }[]>;  // D13; the neutral value without a pack or section
wordsOf(ctx, language): Promise<Words>;         industryPrompt(ctx): Promise<string>;  // the paragraph every AI task that writes gets
```

`PackRefs` = `{ classes: string[]; fields: { key: string; on: string; type: string }[]; identifiers: string[]; languages: string[] }` gives a section's schema what the pack defines, so a section that names a class that does not exist is refused. Section keys known today, each written by the part that owns it: `buying` (49), `preparation` (50), `pictures`, `listings` (51), `sales` (52), `financing` (53), `work` (54), `rental`, `storage` (55), `showroom` (56), `figures`, `help` (57), `postKinds` (58), and `suppliers` (TIP7: purpose to supplier key; parts 49, 53, 54 and 57 add their purposes: `market_value`, `lender`, `cover`, `maker`, `technical_data`).
Words of this part: `unit`, `seller`, `buyer`, `owner`, `branch`, `identifier`, `intake`, `usage`, `price`, `equipment`. The other parts add theirs (`work_order`, `listing`, `rental` …).

### 10.5 Panels on the unit's page and on others

`registerRecordPanel({ on: 'unit', key: 'checklists', feature: 'preparation.checklists', labelKey, order: 30, needs?, Component })` of `@erp/blocks` (TIP14), one line per module. `Component` gets `{ typeId, recordId }` and its data through the hooks of `@erp/blocks`. The panels of this part have the orders 10 (overview), 20 (costs and price), 60 (equipment), 70 (checks), 90 (files), 95 (timeline).

- **`feature`** is one key or a list; of a list one that is on is enough.
- **`needs: { fields?: string[]; types?: string[]; actions?: string[]; class?: { storable?: boolean; measure?: string } }`**, all of them met: keys of fields the person must see, of the record's own type (`cost_total`) or of another (`unit.cost_total`), types he must be able to read, named actions of the record's type he must hold. The block judges them from what the server's configuration gave this person, before anything is loaded; `class` looks at the class of the unit on the page and at `units.classes`, holds for the place `unit` only, and until it is known the panel is absent (`setPanelClassReader`, which TIP12 connects; TIP14 needs nothing of the unit). A name that no type of this workspace has is not met. **Not met means absent**: no tab, no heading, no empty space and no word, exactly as if the module had no panel; with no panel left the whole block draws nothing. Part 53's and 57's panels about costs need `fields: ['cost_total']`. This is what is shown, not the guard: the panel's own procedure asks again and refuses.
- An empty panel is for who has the right and has nothing there yet.
- **On pages of other types.** `on` names a *place*, not a type, and the block `module_panels` on a page says which place it is in the same setting `on`. The list `PANEL_PLACES`: `unit`, `customer` (a company), `person`, `deal` (part 52, A48-52-2: a sale made from a deal shows there), `sale`, `offer`, `invoice`, `supplier_bill`, `purchase`, `work_order`, `rental`, `storage_set`; a new one is a line. A module may register for any place, its own or not. **Who owns the page puts the block on it**, once: TIP14 on the pages of `crm` that are in `main` (company, contact, deal, quote); T15I on the invoice's, T17I on the supplier bill's, part 52 on the sale's and the offer's. Without a registered panel the block draws nothing, asks nothing and loads nothing. A company that has rearranged such a page gets the block with the next version of the layer, as any new block.

### 10.6 What this part asks of others

| Of | Asked | Until then |
| --- | --- | --- |
| T15D | `writeSystemColumns` and `insertSystemRows` (a later step of it, not pushed on 24 December) work on a table with system columns that is no document table, and `insertSystemRows` runs `afterSave` | **TIP2 step 1** proves it on the merged code and adds it in `packages/records/src/store/documents.ts` if it is missing; TBUY1S02 drops the same work and needs TIP2 through TIP3 |
| T15K (ordinary tax), TFIN5 (tax on a margin), TBUY4 (sold in the owner's name) | one reader each: `saleNet(ctx, { unitId, gross: Money, onDate }): Promise<{ net: Money; scheme: string; from: 'rules' \| 'posted_invoice' } \| null>`, registered with `registerSaleNet(scheme, reader)`, whatever the order of loading: `margin`, `consignment`, `ordinary` (D22) | the margin says "tax not yet taken off" |
| TUI01 | the locked entry of a module in the menu, fed by the pinned modules and the plan | pages of a module without its key are not shown |
| Part 52 | section 15; `registerSaleOwner`; `openSalePeriod`, `closeSalePeriod`, `changeUnitHolder` and the moves to `reserved`, `sold`, `delivered` | people do them on the unit's page |
| T15I, T17I, part 52 | the block `module_panels` once on the page of the invoice, the supplier bill, the sale and the offer, with the place of 10.5 | chain C's blocks are not shown there |
| Part 49 | `registerPurchaseOwner` and `setUnitPurchaseCost` in `buying/purchases.ts` | the purchase cost is set by hand |
| Part 51 | TLST1's library takes over the cover picture of the unit | the field `pictures` |
| Part 46 (TAS8) | the classes of section 4.4 | |

## 11. Corrections

1. **The tracks.** The first cut had 7 tracks and 81 steps with the screens left out and without the module layers, on which everything rests. Now 14 tracks, 174 steps. TIP1 to TIP7 keep their subjects; TIP8 to TIP14 were cut out so that several can be built side by side:

| Track | What | Needs | Steps |
| --- | --- | --- | --- |
| TIP1 | The pack: format, words, sections, checks, three packs, neutral words | nothing | 14 |
| TIP8 | Module layers: several pins, composing, the plan, installing | TIP1 | 19 |
| TIP14 | Panels on a record's page, and what is locked | nothing | 5 |
| TIP9 | `@erp/units`: the pure rules of a unit | nothing | 8 |
| TIP10 | The code reader of `@erp/ui` | nothing | 6 |
| TIP2 | The unit record on the server, with its module layer | TIP8, TIP9, T15D | 19 |
| TIP11 | The words in every built-in text and in what the AI writes | TIP8 | 11 |
| TIP12 | The unit's screens: list, cards, intake, page, moves | TIP2, TIP11, TIP14, TUI01 | 13 |
| TIP3 | Costs, price, sales, margin, equipment, with their panels | TIP2, TIP14 | 18 |
| TIP13 | The pack editor for staff | TIP8 | 11 |
| TIP4 | Choosing and changing an industry, proven with three packs | TIP2, TIP11 | 15 |
| TIP5 | Signup links | TIP4, TOF1 | 10 |
| TIP6 | On a phone: scan, read papers, order pictures | TIP10, TIP12, TIMPU3 | 9 |
| TIP7 | Suppliers, risk checks and holds, a connection per branch | TIP2, TIP14 | 16 |

2. **What can start today**: TIP1, TIP9, TIP10, TIP14. Then TIP8, which is what the other parts wait for: after TIP1S02 it can build its steps 1 to 9 with `--early`; step 10 (the sections of packs) needs TIP1S03 and step 14 (publishing packs) TIP1S05 to S07. **The other parts can build on it when TIP8S09 is pushed** (several pins, composing, the plan, installing), and read their pack section when S10 is; rollouts, staff pages and the rest follow.
3. **TIP2 needs T15D** (typed tables with system columns). This was missing. T15D is being built; TIP2 may start early on its branch, as it is the only thing it takes from the invoice part. It carries T14F (records point at a legal entity) and T14N.
4. **TIP5 does not need TOF3.** The offers exist (`trials.*` in main); a link picks one. It needs TOF1, which changes the same signup pages. If TOF3 is built later, its list of offers shows the links that use one.
5. **TIP6 does not need TAS2.** Reading a paper into a unit is a button of the unit's screen; the assistant uses the same procedure when TAS2 exists.
6. **What the nine other parts need of this one**, for their catalogs: a module with record types needs TIP8 and, when it names units, TIP2; whoever adds costs needs TIP3; TRNT7 and TRNT5 need TIP10 for the reader, and no track of part 55 needs TIP6 (the catalog still says so of TRNT4 until chain C's designs are in); TFIG5 needs TIP4; TPREP tracks need TIP2 only for the steps made for units. No track of parts 49 to 57 waits for TIP4, TIP5, TIP6, TIP7, TIP12 or TIP13 but where this line names it.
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

**9. What will change** (TIP4), the same part in the app and in the staff app. Four short lists: words (six examples, before and after), fields and classes that come, what stays from before (with the number of units that have it), modules (in the plan or not) and who gets which rights. Below, folded: texts the company changed itself, which keep the old word. Then *Apply*. Issues that stop it stand above in words. Afterwards: "Done." with *Go back* for as long as nothing would be hidden by it. After that *Go back* says why not, in the words of D2, and offers *Choose the former industry again*, which hides nothing.

**10. On a phone** (TIP6). *Scan* in screens 1 and 2, in the search of the app and in screen 11: the camera opens inside a frame, a found code is shown and used after a short sound and a word for screen readers; without a camera or permission a field to type in, and a hand scanner works because it types. *Read a paper or label*: take a picture, see the values beside the picture with those the reader was unsure of marked, correct, *Use these*. Nothing is saved before that press, and the picture is kept only when the person ticks "Keep with the car". *Test*: `e2e/units-phone.spec.ts` with a pretended camera.

**11. Order of pictures** (TIP6): in the overview, drag or *Move forward* and *Move back*; the first is the cover.

### 12.2 The staff app (`apps/admin`, board 27)

**12. Industries** (TIP13): `/industries`. A list of packs: name, version, draft open or not, how many companies use it. *New*, *Copy*, *The starter has changes*. **13. A pack**: `/industries/<key>`, tabs: Words (a table: word, neutral, English, Swedish, all five forms; a sentence next to it shows the form in use), Unit (classes, fields, identifiers, states), Modules and roles, Text for the AI, Sections (a form made from the section's schema, by the same part that draws module settings), and *Issues*. On the side a preview of three real screens with these words. Saving is a draft; *Publish* shows what changes and for how many companies, then a rollout as for templates. Two editors: the second save is refused with the names of what differs. *Test*: `e2e/admin-industries.spec.ts`.

**14. Industry of a company** (TIP4): a tab of the tenant's page: active pack and version, others offered, modules with their versions, history of changes with *Go back*, *Change …* to screen 9.

**15. Signup links** (TIP5): `/signup-links`. List: name, template, industry, plan, offer, uses, state, *Copy link*, *Stop*. The form in a drawer: template, industry, modules (those of the pack ticked), plan, offer, language, headline, until when, how many times. *Try it* opens the page of the link without counting. **16. The page of a link**: `app.<domain>/start/<code>`, no sign-in: headline, what the company gets in three lines, the offer, *Start*; then the signup that exists, with nothing left to choose. A stopped, used-up or unknown link: "This link does not work any more" and the way to the ordinary signup. *Test*: `e2e/signup-link.spec.ts`, from the link to a unit taken in.

### 12.3 What is asked of the shell (track TUI01)

R1, entries of Settings are one line each (QU01.2): *Your industry*, *Units*. R2, the locked module (QU01.4): the server's answer for the menu includes modules that are pinned and whose key is off; TIP14 gives `lockedModules(modules, features)`, TIP8 the pinned modules, TUI01's list of locks reads it. R3, the main button above the bottom bar (QU01.6). R4, the search of the app offers *Scan* when a module registers it. Nothing else of the shell is touched.

### 12.4 What the assistant can do

Every procedure of 4.4 is an action with its class, so "take in a boat, hull number …", "which cars have been here longer than 90 days" and "change the price to 129,000" work when part 46 is there; `industry.*` and a new holder always ask.

## 13. The independent review of 24 December 2026, and what was changed

The report is `docs/design/part-48-review.md`: "build it after repairs"; the fork (D1) holds. Everything was accepted; where the repair differs from the proposal, it says so.

| Point | What was changed | Where |
| --- | --- | --- |
| MUST 1 | Accepted. A rollback refuses `layer_has_data` in the stores, so by every way; undo follows it; the way back is choosing the former industry; the admin's text is written out. *More than proposed:* a record saved in the same moment is found after 60 s. Second look R1: counted in reads of their own of at most 4 s (the app's transaction ends at 5, so not 8). R2: kept, started by the event every rollback writes, with cases in KIP4 | D2; 4.2; 6; 12.1 screen 9; Q48.805, Q48.405; KIP4, KIP8 |
| MUST 2 | Accepted. Admins' roles name only the module's own types; all others are judged by what the acting person covers; one procedure. *More:* a new version that widens a held role is judged too | D5; 4.2; 10.3; Q48.802, Q48.807; TIP5, TIP4; K1 case 12; K2 |
| MUST 3 | Accepted. Each side table mirrors a field, one reader, no rule of its own; `equipment_count` was added so that equipment has a field too | D16; 3.2; Q48.202, 207, 307; Q48.908; K1 case 6 |
| MUST 4 | Accepted, with three phases where two were proposed: the locks must come before `lockRow` in `authorize`, earlier than the values, which must come after the merge. The kind left the lock's key, since it can depend on the row that is not read yet | D17, D18; 6; Q48.203, 204; KIP5; K1 cases 10, 11 |
| MUST 5 | Accepted. `refs`, the list of module keys, packs with this part's words only, starters that follow by themselves; the spec of TIP1 holds the whole format | 4.1; 10.4; D7, D12; spec TIP1 with its appendix |
| SHOULD 1 | Accepted: both stacks composed for the company's own pins; all readers of raw text named; versions in the memory's key | D6; 4.2; 6; Q48.804, 806, 808 |
| SHOULD 2 | Accepted: the target `activate` | D6; Q48.806 |
| SHOULD 3 | Accepted: a module retires, never removes; `key`, `rank`, `types` stay | D7; Q48.809 |
| SHOULD 4 | Accepted: `word_out_of_place` | 4.2; Q48.802 |
| SHOULD 5 | Accepted, all four. `cost_over` is total less expected, as part 57 reads it. A unit that changes the legal entity is worked out | D21, D22; 3.2; Q48.302 to 306; Q48.906; KIP7 |
| SHOULD 6 | Accepted as a named way with a right of its own (`bring_in`), which the import uses, and not as values that every create accepts: a create by a form could else set any day. The event says `how` | D26, D27; 4.4; Q48.211, 311 |
| SHOULD 7 | Accepted, and wider: reserved and sold from every state before a sale, for sale before arrival, `back`, the date `received_on` | D20; 3.2; Q48.206, 902 |
| SHOULD 8 | Accepted, more strictly: the cost event reaches jobs of the platform only; the others by the mirrored field | 10.2; Q48.302, 307 |
| SHOULD 9 | Accepted: `packages/server/src/industry/install.ts`, built by TIP8 | 4.2; TIP8, TIP4, TIP5 |
| SHOULD 10 | Accepted: TIP14 for panels and locks, plan and rollouts are two steps, others start after TIP8S09 | 11 |
| SHOULD 11 | Accepted: at most 60 s per track, seconds per file in each spec; the proof of TIP4 is a server test with one short flow | 9; the specs; Q48.411 |
| SHOULD 12 | Accepted: plurals, more words, icon names not read, the fourth file; the rule on "unit" outside the form is dropped and left to review | 4.3; Q48.110, 1103 |
| SHOULD 13 | Accepted: `extensible` names the field of the class; the answer is "yes, but" | 10.1, 10.3; 4.1 |
| NOTE 1 to 6 | Accepted: tenant in the lock's key and one call for all; admins of later; T15D's system writes named as not there yet; two shapes of money said; one signature of `packObjects`; the arithmetic of check digits only in TIP9, named `iso3779` and `iso10087` | D18; D5; 10.6; 10.2; 10.4; 4.1 |
| NOTE 7 | Accepted: the step that publishes packs (TIP8S14) needs TIP1S05 to S07 | 11 |
| NOTE 8 | Accepted: English texts with English and Swedish words | KIP13 |
| NOTE 9 | Accepted: TIP4 proves `services` with the sample modules when part 54 is not there | Q48.411 |
| NOTE 10 | Accepted: `offered_before` in `industry_changes` | 3.3 |
| NOTE 11 | Accepted: a pack says `offeredTo: 'all' or 'staff'` beside its version (a column, not the pack's document); the self-service shows `all` only | 3.1; Q48.408, 1301 |
| NOTE 12 | Accepted: the preview lists what keeps an old word | 4.2; 12.1 screen 9 |
| Second look R3 | Accepted, the smaller repair: ordered is `own`, in stock needs `received_on` | D19, D21, D22, D26, D27; 3.2; 10.1; 10.2; Q48.203, 205, 206, 211; Q48.302, 305, 306; Q48.902, 904, 906 |
| Second look R4 | Accepted: writes anywhere under `units/`, a `select` in `read.ts` or `locked.ts` | D16; Q48.202 |
| Second look R5 | Accepted: `identifier_needed` | D18; Q48.204 |
| Second look R6 | Accepted: `ICON_NAMES` in the package, the shape of `PackRefs` | 4.3; 10.4; appendix of TIP1 |
| Second look, 10.2 | Accepted: the three cases with `how`; the sentence on a module's own handler | 10.1; 10.2 |
| Own last reading, money and locks | Found and repaired: a purchase bill older than a buy-back went to the former holding (`holdingId`); an entry could be taken back twice by two people (unique `reverses`); a sale that fell through left its price on the unit (`undone_at`); a scrapped own unit stayed in stock; one change that takes in a unit and books on others could lock out of order (`lockUnits`) | D19, D21; 3.2; 10.2 |

## 14. Chain C's comparison (order 174 of the board, 24 December 2026)

| Point | Decision | Where |
| --- | --- | --- |
| 1, D11 and sections | D11 binds sections; starting values a person accepts first and links a person opens are allowed through helpers. TBUY2, TFIN1 and TFIG7 keep their sections | D11; 10.4; Q48.103, 109 |
| 2, offered packs | The section of the pack the class comes from | D13; 10.4; Q48.813 |
| 3, purchase twice | One function that replaces, one registered owner | D21; 10.2; Q48.312 |
| 4, members | Written; one shape of money; hidden is absent, none is `null` | 10.2; Q48.901, 307 |
| 5, which holding | Named, else by the day; `unitHoldings` | D21; 10.2; Q48.302 |
| 6, panels | Absent, not empty; places instead of types | D24; 10.5; Q48.1401, 1403 |
| 7, roles and modules | `for: "portal"`; keys unique across layers; the module `billing`; TFIG1 needs none; TIP2 takes the T15D case | 10.3; 10.6; Q48.802, 809 |

## 15. What part 52 must answer

Part 52 (sales and agreements) was designed after this one (`docs/design/part-52.md`; its section 5.4, A48-52-1 to -6, says what it asks of this part, taken in on 25 December 2026: 4.2, 10.2, 10.3, 10.5, D20a). These questions come from parts 48, 49 and 53, and each has its place prepared here.

1. **Who calls `back` at a full credit note**, and when: while the unit is `sold` and before the holder changes, `moveUnitState(…, 'back')`; after that `back` is refused. When the holder has changed or the unit was delivered, and it comes back, `receiveUnit` with `undoesSale` (D19). When the thing stays with the buyer, nothing is undone. One side calls it, in the change that posts the credit: part 49 does so for a consignment and leaves it out when it finds it done.
2. **Who lowers the sale price at a part credit**: `setSalePrice` (10.2) with the whole price that is left and `was`, read after `lockUnits`. Proposed: the invoice line's module tells part 52, and part 52 alone calls it, so that two credits are not taken off twice.
3. **An offer line whose unit goes into another unit** (`into`: a set of wheels, a mast, sold on or with a unit): how the offer, the price and the sale carry it, and what a sale of the two means for the state of the first. Part 55's exchange and storage wait for it.
4. **When the holder changes** at a sale: at signing, payment or handover. Until then the unit is ours and in stock although it is `sold`.
5. **The word is "sale"** in code, places (`sale`, `offer`) and texts, not "deal"; the deal of `crm` stays what it is.
6. The block `module_panels` once on the page of the sale and of the offer; the shape of `expectedOn` for a unit sold before it came.

Asked of **part 54**: the block `module_panels` with `on: 'work_order'` on its page, and the word `work_order` in `packages/industry-packs/src/words/work.ts`.

## 16. Chain C's ten points (order 203 of the board, 24 December 2026)

| Point | Decision | Where |
| --- | --- | --- |
| 1 | Yes: `activePack`, `packSection`, `packSections` move to TIP8 | D13; Q48.813 |
| 2 | Yes: one list, `margin`, `consignment`, `ordinary` | D22; 10.6; Q48.306, 906 |
| 3 | Yes: a new holding, `expected`, later `arrival`; `expectedOn` | 10.2; Q48.205 |
| 4 | Yes, more strictly: the credit names the sale it undoes, and the sold holding goes on also when the holder had changed | D19; 10.2; Q48.205, 305, 904 |
| 5 | Yes: `released` and `kind` | 10.2; Q48.207 |
| 6 | Yes, all: a list of features, fields of other types, the class | 10.5; Q48.1401 |
| 7 | All four confirmed | D11, D21, D3, 10.3 |
| 8 | Yes: `in_stock_since` | D19; 3.2; 10.1 |
| 9 | Yes: `unitClass`; `to: null` empties `received_on` | D19; 10.2; Q48.206, 207 |
| 10 | All taken over | 10.2 to 10.4; 11 |

## 17. The third look (24 December 2026), the last round of this design

All six points and the five smaller ones are written in; after this the text changes only by the tracks that build it.

| Point | Where | To know |
| --- | --- | --- |
| 1, the owner of a sale | D20a; 3.2; Q48.206, 208, 902 | also a move *from* `reserved` or `sold` |
| 2, `tax_open` while an earlier scheme has no reader | D22; 10.6; Q48.306, 906 | |
| 3, `was` in `setSalePrice` | 10.2; 15; Q48.305 | |
| 4, portal roles | 10.3; Q48.802 | stricter: naming `user.portalRecord` inside an `or` is not enough |
| 5, steps | 11; the specs of TIP2, TIP3, TIP8 | 174 steps |
| 6, a holding that is over | D21; Q48.302, 309 | |
| The five smaller ones | D11, D19, D21, 3, 10.2 | an order called off with costs on it ends our holding instead of undoing it: an undone one counts for nothing, and the costs would be lost |

## 18. Additions accepted after the design landed

Asked for by parts 50 and 54 (board orders 221, 241, 269) and accepted by chain A on 24 December 2026. They bind the tracks named; where a sentence above says less, this section holds.

- **TIP2S01, the store of typed tables (A48-54-10).** The registry of typed tables gets `owner?: { table, column }`: the store locks that row for share before a row of the table, as `lockWithParents` does for documents, and asks no document state. `typeOn` lets `insertSystemRows`, `writeSystemColumns` and `readChildren` work on a table with system columns that is no document. New: `removeSystemRows(c, { typeId, ids })` for tables with `rows: 'system'`. `updateComputed` sets `erp.computed_write = on` for its own statement on a table with `owner` or a guard. This touches the record store: an independent isolation review.
- **The writing functions of 10.2, from a job without a person (A48-50-6).** `unitsJobChange(tx, db, { why, requestId })` in `units/system.ts` gives a `c` whose actor has neither user nor staff and whose store only the functions of 10.2 use; every writing function of 10.2 accepts it.
- **`moveUnitState` (A48-50-7, A48-50-9).** It answers `{ moved: false, reason: 'fields_missing', missing: string[] }` for `ready` and `for_sale` when fields the class requires are empty; `missing` holds the keys of the fields. It takes one member more, `onlyFrom?: UnitState[]`: when the unit is in another state nothing is written and the answer is `{ moved: false, reason: 'other_state', from }`. Every answer has `from`, the state before the call.
- **`module.json` (A48-50-8).** A later version of a module may add to `features` and `when`.
- **When two customers are merged (part 52, A00-52-2).** Once `TSAL6` is in `main`, the tables of this part with a pair of type and record id (`unit_holdings` with its holder, and any other) get part 52's `registerRecordMerger` or a line why not (check `merge-tables`). `TSAL6` writes the lines for the tables that are in `main` that day; a later track writes its own.
- **TIP2S07, readings (A48-54-11).** `unitReadings(ctx, unitId, { from? }): Promise<{ measure: string; amount: string; at: Date }[]>`, newest first, at most 200, empty for a caller to whom `usage_amount` is hidden. For a consigned unit `unitHolder` answers `{ kind: 'other', … }` with its owner, never `own`; a loan and a reminder treat it as another's, and a cost goes by `unitHoldings`.
