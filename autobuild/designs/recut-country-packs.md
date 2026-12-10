# Re-cut of parts 14, 15, 17 and 18 around country packs (9 December 2026)

Source: the owner decisions of 9 December 2026, afternoon, and their correction (`docs/DECISIONS.md`,
the two "OWNER (9 December 2026, afternoon…)" lines; `docs/REQUIREMENTS.md` section 7):

1. Accounting and invoicing adapt to the country through **country packs held as data**: starter chart,
   tax codes and dated rates, tax reports, invoice legal mentions and numbering rules, e-invoice formats,
   exports, fiscal-year default, date, number and currency defaults. A workspace and each legal entity
   use the pack of their country; adding a country is a pack plus its tests. First packs: Sweden (with an
   EU layer) and the United States.
2. **No generic fallback pack and no tax rate typed by a tenant**: rates come only from a pack
   (maintained by staff, tested) or from the tax provider. An entity in a country without a pack gets no
   accounting or invoicing (`no_country_pack`), and the API says so. Exchange rates (T14R, T14E manual
   rates) are not tax rates and stay.
3. Tax is chosen by **seller entity, buyer location and item type**: EU domestic VAT, EU B2B reverse
   charge, EU B2C distance sales (OSS), exports zero-rated, US sales tax by destination where the seller
   is registered, with economic-nexus thresholds tracked per state.
4. **United States**: sales tax through a tax-provider adapter (Stripe Tax calculation API; a fake in the
   build, no network, no key); **no manual-rate fallback**: an unavailable provider leaves the invoice a
   draft that a background job retries; no VAT; a US starter chart; nexus per state; sales tax due per
   jurisdiction; a vendor 1099 flag and yearly 1099-NEC totals; a fiscal year from any month.
5. Priority 2, no UI (screens below go to `autobuild/UI_DEFERRED.md`), mocks only, isolation and money
   rules unchanged. The running tracks T14E, T15X and T15V continue unchanged and fit the Sweden/EU pack.

Designs: `docs/design/part-14.md`, `part-15.md`, `part-17.md`, `part-18.md`, each in its section
"Country packs re-cut (9 December 2026)" (P1 to P12, R1 to R10, U1 to U6, L1 to L6).

## Tracks changed or new

All priority 2, state `prepared`. Steps are the estimates for `autobuild/tracks.json`.

| Id | Name | Part | Needs | Steps | Priority | State | Change |
| --- | --- | ---: | --- | ---: | ---: | --- | --- |
| T14C | Country-pack format and registry | 14 | none | 10 | 2 | prepared | **new**: `@erp/country-packs` (format, vocabulary, validator, JSON Schema, registry with layers, lookups, `evaluateTaxReport`, fixture packs `xa`/`xu`); starts today |
| T14S | Sweden pack and EU layer | 14 | T14C | 9 | 2 | prepared | **new**: Swedish codes and rates (from T15T's starter set), 14 purchase codes with kinds (from T17P), `se-bas` chart (from T18P), SKV 4700 sales and purchase boxes (from T18P and T17V), legal mentions, Peppol, SIE, EU rates for OSS, EC sales list |
| T14U | United States pack | 14 | T14C | 9 | 2 | prepared | **new**: US chart, provider-rated codes `US_ST`/`US_EX`/`US_NT`, regions, nexus rules per state, tax classes with Stripe product tax codes, sales-tax-due and 1099-NEC report definitions, locale, any-month fiscal year |
| T14K | Country packs in a workspace | 14 | T14E, T14C | 11 | 2 | prepared | **new**: `tenant.country_pack_entities` (`1420`), `entityPack`, `requirePack`, appliers, `money.packs.list/status/defaults/apply`; country fixed once applied |
| T15K | Tax setup from the country pack | 15 | T14E, T15T, T15V, T14K, T14S | 12 (was 11) | 2 | prepared | **re-scoped**: no `tax_codes`/`tax_rates` tables, no code or rate procedures, no starter sets; `tax_entity_settings` (offered pack codes, defaults, exemption options), registrations with `region` and `us_sales_tax`, VIES unchanged, the `tax` applier; removes T15T's `starter.ts` |
| T15I | Invoices: posting, credit notes, payments | 15 | T15D, T15K, T12D, T15J | 20 (was 19) | 2 | prepared | tax-engine seam with the `pack` engine (EU via `determineSaleTax`); `requirePack`; out-of-scope US line points to T15U |
| T15S | Issuing and sending invoices | 15 | T15I, T10A, T09C, T15X (unchanged) | 16 (was 15) | 2 | prepared | legal mentions, locale and e-invoice format from the pack; Peppol refused without a pack format (US) |
| T15J | Tax by seller, buyer location and item type | 15 | none | 8 | 2 | prepared | **new**: `determineSaleTax` (EU delegates to `determineTax`; US destination, export, no registration), `nexusPeriod`, `nexusStatus` in `@erp/tax`; starts today |
| T15P | Tax-provider adapter (Stripe Tax) | 15 | none | 8 | 2 | prepared | **new**: `TaxProvider` interface, fake with fixture jurisdictions, Stripe driver (calculations, transactions, reversals) through the outgoing-call gate, fail-safe choice; starts today |
| T15U | US sales tax on invoices | 15 | T15I, T15J, T15P, T14U | 14 | 2 | prepared | **new**: `provider` engine, ship-to and jurisdiction columns (`1540`), waiting drafts (`1541`) and retry job, provider accounts (`1542`), transaction recording, quotes with a daily cap |
| T15N | Economic nexus per US state | 15 | T15U, T15K | 9 | 2 | prepared | **new**: figures through the caller's store, alerts without amounts (`1545`), daily check job |
| T15R | Sales tax due per jurisdiction | 15 | T15U | 6 | 2 | prepared | **new**: `finance.salesTax.due` from invoice tax rows |
| T17P | Purchasing package | 17 | none (unchanged) | 9 | 2 | prepared | no `starter.ts` (purchase codes are Sweden-pack data) |
| T17I | Supplier invoices and payments | 17 | T17O (unchanged) | 24 | 2 | prepared | no `1713`, no `setKind`/`installStarter`; `purchaseCodesAt` over pack codes; `requirePack`; US entities without purchase VAT |
| T17L | Purchases in the general ledger | 17 | T17I, T18A (unchanged) | 9 | 2 | prepared | tax accounts by pack and code; a US invoice books no input VAT |
| T17N | 1099 vendors and 1099-NEC totals | 17 | T17I, T14U | 8 | 2 | prepared | **new**: supplier fields `form_1099`, `form_1099_box`, `us_tin` (field rule), `purchasing.form1099.totals` |
| T18P | Ledger package | 18 | none (unchanged) | 12 (was 13) | 2 | prepared | no starter charts, no `swedishVatBoxes`; `checkChart`; `gross_profit` |
| T18L | Ledger core | 18 | T15D, T12D, T18P, T14K, T14S | 26 (was 25) | 2 | prepared | chart install from the pack and the `chart` applier; one chart per pack (`pack_id` on accounts, `account_other_pack`); vocabulary equality; `requirePack`; no `ledger.chart.starters` |
| T18A | Automatic posting | 18 | T18L, T15I (unchanged) | 17 | 2 | prepared | `ledger_tax_accounts` keyed `(tenant_id, pack_id, tax_code)`; `.fromPack` replaces `.installStarter` |
| T18R | Financial reports | 18 | T18L (unchanged) | 11 | 2 | prepared | report labels and income-statement layout (`gross_profit` for US) from the pack |
| T18V | Tax return from the country pack, and the EC sales list | 18 | T18L, T15K, T14S | 10 (was 9) | 2 | prepared | boxes from the pack's definition through `evaluateTaxReport`; purchase kinds from pack codes; T17V's purchase fixtures (T18VS05) |
| T18S | SIE 4 export and import | 18 | T18L, T14S | 11 | 2 | prepared | only for packs listing `sie4`; imports into the entity's pack chart with the pack's class map |

Unchanged in this re-cut: T14P, T14R, T15T (merged); T14E, T15X, T15V (running: their spec folders and
scope are untouched); T14F, T14N, T15D, T15W, T15Q, T17O, T18W, T18X (prepared, priority 2); T17S,
T17W, T17E (priority 5).

## Removed or merged tracks

| Id | Was | Where the work went |
| --- | --- | --- |
| T17V | Purchase boxes of the Swedish VAT return, 6 steps, priority 2 | Box definitions: T14S (`packs/se/reports.json`, Q14.73). Kinds from pack codes: T15K/T17I. Report rows with `purchaseKind` and the purchase fixtures: T18V (Q18.81, Q18.88, T18VS05). Its spec folder now opens with a "removed" notice; remove it from `autobuild/tracks.json`. |

## New total

Non-merged priority-2 tracks of parts 14, 15, 17 and 18: **368 steps** (was 278).

- Part 14: T14E 12, T14F 7, T14N 5, T14C 10, T14S 9, T14U 9, T14K 11 = 63.
- Part 15: T15X 9, T15V 9, T15K 12, T15D 17, T15I 20, T15S 16, T15W 4, T15Q 3, T15J 8, T15P 8, T15U 14,
  T15N 9, T15R 6 = 135.
- Part 17: T17P 9, T17O 22, T17I 24, T17L 9, T17N 8 = 72.
- Part 18: T18P 12, T18L 26, T18A 17, T18R 11, T18V 10, T18S 11, T18W 5, T18X 6 = 98.

Change: existing tracks −2 (T15K +1, T15I +1, T15S +1, T18P −1, T18L +1, T18V +1, T17V −6); new tracks
+92 (T14C 10, T14S 9, T14U 9, T14K 11, T15J 8, T15P 8, T15U 14, T15N 9, T15R 6, T17N 8).

Tracks that need nothing unmerged and can start today: T14C, T15J, T15P (and, as before, T17P, T18P).
T14S and T14U follow T14C; T14K follows T14E and T14C.

## For the chain session (`autobuild/tracks.json`, not edited here)

- Add T14C, T14S, T14U, T14K, T15J, T15P, T15U, T15N, T15R, T17N with the needs, steps and priority 2 of
  the table above, state `prepared`, branches `claude/final-build-<id in lower case>`.
- Change needs: T15K + `T14K`, `T14S`; T15I + `T15J`; T18L + `T14K`, `T14S`; T18V + `T14S`; T18S + `T14S`.
- Change steps: T15K 12, T15I 20, T15S 16, T18P 12, T18L 26, T18V 10; rename T15K "Tax setup from the
  country pack", T18V "Tax return from the country pack, and the EC sales list".
- Remove T17V.
- Migration numbers used: tenant `1420` (T14K); `1500` to `1502` redefined (T15K, not yet built);
  `1540` to `1542` (T15U); `1545` (T15N); `1713` left unused (T17I). Requirement ids: Q14.60 to Q14.99,
  Q15.38, Q15.39, Q15.74, Q15.91, Q15.110 to Q15.164, Q17.90 to Q17.95, Q18.36, Q18.71, Q18.88.
- Shared files where several of these tracks add lines: `packages/country-packs/src/registry.ts`
  (T14S, T14U: one line each); `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (T14C, with T15X,
  T17P, T18P); `packages/api-contract/src/contract/finance.ts` (T15K, T15U, T15N, T15R);
  `packages/server/src/invoicing/post.ts` (T15I, T15U); `templates/crm/objects/company.json` (T15I,
  T15U, T17I, T17N); `packages/server/src/money/entities.ts` (T14E, T14K, T14N).

## Conflicts

With running tracks:

- **T14E** (running): its default entity has `country` null and base `USD`; under the re-cut such an
  entity has no pack, so accounting and invoicing are not offered until an admin sets its country (T14K
  reports `no_country`). No change to T14E is needed; T14K adds, after T14E merges, the rule that the
  country is fixed once a pack is applied, in T14E's `entities.ts`. T14E's "What changes" text ("an
  unseen default company in US dollars") stays true.
- **T15X** (running): no conflict. The Sweden pack names its format `peppol-bis-billing-3`; T15S maps the
  id to `toUbl`. T15X's golden samples (Swedish seller) match the Sweden pack.
- **T15V** (running): no conflict. VIES serves the `vat` scheme of EU packs; the access-point adapter
  serves the Peppol channel of packs that name it.

With merged code (the owner asked to list any tenant-entered tax-rate feature found in merged code):

- No merged code lets a tenant enter a tax rate. Searched: `packages/**`, `apps/**`, `templates/**`,
  `tools/**` for `tax_codes`, `tax_rate`, `taxRate`, `installStarter`, `vat_rate`.
- **Superseded, to be removed by a track:** `packages/tax/src/starter.ts` (`starterCodes`,
  `STARTER_CHECKED_ON`, the EU standard-rate table; its header says "rates are tenant data (design
  D11)"), its exports in `packages/tax/src/index.ts`, and the tests of that code
  (`packages/tax/test/starter.test.ts`; starter cases in `edge.test.ts`, `edge.node.test.ts`,
  `categories.test.ts`). These are package data meant to be installed as tenant rows; the
  packs replace them. Removal: T15KS06 (after T14S has proven the Sweden pack's rates equal them on
  2026-12-08).
- Checked and not a conflict: `tools/stripe-mock/server.mjs` `MOCK_TAX_RATE` is the stand-in of Stripe
  Checkout's automatic tax for the platform's own subscription billing, not a tenant's tax.

With existing decisions and designs:

- `docs/design/part-15.md` D11 ("the tax rules are code; the rates are tenant data"; `tenant.tax_codes`,
  `tenant.tax_rates`): replaced by part 15 R1. Decision 024's "let tenants keep rates" is superseded by
  the owner's correction of 9 December 2026.
- `docs/design/part-18.md` D3 (one chart per tenant): replaced by one chart per pack (L3), as D3's own
  "what would change this" foresaw. D20 (starter charts in `@erp/ledger`): replaced by L1.
- `docs/design/part-17.md` D16 (`tenant.purchasing_tax_codes`) and D24 (boxes in `swedishVatBoxes`):
  the kinds and boxes become pack data (U5); the rules stay.
- `autobuild/UI_DEFERRED.md` rows of T15K, T17I, T17V and T18L describe screens that set rates,
  install starter sets or show kinds stored by the tenant: replaced by the rows below.
- `docs/HUMAN_TODO.md` lines of T15T (starter rates to check) and T17P (Swedish purchase codes): become
  the pack-source lines of part 14 P8 (written by T14S, T14U).
- Open point decided by default (no one to ask): Stripe Tax computes only for the registrations of the
  account it is called for, so each US tenant needs its own Stripe account, reached through Stripe
  Connect with the `Stripe-Account` header (part 15 R4). Connect onboarding needs screens and is left for
  the mockups; until then an admin records the account id (`finance.taxProvider.set`). If the owner
  prefers another provider or a platform account, only T15P's driver and T15U's account table change.
- EU distance sales: the build applies OSS when the entity holds an `oss` registration (T15T's rule 4);
  the EU-wide 10,000 euro threshold below which home VAT may be charged is not tracked (out of scope,
  like OSS returns).

## Screens for later (rows for `autobuild/UI_DEFERRED.md`)

New rows:

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| T14K | (new) | Settings, Company: each company's pack (name, version, status), "Apply" with what it installs, the notice for a country without a pack; the company form pre-filled with the pack's currency, time zone and fiscal-year default | `money.packs.list`, `money.packs.status`, `money.packs.defaults`, `money.packs.apply` |
| T15U | (new) | Invoice page: the "waiting for sales tax" state with the next attempt; the jurisdiction breakdown of a posted US invoice; ship-to fields on invoice and company forms; tax class on the product form | records procedures, `invoicing.documents.calculate` (`quote`), `invoicing.documents.post` |
| T15U | (new) | Settings, Tax: the company's Stripe account id and its status (Connect onboarding later) | `finance.taxProvider.get`, `finance.taxProvider.set` |
| T15N | (new) | Per US company: states with sales, threshold, progress, registered or not; alerts to acknowledge | `finance.nexus.list`, `finance.nexus.acknowledge` |
| T15R | (new) | Report "Sales tax due": company and period bar (months, quarters), rows per jurisdiction, totals, export to PDF and spreadsheet | `finance.salesTax.due` |
| T17N | (new) | Supplier form: "1099 vendor", box, TIN (finance roles only); yearly 1099-NEC list per company with reportable vendors and missing TINs, spreadsheet export | records procedures, `purchasing.form1099.totals` |

Rows that replace existing ones:

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| T15K | T15KS07, T15KS08 (replaces the row of line 109) | Client `/settings/tax`: per company the pack's codes with today's rate (read only) and which are offered, defaults, exemption options, registrations (VAT, OSS, US states), a VAT-number check box; no rate entry, no starter set; `e2e/finance-tax.spec.ts` (offer codes, add a registration, check a fixture number valid and one unavailable); accessibility scan | `finance.tax.codes.list`, `finance.tax.settings.*`, `finance.tax.registrations.*`, `finance.vat.check`, `finance.vat.history` |
| T17I | T17IS16 (replaces) | Client `/settings/purchasing`: settings per entity and the pack's purchase codes with their kinds (read only); no starter button | `purchasing.settings.get`, `purchasing.settings.set`, `purchasing.taxCodes.list` |
| T17V | T17VS02 (part) (moves to T18V) | The VAT report block shows each row's purchase kind | `ledger.vat.report` |
| T18L | T18LS12 (part) (replaces) | Client `/settings/ledger`: account roles mapped to accounts of the company's pack, `autopost_from`, "install the chart of the company's pack" | `ledger.settings.get`, `ledger.settings.set`, `ledger.chart.install`, `money.packs.status` |
| T18L | T18LS19 (replaces) | `e2e/ledger.spec.ts` (apply the Sweden pack, map roles, an entry of three lines with its difference, post, its number, reverse; a US company's chart beside it); accessibility scans | as above |
| T18V | T18VS06 (part), T18VS07, T18VS08 (replaces) | Blocks `ledger.vatReport` (codes with purchase kinds, the pack's boxes, the check) and `ledger.ecSales` with entity and period bar; template page "VAT report"; `e2e/ledger-vat.spec.ts`; accessibility scans | `ledger.vat.report`, `ledger.vat.ecSales` |

## Licences and sources

Nothing is copied from the projects of `docs/SPEC.md` section 4 (ERPNext, Odoo and the rest) or from
any program's chart or tax tables. Pack content is facts from public sources, each recorded in the pack's
`sources` with the day read: VAT rates (Skatteverket; the European Commission's VAT rates database),
the BAS account numbering convention (BAS-kontogruppen; terms of use read by T14S), the SKV 4700 box
numbers (Skatteverket), the VATEX code list (European Commission, already in `@erp/tax`), US states'
economic-nexus thresholds (each state's revenue department), the Form 1099-NEC threshold (IRS
instructions), Stripe's product tax codes and API shapes (Stripe's documentation). Account names and
legal-mention texts are written for this platform. `ajv` (MIT) is a dev dependency of
`@erp/country-packs` only, for the schema test. No `stripe` npm package is added.

## Later (not in these tracks)

US use tax on purchases; exemption certificates; Stripe Connect onboarding (with mockups); OSS returns
and the EU 10,000 euro threshold; filing anything with a tax authority; 1099 e-filing, 1099-MISC,
1099-K; 52/53-week fiscal years; packs for further countries (data plus tests per P9).
