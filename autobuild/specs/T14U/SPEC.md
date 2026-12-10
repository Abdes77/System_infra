# Spec of track T14U: the United States pack

Part 14 of `docs/plan/BUILD_ORDER.md`, work group L1, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-14.md`, section "Country packs re-cut (9 December 2026)" (P3, P7
"United States", P8); it holds the exact names and this spec points at them. Step ids are `T14US01` to
`T14US09`. No migration, no online step. Branch `claude/final-build-t14u`. Needs: T14C.

Words: *sales tax* is the tax US states, counties, cities and districts charge on sales; a *jurisdiction*
is one of them. *Nexus* is the link that obliges a seller to collect a state's sales tax; *economic
nexus* arises when the seller's sales into the state pass the state's threshold (an amount, sometimes a
number of transactions) over the state's measurement period. *Form 1099-NEC* reports yearly payments
for services to a non-employee; a *1099 vendor* is a supplier flagged for it. Tax rates of US sales are
never in this pack: they come only from the tax provider (Stripe Tax, T15P) (owner, 9 December 2026,
correction).

## Where the track starts

- From T14C: the format, `validatePack`, the registry, `REPORT_LINE_KEYS`, `ACCOUNT_ROLE_KEYS`,
  `US_REGIONS`, `NexusRule`, the report kinds `jurisdiction_summary` and `vendor_1099`.
- Facts may be taken from public sources (state revenue departments' published economic-nexus
  thresholds, IRS instructions for Form 1099-NEC, Stripe's published product tax codes). The chart, its
  names and every text are written for this platform.

## Requirements

- **Q14.80 The US chart.** `packs/us/chart.json`: id `us-gaap-starter`, about 70 accounts numbered by
  the usual four-digit classes (1000 assets, 2000 liabilities, 3000 equity, 4000 revenue, 5000 cost of
  goods sold, 6000 to 7000 operating expenses, 8000 other income and expense, 9000 income tax), English
  names, a report line per account, every role mapped (`output_vat` maps to "Sales tax payable"; input
  VAT roles map to an account that stays unused, as US purchases book no recoverable tax), tax accounts
  for `US_ST`, `reportLabels` (for example `bs.vat.output` "Sales tax payable"), `statementLayout:
  'by_function'` (the income statement shows gross profit, T18R).
- **Q14.81 The tax section.** `packs/us/tax.json`: regime `us_sales_tax`, engine `provider`, provider
  `stripe_tax`; codes `US_ST` (category `S`, rate class `standard`, provider-rated: no rates), `US_EX`
  (category `E`, exemption from P7: sale exempt by the provider's answer or by the buyer's exemption),
  `US_NT` (category `O`: no tax collected: no registration in the state, or outside the US); schemes
  `us_sales_tax`; `regions`: the 50 states, `DC` and `PR`, each with `salesTax: true|false` (no state
  sales tax: `AK`, `DE`, `MT`, `NH`, `OR`); `taxClasses` with their Stripe product tax codes (general
  goods, general services, electronically supplied services, software as a service, digital goods), the
  builder checking the codes against Stripe's published list when reachable (else P8's line); defaults
  `US_ST` and the class of general goods and general services.
- **Q14.82 Economic nexus.** `tax.nexus`: one rule per state with sales tax and per `DC` and `PR` as
  design P7: `salesThreshold` in USD minor units, `transactionThreshold` or `null`, `combine`, `period`,
  `measure`, `validFrom` (dated rows where a state changed its rule). Read from each state's revenue
  department when reachable (the day in `sources`), else from memory with P8's line.
- **Q14.83 Reports.** `packs/us/reports.json`: `us-sales-tax-due` (kind `jurisdiction_summary`, periods
  month, quarter, year) and `us-1099-nec` (kind `vendor_1099`, form `nec`, thresholds dated: 60,000 minor
  units for payments up to 2025-12-31 and 200,000 from 2026-01-01 as the builder confirms in the IRS
  instructions when reachable, `excludeMethods: ['card']` because card payments are reported by the card
  processor on Form 1099-K).
- **Q14.84 Invoice, formats, defaults.** `packs/us/pack.json`: numbering (`gapFree: true`, per entity,
  per fiscal year, suggested `INV-{ENTITY}-{FY}-{seq:6}`), legal mentions (none required by law; the
  "Sales tax" breakdown label and the exemption mention of P7), required buyer fields for a taxed sale
  (`region`, `postalCode`, address), `einvoice: { formats: [], default: null }`, `exports: []`, locale
  (`en`, `en-US`, `MM/DD/YYYY`, `USD`, `America/New_York`, week starts Sunday), fiscal year default month
  1 with every start month allowed; no `extends`.
- **Q14.85 Registered and sound.** One line in `src/registry.ts`; `validatePack` answers no issue;
  `packFor('US')` answers `us`.
- **Q14.86 Proof.** `packages/country-packs/test/packs/us.test.ts`: the pack sound; no code has a rate;
  every state of `US_REGIONS` with sales tax has a nexus rule; `nexusRule` on days around a dated change;
  `form1099Threshold` for 2025 and 2026; every role mapped; the legal mentions picked for an exempt and a
  taxed sale.
- **Q14.87 Documents.** `docs/HUMAN_TODO.md` (the lines of design P8 for this pack: a US accountant's
  check of the chart, the nexus table and the 1099 threshold), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KC3 US pack | sound; 100 % of the nexus, threshold and lookup cases | `pnpm test packages/country-packs/test/packs/us.test.ts` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing by itself. Once T14K and the tax tracks are merged, a US legal entity gets this chart, the
provider-rated sales tax, nexus tracking and the 1099 totals.

## Frozen clauses changed

None.

## Out of scope

- Any sales-tax rate (provider only). Use tax on purchases, exemption certificates management, filing
  returns with states, Form 1099-MISC and 1099-K, e-filing 1099s with the IRS.
- 52/53-week fiscal years (a fiscal year starts on day 1 of a month, T14P).

## Decisions taken by default

- Three US codes are enough: the provider gives each line its jurisdictions and rates; the code says
  only "taxed", "exempt" or "not collected".
- Nexus measures gross sales unless a state's rule says otherwise; the rule records it and the report
  says when it is approximated (T15N).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14US01 | US chart | build | `packs/us/chart.json`. Proven by `pnpm test packages/country-packs/test/packs/us.test.ts` | opus, high | opus, high | Q14.80 |
| T14US02 | Tax section | build | `packs/us/tax.json` without nexus; tests. Proven by the test | sonnet, high | opus, high | Q14.81 |
| T14US03 | Nexus rules | build | `tax.nexus` for every state with sales tax, `DC`, `PR`; the sources; tests. Proven by the test | opus, high | opus, high | Q14.82 |
| T14US04 | Reports | build | `packs/us/reports.json`; threshold tests. Proven by the test | sonnet, high | opus, medium | Q14.83 |
| T14US05 | Invoice rules, defaults, registry | build | `packs/us/pack.json`, the registry line, mention tests. Proven by the test | sonnet, high | opus, medium | Q14.84, Q14.85 |
| T14US06 | Soundness | test | The whole-pack tests of Q14.86. Proven by `pnpm test packages/country-packs` | opus, medium | opus, medium | Q14.86 |
| T14US07 | Harden | harden | Repairs the reviews left open. Proven by `pnpm test packages/country-packs`, `pnpm verify` | opus, medium | opus, medium | Q14.80 to Q14.86 |
| T14US08 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KC3 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T14US09 | Documents | docs | The lines of Q14.87. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.87 |

Order: T14US02 first (the chart's tax accounts name `US_ST`); T14US01, T14US03 and T14US04 after it, in
any order; T14US05 after T14US01 to T14US04; then T14US06 to T14US09 in order. Until T14US05 adds the
registry line, the tests validate the pack files directly with `validatePack`.
