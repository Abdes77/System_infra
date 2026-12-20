# Spec of track T17N: 1099 vendors and yearly 1099-NEC totals

Part 17 of `docs/plan/BUILD_ORDER.md`, work group M4, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-17.md`, section "Country packs re-cut (9 December 2026)" (U1 to
U4); it holds the exact names and this spec points at them. Step ids are `T17NS01` to `T17NS08`. No
migration, no online step. Branch `claude/final-build-t17n`. Needs: T17I (supplier payments) and T14U
(the US pack's `us-1099-nec` report and its thresholds).

Words: *Form 1099-NEC* reports, per calendar year, payments of at least the threshold made to a
non-employee for services; a *1099 vendor* is a supplier flagged for it; the *TIN* is the vendor's US
taxpayer identification number (a sensitive value). Payments by card are left out: the card processor
reports them on Form 1099-K. Nothing is filed: the totals prepare the forms.

## Where the track starts

- From T17I: the supplier `company` fields of part 17 4.6, `tenant.purchasing_payments` (its supplier,
  `legal_entity_id`, `paid_on`, amount in base currency, method, voided state), the `purchasing`
  contract group and hook, the K1 and K2 files of part 17, the field rules of the template roles.
- From T14K: `requirePack`; from T14C: `reportOf(pack, 'vendor_1099')`, `form1099Threshold(pack, year)`.
- Field rules (T03/T12D) can hide a field from roles; the record store removes hidden fields.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q17.90 Template fields.** `company.json` gains `form_1099` (boolean, "1099 vendor"), `form_1099_box`
  (choice, one option `nec`), `us_tin` (text, at most 11 characters, pattern of an EIN or SSN with or
  without hyphens); `roles.json`: `us_tin` readable and writable by `admin` and `finance` only (hidden
  for every other role). The template is sound.
- **Q17.91 Feature and contract.** Feature `purchasing.form1099` (off). `purchasing.form1099.totals`
  (member, read; `{ legalEntityId, year }` → `{ currency, threshold, rows: { supplierId, name, tin:
  string | null, tinMissing, total, payments, reportable }[] }`) in the `purchasing` contract.
- **Q17.92 The computation.** `packages/server/src/purchasing/form1099.ts`: payments of the entity to
  suppliers with `form_1099` true, whose `paid_on` falls in the calendar year (the day in the entity's
  time zone as stored), method not in the report's `excludeMethods`, voided payments left out, refunds
  subtracting; through the caller's store (a hidden payment amount is `FORBIDDEN` `totals_hidden`);
  `tin` is the stored value only when the caller can read `us_tin`, else the last four characters
  prefixed `***`, or `null` when empty (`tinMissing`); `reportable` when `total >= threshold` of
  `form1099Threshold(pack, year)`. An entity whose pack has no `vendor_1099` report answers `VALIDATION`
  `not_in_pack`.
- **Q17.93 Proof.** `packages/server/test/purchasing/form1099.test.ts`: the `us` pack, two years around
  the threshold change, card and bank payments, a voided payment, a refund, a supplier without TIN, a
  role that cannot read `us_tin`, a Swedish entity refused.
- **Q17.94 Isolation and permissions.** K1: the procedure in the isolation inputs; K2: the TIN shown in
  full only to roles that read `us_tin`.
- **Q17.95 Documents.** `docs/ARCHITECTURE.md` (1099 totals), `docs/HUMAN_TODO.md` (the threshold check
  of design U4 if the IRS instructions could not be read), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KF1 1099 totals | 100 % of fixture cases | `pnpm test packages/server/test/purchasing/form1099.test.ts` |
| K1 isolation leaks | 0 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the TIN case included | `pnpm kpi:k2 --gate` |

## What changes for people using the app

With `purchasing.form1099` on and the template upgrade applied: a supplier can be flagged as a 1099
vendor with its TIN, and a US company gets, per year, the payments to each 1099 vendor and which ones
must be reported.

## Frozen clauses changed

None.

## Out of scope

- Form 1099-MISC, 1099-K, W-9 collection, e-filing with the IRS, printing the forms, state copies.

## Decisions taken by default

- Cash basis by payment day, as the form requires; card payments left out.
- The TIN is a field of the supplier record, protected by the template's field rule, never copied.

## Screens for later

| Step | What the screen must do | API procedures |
| --- | --- | --- |
| T17N (new) | On the supplier form: "1099 vendor", the box and the TIN (shown to finance roles only); a yearly "1099-NEC" list per company with the reportable vendors and missing TINs, exported to a spreadsheet | records procedures, `purchasing.form1099.totals` |

## Step outline

Tier and effort are suggestions. T17NS05 decides who reads a sensitive field; its review is by Fable at
`high`. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T17NS01 | Template fields | build | The three fields and the field rule; the template test. Proven by `pnpm test packages/server/test/crm-template.test.ts`, `pnpm seed:templates` | sonnet, high | opus, high | Q17.90 |
| T17NS02 | Key and contract | build | `purchasing.form1099`; the procedure in the contract and schemas. Proven by `pnpm verify` | sonnet, high | opus, medium | Q17.91 |
| T17NS03 | Computation | build | `form1099.ts`, the handler, tests. Proven by `pnpm test packages/server/test/purchasing/form1099.test.ts` | opus, high | opus, high | Q17.92 |
| T17NS04 | Fixtures | test | The cases of Q17.93. Proven by the test | opus, medium | opus, medium | Q17.93 |
| T17NS05 | Isolation and matrix | test | K1 and K2 cases. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q17.94 |
| T17NS06 | Harden | harden | Repairs the reviews left open. Proven by `pnpm verify` | opus, medium | opus, medium | Q17.90 to Q17.94 |
| T17NS07 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,kpi:k1,kpi:k2 --strict`; KF1 in the report | sonnet, medium | none | all |
| T17NS08 | Documents | docs | The lines of Q17.95. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q17.95 |

Order: T17NS01 and T17NS02 first (either order); T17NS03 after both; then T17NS04 to T17NS08 in order.
