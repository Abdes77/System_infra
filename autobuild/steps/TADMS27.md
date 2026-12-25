# TADMS27 · Staff procedures: money

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1266. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1266`.

## Outcome

Staff with the money right can ask money back, settle a transfer nobody can explain and write off a loss, within the limits the
rules set, and nobody else can.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.11 6.14
  8`
- with `req`: Q41.1266 (the rows `deposits.*`), Q41.1242, Q41.1243
- `packages/server-admin/src/procedures/advertising/managed.ts` (TADMS26)
- `packages/server/src/advertising/managed/{deposit-find,deposit-back,deposit-store}.ts`

## Owns

- `packages/api-contract-admin/src/advertising/managed.ts`,
  `packages/server-admin/src/procedures/advertising/{managed,deposits}.ts`, `packages/server-admin/src/audit.ts`
- `packages/server-admin/test/advertising/deposits.test.ts`, `packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts}`
- `packages/server/src/advertising/managed/index.ts`, `packages/server/src/index.ts`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **`deposits.list` is complete for the staff's screen in one call**: `depositAccount` and `depositRow` of TADMS26a: for each
  TikTok account of the customer what was put in, spent, read as balance and when, `leftAtMostMinor`, our cost so far,
  `writeOffMinor` with the day of its reading (the number of `gapMinor`, by the views of TADMS26c), whether money may be asked
  back and why not; for the customer what was received and what is free, null when a figure is unknown; each row with its state,
  what it waits for and who may settle it.
- `writeOff` and `settle` answer `too_much`, `too_early` and `twin_open` (TADMS20d) as codes with their text and the amount that
  would be allowed.
- Matrix rows first. `deposits.list`, `.back`, `.settle`, `.writeOff` as in Q41.1266; the amounts are tested inside the transaction
  by TADMS21's functions, not in the handler.
- **`.settle` also settles an unclear `outside` entry** (contract section 6, point 14): `done`, it was a transfer; `failed`, it was
  none. It ends `deposit_unclear` or `deposit_outside`. `.list` shows which rows wait for that.
- A second call with the same intent (a double click) does no harm: `settle` of a settled row is refused, `writeOff` by the gap
  that is left.
- Notes are kept in `ads_deposits.note` and the audit row and never leave the staff side. `.back` writes `back_asked_at` and
  `back_asked_minor` and queues the job.

## Done when

- `the money screen needs no second call`, and `leftAtMostMinor` never named as the customer's money, in a text or a member
- `what is shown is what is allowed`: for every line of the table of contract section 7 the amount in `deposits.list` is written
  off, and one unit more is refused
- `deposits.test.ts`: each right; amounts at and over the limit; settle `done` and `failed` of a deposit in doubt and of an unclear
  entry of either sign, with what `putIn` says before and after; two staff at once
- `attacks --step TADMS27`, `pnpm test packages/server-admin packages/api-contract-admin` and `pnpm kpi:k2 --gate` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server-admin/test/advertising/deposits.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS27`, `pnpm
  test packages/server-admin packages/api-contract-admin`, `pnpm kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS27`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS27` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- `invoices.*` (track TADM2).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Lower a customer's funds or raise what may be sent by any sequence of
these four procedures. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS18b: `balanceMinor` of `lossRoom` and `lossToReverse` is what lies there with every row of `a` in it. When a deposit back is found, pass a balance read after it left, or the older one less its amount; with the older balance the amount counts twice and the customer pays a loss of ours. A balance older than a deposit in leaves room that is too high until the next reading.
- TADMS18b (review): an unclear `outside` entry below 0 that staff settle as a transfer, or a deposit back in doubt settled as `done`, is "a deposit back that is found": call `correctLosses` in the same transaction, else the loss stands until the next reading. Lower the balance by the amount only when it was read before the money left. `amountBack` answers 0 for an amount below 0; the input of `deposits.back` refuses it.
- `twin_open` (TADM-F21) is built in TADMS20d, counted from now; show until when.
- TADMS12a (review): staff who end `deposit_outside` in the task list leave the row counted; show `deposits.settle` first.
