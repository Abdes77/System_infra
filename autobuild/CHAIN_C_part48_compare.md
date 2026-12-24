# Do chain C's designs of parts 49, 53, 55, 57 fit part 48 (sections 1, 2, 3, 10)?

**Verdict.** Yes: all four designs fit; no assumption is answered in a way that forces a new design, and nothing collides.
**With these changes:** about 30 mechanical renames, 16 track steps (of 434) whose content changes, 4 catalog files; 24 of chain C's files in all. The added sections in T15Q and T17I stay as they are.
**Before the review** chain C should put 3 points on the board (what a pack section may hold, sections and offered packs, who writes a purchase cost) and ask for 4 clarifications (section 4, points 4 to 7).

Compared: part 48 at `fd02c0c9c` (`docs/design/part-48.md`, sections 1, 2, 3, 10; section 10 is the same at the branch head `5bf5c43db`) against `origin/claude/parts-49-53-55-57-design` at `8ad5d831`. "p49:435" means `docs/design/part-49.md` line 435 on chain C's branch; "TBUY1:26" means `autobuild/specs/TBUY1/SPEC.md` line 26.

## 1. The assumptions

| Id | Chain C assumed | Part 48 answers | Verdict, and what changes |
| --- | --- | --- | --- |
| A48-1 | a unit is a record of type `unit`, only through the record store | yes (D15): typed table `rt_unit`, mapped in full | FITS. Side facts (identifiers, holdings, costs) are read only through `packages/server/src/units/` (D16); the ports already do that |
| A48-2 | class, identifiers, title, state, branch, legal entity, readings, first use, ownership periods | yes (3.2) | FITS. Port details: the measure is `distance`, `hours`, `count` (p53's `marginEligibility` wants `distance_km`, `hours`, `other`: the port maps it); a holder is a contact or a company, which is what p49 D2 needs |
| A48-3 | a unit of somebody else is a `unit`, never own stock | yes (D19): field `holding` | FITS. TRNT4 Q55.81 holds: `for_sale`, `reserved`, `sold` need `own` or `consigned` (3.2) |
| A48-4 | cost entries real and expected, one function writes, can be hidden | yes (D21, D22): `addUnitCost`, tag `unit_cost` | FITS. p53's `canSeeCost(ctx, unitId)` becomes `canSeeUnitCosts(ctx)` inside the port. See open points 3, 4, 5 |
| A48-5 | a module declares its section with a Zod schema; neutral defaults kept in the module | yes, but: the schema file and the neutral value lie in `packages/industry-packs/src/sections/<key>.ts` | FITS WITH A CHANGE. Six section files move there: `buying`, `financing`, `rental`, `storage`, `figures`, `help`. The module keeps a `pack.ts` or `ports/pack.ts` that only calls `packSection(ctx, key)`. Steps: TBUY1S03, TFIN1S08, TRNT1S03, TRNT4S05, TFIG6S03, TFIG5S05, TFIG9S03. See open point 1 |
| A48-6 | built-in texts use words the pack replaces | yes: `$t(words:<word>.<form>)`, forms `one`, `many`, `a`, `the`, `theMany` | FITS WITH A CHANGE in one place: TFIG5 Q57.110 writes `{term:unit}` and `{term:unit.plural}`. New for all: a module's own words (maker, rental, stored goods …) are one file `packages/industry-packs/src/words/<module>.ts` with English and Swedish forms; no word directly after "a", "an", "the" in a catalog text |
| A48-7 | the pack says which modules are on; keys decide and start off | yes (D12): the pack pins the module's layer; plan and staff decide the keys | FITS. Wording only: p49:434 says "the pack may switch the seven keys on"; a pack holds no feature key (D11) |
| A48-8 | TIP7's registry of suppliers; our adapters do not wait | yes: section `suppliers`, purposes `market_value`, `lender`, `cover`, `maker`, `statistics` are named (10.4) | FITS |
| A48-49-1 | how a module's types reach a workspace; our files lie in `templates/modules/buying/objects/` | a pinned layer per module, plus `module.json` (10.3) | FITS WITH A CHANGE: the folder is right; `module.json` is new (TBUY1S03) |
| A48-49-2 | `receiveUnit(c, …)` with a given id; `findUnits`; the same lock for units made by hand | yes | FITS WITH A CHANGE: the lock is part 48's `lockIdentifiers` (by kind and normalised value), and `receiveUnit` runs in the caller's change, so D10's two halves become one (TBUY1S08, TBUY5S05) |
| A48-49-3 | periods on sale, sale price with tax, sold between own entities, an event | yes: `unitSales`, event `unit.sale.changed` | FITS. `buying_examples.period_no` (p49 3.2) has no counterpart: a period has an id, no number. See open point 4 |
| A48-49-4 | the type is known by the key `unit` | yes: `unitType(schema)` | FITS |
| A48-53-1 | a template `templates/<name>` can be applied beside the first one; ours is `templates/sale-money` | a pinned module layer; the folder becomes `templates/modules/sale_money` | FITS WITH A CHANGE: 7 places renamed, `module.json` new (TFIN2S03) |
| A48-53-2 | the change of owner is one function that takes other writes in its transaction | yes: `changeUnitHolder(c, …)`; `receiveUnit(c, …)` too | FITS |
| A48-53-3 | an event per cost entry; the entry names its source and the bill line | yes: `unit.cost.added { unitId, costId }`, `source.line`; read with `unitCostEntries` | FITS. The event has no amount; TFIN12's job reads the entry. See open point 5 |
| A48-55-1 | types in `templates/modules/<module>/objects/` | yes, plus `module.json` | FITS WITH A CHANGE: `module.json` for `rental` (TRNT1S03) and `storage` (TRNT4) |
| A48-55-2 | a pack adds fields to `storage_piece`, `rental_person` | yes, for types listed under `extensible` | FITS WITH A CHANGE: both keys go into `extensible` of their `module.json` |
| A48-55-3 | a filterable field for own or not; `unitHolder`; cost kind `goods` | yes: `holding`, `holder_person`, `holder_company`; `unitHolders` for 200; `goods` exists | FITS |
| A48-55-4 | a function that takes in a unit with a `commandId` | yes: `intakeUnit(ctx, { commandId, … })`, with a commit of its own | FITS |
| A48-55-5 | TIP6 gives the camera reader in `@erp/ui` | yes: `CodeReader`, but in track **TIP10**, which can start today | FITS WITH A CHANGE: 12 mentions of TIP6 become TIP10 |
| A48-57-1 | groupable, indexed `holding`, `acquired_on`, `disposed_on`, `class`, `org_unit`, `legal_entity` | yes, but the key is `branch` | FITS WITH A CHANGE: one place, p57:680. `holding` has a fifth value, `none` |
| A48-57-2 | stored `cost_total`, `cost_expected`, `cost_over`, `days_held`; one tag | yes; of the present or last own holding | FITS |
| A48-57-3 | `unitCostEntries(ctx, unitIds)`, 200 ids, with the source | yes | FITS; the entry's members are not written down (open point 4) |
| A48-57-4 | what `figures` and `help` hold | yes, part 57 writes both schemas | FITS WITH A CHANGE (the place of the files, as A48-5). `dayCost`: open point 1 |
| A48-57-5 | stored, indexed `asked_price`, `asked_price_changed_on` | yes | FITS |

Two things part 48 decides that no assumption covered:

- **D24 and 10.5: nobody edits the unit's page.** Four of chain C's blocks are put "on the unit" and must be registered with `registerRecordPanel` instead: `storage.set` (TRNT7S01), `storage.fit` (TRNT5S13), `invoicing.margin` (TFIN5S11), the tab "Outcome of one unit" (TFIG2S09).
- **10.6 asks TFIN5 for a reader** `saleNet(ctx, { unitId, gross, onDate })` → `{ net, scheme } | null`, registered with `registerSaleNet(scheme, reader)`. p53 10.1 offers `marginPreview(ctx, { unitId, salePrice })` with another shape. TFIN5 gets one more requirement.

## 2. The four checks

**(a) How a module's types come into a workspace.** Chain C never copies types: every design keeps them once, as template objects with fixed ids, and left the way in to part 48. That is the fork part 48 chose. Paths found, and what each becomes:

| Path in chain C | Where | Becomes |
| --- | --- | --- |
| `templates/sale-money` | p53:45, p53:339, p53:919; TFIN2:22, TFIN2:70; TFIN8:21 | `templates/modules/sale_money/objects/` + `module.json` (rank 55) |
| "the module's template `sale-money`" | p53:684 | the module layer `sale_money` |
| `templates/modules/buying/objects/` | p49:435; TBUY1:26 | stays; + `module.json` (rank 20) |
| `templates/modules/rental/objects/` (also `pages.json`) | p55:594; TRNT1:27, TRNT1:85 | stays; + `module.json` (rank 60) |
| `templates/modules/storage/objects/` | TRNT4:46, TRNT5:27, TRNT7:16 | stays; + `module.json` (rank 70) |
| `templates/modules/figures/objects/` (`results`, `work`, `advice`, `targets`, `stock`, `group`, `market`) | p57:540; TFIG2:87, TFIG3:78, TFIG4:83, TFIG6:99, TFIG7:82, TFIG8:81, TFIG9:78 | stays; + `module.json` (rank 90) |
| `templates/modules/figures/objects/unit_outcome.json` | TFIG2:88 | goes: a registered panel, no template object |
| pack schema "in the module": `rental/pack.ts`, `storage/pack.ts` | p55:475, p55:592; TRNT4:30, TRNT4:102 | `packages/industry-packs/src/sections/rental.ts`, `storage.ts`; the module file only reads |
| `ports/pack.ts` holding a schema or defaults | TFIN1:95; TFIG6:125; TFIG9:96; TFIG5:110 | sections `financing`, `figures`, `help` in `packages/industry-packs/src/sections/`; the port reads |
| pack section `buying` | p49:433 | `packages/industry-packs/src/sections/buying.ts` |
| `templates/crm/objects/` | T15Q:13 (text that was there before) | no change |

Code folders keep their names (`packages/server/src/sale-money/`, `typed-tables/sale-money.ts`, `tools/kpi/sale-money.mjs`): part 48 renames only the template folder.

What `module.json` asks of each module that chain C has not written anywhere: a role marked `for: 'admins'` (p49:338 says "`admin` all", but a layer cannot change the base's role `admin`, D5); role objects without `grants`; `requires` or `when` for everything that points at `unit` (p49 and p53 say they work without units, so their `unit_id` fields go under `when`, and such a column on a typed table is marked `optional: true`); `extensible`; the feature keys. Tests use `composeStack([...])` until TIP8 is merged (TRNT1:27 says "a test workspace that has them").

**(b) The branch field.** `org_unit` as the key of the unit's branch field stands in exactly one place: p57:680 (A48-57-1). TFIG7:90 already says "branch". Every other `orgUnit` or `orgUnitId` is a parameter of chain C's own procedures or the event `unit.received { unitId, classKey, orgUnitId }`, which part 48 keeps with that name (p49:110, p49:436, p57:407, p57:410, TFIG3:28). No change there.

**(c) Collisions.** None.

- Migrations: part 48 has 4800 to 4899; chain C has 4900 to 4999, 5300 to 5399, 5500 to 5599, 5700 to 5799. No number of 48xx appears in chain C's files.
- Tables: part 48's are `rt_unit`, `unit_identifiers`, `unit_holdings`, `unit_readings`, `unit_moves`, `unit_states`, `unit_costs`, `unit_prices`, `unit_sale_periods`, `unit_equipment`, `unit_equipment_sets`, `unit_lookups`, `unit_holds`, `supplier_bindings`, `industry_state`, `industry_changes`. Chain C's nearest are `unit_stock_state`, `unit_stock_moves`, `unit_purchase_facts` (p53 section 3): other names, but easy to mix up with `unit_states` and `unit_moves`.
- Record types: part 48 defines only `unit`. Chain C defines none with that key.
- Events: part 48 owns `unit.received`, `unit.state.changed`, `unit.holder.changed`, `unit.branch.changed`, `unit.reading.added`, `unit.cost.added`, `unit.price.changed`, `unit.sale.changed`, `unit.hold.*`. Chain C raises `unit.stock.moved` (p53:647): not the same name, but inside part 48's prefix. A rename to `unitStock.moved` would match its procedures `unitStock.*`.
- Procedures and feature keys (named only in part 48's section 4.4 at the branch head, outside the four sections): `units.*`, `industry.*`, `packs.*`, `signupLinks.*`; keys `industry.packs`, `units.core`, `units.money`, `units.suppliers`, `units.papers`. Chain C uses none of them.
- Names that sound alike but live elsewhere: the ledger source `unit_stock` (p53) and the role `unit_stock` (part 48 D5); the country pack's section `buying` (p49 D17, TBUY4:12) and the industry pack's section `buying`.

**(d) Part 48's interface under another name or shape in chain C.**

| Chain C | Part 48 | Who absorbs it |
| --- | --- | --- |
| `receiveUnit(c, { …, holder: 'own' \| party, … })` (p49:436) | `holder: 'own' \| { kind: 'consigned' \| 'customer' \| 'stored'; party }`; `onDate?`; answers `{ unitId, repeated, returned }` | `buying/ports/unit.ts` |
| own advisory lock on tenant and normalised identifier; normalising "upper case, no spaces and hyphens" (p49:109, TBUY1:35, TBUY1:91) | `lockIdentifiers(tx, [{ kind, value }])`; upper case, letters and digits only | step content: TBUY1S08, TBUY5S05. The case has no kind (`rt_buying_case.identifier`): the port takes the kind of the class's main identifier |
| refusals `already_ours`, `on_consignment` (TBUY1:35) | `already_ours`, `identifier_taken` | port |
| `canSeeCost(ctx, unitId)` (p53:914) | `canSeeUnitCosts(ctx)` | port |
| `marginPreview(ctx, { unitId, salePrice })` (p53 10.1) | `saleNet(ctx, { unitId, gross, onDate })` registered with `registerSaleNet` | new requirement in TFIN5 |
| amounts as `{ amount, currency }` (p53 10.1) | `addUnitCost` takes `amount: { minor, currency }`; `Money` is `{ amount, currency }` | port; open point 4 |
| fit facts `brand` (p53:293) | field `maker` | port |
| "a class with `storage` in the pack" (TRNT4:27) | a class with `storable` (section 4.1 at the branch head) | port |
| `{term:unit}` (TFIG5:32) | `$t(words:unit.one)`, `wordsOf(ctx, language)` | step content: TFIG5S05 |
| "which role template belongs to which audience" in `help` (p57:686, TFIG5:95) | the pack has `roleSets` (D5) | the schema of `help` names role sets |
| blocks put on the unit's page | `registerRecordPanel({ typeKey: 'unit', key, feature, labelKey, order, Component })` | step content, 4 steps |
| camera reader of TIP6 | `CodeReader` of TIP10 | rename |

## 3. Edits per file

Mechanical = a rename or a sentence brought up to date. Content = a step builds something else.

**`docs/design/part-49.md`** (4 edits)
- Mechanical: the table at lines 431 to 438 gets the answers; line 434 "the pack may switch the seven keys on" becomes "the pack pins the module; the plan and staff decide the keys".
- Content: D10 (lines 106 to 110): the lock is `lockIdentifiers`; `receiveUnit` is called inside `takeIn`'s change; the job `buying.intake` stays as the safety net.
- Content: section 5, line 338: "`admin` all" becomes a role of the module marked `for: 'admins'`.
- Content: A48-5 row: the schema of `buying` lies in `packages/industry-packs/src/sections/buying.ts`.

**`docs/design/part-53.md`** (7 edits)
- Mechanical: lines 45, 339, 684, 919: `templates/sale-money` → `templates/modules/sale_money`; lines 911 to 922 get the answers.
- Content: 10.1 gains the reader `saleNet` for part 48's margin; the row of TFIN5S11 (line 700): `invoicing.margin` on the unit is a registered panel.

**`docs/design/part-55.md`** (9 edits)
- Mechanical: TIP6 → TIP10 at lines 35, 529, 530, 534, 598 (twice); lines 592 to 598 get the answers.
- Content: line 475 and 592: schemas of `rental` and `storage` in `packages/industry-packs/src/sections/`; line 526: `storage.set` is a registered panel; line 535: `storage.fit` on the unit is a registered panel.
- Lines 640 to 642 (who is held until what): see open point 8.

**`docs/design/part-57.md`** (5 edits)
- Mechanical: line 680 `org_unit` → `branch`, and `holding` has five values; lines 669 to 686 get the answers.
- Content: line 555 and line 540: the outcome of one unit is a registered panel, not a template object; line 673: the place of the two schemas; line 745 "TFIG6 needs nothing of part 48" no longer holds for its pages (module layer) and its section file.

**`autobuild/designs/parts-49-53-55-57-common.md`** (1): section A gets the answers, the form of a word, the place of a section file, and TIP8, TIP9, TIP10 in the hold line of section C.

**Specs, content of steps (16 steps in 14 files; TBUY3 has a mechanical line only)**
- `TBUY1`: S03 (Q49.3) adds `module.json`, the role for admins, `when` for `unit`, the section and words files; S08 (Q49.12) uses `lockIdentifiers` and `receiveUnit` in the same change, and `changeUnitHolder(c, { to: null })` in `undoIntake`. Lines 68, 90, 91 are brought up to date (mechanical).
- `TBUY5`: S05 (Q49.85) `createUnits` takes `lockIdentifiers`.
- `TFIN1`: S08 the section `financing` lies in `packages/industry-packs`.
- `TFIN2`: S03 (Q53.21) new path and `module.json` for `sale_money`; lines 22 and 70 renamed.
- `TFIN5`: one step (S06, where the preview is built) registers `saleNet`; S11 registers the panel.
- `TFIN8`: S01 (Q53.70) new path; the portal role is open point 6.
- `TRNT1`: S03 (Q55.31) `module.json` for `rental` with `extensible: ['rental_person']`, tests through `composeStack`; the section `rental`.
- `TRNT4`: S05 (Q55.82) the section `storage` lies in `packages/industry-packs`; `module.json` for `storage` with `extensible: ['storage_piece']` (no step names it yet: S02 or S06). TIP6 → TIP10 at lines 4, 17, 98.
- `TRNT5`: S13 (Q55.124) registers `storage.fit` as a panel of the unit.
- `TRNT7`: S01 (Q55.125) registers `storage.set` as a panel; TIP6 → TIP10 at lines 3, 17.
- `TFIG2`: S09 (Q57.47, line 88) registers the panel and drops `unit_outcome.json`.
- `TFIG5`: S05 (Q57.110) `$t(words:…)` and `wordsOf`; the section `help`.
- `TFIG6`: S03 the section `figures`; `module.json` for `figures` in its first step that writes a page (S12 or S14; no step names it yet). Lines 13 and 114 brought up to date.
- `TFIG9`: S03 the series are part of the section `figures`.
- `TBUY3`: line 64 only (mechanical: A48-49-1 is answered).

**Catalogs (4 files): `autobuild/tracks/part-49.json`, `part-53.json`, `part-55.json`, `part-57.json`.** Part 48 says at its branch head (section 11, point 6, outside the four sections): a module with record types needs TIP8 and, when it names units, TIP2; TRNT4 needs TIP10 and not TIP6. So: TBUY1 + TIP8; TFIN2 + TIP8; TRNT1 + TIP8 and TIP2; TRNT4 TIP6 → TIP10; TFIG6 + TIP8 (and TIP1 for its section).

**No edit:** the added sections of `autobuild/specs/T15Q/SPEC.md` and `autobuild/specs/T17I/SPEC.md`; TBUY2, TBUY4, TBUY6, TFIN3, TFIN4, TFIN6, TFIN7, TFIN9 to TFIN14, TRNT2, TRNT3, TRNT6, TFIG1, TFIG3, TFIG4, TFIG7, TFIG8 (unless an open point below turns out against us). `docs/DECISIONS.md` gets new lines, no edits; its line "an advisory lock on tenant and identifier" is replaced by a new one.

**Count.** 24 files. Mechanical: about 30 places in 12 files (7 for the folder, 12 for TIP6, 1 for `org_unit`, 1 wording, 9 answer tables and notes). Content: 16 steps, 18 when the two `module.json` without a step are counted. Catalog: 5 tracks in 4 files.

## 4. Open points for chain A

Where chain C should object or ask before the review. The first three can change a design.

1. **What may a module's section hold?** D11: "It holds no formula, no condition, no code, no address of a server, no right, no feature key, no price, no tax rate". But 10.1 answers A48-5 and A48-57-4 with yes. Our sections hold: links to outside search pages (`buying.searchLinks: { name, url }[]`, p49:433, TBUY2:25); plan templates with a yearly rate and fees (`financing.plans`, p53:915, `PlanTerms` p53:278); money per unit and day (`figures.dayCost`, p57:686). If D11 binds sections, these three move to settings and TBUY2, TFIN1 and TFIG7 change. (TFIG7:32 already says `figures.day_cost` has no default, so `dayCost` can go either way.)
2. **Sections and offered packs.** D13: "One pack is active and gives the words. Others can be *offered*: their classes and fields can be used too". 10.4: `packSection(ctx, key)` gives "the neutral value without a pack or section". Our sections are keyed by class (`buying.profile`, the measurements of `storage`, defaults of `rental`). For the dealer of cars and boats, does a boat get the `storage` and `buying` section of the offered pack `boats`, or only what the active pack `vehicles` says?
3. **Who may write a cost of kind `purchase`?** p49 D24 (line 181): the purchase cost "is written only in `buying/purchases.ts`", and TBUY1:36 has a test that finds no second writer. Part 48 lists `purchase` first among `UnitCostKind`, opens `addUnitCost` to every module, and has `units.cost.add` by hand. With both, one unit can cost twice. Asked: does `units.cost.add` refuse `purchase` while the module `buying` is pinned, or does part 49 accept an entry made by hand?
4. **Four types have no members.** 10.2 names `UnitCostEntry`, `UnitSalePeriod`, `UnitMargin`, `UnitProfile`; neither the design nor TIP9's spec lists what is in them. We need: for an entry the kind, expected or real, date, amount and base amount, source type, id and line, the holding; for a period a stable id or number, end, reason, price with tax, day, internal; and whether a period whose price the reader may not see comes without the price or not at all (TBUY2 must tell "hidden" from "none" to answer `price_hidden`). Also: `addUnitCost` takes `amount: { minor, currency }` while the same section says "`Money` is `{ amount: number; currency: string }`".
5. **Which holding gets a cost?** D21: "A cost belongs to a holding", but `addUnitCost` has a `date` and no holding. A bill that comes after the unit was sold and bought again (TFIN12 `late`, p53:619; a split in TBUY5): the holding of that date, or the present one?
6. **Panels.** (a) D24 says a panel is "type, key, feature, block, order"; 10.5 says `Component` and `needs?`. A block type or a component? Two of ours must be absent for a reader without the right to costs (TFIG2:44, TFIN5:41): is that `needs`? (b) 10.5: "Any module may register panels for its own types too". Our blocks also sit on pages of types that are not ours: `buying.bill_split` on the supplier bill (TBUY5S07), `invoicing.margin` on the invoice, `advances.panel` on a sale, rental, job or invoice (p53:701), `storage.fit` on an offer. Who puts `module_panels` on those pages?
7. **Roles in `module.json`.** Only `for: 'admins'` and `for: 'choose'` are shown. TFIN8 has a portal role (`incoming_customer`), which is neither. And `pnpm check` "refuses an id used in two layers": must a role's key be unique over all layers too? Ours are short (`finance`, `stock`, `buyer`), part 48's own are `unit_stock`, `unit_viewer`.
8. **Two things chain C must decide itself, with one answer from chain A.** (a) TRNT2 and TRNT6 have a page and a menu line ("Repeating invoices") and are used by rental, storage and companies with neither; the list of ranks in 10.3 has no module for them. An own module needs a rank from chain A; else they go into `sale_money`. Their screen steps (TRNT2S14, TRNT6S06), and those of TFIN6, TFIN9 and TFIG1, need TIP8 although the specs say "None" under part 48. (b) 21 spec headers and `p55:642` hold each track "until the unit record's interface (TIP1, TIP2 …) is in main". D25 says the first interface is `@erp/units` and the pack format, which "start today" (TIP9, TIP1). Which tracks count for order 61 now?
9. **Small.** 10.6 and p49:442 both ask T15D for system writes on a typed table that is no document; TIP2 step 1 and TBUY1S02 would each add it to `packages/records/src/store/documents.ts`. And D8 at `fd02c0c9c` says "Format in section 3.3", which is the company's industry; the branch head says 4.1.

## 5. What was not read or checked

- Nothing under `docs/research/` and no PDF, as asked.
- The 38 specs were searched for every name, path and id above and their step tables were read; they were not read line by line. The four designs were read in the sections on data, permissions, screens, interfaces and assumptions, and searched elsewhere.
- Not read: the four `part-*-review.md` files, `docs/design/part-59-screens-first-cut.md`, the specs of TIP1 to TIP13 (only searched for the four types of open point 4).
- Part 48's sections 4 to 9, 11 and 12 exist only at the branch head and are not part of the reviewed commit; 4.1 to 4.4 and 11 were read for context, and every statement taken from them is marked.
- Step counts (434) are the sums of `steps_estimate` in the four catalog files.
