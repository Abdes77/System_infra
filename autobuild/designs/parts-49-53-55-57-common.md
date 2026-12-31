# Common ground of the designs of parts 49, 53, 55 and 57

Written by the design session so that four designers, working at the same time, decided the same thing. Where a design (`docs/design/part-49.md`, `part-53.md`, `part-55.md`, `part-57.md`) says otherwise, the design wins. Section A is also what part 54 assumes, and what the design of part 48 can answer yes or no.

## A. What we use of part 48

Part 48 is designed (`docs/design/part-48.md`; sections 10 and 14 are the interface and win over this page). The assumptions A48-1 to A48-8 that stood here were all answered yes, three of them with a change. In short:

- **The unit** (A48-1 to A48-3): a record of type `unit`, read and written through the record store; side facts (identifiers, holdings, costs, sale periods) only through `packages/server/src/units/`. Whose it is stands in `holding` (`own`, `consigned`, `customer`, `stored`, `none`). An ordered unit is `own` from the day of the order; **in stock means `own` and `received_on` set**, and age counts from `received_on`. The branch field is `branch`.
- **Money of a unit** (A48-4): `addUnitCost` with `{ amount, currency }` and, when known, `holdingId`; `reverseUnitCost` takes a whole cost back. Only `setUnitPurchaseCost` writes the real purchase cost, and buying is its registered owner. A hidden price is absent, no price is `null`; an absent one is never added up as zero.
- **A module** (A48-7): `templates/modules/<key>/` with `module.json`. Ours: `buying`, `billing` (pages of TRNT2, TRNT6, TFIN6, TFIN9 and the bank pages of TFIN11; the first to merge makes the file), `sale_money`, `rental` (requires `billing`), `storage`, `figures`. Role and other keys are unique per kind over all layers. The pack names the modules; the plan and staff decide the feature keys, which start off.
- **The section of a pack** (A48-5): schema and neutral value in `packages/industry-packs/src/sections/<key>.ts`, read with `packSection(ctx, key, { classKey })`: the pack the class comes from, else the neutral value. No price, rate, formula, server address, right or feature key. Starting values count only after a person accepts them in the settings.
- **Words** (A48-6): `$t(words:<word>.<form>)`; a module's own words in `packages/industry-packs/src/words/<module>.ts`.
- **Suppliers** (A48-8): part 48 names the purposes; our adapters follow their own interface with a stand-in.
- **Panels**: a block on another module's page is registered for a place, and is absent, not empty, for who may not see it. Nobody edits another module's page.
- **Several units in one change**: `lockIdentifiers`, then `lockUnits`, before the first write; a module's own rows come before both (a consignment, then purchases by id).

Each design reaches part 48 through one port file.

## B. Who owns what, where the four parts touch

| Subject | Owner | The others |
| --- | --- | --- |
| Money taken in advance (deposit, advance, a rental deposit held and paid back) and its use on a final bill | TFIN6 | TRNT3, TBUY3 call it |
| Paying an invoice by link or code | TFIN10 | |
| Payouts through a provider | TFIN14 | TBUY3's payout to a private seller is a T17I supplier bill and payment; the provider only carries it out, if switched on |
| Invoices, drafts and payments written inside another module's change | T15Q (drafts), TFIN13 (the rest), T17I (supplier side) | everyone calls them |
| One stop for a module for all tenants | TBUY6 | everyone connects |
| Cost of a sold unit in the ledger | TFIN12 | |
| Tax on the margin (which units qualify, the calculation, the invoice text) | TFIN5 | TBUY records what it needs at purchase (who sold it, with or without deductible tax) through the interface TFIN5 states |
| Recurring billing engine: periods, one draft invoice per period and never two | TRNT2, written neutrally (an agreement with billing lines) | TRNT1 and TRNT5 use it |
| Buying calculation, purchase case, taking a unit in part payment | TBUY1, TBUY3 | TSAL2's offer shows it; TFIG2 reads it |
| Market value, comparable units, public statistic adapters | TBUY2 (value), TFIG9 (statistic) | |
| Financing calculator | TFIN1 (a pure package, no I/O) | TSAL2, website |
| Figures over all of it | TFIG2, TFIG3 | read only through the record store and the owning module's own query functions; no part 57 table holds a second copy of truth |

Invoices, credit notes, payments, tax, supplier bills, purchase orders, stock moves, journal entries: always the interfaces of T15*, T16*, T17*, T18*. Never a second path.

## C. Rules that are easy to miss

- Migration numbers: part 49 uses 4900 to 4999, 53 uses 5300 to 5399, 55 uses 5500 to 5599, 57 uses 5700 to 5799. A migration never depends on a migration of a part with a higher number (so part 49 may not have a foreign key to a table of part 52 or 53: keep ids and resolve through functions; part 55 may refer to 50, 52, 53, 54). Say per track which numbers it may use, without overlap between tracks.
- Neutral words in code, data, feature keys, procedure names. No word of one trade (car, boat, tyre, registration plate, workshop) outside a pack or an example.
- Two examples of companies in every design: one that sells units and one that is not a dealer at all (say which features work without the unit record).
- New feature keys start off; an outside supplier's feature stays off until contract and key exist; each supplier has an adapter with a stand-in; what the owner must do goes to HUMAN_TODO lines.
- COORDINATION section 15: a measured KPI for each of: 5,000 tenants; a job killed half-way or run twice; cost to normal pages (nothing); switching off for one tenant and for all without a deployment.
- Moving money, tenant isolation, sign-in and permissions: name the steps whose independent review runs on Fable (COORDINATION section 13).
- Screens: every track builds its own (the owner's order 79 of 23 December 2026).
- What the assistant (part 46) may do: every procedure is an action with a class; name the class for each (see docs/design/part-46.md).
- An account that does not pay: every job names `account: 'waits'` or `'records'` (TBUY6; design 49, 4.6). A job that starts something of its own writes, sends and ends nothing for an account that is read-only, restricted or shut, and takes it up when the account is open; only a job that records what happened outside goes on.
- Never a typed tax rate. Money in minor units with currency. UTC times, and calendar dates in the legal entity's time zone where a day matters (billing periods!).
- Catalog hold: no track of parts 49 to 57 starts before TIP2 and TIP8 are in main or in the lane as code. A track or steps that truly need nothing of part 48 are named, but stay held until the chain lifts it.
