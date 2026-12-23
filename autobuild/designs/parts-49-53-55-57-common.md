# Common ground of the designs of parts 49, 53, 55 and 57

Written by the design session so that four designers, working at the same time, decided the same thing. Where a design (`docs/design/part-49.md`, `part-53.md`, `part-55.md`, `part-57.md`) says otherwise, the design wins. Section A is also what part 54 assumes, and what the design of part 48 can answer yes or no.

## A. What we assume of part 48 (design not written yet)

Each design has a section "What this part assumes of part 48". Use these ids and this wording for the ones you use, add your own as `A48-<your part>-<n>`, and say for each what in your part changes if part 48 decides otherwise. Reach every one of them through ONE small file of yours (a port: an interface with a test stand-in) so that a different decision of part 48 changes one file.

- A48-1. A unit is a record in the record store of a record type with the neutral key `unit`, keyed by tenant, type and record id like every record; read and written only through the record store and `commitChange`; normal access rules, hidden fields and org units (branch) apply. No second unit table.
- A48-2. A unit has a class (a value from the industry pack: `classKey`), identifiers (several, each with a kind), a title, a life-cycle state from a neutral list with the pack's words over it, a branch, a legal entity (T14F), usage readings (amount and a measure named by the pack: distance, hours, none), a year or date of first use, and ownership periods (who owned it from when to when; the company itself or a contact).
- A48-3. A unit the company does not own (a customer's unit, consignment, stored goods) is still a `unit` record; the ownership period says whose it is, and it never counts as own stock.
- A48-4. TIP3 gives a unit's money: cost entries (kind, amount in minor units with currency, legal entity, date, source document type and id, idempotency key), expected cost entries beside real ones, the asked price with its history, and one margin calculation. Other parts add cost entries through one server function of TIP3, never by writing its table. Cost and margin are fields that can be hidden per role.
- A48-5. An industry pack is versioned, validated data. A module declares its own named section of the pack with a Zod schema (for example `financing`, `rental`, `storage`, `figures`, `help`); the pack registry validates it at load and a company reads the section resolved for its pack and version. No pack chosen, or a section left out: the module works with neutral defaults kept in the module.
- A48-6. Built-in texts use terms: a catalog key whose word (singular, plural, language map) the pack may replace; the module's own default is the neutral word (unit, seller, buyer, rental, stored goods).
- A48-7. The pack says which modules are on by default; the feature keys of the module still decide, and still start off.
- A48-8. TIP7 gives the registry in which the pack names which outside supplier serves a purpose. Its purposes are registers, risk checks and trade systems. An adapter of parts 49, 53, 55 or 57 follows the adapter pattern of the platform with its own interface and stand-in, and does not wait for TIP7; the pack section only names the supplier's key.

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
| Market value, comparable units, public statistic adapters | TBUY2 (value), TFIG4 (statistic) | |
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
- Never a typed tax rate. Money in minor units with currency. UTC times, and calendar dates in the legal entity's time zone where a day matters (billing periods!).
- Catalog hold: every track says it waits for the unit record's interface; a track or steps that truly need nothing of part 48 are named, but stay held by order 61 until the chain lifts it.
