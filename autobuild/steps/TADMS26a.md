# TADMS26a · What a staff screen is told: the shapes, the texts, the links

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1266, Q41.1260, Q41.1262. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1266 Q41.1260
  Q41.1262`.
- Beside: wave 1 (contract section 6, point 29)

## Outcome

Every answer our staff procedures will give has one written shape that a screen can show without a second call, and a pure
function that makes it from our own rows, so that the two screen tracks and the steps that build the procedures cannot
understand it differently.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.10 6.14
  6.16 6.29 6.30 6.31 6.33 7.views 7.invoice-rules 8`
- `autobuild/steps/TADMS35.md` and `autobuild/steps/TADMS36.md` (moved to TADU2): their "Interfaces" and "Done when" say what a
  screen shows
- `packages/api-contract-admin/src/advertising/managers.ts` (the form of a contract file),
  `packages/api-contract-admin/src/{index,meta}.ts`
- `packages/server/src/advertising/managed/{request,reasons,rules,tasks,members,settings}.ts`; `AdsClosedAccount` in
  `packages/db/src/contract.ts`
- `packages/money/src/` (digits of a currency); the pages named in the comments of `rules.ts`, for the links

## Owns

- `packages/api-contract-admin/src/advertising/managed.ts` (schemas and their types only),
  `packages/api-contract-admin/src/index.ts` (exports)
- `packages/server/src/advertising/managed/links.ts`, `packages/server/src/advertising/managed/locales/en.json` (added texts,
  and that of `invoice_mismatch`), `packages/server/src/index.ts` (exports)
- `packages/server-admin/src/advertising/views.ts` (`taskRowOf`, `settingsViewOf`)
- `packages/server/test/advertising/managed/links.test.ts`, `packages/server-admin/test/advertising/views.test.ts`,
  `packages/api-contract-admin/test/advertising-managed.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- **Schemas, no procedure.** `contract.ts` is not touched: a contract without a handler breaks the staff app. TADMS26b, 25, 26
  and 27 add the procedures and use these schemas unchanged; a member may be added later, none renamed or removed.
- All schemas are fixed here: `accountRow` (of `accounts.list`), `accountDetail` (`accounts.get`), `taskRow`, `depositRow` and
  `depositAccount` (`deposits.list`), `invoiceRow` and `missingInvoiceRow` (`invoices.get`), `settingsView`. Strict objects;
  amounts as whole minor units beside `currency` and `currencyDigits` (from `@erp/money`, never a second table); instants as ISO
  text; the zone where a day is shown. `accountDetail` and `settingsView` say `spendingRefused` (contract section 6, point 37).
- **Complete for a screen**: every row names the customer (`tenantId`, `tenantName`), the platform and the account id; codes
  come with their text (`managedText`), so that a screen never builds a sentence from a code; `taskRow` has what to do, the
  platform's link, the name to type, the answers that are allowed, and the trade or Page **the task was opened for**; a row with
  an action says whether it may be tried (`mayAct`) and, when not, the code why. A deposit or request in doubt has `mayAct`
  false with `in_doubt`.
- **Money** (contract section 6, points 30 and 31): `leftAtMostMinor`, never "left": tax that TikTok took may be in it.
  `putInMinor`, `spentMinor`, `balanceMinor` with `readAt`, `ourCostMinor` (losses that stand). What is not known is null, never
  0.
- **A pause and why**: `pause: { cause, since, endsWhen } | null`. `cause` is the closed list of contract section 7 (`views`),
  ours, with `unknown` for anything else; TADMS26 fills it from the stop of an account. `funds`: `endsWhen` is `money_received`;
  `unpaid`: `tenant`.
- **The cut** (this step would be too long): here the functions for tasks and settings, which TADMS26b needs; those for
  accounts, deposits and invoices are TADMS26c. `views.ts` is staff-only code and stands in `packages/server-admin`; it is pure,
  takes typed facts and knows no database. `links.ts` and the texts stand in `managed/`, because the tenant's procedure
  (TADMS11b) uses them too.
- Texts for each state, reason, cause of a pause and code of a refusal, **and a label for each of the ten members of
  `members.ts`** (TADMS11b), in plain words, no blame. No later step of the second free half writes `en.json`.
  `invoice_mismatch` says: compare the invoice with the line, look for a country fee and enter it, and never book the difference
  to the customer.
- `links.ts`: code and platform to one `https` address at the platform where the thing is done, with the page it was read on, or
  null. No id of a customer in it but the account id where the platform's own address needs one.
- No schema has a member for a credential, a lead, a platform's raw message or a note of staff outside the staff side;
  `accountDetail` has the class and code of an error.
- **`about`**: `taskRow` of a trade check or a Page check has `about: { kind, id, label }`, the trade or Page as it stands now;
  `tasks.done` (TADMS26) takes it back and refuses with `CONFLICT` and the present one when it changed.

## Done when

- `advertising-managed.test.ts`: `a screen needs no second call`: the needs of TADMS35 and TADMS36 as a table (screen part,
  schema, member): each member is there, and an example of each schema for each state is accepted
- `views.test.ts`: `taskRowOf` for one task of every kind, `settingsViewOf` with every key set and unset; money members:
  `leftAtMostMinor` is described as "at most" in schema and text
- every cause of a pause and a cause nobody knows has a text; every member of `members.ts` a label; a currency without decimals
  and one with three
- attack cases in `views.test.ts`: a platform's message, a token, a name and an amount put into every text column of the facts
  come out nowhere but in the member made for them; a row of another tenant among the facts throws
- `links.test.ts`: every task code with every platform it can have answers a link or a null that is written down; only hosts of
  the five platforms
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/links.test.ts packages/server-admin/test/advertising/views.test.ts
  packages/api-contract-admin/test/advertising-managed.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS26a` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS26a --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS26a` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- The views of accounts, deposits and invoices (TADMS26c). Procedures (TADMS26b, 26, 27; `invoices.*`: TADM2). The tenant's
  shapes (TADMS11b). Any screen (TADU1, TADU2).

## Review

By an agent that did not see the work, on Opus at high effort. Draw both staff screens on paper from the shapes alone. What must
a person open elsewhere? Look for a member that says more than is known. A reviewer does not run the full `pnpm verify`
(contract section 1).
