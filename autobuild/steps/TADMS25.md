Moved to TADM2 on 25 December 2026 by the chain session of chain E: only the comparison with the real ledger needs TADY, and it must not hold the pull request nine tracks wait for. What replaces it is autobuild/specs/TADM2/SPEC.md; the rule, the alarm, the comparison on a stand-in ledger and the gate stay in TADM (TADMS25a, 25b, 19c).

# TADMS25 · Invoices, and TADY's alarms

- Mark: after TADS, TADY. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1262, Q41.1266, Q41.1260. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1262 Q41.1266
  Q41.1260`.

## Outcome

Staff put in a platform's monthly lines and learn which do not fit what we booked and which accounts have none; and the alarms of
the customer's money become tasks.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 8`
- with `req`: Q41.1262, Q41.1260, Q41.1266 (the row `invoices.*`)
- `packages/server/src/advertising/funds/index.ts` and the files it exports (`ledgerSpendOf`, `setFundsAlarm`); TADY's
  `funds.compare` in `packages/server-admin/src/procedures/advertising/funds.ts`
- `packages/db/migrations/platform/4123_ads_daily_look.sql` (`ads_invoice_lines`)
- `packages/server/src/advertising/managed/{connect,tasks}.ts`, `packages/server-admin/src/procedures/advertising/managed.ts`

## Owns

- `packages/server/src/advertising/managed/{invoices,connect,index}.ts`
- `packages/server/test/advertising/managed/{invoices,connect}.test.ts`
- `packages/api-contract-admin/src/advertising/managed.ts`,
  `packages/server-admin/src/procedures/advertising/{managed,invoices}.ts`, `packages/server-admin/src/audit.ts`,
  `packages/server/src/index.ts`
- `packages/server-admin/test/advertising/invoices.test.ts`, `packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts}`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `invoices.put` and `.get` by Q41.1262, and a member `surchargeMinor` for each line (the country fee the invoice names, or null).
  The rule is `judgeInvoice` (TADMS25a), the comparison of the media part TADY's `compareSpend`, not a second one: a test over 500
  lines without a fee shows that both say the same.
- **`counted`** is what TADS's figures say was spent in that month, and beside it what TADY's ledger booked (`ledgerSpendOf`):
  when these two differ, that is a difference of ours and is shown as one (`ledger_minor` keeps the ledger's). `expected` comes
  from TADS's spending by country and its dated rates when it has them, else null; with managed campaigns in the United States
  only and no rate for it: 0 and 0.
- **The alarm rises here**, where the invoice comes in: a line that is not `ok` puts `invoice_mismatch` with the external id as
  subject in the same request, so the alert `ads_invoice_mismatch` is out within minutes; a line put again that fits ends it. A
  month in which an account spent and has no line on the 10th of the next one is said by `compare_invoices`.
- **Fee and tax are our cost** (contract section 6, point 30): shown as `ourCostMinor` for the line, the account and the month,
  never written to a ledger, never given to `bookSpend`, never in anything the customer sees.
- **Complete for the staff's screen in one call** (TADMS36, now TADU2): `invoiceRow` and `missingInvoiceRow` of TADMS26a, with the
  customer's name, the currency and its digits, media, fee, tax, what was counted, the difference and why, `comparedAt`, who put
  it; changing a line that was compared takes its `version`, `CONFLICT` with the present line on an old one. Amounts come in as
  minor units: decimals are the screen's to turn.
- `externalId` leads to the tenant through its slot; the answer `unknown` says nothing else. Nothing is booked.
- An account whose slot has no tenant any more (closed by force, deleted): the line is stored without one and shown as such.
- `setFundsAlarm` in `connectAdsTasks()`, with its codes (the brief knew five; see below for the sixth).

## Done when

- `a platform's bill that differs raises our alarm`: put in through the procedure: the task, the alert, its end; with an expected
  fee; with a fee that covers a wrong line; with tax
- `fee and tax never reach the customer's money`: the ledger, `view()` and `summary()` of TADY are the same before and after, to
  the unit
- `the screen of invoices needs no second call`: each part of TADMS36 against the answer
- `invoices.test.ts` (both folders): at 1 % and above; put twice; 501 lines; unknown ids; a month without lines, by cursor; two
  currencies
- `connect.test.ts`: the five codes, with and without a tenant
- `attacks --step TADMS25`, `pnpm test packages/server-admin` and `pnpm kpi:k2 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tady`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/invoices.test.ts packages/server/test/advertising/managed/connect.test.ts
  packages/server-admin/test/advertising/invoices.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS25`, `pnpm
  test packages/server-admin`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS25`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS25` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Correcting the ledger (TADY).

## Review

By an agent that did not see the work, on Opus at high effort. Put in lines that name another platform's ids, repeat, contradict or
overflow. Who learns what? A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS12a: TADY's alarms carry Stripe ids such as `in_…`, which the parameter check of `putAdsTask` refuses, and TADY's contract has a sixth alarm code, `share_open`, that is not in our table. Settle both here.
- TADMS05b: `platform.ads_invoice_lines`: `set_by` is required; `ok` and `compared_at` are null together until a line is compared; `ledger_minor` may be negative or null; `account_id` needs a `tenant_id`; `tenant_id` may be null.
- TADMS12a (review): an alarm code with a digit is refused by `putAdsTask`; a listener must not fail its caller for it.
