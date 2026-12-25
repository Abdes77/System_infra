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

- `invoices.put` and `.get` by Q41.1262. The rule of `funds.compare` is TADY's function, not a second one; tax stands apart; another
  currency is wrong.
- `externalId` leads to the tenant through its slot; the answer `unknown` says nothing else. Nothing is booked.
- An account whose slot has no tenant any more (closed by force, deleted): the line is stored without one and shown as such.
- `setFundsAlarm` in `connectAdsTasks()`, with its five codes.

## Done when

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
