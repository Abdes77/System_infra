# TADMS25b · The comparison on a stand-in ledger, and the gate before managed spending; what a staff screen is told (TADMS26c)

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- **One step in two parts** (contract section 1), closed with one report, one full run and one gate. What the part TADMS26c is stands in its
  own brief, `autobuild/steps/TADMS26c.md`: outcome, reading, rules, "Done when" and review hold as written there, but the checks of the
  plan, `scope`, `save` and the report carry the id TADMS25b. The rest of this brief is the part TADMS25b.
- Requirements: Q41.1266, Q41.1262, Q41.1260, Q41.1273. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1262 Q41.1260
  Q41.1273`.
- Beside: nothing

## Outcome

A month's lines are stored, compared and turned into the alarm by code that takes the ledger as an argument, so that every case
is tested here on a stand-in; and until a real comparison is registered, no managed account can be given money.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.16 6.24
  6.29 6.30 6.37 7.invoice-rules 7.invoices 7.spending-gate 8`
- `packages/server/src/advertising/managed/{invoice-rules,tasks,settings}.ts`
- `packages/server-admin/src/procedures/advertising/managers.ts` (how staff code reads and writes `platform`);
  `packages/server-admin/src/tenant-access.ts`
- `packages/server/src/advertising/transport/connected.ts`, `registerPlatformStop` (a registration that is asked each time)
- `packages/server/test/advertising/managed/attacks/{foreign-ids,people}.json`, the cases M1-15 and M8-6

## Owns

- part TADMS26c: `packages/server-admin/src/advertising/{account-views,money-views,invoice-views}.ts`,
  `packages/server-admin/test/advertising/{account-views,money-views,invoice-views}.test.ts`,
  `packages/server-admin/test/advertising/view-facts.ts`,
  `packages/server/test/advertising/managed/attacks/leaks.json` (the case M7-12)
- `packages/server/src/advertising/managed/spending-gate.ts`, `packages/server/test/advertising/managed/spending-gate.test.ts`
- `packages/server-admin/src/advertising/invoices.ts`,
  `packages/server-admin/test/advertising/{invoice-compare.test.ts,stand-in-ledger.ts}`
- `packages/server/test/advertising/managed/attacks/{foreign-ids,people,lying-platform}.json`,
  `packages/server/test/advertising/managed/attacks/cases.test.ts` (M1-15, M8-6)
- `packages/server/src/index.ts` (exports)
- `packages/server-admin/src/procedures/advertising/managed.ts`, `packages/server-admin/test/advertising/managed.test.ts` (the constant below)

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- **The gate** (contract section 6, point 37), `spending-gate.ts`: `registerInvoiceComparison(name)` once per process, a second
  one throws; `managedSpendingRefusal()` answers `'no_invoice_comparison'` until then, else null. It fails closed: no default,
  no setting, no environment variable and no row can open it. A name that is not `platform-invoices` is accepted only under
  `APP_ENV=test`, and a reset exists only there.
- **What staff are told follows the gate:** the constant `SPENDING_REFUSED` of TADMS26b in `procedures/advertising/managed.ts` goes, and
  `spendingRefused` of `managedSettings.get` is `managedSpendingRefusal()`, asked at each call; else staff read "refused" for good.
- It is **asked** by TADMS19b (each deposit in) and TADMS19c (each change that raises at a managed account); nothing else is held by it.
  Pausing, removing, money back, checks and leaving never ask it.
- `compareInvoices(deps, { platform, month, lines, setBy, now })` in `packages/server-admin`, because only the staff side
  reaches `ads_invoice_lines`. `deps` are functions: `accountOf`, which finds our account of a place, and `countedOf`, `ledgerOf`, `expectedOf`, for tenant, account and month; TADM2
  gives the real ones. The id leads to the tenant through the slot; one that nobody has is answered `unknown`, no more; a slot
  without a tenant keeps its line without one, and nobody's ledger is asked.
- **Refused before the write**: a fee above the invoiced amount, as the answer `refused` of that line and never as an error of the table.
  **Amounts of another currency** than the line's never go into `counted_minor` or `ledger_minor`: null, with `currency` in
  `why`.
- In one transaction: the line (replaced, `version` + 1, an old version is a conflict; `accepted_by`, `accepted_at` and
  `accepted_note` null again), its verdict, `counted_minor`, `ledger_minor`, `surcharge_minor`, `unexplained_minor`, `why`.
  **After it** the task `invoice_mismatch` with the external id as subject, put or ended. The task is one for each account and
  names a month: it ends only when no compared line of that account is still wrong, never because another month fits; a kill between the two is put
  right by comparing again.
- `acceptTax(…)`: staff accept a line's tax rate with a note (`accepted_note`, 1 to 500 characters, in no audit row); the next
  lines of the account are measured against it: `knownTaxBp` comes from the last line staff accepted, never from the last `ok` line, else the rate
  creeps a little each month and nobody is asked.
- The stand-in ledger is a test file with accounts, months, bookings and a currency; every case of the comparison runs on it,
  and TADM2 runs the same cases on the real one (exported as a function of `deps`).
- M1-15 is run here (`step` `TADMS25b`). M8-6 needs the procedure: it stands word for word in autobuild/specs/TADM2/SPEC.md and
  is taken out here, with a line for `docs/DECISIONS.md`.

## Done when

- everything under "Done when" of the brief TADMS26c
- `spending-gate.test.ts`: refused before any registration and after a reset; a second registration throws; `production code
  registers no comparison`: a test reads every source file of `packages/` and `apps/` outside tests and finds no call (TADM2
  changes this one test); a wrong name outside `test` throws
- `managed.test.ts`: `spendingRefused` is `no_invoice_comparison` before a registration and null with the stand-in
- `invoice-compare.test.ts`, on the stand-in: fits, differs, fee named, expected, unsure, tax, ledger, currency; a fee one unit
  above the invoice; accepted, then put again: not accepted; put twice; 500 and 501 lines; two staff at once; killed between
  line and task; the task per account and its end; `fee and tax never reach a booking`
- attack cases: another platform's id, an id of tenant B under a month of A, 10^15, a line for an account closed by `force`: no
  task for a tenant, no booking
- `attacks --step TADMS25b` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/spending-gate.test.ts
  packages/server-admin/test/advertising/invoice-compare.test.ts
  packages/server/test/advertising/managed/attacks/cases.test.ts packages/server-admin/test/advertising/managed.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step
  TADMS25b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS25b` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS25b --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS25b` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- The procedures `invoices.*`, TADY's ledger, registering the comparison (track TADM2). Asking the gate (TADMS19b, 19c).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Open the gate without a comparison: by a
setting, an environment, an import, a second copy of the module, a test helper in production code. Then make the comparison say
`ok` to a wrong bill. A reviewer does not run the full `pnpm verify` (contract section 1).
