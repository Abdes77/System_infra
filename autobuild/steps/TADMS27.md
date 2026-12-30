# TADMS27 · Staff procedures: money

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1266. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1266`.

## Outcome

Staff with the money right can ask money back, settle a transfer nobody can explain and write off a loss, within the limits the
rules set, and nobody else can.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.11 6.14
  7.deposit-settle 8`
- with `req`: Q41.1266 (the rows `deposits.*`), Q41.1242, Q41.1243
- `packages/server-admin/src/procedures/advertising/managed.ts` (TADMS26)
- `packages/server/src/advertising/managed/{deposit-settle,deposit-find,deposit-back,deposit-store}.ts`

## Owns

- `packages/api-contract-admin/src/advertising/managed.ts`,
  `packages/server-admin/src/procedures/advertising/{managed,deposits}.ts`, `packages/server-admin/src/audit.ts`
- `packages/server-admin/test/advertising/deposits.test.ts`, `packages/server-admin/test/{coverage.test.ts,gate/gate.test.ts}`
- `packages/server/src/advertising/managed/index.ts`, `packages/server/src/index.ts`,
  `packages/server/src/advertising/managed/locales/en.json` (the two refusals below)
- `packages/server/src/advertising/managed/deposit-store.ts` (one read of the rows as the views want them, under the order of `readAccount`; one function that notes `back_asked_at` and `back_asked_minor`, unless TADMS21 built it), `packages/server-admin/src/advertising/{money-views,views}.ts` (`mayTake`, the texts of `twin_open` and `no_entry`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- The procedures join `managedAdvertising` in `packages/api-contract-admin/src/advertising/managed.ts`.
- **`deposits.list` is complete for the staff's screen in one call**: `depositAccount` and `depositRow` of TADMS26a: for each
  TikTok account of the customer what was put in, spent, read as balance and when, `leftAtMostMinor`, our cost so far,
  `writeOffMinor` with the day of its reading (the number of `writeOffRoom`, by the views of TADMS26c), whether money may be asked
  back and why not; for the customer what was received and what is free, null when a figure is unknown; each row with its state,
  what it waits for and who may settle it.
- **`.settle` passes on the word of `settleDeposit`** (TADMS20d; it takes the account's `timeZone` too) and decides nothing itself. When it settled
  money back, `advertising.deposits` is queued to read the balance again: until then `seen_minor` may still hold what came back. Its input has one member more than
  Q41.1266, `entryOf: uuid | null`: the `outside` row whose entry is this deposit's (a line for `docs/DECISIONS.md`); a row that can
  take one names those that fit (`mayTake`, a new member of `depositRow`). `too_much`, `too_early`, `twin_open` with `mayFrom`, and
  the new code `no_entry` are answers with their text; `too_much` has the amount that would be allowed. The text of `twin_open`
  becomes: TikTok may still list this movement, or another one that it could be; from <time> on it can be answered. `no_entry`: money
  that came back is settled by the line of TikTok's list; when it is not there yet, the next look finds it.
- **What staff are told beside a deposit in that they want to call failed**: `done` is safe, for what never arrived shows up as
  an amount that may be written off some eight days later.
- Matrix rows first. `deposits.list`, `.back`, `.settle`, `.writeOff` as in Q41.1266; the amounts are tested inside the transaction
  by TADMS21's functions, not in the handler.
- **`.settle` also settles an unclear `outside` entry** (contract section 6, point 14): `done`, it was a transfer; `failed`, it was
  none. It ends `deposit_unclear` or `deposit_outside`. `.list` shows which rows wait for that.
- A second call with the same intent (a double click) does no harm: `settle` of a settled row is refused, `writeOff` by the gap
  that is left.
- Notes are kept in `ads_deposits.note` alone: never in the detail of an audit row, the tenant's or the staff's, in an event or a task
  (contract section 4), and they never leave the staff side. `.back` writes `back_asked_at` and
  `back_asked_minor` and queues the job.

## Done when

- `the money screen needs no second call`, and `leftAtMostMinor` never named as the customer's money, in a text or a member
- `what is shown is what is allowed`: for every line of the table of contract section 7 the amount in `deposits.list` is written
  off, and one unit more is refused
- `deposits.test.ts`: each right; amounts at and over the limit; settle `done` and `failed` of a deposit in doubt and of an
  unclear entry of either sign, with what `putIn` says before and after; `twin_open` and `no_entry` with their texts and
  instants; an `outside` transfer given to its deposit; two staff at once; the text of a note is in no audit row and no event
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

- TADMS18b (review): `amountBack` answers 0 for an amount below 0; the input of `deposits.back` refuses it.
- TADMS12a (review): staff who end `deposit_outside` in the task list leave the row counted; show `deposits.settle` first.
- TADMS26c (review): each `DepositRowFact` needs `currency`; `AccountMoneyFacts.currency` is the one `readAccount` answers, the account's own where there is no deposit. For `writeOffSpent` ask `writeOffReading` first for its day, as `writeOff` does.
- TADMS26c (review): `mayTake` and `no_entry` are added here, in `money-views.ts` too. `settle.mayFrom` is the first instant for any word; "failed" may be possible only later. `mayMoney` for `writeOff`, `settle` and `back` is `advertising.money` alone.
- TADMS26c (review): a deposit in doubt is shown as waiting for staff from its first moment, while the server looks for a day and no word is taken for five; the text of `twin_open` names another movement also where there is none: write the new text here.
- TADMS06c (review): a row of the views wants `tenantId`, `currency`, `balanceBeforeMinor`, `createdAt`, `nextLookAt`, `note` and `error`, which `readAccount` does not give. `spendingRefused` of each account's facts is what `managedSpendingRefusal()` answered for the top of the same answer. In `deposits.list` ask `writeOffReading` (by `staff`) first, then the spending through its day; the free amount is null while one figure is unknown, not the 0 of `freeMinor`.
