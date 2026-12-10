# Spec of track T15X: the e-invoice library

Part 15 of `docs/plan/BUILD_ORDER.md`, the pure e-invoice code of work group M2 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-15.md` (D17, D18, sections 4.2, 8, 9, 10
"Issuing"); it holds the exact names and this spec points at them. Step ids are `T15XS01` to
`T15XS09`. No migration, no online step. Branch `claude/final-build-t15x`. Needs: nothing; the
track starts on `main` as it is.

Words: *EN 16931* is the EU's semantic model of an invoice; its items are named `BT-<n>` (a
term) and `BG-<n>` (a group). *UBL* is the XML syntax Peppol carries it in. *Peppol BIS Billing
3.0* is Peppol's profile of EN 16931 in UBL. A *participant id* is `<scheme>:<id>`. An *OCR
reference* is a Swedish payment reference with a Luhn check digit.

## Where the track starts

- `main` holds the MVP and track T00. No package `packages/einvoice` exists. New packages are
  listed in `tools/checks/layout.mjs` and `.dependency-cruiser.cjs`.
- Amounts in the platform are whole minor units (`docs/contracts/records.md` §2.2); this package
  receives the currency's number of minor digits with the document (`digits`) and imports nothing.
- No XML library is in the catalog; this package writes XML itself and adds none.

## Requirements

- **Q15.10 The package.** `packages/einvoice` (`@erp/einvoice`), entry `src/index.ts`, no
  dependency, `"sideEffects": false`, allowed as a target for `server` only (design 4.2).
- **Q15.11 The model.** `model.ts`: `EInvoice`, `Party`, `Line`, `TaxRow`, `PaymentMeans` with every
  member listed in design 4.2, amounts in minor units, `digits`.
- **Q15.12 UBL.** `ubl.ts` `toUbl(doc)`: `Invoice` (type code 380) and `CreditNote` (381) in the
  Peppol BIS Billing 3.0 syntax, with the `CustomizationID` and `ProfileID` of design 4.2, elements
  in the order of the UBL schema, amounts with exactly `digits` decimals and `currencyID`, a second
  `TaxTotal` in the tax currency when `taxCurrency` is set (BT-111), the preceding invoice for a
  credit note (BG-3), exemption reasons on non-`S` rows, payment means with a Swedish bankgiro or
  plusgiro or an IBAN, the buyer's and seller's endpoint ids with their schemes. `xml.ts` escapes
  every text. The builder checks the element order and identifiers against the Peppol BIS Billing
  3.0 documentation when it can be reached; otherwise keeps them and writes the line of design
  section 8.
- **Q15.13 Rule checks.** `rules.ts` `checkInvoice(doc)`: the rules listed in design 4.2 by id, each
  with `rule`, `path`, `message`, `severity`. Not the official Schematron.
- **Q15.14 Identifiers and OCR.** `participant.ts` (`parseParticipantId`, `participantOf`) and
  `ocr.ts` (`swedishOcr`, `ocrOk`) as design 4.2.
- **Q15.15 Proof and samples.** `packages/einvoice/test/`: six golden UBL files (domestic Swedish,
  reverse charge to Germany, intra-EU goods, export to Norway, credit note, invoice in EUR from a
  SEK entity) compared byte for byte; at least 40 planted faults each caught by its rule (KX1);
  participant ids and OCR. Script `einvoice:samples` in the root `package.json`
  (`tools/einvoice/samples.ts`) writes the six samples to `docs/samples/einvoice/`.
- **Q15.16 Mandate dates and documents.** The first step reads the e-invoicing mandate pages named
  in decision 024 when reachable and writes what changed as one line in `docs/DECISIONS.md`;
  otherwise the HUMAN_TODO line of design section 8. `docs/ARCHITECTURE.md` (the package),
  `docs/HUMAN_TODO.md` (the validator line), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KX1 e-invoice | 100 % of golden files equal; 100 % of planted faults caught | `pnpm test packages/einvoice` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. Track T15S uses the package when an invoice is posted.

## Frozen clauses changed

None.

## Out of scope

- Reading incoming e-invoices; CII (the other EN 16931 syntax); Factur-X or ZUGFeRD; national
  formats other than Peppol BIS.
- Running the official Schematron (it needs an XSLT 2 processor; the owner validates samples once,
  design section 8).
- Sending (T15V, T15S); building the model from records (T15S).

## Decisions taken by default

- The platform writes UBL itself, so any access point can carry it (design D18).
- A written subset of the rules by id instead of the official Schematron at run time.
- No XML library; a fixed-order writer.

## Step outline

Tier and effort are suggestions. No step changes isolation, sign-in or permissions. Each step
leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15XS01 | Package, model and mandate check | build | `packages/einvoice` skeleton, layout and dependency lines, `model.ts`, `xml.ts`; the mandate line in `docs/DECISIONS.md` or HUMAN_TODO. Proven by `pnpm verify` | sonnet, high | opus, medium | Q15.10, Q15.11, Q15.16 |
| T15XS02 | Identifiers and OCR | build | `participant.ts`, `ocr.ts`, tests. Proven by `pnpm test packages/einvoice` | sonnet, medium | sonnet, medium | Q15.14 |
| T15XS03 | UBL invoice | build | `toUbl` for 380, golden files for the domestic and reverse-charge samples. Proven by `pnpm test packages/einvoice` | opus, high | opus, high | Q15.12 |
| T15XS04 | UBL credit note and currencies | build | 381, BG-3, BT-111, the other four golden files. Proven by `pnpm test packages/einvoice` | opus, high | opus, medium | Q15.12, Q15.15 |
| T15XS05 | Rule checks | build | `rules.ts`, the planted faults. Proven by `pnpm test packages/einvoice` (KX1) | opus, high | opus, high | Q15.13, Q15.15 |
| T15XS06 | Samples | build | `tools/einvoice/samples.ts`, the script, `docs/samples/einvoice/*.xml`. Proven by `pnpm einvoice:samples` and a test that the files equal the golden ones | sonnet, medium | sonnet, medium | Q15.15 |
| T15XS07 | Harden | harden | What the reviews left open; escaping of every text member under a fuzz test. Proven by `pnpm test packages/einvoice` | opus, medium | opus, medium | Q15.11 to Q15.15 |
| T15XS08 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest --strict`; KX1, `pnpm kpi:k6 --gate` in the report | sonnet, medium | none | all |
| T15XS09 | Documents | docs | The lines of Q15.16. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.16 |

Order: T15XS01 first; T15XS02 and T15XS03 after it; T15XS04 after T15XS03; T15XS05 after
T15XS04; T15XS06 after T15XS05; then T15XS07 to T15XS09.
