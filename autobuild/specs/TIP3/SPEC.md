# Spec of track TIP3: costs, price, sales and equipment of a unit

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections D21, D22, D24, 3.2, 4.4, 10.2, 10.6 and 12.1 (screens 4 and 5) of it.** 

Step ids are `TIP3S01` and so on. Migrations: tenant `4820` to `4829`. Branch `claude/final-build-tip3`.
Needs: TIP2, TIP14 (for its two panels only, from step 13). TFIG7, TBUY1, TWRK5, TRNT4 and TFIN12 wait for its functions: they are built and pushed before the screens.

## Where the track starts

- The columns are in `rt_unit` (TIP2); nothing writes them.
- Rates: `platform.fx_rates` and the reader of `packages/server/src/money`; `packages/money` for whole minor units.
- Tags hide a field on every path of the record store (T12D); the side table `unit_costs` is not on those paths, so each path here goes through `readUnitSides`.
- `packages/server/src/invoicing` is chain C's: no import; the tax reader is an interface (design 10.6).

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.
- **Screens**: from design section 12 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard and screen reader (WCAG 2.2 AA), with `start` and `end`, texts from the catalog in English and `ar-XB`, one browser test per screen and a scan in both directions. Rights come from the server's `can`; the screen works out none. The shell, the menu's code and the tokens are not changed here (design 12.3). Everyday screens are blocks, settings and staff pages are routes. A picture of each finished screen goes on the owner's page (`docs/REQUIREMENTS.md` section 23).

## Requirements

- **Q48.301 Tables.** `4820_unit_money.sql` as design 3.2: insert only, conversion columns once, unique keys, restore kind `restore`.
- **Q48.302 Costs.** `addUnitCost` with every kind, real and expected, negative, repeated by key; `reverseUnitCost` copies rate, day and the negated converted amount; the entry belongs to the holding named (`holdingId`) or that of its day by the rule of design D21, so the costs of an ordered unit, a bill older than the order and one that comes when a customer holds the unit already find theirs; an entry is taken back once, by the index, also by two at once, into the same holding; totals of the present own or consigned holding, else the last such one, in the same transaction under the unit's row lock; event `unit.cost.added` without amount, for jobs of the platform only; no `record.updated` for the cost columns.
- **Q48.303 Currencies.** Converted once, by the day's rate, to the currency of the **holding's** legal entity, whatever `legalEntityId` says (who bore the cost); an entry and its taking back get one rate; a unit that passes to another of the company's own entities begins again at zero (design D21); without a rate the entry stands, `cost_incomplete`, and the job `units.cost.rates` completes it.
- **Q48.304 Price.** Any change of `asked_price`, by whatever way, writes a price row and `asked_price_changed_on` (hook); `units.price.set` with a reason.
- **Q48.305 Sales.** `openSalePeriod`, `closeSalePeriod`, `unitSales`; moving to and from `for_sale` by hand opens and closes a period, so the figures are right without part 52; a unit can be for sale and sold before it came, its period has the own holding of the order; a sale that falls through (`back`) marks the period `undone_at` and empties the sale on the unit; so does `receiveUnit` with `undoesSale`, for the sale it names, with the holder's change undone too (`sale_not_last`, `internal_sale`), and afterwards costs, margin and stock are as if it had never been sold; `setSalePrice` after a part credit, the whole price that is left, with `was` compared under the lock (`price_changed`: two credits at once never lose one), repeatable, the old one kept; `sale_price`, `sold_on`, `sold_internally`, `days_held` (from the later of acquired and received); event `unit.sale.changed`.
- **Q48.306 Margin.** `unitMargin`: net price less costs **of the one holding the sale period belongs to**, so far and expected; right for a unit sold before it came, one bought back, and after a sale undone; a price in another currency by the rate of `sold_on`, without one `incomplete` and no figure; `registerSaleNet` in the order of `SALE_NET_ORDER` (design D22), whatever loads first; a reader that fails ends it, and `tax_open` also while a scheme before the answering one has no reader, but for an answer from the posted invoice of this sale; without an answer `scheme: null` and "tax not yet taken off"; a cost without a rate says so.
- **Q48.307 Who sees costs.** `canSeeUnitCosts`; entries, totals, margin, prices, sales, history, export, totals over many, search, workflows, webhooks, PDFs, AI and events show nothing to a role from whom the mirrored field is hidden, by a rule or a tag, not even that entries exist; a hidden member is absent and a missing one `null`, by the rules of design 10.2, and `unitMargin` is `null` when a price it needs is hidden; a read-only tag sees and cannot add.
- **Q48.313 The sale price by a person** (asked by part 53, 4.6, after its review of 25 December 2026). `units.salePrice.set` `{ unitId, price, was, reason, commandId }`: `setSalePrice` for a person with `update` on the unit and `sale_price` writable, the person as `source`, a reason required; only for a sold period that is not undone; zero and another currency refused; `was` compared under the unit's lock (`price_changed`); the old price stays in `unit_prices`, `unit.sale.changed` is raised; the same `commandId` again changes nothing. Up as well as down, because it sets right what an invoice bills. Tests: lowered after a credit; `was` stale while a module lowers it at the same moment: one of the two wins and the other reads again, never both taken off; no right, a hidden price, a unit of another tenant; an undone period; the row in the matrix of Q48.309.
- **Q48.308 Equipment.** Whole list saved at once with the expected version; paste: one line or comma list to entries, known items by the pack's names in either language, others as text; sets per class and branch; the source is kept.
- **Q48.311 Purchase cost of existing stock.** `bringInUnits` and the import get the column *purchase cost* with its currency (design D26): kind `purchase`, day acquired and its rate, key from the unit, only for who sees and may write costs; a file with 10,000 rows twice gives each cost once.
- **Q48.312 One purchase cost.** `setUnitPurchaseCost`, `registerPurchaseOwner`, `units.purchase.set` as design D21: one per holding, replaced and never added, under the lock of the unit; `addUnitCost`, `units.cost.add` and `units.cost.reverse` refuse the kind (but expected ones); a person is refused while the owner is on; what an import brought is replaced by the owner, and an import is refused on a holding that has an entry of the kind (`purchase_exists`); the check `purchase-callers` with its fixture. Tested with a pretended owner: 8 writers, person, import and owner in every order, the owner switched on and off: never two.
- **Q48.309 Procedures.** The rows of design 4.4 marked TIP3. By hand a cost on a holding that is over needs the holding named and an open period (`holding_needed`, `period_locked`, design D21).
- **Q48.310 Screens.** 4 and 5 of design 12.1 as panels `money` and `equipment`; the settings page of sets.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP7: totals that differ from the sum, taking back on days with other rates and twice at once, units ordered and sold before they came, and buy-backs with older bills included; amounts seen without the right | 0; 0 | `node tools/kpi/industry.mjs --only KIP7 --gate` |
| K1, K2 | 0 leaks; all right | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Companies with `units.money` see costs, price and equipment on the unit's page.

## Frozen clauses changed

`docs/contracts/tenancy.md` 1.4 (no `DELETE` on `unit_costs`, `unit_prices`, `unit_sale_periods`; no `UPDATE` on `unit_prices`).

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/units-money.spec.ts` | 30 s |
| `e2e/units-equipment.spec.ts` | 15 s |
| `e2e/a11y/units-money.spec.ts` | 15 s |
| Together | 60 s |

## Owns, and shared files

`packages/server/src/units/{costs,prices,sales,margin,equipment}.ts`, panels `money` and `equipment`, catalog `units.money`, `units.equipment`.

## Out of scope

Tax itself, bills and bookings (parts 15, 17, 18, 53), the buying calculation (TBUY1), extras sold with a unit (part 52).

## Decisions taken by default

- The purchase price is a cost of kind `purchase`.
- A cost dated after the unit was sold goes to the holding it was sold from.
- A bill in another company's currency is converted; both amounts are kept.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP3S01 | Tables | build | `4820`, guards | Opus, high | Opus, high | 301 |
| TIP3S02 | Costs and totals | build | `addUnitCost`, taking back, holdings | Opus, high | Opus, high | 302 |
| TIP3S03 | Currencies and the job | build | with its isolation case | Opus, high | Opus, high | 303 |
| TIP3S04 | Price | build | hook, history | Sonnet, medium | Opus, high | 304 |
| TIP3S05 | Sale periods | build | functions, by hand, events; `to: null` ends one | Opus, high | Opus, high | 305 |
| TIP3S06 | A sale undone and a price lowered | build | `back`, `undoesSale`, `setSalePrice`, `units.salePrice.set`; two at once; costs, margin and stock as before the sale | Opus, high | Opus, high | 305 313 |
| TIP3S07 | Margin and the tax reader | build | `unitMargin`, `registerSaleNet`, stand-in reader | Opus, high | Opus, high | 306 |
| TIP3S08 | `unitCostEntries`, `unitSales`, rights | build | every path of 307 asks | Opus, high | Opus, high | 307 302 305 |
| TIP3S09 | One purchase cost, and that of existing stock | build | owner, replacing; column of the import, rights, rates of old days | Opus, high | Opus, high | 311 312 |
| TIP3S10 | Procedures of money | build | matrix, classes | Opus, high | Opus, high | 309 |
| TIP3S11 | Attacks | test | K1 case 6 over every path, 8 writers | Opus, high | Opus, high | 307 |
| TIP3S12 | Independent review: money and rights | review | design section 5, "TIP3" | - | Fable, high | 302 303 306 307 312 |
| TIP3S13 | Panel of costs and price | ui | screen 4 | Opus, high | Opus, high | 310 |
| TIP3S14 | Equipment: server | build | paste, sets | Sonnet, medium | Opus, high | 308 309 |
| TIP3S15 | Equipment: panel and settings | ui | screen 5 | Opus, high | Opus, high | 308 310 |
| TIP3S16 | Browser tests and scans | test | `e2e/units-money.spec.ts` | Sonnet, medium | Opus, high | 310 |
| TIP3S17 | Measuring | test | KIP7; list with totals at 1,000,000 units | Sonnet, medium | Opus, high | 302 307 |
| TIP3S18 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | all |
