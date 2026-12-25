# Spec of track TSAL16: extras

Part 52 (`docs/design/part-52.md`, sections 3 (D14, D15), 4, 5.2, 6.3 ("Extras"), 6.12, 7, 12, 16 (screen 6)). A company keeps a list of extras (accessories, services, guarantees), each with its price, its cost and what it fits. In an offer the seller sees those that fit this unit, the ones most often sold with its class first (build report 09.04), and each seller's share of sales with an extra can be counted (22.05).

Step ids are `TSAL16S01` and so on; requirement ids `Q52.<n>`. Migrations 5220 to 5223. Feature key `sales.extras`. Branch `claude/final-build-tsal16`.
Needs: TSAL2 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL2 (designed): `rt_offer_line` with `kind` `extra`, the column `extra_item_id`, `sales.offers.saveLines` with `extraId`, the sources of a line and the asked price (its Q52.207, Q52.211), the cost of a line (Q52.214), `priceFromTotal` in `@erp/sales`, `packages/server/src/sales/ports.ts`. Until this track an `extraId` is refused as `not_available`.
- TSAL8 (designed): `extras_count`, `extras_amount`, `extras_margin` of a sale, written by the follower `totals` (TSAL8S11); the module's layer `templates/modules/sales`; the page `sales`.
- TSAL0 (designed): the package `@erp/sales`, `tools/kpi/sales.mjs`, the job `sales.nightly` with `defineNightly({ key, feature, run })` in `packages/server/src/follow/`.
- Part 48 (designed): the unit's fields `class` (a key of the packs), `maker`, `model` (text), `model_year`, `usage_amount`, `usage_measure`; `unitClass(ctx, key)`; `registerTableHook(table, { locks, fill, after, removing })` in `packages/records/src/store/table-hooks.ts`, which runs for a form, a list and an import alike.
- T15I (designed): the type `product` with `unit_price` without tax, `unit`, `tax_code`, `kind`; its name is plain text in one language. T16 (designed) adds `standard_cost` with the tag `financial`.
- A field of a record is of one of the types in `packages/records/src/contract.ts` (`FIELD_TYPES`); none holds free JSON or a language map.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- **An account that does not pay** (TSAL0, Q52.022): in a workspace that is `restricted` or `shut` our jobs write, send and end nothing and take it up when it is open again; only what has already happened outside is written down. Each job of this track names `account: 'waits'` or `'records'` as the table "Which job waits" in design 6.11 says; what has a time limit registers `onReopen`.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q52.1601 The extra.** Record type `sales_extra` on `tenant.rt_sale_extra` (5220, `mapAll`, ten system columns, `extra`, the two usual indexes, kind `restore`). It is an ordinary record: made and changed with `records.*`, in the list, by import. Columns: `name` text (1 to 200, the title, in the company's main language), `name_translations` and `text_translations` text (Q52.1603), `text` (2,000), `kind` text (`accessory`, `service`, `guarantee`, `other`), `product_id` (reference, `optional`, `onDelete: block`), `price` money, `price_with_tax` boolean not null default false, `cost` money (tag `unit_cost`), `tax_code`, `supply` (`goods`, `services`), `unit_name` (unit of measure of the invoice line, default `C62`), `fits` text (Q52.1602), `active` boolean not null default true. Checks: `price` and `cost` 0 or more; without a product `price` is required. Index `(tenant_id, active, name) where deleted_at is null`.
- **Q52.1602 What it fits.** `fits` holds JSON with the closed fields `classes`, `makers`, `models` (each at most 50 texts of at most 100 characters), `year_from`, `year_to` (1800 to 2200, from not after to), `measure_max` (whole number above 0, in the measure of the class). Empty or `{}` fits everything. Several members must all fit; inside a list one is enough. Makers and models are compared without upper case, accents and doubled spaces. `models` without `makers` is allowed.
- **Q52.1603 One place that checks.** `registerTableHook('rt_sale_extra', { fill })` in `packages/server/src/sales/extras/hook.ts` (new): reads the three JSON texts with closed schemas, writes them back in one order (`canonicalJson` of `@erp/workflow`), drops doubles. Refusals with the field: `fits_invalid`, `unknown_class` (a class no pack of the company has), `translation_invalid` (no language of the platform, longer than the field), `price_missing`, `too_many_extras` (5,000 that are not deleted). The generic form leaves the three out; screen 6 edits them as fields.
- **Q52.1604 Does it fit.** `fitsUnit(fits, facts)` in `packages/sales/src/fits.ts` (new, pure): `{ fit: 'yes', because }`, `{ fit: 'no', because }` or `{ fit: 'unknown', missing }`. `because` lists `all`, `class`, `maker`, `model`, `year`, `measure`. A member whose fact the unit does not have is `unknown`, unless another member already says no. Bounds belong to the range.
- **Q52.1605 What fits this sale.** `sales.extras.forSale` `{ saleId, unitIds?, search?, kind?, language? }` → `{ items, none }`. Units are those given or the sale's own, at most 20, read with the caller's store. An item: `{ extraId, name, text, kind, price, priceWithTax, currency, unitName, taxCode, supply, fit: 'yes' | 'unknown', because, missing, unitIds }`, with `cost` for who sees costs. An extra is listed when it fits one unit; `unitIds` says which. Only `active` ones; at most 200, `truncated` when there are more. A sale without a unit gets only those that fit everything. A fact the caller may not read counts as missing.
- **Q52.1606 The order.** First `yes`, then `unknown`; inside, those most often sold with this class; then by name. The count comes from `tenant.sale_extra_ranks` (5221, `transient`): `tenant_id`, `class_key` (`*` for sales without a unit), `extra_id`, `sold` integer, `counted_at`; primary key the first three. A part of `sales.nightly`, registered with `defineNightly`, feature `sales.extras`, writes it anew per company: won sales of the last 365 days, one for each sale however many pieces. The answer never carries the number.
- **Q52.1607 Nothing fits.** `none` is null, or the reason: `no_extras` (the list is empty), `search` (only the search excludes them), or `not_for_this` with the members that excluded most, at most 3.
- **Q52.1608 On the offer.** The port for the source of a line answers for `extraId`: text in the offer's language, else the main one; the asked price with `asked_with_tax` from `price_with_tax`; tax code, supply, unit of measure. With a product and no own price: price (without tax), tax code and unit of the product, `kind` gives the supply. The line's `product_id` is set, so the invoice names the product. The discount rules of TSAL2 hold unchanged. The field of `extra_item_id` becomes a reference to `sales_extra` (`onDelete: block`).
- **Q52.1609 Fit is advice.** A line whose extra answers `no` or `unknown` for every unit of the offer gives the warning `extra_may_not_fit` with the reason, on the page and in `.preview`; it never refuses, since a seller knows more than the fields. An extra that is not `active` any more refuses sending as `extra_retired`.
- **Q52.1610 Its cost.** A product that has a cost gives it; else the extra's own; else none, and the margin of the offer is empty with `cost_missing`. Taken by the system at each save of the offer, times the quantity, and shown by the tag `unit_cost`.
- **Q52.1611 A change later.** A sent offer keeps text, price and cost of its line. A draft takes the new cost at the next save; a new asked price is shown beside the line, and the price typed stays.
- **Q52.1612 Extras of a sale.** From the accepted offer: `extras_count` is the number of lines of kind `extra`, `extras_amount` their net sum (for a line taxed on the margin its price), `extras_margin` that sum less their cost, empty when one cost is unknown.
- **Q52.1613 How often a seller sells one.** `attachRates(ctx, { from, to, branchId? })` in `packages/server/src/sales/extras/attach.ts` (new) → per seller `{ sellerId, won, withExtras, share }`, share in basis points, `null` when `won` is 0. Two counts through the caller's store: sales `won` with `decided_on` in the days, and those among them with `extras_count` 1 or more. TFIG2 shows it; an undone sale is in neither.
- **Q52.1614 Rights and layer.** Everybody of the module's starting roles reads extras; only admins create, change or delete them; the sales leader may be given it by a rule. The layer brings the type, its tag, the list (name, kind, price, "fits", active; filter by class through the search text) and a page. The assistant may read `forSale` and propose a line; its row stands in `packages/server/src/assistant/rules/sales.ts`.
- **Q52.1615 Screen.** Sheet "add an extra" and the list (screen 6): search, kind, the reason under each name, "not sure: the year is missing", quantity, add several at once; cost only with the right. The form has a field per language, and for "fits" the classes of the packs as a choice, makers, models, years, measure, with a line that says in words what it means and a unit to try it on.

## Questions answered

- **Q52.1616 Guarantees as sums at risk?** No. A guarantee here is something sold. What it covers and what claims cost is not ours.
- **Q52.1617 An extra and a product, why two?** A product is what is invoiced and stocked. An extra says to which unit it may be offered. An extra needs no product.
- **Q52.1618 An extra taken out of the offer after sending?** A new version; its line key is told as removed (TSAL2).
- **Q52.1619 Two units, one extra for each?** Two lines or quantity 2; the text may name the unit.
- **Q52.1620 The module `unit` is off?** The list works; only extras that fit everything are offered.
- **Q52.1621 The company's industry changes?** A class the packs no longer have stays in `fits` and fits nobody new; the hook refuses it only when `fits` is changed.
- **Q52.1622 Another currency than the offer's?** The extra is listed with its price; on the line the asked price is empty and the seller types one (TSAL2, Q52.211).
- **Q52.1623 The feature is off?** `forSale` is refused, the list is hidden, lines that exist stay and can be sent and invoiced.
- **Q52.1624 Deleting an extra that was sold?** Refused by the reference; `active` off is the way.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`. KSAL13 has no case here: an extra holds nothing about a person.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL4 (extras) | adding extras to an offer and the nightly count stopped after each write and run again: all or nothing, the count equal to one made at once | `--only KSAL4` |
| KSAL5 (extras) | 0 costs of an extra or of its product, and 0 `extras_margin`, in the 14 ways out for a seller without the right, `forSale`, list, import file and history among them | `--only KSAL5` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `sales.extras` is on. Then admins have a list "Extras" and sellers a button "add an extra" on an offer.

## Independent review

**Opus, high**; the step with the cost **fable, high**. Look for: the cost of a product or an extra seen by a seller through `forSale`, sorting, search, an import's file of errors, the margin before and after a line is added; a unit's hidden year or usage told by `because`; a list of 5,000 extras with 50 models each; the order telling another branch's sales.

## Frozen clauses changed

None. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/sales/src/fits.ts`, `packages/server/src/sales/extras/**`, `packages/records/src/model/typed-tables/sales-extras.ts`, `packages/blocks/src/blocks/sales/extra*`, the objects of the extra in `templates/modules/sales/objects/`, migrations 5220 to 5223 (5222, 5223 stay free), tables `rt_sale_extra`, `sale_extra_ranks`, type `sales_extra`, key `sales.extras` (all new). Shared, a few lines each: `packages/server/src/sales/ports.ts`, the registration of a part of `sales.nightly`, `packages/api-contract/src/schemas/sales.ts`.

## Out of scope

Stock of accessories (part 16), buying them, planning the work that fits them (part 54), the shop (TWS10), claims under a guarantee, the page with figures per seller (TFIG2), sets that depend on each other (configurator, TFIN4).

## Decisions taken by default

- `fits` and the two translations are JSON kept in text fields and checked by the table's hook, because records have no field type for JSON or language maps.
- `price_with_tax` stands beside the price: shops think with tax, products are without.
- The order comes from a small table counted at night, not from a count at each opening. It is not in design section 4; its kind is `transient`, a restore makes it anew the next night.
- A missing fact is "not sure" and is shown, not hidden: most units lack a field somewhere.
- `kind` of an extra is only for finding it.

## Early starts

S01 needs nothing but `packages/sales`. S02 can be built with `composeStack(['sales'])` once T15D and TIP8 are in `main`. Nothing merges before TSAL2 is in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL16S01 | Does it fit, pure | `fits.ts`: schema, `fitsUnit`, reasons | every member alone and together; bounds; a missing fact beside a "no"; accents and case; empty | sonnet, medium | opus, high | Q52.1602, Q52.1604 |
| TSAL16S02 | Table, hook, layer | 5220, `typed-tables/sales-extras.ts`, `hook.ts`, type, roles, list | by form, import and API: each refusal; the 5,001st; a class that went; `module-layers`; with and without `product`; a seller cannot change one | opus, high | opus, high | Q52.1601 to Q52.1603, Q52.1614, Q52.1617, Q52.1621, Q52.1624 |
| TSAL16S03 | What fits this sale | 5221, `sales.extras.forSale`, the nightly count | two units; no unit; hidden year; search; none with each reason; 5,000 extras within 300 ms for 95 of 100; count run twice; other company | opus, high | opus, high | Q52.1605 to Q52.1607, Q52.1620, Q52.1623 |
| TSAL16S04 | On the offer, with its cost | the source of a line, warning, cost, `extra_retired` | product with and without cost; price with tax; languages; other currency; changed after sending; raw answers without the right to costs | opus, high | fable, high | Q52.1608 to Q52.1611, Q52.1616, Q52.1618, Q52.1619, Q52.1622 |
| TSAL16S05 | Extras of a sale, share per seller | the three figures in `totals`, `attachRates` | 200 random sales against a slow count; undone and lost; a branch that is hidden; unknown cost | opus, high | opus, high | Q52.1612, Q52.1613 |
| TSAL16S06 | Screen: extras | screen 6 of design section 16 | component tests of every state; `e2e/sales-extras.spec.ts` (new): an admin makes one, a seller adds two on a phone; both directions of text; keyboard only | opus, high | opus, high | Q52.1615 |
| TSAL16S07 | Measuring | KSAL4 and KSAL5 of the extras in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL16S08 | Acceptance and documents | ARCHITECTURE, pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/sales/` | opus, high | opus, high | all |
| TSAL16S09 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. For a boat of a class the seller sees the extras of that class, maker and year with the reason, and not those of a car (09.04).
2. The extra most often sold with this class stands first after the nightly count (09.04).
3. An extra with a product takes its cost from the product; the margin of the offer holds it, and a seller without the right sees neither (09.04).
4. A sale without a unit is offered the extras that fit everything.
5. For three sellers the share of won sales with an extra equals a count by hand (22.05).
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5220 and 5221 run; no variable is needed; nothing changes until `sales.extras` is on.
