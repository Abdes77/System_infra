# Spec of track T14S: the Sweden pack and the EU layer

Part 14 of `docs/plan/BUILD_ORDER.md`, work group L1, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-14.md`, section "Country packs re-cut (9 December 2026)" (P3, P6
"Sweden and the EU layer", P8); it holds the exact names and this spec points at them. Step ids are
`T14SS01` to `T14SS09`. No migration, no online step. Branch `claude/final-build-t14s`. Needs: T14C
(the format, the validator, the registry).

This track takes over, as pack data, what the earlier designs put in code: the Swedish tax codes of
T15T's `starter.ts` and T17P's purchase codes, the `se-bas` chart of T18P, the Swedish VAT return boxes
of T18P (`swedishVatBoxes`) and of T17V (purchase boxes, track T17V removed). The running tracks T15X
(Peppol BIS Billing 3.0) and T15V (VIES, Peppol access point) fit in this pack: it names their format
and uses their checks; nothing of theirs changes.

Words: *BAS* is the Swedish chart-of-accounts convention (account classes and numbers); *SKV 4700* is
Skatteverket's VAT return form; *OSS* is the EU one-stop shop for distance sales to consumers; *SRU* codes
map accounts to the lines of the Swedish income-tax return; a *purchase kind* marks a self-assessed
purchase code (part 17 D16).

## Where the track starts

- From T14C: `@erp/country-packs` (`CountryPack` and its sections, `validatePack`, `PACKS` in
  `src/registry.ts`, `resolvePack`, `evaluateTaxReport`, `REPORT_LINE_KEYS`, `ACCOUNT_ROLE_KEYS`,
  `PURCHASE_KINDS`, the schema). Data files under `packages/country-packs/packs/<id>/` in the form T14CS01
  chose.
- `@erp/tax` (merged): `starterCodes('SE')` and the EU standard rates of `starter.ts` (read on
  2026-12-08) are the first source of the rates; T15K removes that file once this pack is merged.
- Facts may be taken from public sources (rates published by Skatteverket and the European Commission;
  the BAS numbering convention; the SKV 4700 box numbers; the VAT Directive's articles); texts and account
  names are written for this platform, never copied from another program (`docs/SPEC.md` section 4).

## Requirements

- **Q14.70 The EU layer.** `packs/eu/`: kind `layer`, the 27 member states (with `EL`/`GR` as `@erp/tax`
  has them); `tax.foreign`: per state the dated rates of each rate class it has (standard always; reduced
  classes where the state has them), read from the European Commission's VAT rates database when
  reachable, else from `@erp/tax`'s standard rates and memory with a `sources` entry saying so; the EU
  legal mentions of design P6 (reverse charge, intra-Community supply of goods, export, OSS) with their
  conditions; the report `ec-sales-list` (kind `ec_sales_list`).
- **Q14.71 Swedish tax codes.** `packs/se/tax.json`: regime `eu_vat`, engine `pack`, schemes `vat` and
  `oss`; the sales codes `S25`, `S12`, `S6`, `Z`, `E`, `AE`, `K`, `G`, `O` with Swedish and English names
  and exemption texts, rates dated as Skatteverket publishes them (a temporary reduced rate is a dated
  row); the fourteen purchase codes of part 17 D16 with their `purchaseKind` and `appliesTo:
  'purchases'`; the exemption options of design P6; defaults `S25` for sales and purchases. A test proves
  every rate of `starterCodes('SE')` on 2026-12-08 equals this pack's rate that day.
- **Q14.72 The Swedish chart.** `packs/se/chart.json`: id `se-bas`, about 90 accounts in the BAS classes
  and numbers, names in Swedish and English written for this platform, a report line and an SRU code per
  account, every role mapped, tax accounts for every sales and purchase code (output, input, reverse
  output, reverse input as part 17 D16 needs), `statementLayout: 'by_nature'`, `classReportLines` (the
  report line and kind of an imported account by its number prefix, for T18S). The builder reads
  BAS-kontogruppen's current chart and its terms of use when reachable, else writes from memory and adds
  the line of design P8.
- **Q14.73 The Swedish VAT return.** `packs/se/reports.json`: report `se-vat-return` (kind `tax_return`,
  periods month, quarter, year, rounding whole units toward zero) with the sales boxes of part 18 4.1
  "VAT boxes" and the purchase boxes of part 17 D24 (20 to 24, 30 to 32, 50, 60 to 62; `48`; `49` =
  10 + 11 + 12 + 30 + 31 + 32 + 60 + 61 + 62 − 48), as selectors over figures; the builder checks the box
  numbers against form SKV 4700 when reachable, else keeps them with the line of design P8.
- **Q14.74 Invoice, formats, defaults.** `packs/se/pack.json`: invoice numbering (`gapFree`, per entity,
  per fiscal year, suggested pattern `INV-{ENTITY}-{FY}-{seq:6}`), the Swedish legal mentions and
  required fields of design P6 (seller VAT number and organisation number, "Godkänd för F-skatt" when the
  entity says so, "Omvänd betalningsskyldighet" on reverse charge), `einvoice: { formats:
  ['peppol-bis-billing-3'], default: 'peppol-bis-billing-3' }`, `exports: ['sie4']`, locale (`sv`,
  `sv-SE`, `YYYY-MM-DD`, `SEK`, `Europe/Stockholm`, week starts Monday), fiscal year default month 1, any
  start month allowed; `extends: ['eu']`; `sources` naming each source and the day read.
- **Q14.75 Registered and sound.** One line in `src/registry.ts` for `eu` and one for `se`;
  `validatePack` answers no issue for both; `packFor('SE')` answers `se`.
- **Q14.76 Proof.** `packages/country-packs/test/packs/se.test.ts`: the pack sound; each code's rate on
  days around each change; `findTaxCode` gives each member state's code of each class for OSS; every role
  and tax account mapped; 40 VAT-return cases computed by hand (sales at the three rates, reverse charge
  to the EU, intra-EU goods, exports, exempt sales, input VAT, each purchase kind, credit notes lowering
  boxes, box 49) through `evaluateTaxReport`; the legal mentions picked for each invoice case.
- **Q14.77 Documents.** `docs/HUMAN_TODO.md` (the lines of design P8 for this pack), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KC2 Sweden pack | sound; 100 % of the 40 return cases and of the rate and lookup cases | `pnpm test packages/country-packs/test/packs/se.test.ts` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing by itself. Once T14K and the tax and ledger tracks are merged, a Swedish legal entity gets the
Swedish chart, tax codes, return boxes, legal mentions and Peppol from this pack.

## Frozen clauses changed

None.

## Out of scope

- OSS returns and filing anything with Skatteverket. Other EU countries' own packs (the layer gives their
  rates for distance sales only; a German entity needs a `de` pack).
- The code of SIE files (T18P, T18S) and of Peppol files (T15X); this pack only names them.

## Decisions taken by default

- Rates as dated rows in the pack; a change is a new row and a new pack version (design P2).
- Account names and legal-mention texts are ours; numbers, box numbers and rates are public facts.
- The purchase boxes live in the pack with the sales boxes, so track T17V is removed.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14SS01 | EU layer | build | `packs/eu/`, its registry line, tests of the foreign rates and mentions, the layer-code test (Note from T14C). Proven by `pnpm test packages/country-packs` | opus, high | opus, medium | Q14.70, Q14.75 |
| T14SS02 | Swedish tax codes | build | `packs/se/tax.json`, the `packs/se/pack.json` skeleton and the `se` registry line, the equality test with `starterCodes('SE')`. Proven by `pnpm test packages/country-packs/test/packs/se.test.ts` | sonnet, high | opus, medium | Q14.71, Q14.75, Q14.76 |
| T14SS03 | Swedish chart | build | `packs/se/chart.json` (accounts, roles, tax accounts, OSS accounts, SRU, class map). Proven by the test | opus, high | opus, high | Q14.72, Q14.76 |
| T14SS04 | VAT return | build | `packs/se/reports.json`, the 40 hand-computed cases. Proven by the test | opus, high | opus, high | Q14.73, Q14.76 |
| T14SS05 | Invoice rules, formats and defaults | build | the invoice, locale, fiscal-year, e-invoice and export members of `packs/se/pack.json`, mention cases. Proven by the test | sonnet, high | opus, medium | Q14.74, Q14.75, Q14.76 |
| T14SS06 | Sources and soundness | test | The sources check (each source read when reachable, the day written; wrong values reported, not changed), the whole-pack tests of Q14.76 in node and happy-dom. Proven by `pnpm test packages/country-packs` | sonnet, high | none | Q14.75, Q14.76 |
| T14SS07 | Harden | harden | Repairs the reviews left open and the values T14SS06 reported; cross-checks. Proven by `pnpm test packages/country-packs`, `pnpm verify` | opus, high | opus, high | Q14.70 to Q14.76 |
| T14SS08 | Acceptance | accept | `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` and a full `pnpm verify` run by the builder (the `verify` suite of `accept:run` stops at its 1,000 s cap on this container); KC2 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | Q14.75, Q14.76 |
| T14SS09 | Documents | docs | The lines of Q14.77. Proven by the plan's docs check and `pnpm check` | sonnet, medium | none | Q14.77 |

Order: T14SS01 first; T14SS02 after it; T14SS03, T14SS04 and T14SS05 each after T14SS02 (the pack
skeleton and registry line are T14SS02's; tax accounts and boxes name the codes); T14SS06 after
T14SS03 to T14SS05; T14SS07 to T14SS09 last, in that order. Plan settings and the gate arrangement:
`autobuild/plan.json` and `autobuild/PLAN_REVIEW.md`.

## Note from T14C (9 December 2026, chain session)

T14CS05 found that a country pack cannot yet name tax codes that only its layer (the EU layer) defines, because `validatePack` runs before the layer merge (recorded in docs/DECISIONS.md on claude/final-build-t14c). T14S must address it: validate after the layer merge, or let a pack reference layer codes, with a test.
