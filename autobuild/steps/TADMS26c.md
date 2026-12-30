# TADMS26c · What a staff screen is told: accounts, money, invoices

- **Built as a part of the step TADMS25b** (contract section 1): every command, `scope`, `save` and the report carry that id when it is joined.
- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1266, Q41.1262. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1266 Q41.1262`.
- Beside: nothing

## Outcome

From our rows and rules follows, without a database, everything a member of staff sees of an account, its money and a line of an
invoice, and what is not known is said to be unknown.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.10 6.14
  6.25 6.29 6.30 6.31 6.33 6.36 6.37 7.views 7.invoice-rules 7.deposit-gap 7.deposit-settle 8`
- `packages/api-contract-admin/src/advertising/managed.ts`, `packages/server-admin/src/advertising/views.ts` (TADMS26a)
-
  `packages/server/src/advertising/managed/{request,reasons,deposit-amount,deposit-loss,deposit-gap,deposit-settle,invoice-rules,spending-gate}.ts`
  as far as they are there

## Owns

- `packages/server-admin/src/advertising/{account-views,money-views,invoice-views}.ts`
- `packages/server-admin/test/advertising/{account-views,money-views,invoice-views}.test.ts`
- `packages/server/src/index.ts` (exports)
- `packages/server/test/advertising/managed/attacks/leaks.json` (the case M7-12)

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `accountRowOf`, `accountDetailOf`, `depositAccountOf`, `depositRowOf`, `invoiceRowOf`, `missingInvoiceRowOf`: typed facts of
  ours in, a value the schema accepts out. Facts that TADS gives are plain members of the input, null while unknown; none is
  read here.
- Money: `putInMinor`, `spentMinor`, `balanceMinor` with `readAt`, `leftAtMostMinor`, `writeOffMinor` (`writeOffRoom` for
  `writeOffReading` of staff, with its day, or why there is none yet), `ourCostMinor` (proven tax and standing losses). A
  deposit or request in doubt has `mayAct` false with `in_doubt`. `settle` and `writeOff` with `mayFrom`: from `maySettle`; from
  the oldest dated reading that is not a week old yet. An id `given:<id>` (contract section 6, point 14) is shown as the id, and
  the row as given to another.
- Texts beside codes: `waitsForText` of a deposit from `deposit_waits`, of an account from `who`; `madeHowText` from `made_how`.
- **The schema does not see whose a nested row is**: each function throws when a deposit, request, stop, slot or line among its facts
  names another customer than the answer, and the error repeats no value.
- **The attack case M7-12 is wrong by the spec's words and is corrected here**; its step stays TADMS26. The third line of `expect` becomes
  "the exact name to type is in accounts.get and tasks.list, and in no other answer of staff". Reason, for the report: Q41.1226 says that
  `accounts.get` shows the name and nowhere "only"; the spec's list of staff screens names it for `admin.advertising.tasks.*`; and contract
  section 6, point 33 wants each procedure complete in one call.
- `pause` from the facts of a stop: the closed list of contract section 7; two at once: the one that must end first.

## Done when

- one example per state of a request, a deposit, a line; each accepted by its schema with every member filled or null for a
  reason
- `left is at most`, `the write-off shown is the write-off allowed`: the lines of contract section 7's table
- attack cases: a platform's message, a token, a name and an amount in every text column of the facts come out nowhere but in
  the member made for them; a row of another tenant at every place of the facts, nested ones too, throws
- a null figure never becomes 0
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server-admin/test/advertising/account-views.test.ts packages/server-admin/test/advertising/money-views.test.ts
  packages/server-admin/test/advertising/invoice-views.test.ts
  packages/server/test/advertising/managed/attacks/cases.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS26c` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS26c --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS26c` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Reading the facts and the procedures (TADMS26, 27, TADM2).

## Review

By an agent that did not see the work, on Opus at high effort. Draw the three screens on paper from the values alone. Look for a
member that says more than is known. A reviewer does not run the full `pnpm verify` (contract section 1).
