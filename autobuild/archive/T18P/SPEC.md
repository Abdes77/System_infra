# Spec of track T18P: the ledger package

Part 18 of `docs/plan/BUILD_ORDER.md`, the pure code of work group M5 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-18.md` (D8, D11, D17 to D20, sections 4.1, 8, 9, 10 "Package");
it holds the exact names and this spec points at them. Step ids are `T18PS01` to `T18PS12`. No
migration, no online step. Branch `claude/final-build-t18p`. Needs: nothing; the track starts on
`main` as it is.

Re-cut of 9 December 2026 (country packs; `docs/design/part-18.md` section "Country packs re-cut (9
December 2026)", L1, L2): starter charts and the Swedish VAT return boxes are no longer code of this
package. The charts are pack data (`se-bas` in the Sweden pack, T14S; `us-gaap-starter` in the US pack,
T14U; no generic chart: an entity in a country without a pack has no accounting, owner 9 December 2026);
the return boxes are a report definition of the Sweden pack evaluated by `evaluateTaxReport` of
`@erp/country-packs` (T14C). The keys of `REPORT_LINES` and `ACCOUNT_ROLES` stay here and must equal the
vocabulary of `@erp/country-packs` (checked by T18L, which needs both). The income statement gains the
`gross_profit` subtotal for packs whose layout is by function (the US).

Words: a *journal entry* has at least two *lines*, each a debit or a credit on an *account*; the
debits equal the credits. An account's *kind* is asset, liability, equity, income or expense; its
*report line* places it in the balance sheet (`bs.*`) or the income statement (`pl.*`). An *account
role* is a named purpose ("receivables") that settings map to an account. *Minor units* are whole
cents. *SIE 4* is the Swedish text format for moving a ledger between programs; it is encoded in
code page 437 (*PC8*).

## Where the track starts

- `main` holds the MVP and track T00. No package `packages/ledger` exists. New packages are listed in
  `tools/checks/layout.mjs` and `.dependency-cruiser.cjs` (see how `packages/permissions` or
  `packages/i18n` are listed; `@erp/tax` of T15T is designed the same way and may be on `main`).
- Language maps are `{ en: string, … }` (`LocalizedText` of `packages/config`); this package defines
  its own `LanguageMap` type of the same shape and imports nothing of the workspace.
- Money is whole minor units of one currency (`docs/contracts/records.md` §2.2). This package never
  converts currencies: callers pass base-currency amounts.

## Requirements

- **Q18.1 The package.** `packages/ledger` (`@erp/ledger`), entry `src/index.ts`, no dependency,
  `"sideEffects": false`, browser-safe. The layout check lists it; the dependency rules let `server`,
  `blocks`, `runtime` and `builder` import it and let it import nothing of the workspace (design 4.1).
- **Q18.2 Accounts.** `accounts.ts` with `ACCOUNT_KINDS`, `normalSide`, `REPORT_LINES` (every key of
  design 4.1 "Report lines" with its statement, section, allowed kinds, order and an English label),
  `reportLine`, `ACCOUNT_ROLES` (every key of design 4.1 "Account roles", with allowed kinds and
  `usedBy`), `accountNumberOk` (`^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$`), `kindFitsReportLine`,
  `checkChart(chart)` (design L1: a chart given as data, with accounts, roles and tax accounts, answers
  its issues against these lists; T18L runs it on every pack's chart).
- **Q18.3 Starter charts.** Removed by the re-cut of 9 December 2026: the charts are pack data (T14S,
  T14U); `checkChart` of Q18.2 is what this package keeps for them.
- **Q18.4 Entries.** `entry.ts`: `EntryLine`, `checkEntry` (codes `no_lines`, `too_many_lines`,
  `line_empty`, `line_both_sides`, `line_negative`, `out_of_range`, `unbalanced`, each with the line's
  path `lines.<i>.debit` or similar), `entryTotals`, `reverseLines`, `mergeLines` (design 4.1).
- **Q18.5 Invoice rule.** `rules/invoice.ts`: `invoiceEntry(input, map)` exactly as design 4.1
  "Invoice rule": receivables, revenue by product account or by category and supply with the fallbacks,
  output VAT by tax account or role, credit notes swapped, merged lines, `account_missing` with the
  role or tax code, `source_unbalanced` with the difference.
- **Q18.6 Payment rule.** `rules/payment.ts`: `paymentEntry` (method role, cleared receivable, gain or
  loss, refunds swapped) and `settlementLine` (design 4.1, D18).
- **Q18.7 Report arithmetic.** `sums.ts`: `splitRange` (full calendar months and edge ranges of an
  inclusive date range), `addSums`, `trialBalance`, `balanceSheet` (two computed result lines, design
  D8, and the difference), `incomeStatement` (sections, the four subtotals, and `gross_profit` = `pl.revenue` −
  `pl.goods`, design L2), `runningBalance`
  (design 4.1 "Report arithmetic").
- **Q18.8 VAT figures.** `vat.ts`: `VatFigure` (with `purchaseKind?: string | null`, part 17 D24),
  `ecSalesList`, `wholeUnits` (minor units dropped toward zero). The Swedish boxes are the Sweden pack's
  report definition (T14S), evaluated by `evaluateTaxReport` of `@erp/country-packs`; this package has no
  country's boxes.
- **Q18.9 SIE 4.** `cp437.ts` (`cp437Encode`, `cp437Decode`, all 256 bytes, a character outside the
  page becomes `?`) and `sie.ts` (`writeSie4`, `parseSie` with the labels and order of design 4.1
  "SIE 4"; quoting and escaping; amounts with the currency's digits; `#DIM 1` and `#DIM 6` objects;
  issues with line numbers). The builder checks the labels against SIE-gruppen's format description
  when reachable; otherwise keeps them and adds the line of design section 8.
- **Q18.10 Proof.** `packages/ledger/test/` as design section 9, row T18P: at least 60
  invoice-rule cases and 5,000 generated invoices that balance (built from random lines and tax rows
  whose base amounts add up as part 15 D14 promises); payment cases with gains, losses, refunds and
  settlement; 1,000 generated ledgers with a balance sheet difference of 0; at least 20 EC-sales-list and whole-unit cases;
  SIE round trip on fixed ledgers and 200 generated ones. The fixed cases also run in the `browser`
  project of `vitest.config.ts`.
- **Q18.11 Documents.** `docs/ARCHITECTURE.md` (the package in the package list, one paragraph),
  `docs/HUMAN_TODO.md` (the T18P lines of design section 8), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KP1 posting rules and report arithmetic | 100 % of fixed and generated cases | `pnpm test packages/ledger` |
| KP2 SIE and code page | 100 % of round trips and the 256 bytes | `pnpm test packages/ledger/test/sie` |
| K6 bundle | not worse than at the start (nothing imports the package yet) | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The package is used by the ledger tracks T18L to T18X.

## Frozen clauses changed

None.

## Out of scope

- Tables, procedures, pages, jobs (T18L and later). Currency conversion (the server, with
  `@erp/money`). Starter charts and tax-return boxes (country packs, T14S, T14U). SIE import of journal entries.

## Decisions taken by default

- Roles, not account numbers, in posting rules (design D11).
- No closing entries; the result lines are computed (design D8).
- VAT box amounts in whole units, minor units dropped toward zero.
- Starter charts are pack data with our own account names (design L1, replacing D20).

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step leaves
`pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T18PS01 | Package skeleton | build | `packages/ledger` with `package.json`, `tsconfig`, entry, the layout and dependency lines, an empty test. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.1 |
| T18PS02 | Accounts, report lines, roles | build | `accounts.ts` with `checkChart` and tests. Proven by `pnpm test packages/ledger` | sonnet, high | opus, medium | Q18.2 |
| T18PS03 | Entries | build | `entry.ts` and its cases. Proven by `pnpm test packages/ledger` | sonnet, high | opus, medium | Q18.4 |
| T18PS04 | Invoice rule | build | `rules/invoice.ts`, the 60 cases and the 5,000 generated invoices. Proven by `pnpm test packages/ledger` | opus, high | opus, high | Q18.5, Q18.10 |
| T18PS05 | Payment rule | build | `rules/payment.ts` and its cases. Proven by `pnpm test packages/ledger` | opus, high | opus, high | Q18.6, Q18.10 |
| T18PS06 | Report arithmetic | build | `sums.ts`, fixed cases, 1,000 generated ledgers. Proven by `pnpm test packages/ledger` | opus, high | opus, high | Q18.7, Q18.10 |
| T18PS07 | VAT figures and EC list | build | `vat.ts` and 20 cases. Proven by `pnpm test packages/ledger` | opus, high | opus, medium | Q18.8 |
| T18PS08 | Code page and SIE writer | build | `cp437.ts`, `writeSie4`, golden files of two fixed ledgers. Proven by `pnpm test packages/ledger/test/sie` | opus, high | opus, medium | Q18.9 |
| T18PS09 | SIE reader | build | `parseSie`, issues, the round trips (KP2). Proven by `pnpm test packages/ledger/test/sie` | opus, high | opus, high | Q18.9, Q18.10 |
| T18PS10 | Harden | harden | Edge cases the reviews left open; the public surface from `src/index.ts` only; the browser project. Proven by `pnpm test packages/ledger`, `pnpm verify` | opus, medium | opus, medium | Q18.1 to Q18.10 |
| T18PS11 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KP1, KP2 and `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T18PS12 | Documents | docs | The lines of Q18.11. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q18.11 |

Order: T18PS01 first; T18PS02 after it; T18PS03 after T18PS02; T18PS04 and T18PS05 after T18PS03;
T18PS06 after T18PS03; T18PS07 after T18PS02; T18PS08 after T18PS03; T18PS09 after T18PS08; T18PS10 to
T18PS12 last, in that order.
