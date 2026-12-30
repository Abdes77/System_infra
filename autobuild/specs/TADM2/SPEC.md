# Spec of track TADM2: managed accounts, the platforms' invoices compared

Part 41, advertising. Cut out of track TADM on 25 December 2026 by the chain session of chain E: this is all of TADM that cannot be done
without TADY (the customer's money), and it must not hold TADM's pull request, for which nine tracks wait. Step ids: `TADM2S01` to
`TADM2S06`. Migrations: none; the columns stand in TADM's `4120` and `4123`. Branch: `claude/final-build-tadm2`. **Needs: TADM and TADY in
`main`** (and with TADM: TADS, TADK, TADH). It adds no feature key, permission, table or screen. Where this text and the merged code differ,
the code wins; `autobuild/COORDINATION.md` wins over both.

**What the track session reads:** `CLAUDE.md`; this file; of `autobuild/specs/TADM/SPEC.md` the requirements Q41.1262, Q41.1260, Q41.1266
(the rows `invoices.*`) and Q41.1273; of TADM's contract file (its archive, `TADM-contract.md`) the points 16, 24, 30, 31, 33, 36, 37 and 38 of
section 6 and the parts `invoice-rules`, `invoices` and `spending-gate` of section 7; TADMS25 as it was (`autobuild/steps/TADMS25.md` and
`moved-to-TADM2.json`, or their archive). It calls no platform and no Stripe.

**What it is for.** We pay the platforms for our customers. Until somebody compares what a platform bills with what we booked, money can be
lost without anybody knowing. So TADM keeps a gate shut: no deposit and no launch at a managed account while no comparison is registered. This
track makes the comparison with the real books, gives staff the procedures for it, and its last step opens the gate.

## Where the track starts

| From | Names | What they do |
| --- | --- | --- |
| TADM, `packages/server/src/advertising/managed/invoice-rules.ts` | `judgeInvoice` | the rule: media, fee and tax apart; 1 % of media; the ledger; `tax_unusual` |
| TADM, `packages/server-admin/src/advertising/invoices.ts` | `compareInvoices`, `acceptTax`, `InvoiceSource` | stores, compares, puts and ends the task; the ledger is an argument |
| TADM, `packages/server-admin/test/advertising/{invoice-compare.test.ts,stand-in-ledger.ts}` | the cases as a function of `InvoiceSource` | every case, run on a stand-in |
| TADM, `packages/server/src/advertising/managed/spending-gate.ts` | `registerInvoiceComparison`, `managedSpendingRefusal` | the gate |
| TADM, `packages/api-contract-admin/src/advertising/managed.ts`, `packages/server-admin/src/advertising/invoice-views.ts` | `invoiceRow`, `missingInvoiceRow`, `invoiceRowOf`, `missingInvoiceRowOf` | the shapes a screen gets |
| TADM, `managed/connect.ts` | `connectAdsTasks()` | connects TADS's alarms to tasks; TADY's are missing |
| TADM, `4123` | `platform.ads_invoice_lines` with `counted_minor`, `ledger_minor`, `surcharge_minor`, `tax_minor`, `unexplained_minor`, `why`, `accepted_by`, `accepted_at`, `accepted_note`, `version` | - |
| TADY, `packages/server/src/advertising/funds/index.ts` | `ledgerSpendOf`, `compareSpend`, `setFundsAlarm`, `view`, `summary` | the customer's ledger |
| TADS | `figuresOf` (or its name as merged), `adsNow`, spending by country and the dated rates where TADS has them | what the platforms' figures say |

A name that is missing and that nothing replaces: `STATUS: BLOCKED` with the name; never a copy.

## Requirements

**Q41.1290 The real source.** `invoiceSource()` in `packages/server-admin/src/advertising/` gives `compareInvoices` its four functions.
`accountOf`: our id of the account at a place, of an earlier round too (`ads_account_requests` holds the present one only); null: not found, the line
is `not_booked`.
`ledgerOf`: `ledgerSpendOf` of the account's tenant for the month; null while the tenant has no ledger. `countedOf`: TADS's figures of the
account for each day of the month in the account's zone, `complete` only when every day is settled. `expectedOf`: TADS's spending by country
served times the rate of the day, rows without a country at the dearest rate; null when TADS has neither; 0 and 0 only when managed campaigns
can name no place with a fee **and** the platform bills by the place that is named (not at Meta and LinkedIn). Each read has the tenant's own
database, opened as staff do, with its row in the tenant's log. An account whose tenant is gone: all three null, and nobody's ledger is asked.

**Q41.1291 One rule for the media.** The comparison of the media part with the ledger says the same as TADY's `compareSpend` for a line
without fee and tax. A test over 500 lines holds the two together; neither is copied. TADY's `funds.compare` stays as it is.

**Q41.1292 `invoices.put`, `invoices.get`, `invoices.accept`.** Router and file as TADM's staff procedures (`admin.core`).
- `put { platform, month, lines: { externalId, invoicedMinor, surchargeMinor, taxMinor, currency, version }[] }`, `advertising.money`, 1 to 500
  lines, no id twice, a month that has ended or runs. Answers for each line: stored with its verdict, `unknown`, `refused` for a line that contradicts
  itself (a fee above the invoice, an amount that is none), or `conflict` when `version` is old, with the present line, which the procedure reads.
  An unknown id says nothing else. `compareInvoices` and `acceptTax` write no audit row and store line by line: the procedure writes its rows so that a
  kill leaves no stored line without one, and never logs an error of the database unscrubbed (its detail can hold amounts). Amounts are minor units of a currency that `@erp/money` knows.
- `get { platform, month, cursor }`, `advertising.read`: the sums of media, fee, tax and our cost per currency, every line as `invoiceRow`, and, 100
  slots at a time, the accounts that spent in the month and have no line as `missingInvoiceRow`.
- `accept { platform, month, externalId, version, note }`, `advertising.money`: `acceptTax`, offered only on a line that holds `tax_unusual` (an accepted
  line without tax would set a rate of 0), and the procedure itself answers `refused` for a line without it: `acceptTax` takes any line with a rate.
  The view gets `expected` as the comparison had it, and a name for `setBy` and `acceptedBy` also of staff who are gone: without one the whole list throws. It accepts the tax rate of that line, nothing else: a
  difference of media or ledger stays.
- What the shapes of TADMS26a lack is added here before a screen uses them: the fee that was expected and the tax rate accepted before
  (computed, there is no column), the currency the account should have when the line has another one, the cursor, and in the sums of
  `get` how many lines they leave out because `mediaMinor` is null. The text of a note is in no audit row.
- Each change: the staff audit row, and the tenant's where there is one; ids, month and codes, never an amount. `get` is in
  `READ_ONLY_PROCEDURES`. **Complete for the staff's screen in one call** (TADU2): names beside ids, texts beside codes, digits beside amounts.

**Q41.1293 The alarm.** A line that is not `ok` has the task `invoice_mismatch` with the external id as subject and the alert
`ads_invoice_mismatch` within five minutes; a line that is put again and fits ends both. A month in which an account spent and that has no line on the 10th of the
next one has it too, by the platform's daily job, from the slots and with no tenant's id in a log.

**Q41.1294 Nothing is booked.** Neither fee, tax nor a difference ever reaches `bookSpend`, `view`, `summary` or an answer to a customer. A
difference in the ledger is corrected by staff in TADY.

**Q41.1295 TADY's alarms.** (Main since 30 December 2026: TADY tells staff itself, `funds/tell-staff.ts` with the alerts `ads_funds_alarm` and
`ads_funds_stranger`, counted in `platform.ads_alarms` under the platform `stripe`; `setFundsAlarm` has one listener. So this step first decides whether tasks are
still needed; if so the listener does both, and TADY's code `invoice_mismatch` gets another name than our task of that name.) `setFundsAlarm` in `connectAdsTasks()`, once per process, with the codes TADY has when it is merged: on 25 December
2026 `paid_without_money`, `refund_failed`, `dispute`, `fee_missing`, one more, and `share_open`, which is not in TADM's list of tasks: it is added there
with its text. Its Stripe ids (`in_…`) do not pass the check of a task's params: the task holds our `chargeId`, never the vendor's. A listener that
fails never fails its caller.

**Q41.1296 The gate opens.** The last building step calls `registerInvoiceComparison('platform-invoices')` where the client app, the worker and the
staff app start, and nowhere else. Before that step the gate is shut in production code; TADM's test `production code registers no comparison`
becomes: *exactly these starts register it, once*. It is registered only when TADY's money is registered in the same process: a comparison without a ledger is
none. Managed money still needs `deposits`, `opening`, the feature keys and a tenant that has paid.

## Attack cases

The groups and form of TADM's `managed/attacks/*.json`; ids `M9-1` on. One comes from TADM, word for word:

- **M8-6, staff with manage but without money put in an invoice.** Given: S has `advertising.read` and `.manage`, not `.money`. Attempt:
  `invoices.put { platform: "google", month: "2027-02", lines: [ { externalId: "1111111111", invoicedMinor: 1, taxMinor: 0, currency: "EUR" } ] }`;
  `invoices.get` for the same month. Expected: `invoices.put`: `FORBIDDEN` and no line stored; `invoices.get` answers.

Further ones, written first: a line for another platform's id; tenant B's account named beside A's; two staff who put one line at once; an old
`version`; `accept` for a line whose media differ; a month in the future; 501 lines and one id twice; a fee typed as tax and tax as media; a currency
without decimals typed as if it had two; TADY's ledger in another currency; a customer who looks at every procedure of its own after a mismatch; a
process that registers the comparison although TADY is not registered.

## KPIs

| KPI | Target | How it is measured |
| --- | --- | --- |
| KAD53 differences that nobody is told of | 0 of 2,000 seeded months with a planted difference above 1 % of media (invoice, ledger, fee, tax); 0 false alarms in 2,000 that fit | `node tools/kpi/ads-managed.mjs --only KAD53 --gate`, and `--plant all` with four planted faults (tolerance widened by the fee, ledger not compared, task without subject, gate opened without a ledger) |
| KAD22 of TADM | 0, as before, with the **real** registration in place of the stand-in | `node tools/kpi/ads-managed.mjs --only KAD22 --gate` |
| K1, K2 | pass, not worse than at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

The number KAD53 is confirmed by the chain session (25 December 2026). The acceptance core is full (order 764): KAD53 stands outside
`tools/accept/suites.json` with its own command and is named "not in the acceptance run yet".

## Steps

| Step | Title | Produces, files and tests | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- |
| TADM2S01 | What was merged, cases first | The table above checked name by name; differences in `docs/DECISIONS.md`; `managed/attacks/invoices.json` | `opus` high | `opus` high | Q41.1290 |
| TADM2S02 | The real source | `packages/server-admin/src/advertising/invoice-source.ts`, its test on TADY's real ledger and TADS's figures; TADM's cases of `invoice-compare.test.ts` run on it unchanged; Q41.1291 | `opus` high | **`fable` high** (money) | Q41.1290, Q41.1291, Q41.1294 |
| TADM2S03 | The procedures | `packages/api-contract-admin/src/advertising/managed.ts`, `packages/server-admin/src/procedures/advertising/invoices.ts`, `packages/server-admin/src/audit.ts`; matrix rows first; `packages/server-admin/test/advertising/invoices.test.ts`, `coverage`, `gate`, `no-record-data`; `the screen of invoices needs no second call`; K2 | `opus` high | `opus` high | Q41.1292, Q41.1293 |
| TADM2S04 | TADY's alarms, months without a line | `managed/{connect,tasks}.ts`, `managed/locales/en.json`, `managed/daily-check.ts`; `connect.test.ts` with every code, with and without a tenant; `connects tady` passes | `opus` high | `opus` high | Q41.1293, Q41.1295 |
| TADM2S05 | Review: does a wrong bill pass, does the gate hold | Own cases of a reviewer who did not see the work: 2 % of a month hidden behind a fee, tax, the ledger, two accounts, a line put twice; fee or tax that reaches a customer; managed money without a comparison. Findings mended in the same step by a builder, each with its case; KAD53 | **`fable` high** | - | all |
| TADM2S06 | The gate opens, documents, acceptance | The registration in `packages/server/src/jobs/index.ts`, `packages/server-admin/src/jobs/index.ts` and where the client app starts; TADM's test changed as Q41.1296 says; `docs/{ARCHITECTURE,HOWTO,RUNBOOK,THREAT_MODEL,HUMAN_TODO,BUILD_REPORT}.md`; KAD22 with the real registration, KAD53, K1, K2, K4, K6, `pnpm check:licences`, the full `pnpm verify` | `opus` high | **`fable` high** | Q41.1296 |

Each step passes typecheck, lint, `check` and one full `pnpm verify`; steps in turn, but S03 and S04 share no file and may run side by side. S06 comes last and
alone opens the gate: a track that stops before it leaves everything as safe as it was.

## Out of scope

Reading an invoice from a file or a platform; correcting a ledger; charging a customer for a fee or tax (the owner decides who bears them;
until then we do); screens (TADU2, brief TADMS36); the table of country rates (TADS).

## Decisions taken by default

1. The comparison runs in the staff's request: 500 lines are at most 500 short reads. Should that take more than 10 seconds in S03's test, the request stores the
   lines and a staff job compares them; the answer then says `comparing`.
2. A line may be put for the running month; it is compared, and its figures are "not complete", so it is never `ok` before the month is settled.
3. `Deploy:` "no migration, no variable. From this release managed accounts can be paid, once staff set `deposits` and `opening`."
