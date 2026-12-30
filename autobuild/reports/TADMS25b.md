STATUS: DONE

This step holds two pieces of work, built and reviewed apart and checked together on the merged `main`: TADMS25b and TADMS26c.

# Part TADMS25b

Built in lane 2 (`/var/tmp/tadm-lanes/2`) on TADMS25a and TADMS26b, uncommitted. No `save` and no full verify (contract section 3). Every command that starts Node ran through `lane.sh run 2`, the phases under the lock `phases`. The lane's database needed no migration run.

**Needs a decision before TADM2:** two names that contract section 7 does not have, `InvoiceSource.accountOf` and the answer `refused` (first two points of "Deviations").

## Done when

All on the final files, 30 December 2026.

- The four test files of the plan (`node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/spending-gate.test.ts packages/server-admin/test/advertising/invoice-compare.test.ts packages/server/test/advertising/managed/attacks/cases.test.ts packages/server-admin/test/advertising/managed.test.ts`): exit 0, 4 files, 294 tests passed, `tadm-checks tests: ok`.
  - `spending-gate.test.ts`: refused before any registration and after a reset; a second registration throws; a wrong name throws in every environment, and `stand-in` everywhere but under `APP_ENV=test`; a stand-in does not outlive `APP_ENV=test`; a second copy of the module is shut; `production code registers no comparison` reads every source file of `packages/` and `apps/` outside tests and finds the name nowhere but in its declaration and in the export of `packages/server/src/index.ts`.
  - `managed.test.ts`: `spendingRefused` is `no_invoice_comparison` before a registration, null with the stand-in, and `no_invoice_comparison` again after it.
  - `invoice-compare.test.ts`: 21 cases on the stand-in (fits, differs, fee named, expected, unsure, tax, ledger, currency), each with the whole stored row and the task; a fee one unit above the invoice; accepted, then put again: not accepted; put twice; 500 and 501 lines; two staff at once, for a first line and a later one; killed between line and task (the right to put a task is taken from the server's role), put right in three ways; the task per account and its end; `fee and tax never reach a booking`; the real `deleteTenant` in both orders.
- Attack cases M1-15, M1-19 (an account of B under a month of A, and an id of another platform) and M5-22 (10^15). `attacks --step TADMS25b`: exit 0, asked for 3. `attacks --complete`: exit 0, 147 cases.
- `needs tadh`: exit 0. `apart`: exit 0, 79 files read. `contract`: exit 0, 5 copies. `scope TADMS25b`: exit 0.
- `autobuild/steps/phases.sh`: typecheck exit 0, lint exit 0, check exit 0. The run before it was red in lint, and `scope` failed too, both only because of `.vitest/json/output.json`, a result file that a test run of mine had left behind. I removed it and ran both again; no code changed in between.
- Also run: `packages/server-admin/test/tenant-access`, all of `packages/server-admin/test/advertising` and `free-half.test.ts`: exit 0.
- **Planted faults:** 64, one at a time, each with a run of its test file: 9 in the gate, 3 in the procedure, 52 in the comparison. All 64 were caught, none needed a new test. A first run of the script could not read its results and was stopped by me in the middle; the one fault it left was taken out by hand and all 64 were run anew. **None is left:** `sha256sum -c` gives `OK` for the three source files against the sums taken before the first plant.

Rule 14: nothing generic was built, so nothing was searched for. Used: `judgeInvoice`, `putAdsTask`, `endAdsTask`, `instant`, `MANAGED_PLATFORMS`, `mapLimit`, `authDb`; in tests `scratchDatabases`, `races-support.ts`, `managedCase`.

Provides: `packages/server/src/advertising/managed/spending-gate.ts` (`registerInvoiceComparison(name: 'platform-invoices' | 'stand-in'): void`, `managedSpendingRefusal(): SpendingRefusal | null`, both also from `@erp/server`; `resetInvoiceComparisonForTests(): void`, from the module only and only under `APP_ENV=test`).
- `packages/server-admin/src/advertising/invoices.ts`: `compareInvoices(source: InvoiceSource, { platform, month, lines, setBy, now }): Promise<InvoiceAnswer[]>`, `acceptTax({ platform, month, externalId, version, by, note, now }): Promise<boolean>`, `INVOICE_LINES_MAX`, the types `InvoiceSource`, `InvoicePlace`, `InvoiceLine`, `InvoiceAnswer`.
- `packages/server-admin/test/advertising/stand-in-ledger.ts`: `comparisonCases(name, sql, worldOf)` runs the 21 cases on any `ComparisonWorld`: a source, `account(…)` that makes an account and `tell(place, month)` that makes figures and bookings true. TADM2 gives it a world on the real ledger. Also `standInLedger()`.
- `@erp/server` now also exports `judgeInvoice`, `InvoiceInput`, `InvoiceVerdict`, `InvoiceWhy`, `endAdsTask`, `instant`, `SpendingRefusal`.

How it behaves, for whoever builds on it:
- `compareInvoices` throws, with nothing written, for more than 500 lines, an account that stands twice, and a bad platform, month, staff id or instant. All else is an answer for each line.
- Each line has a transaction of its own, so one that conflicts keeps no other back. When a line or a task fails by an error of the database, the others are still done and then the call throws: read the versions again before the next try.
- A source that throws, or gives something that is no figure, counts as not known: the line is wrong and has its alarm; the log has ids and the class of the error only.
- Neither function writes an audit row: the procedure does (TADM2), without amounts and without the note.

Deviations:
- **`InvoiceSource` has a fourth function, `accountOf({ tenantId, platform, externalId })`.** The three of the contract want our `accountId`, but the slot has only the platform's id. Ours stands in the customer's database, which only a staff request may open, with a row in the customer's log, and `compareInvoices` has no request. Null: nothing else is asked, and the line is stored for the customer without an account. TADM2's spec speaks of three functions and needs the fourth.
- **A fourth answer, `refused`.** The brief wants the fee above the invoice "as an answer of that line", and the contract's three answers have none for it. It is also given for an amount that is none (below 0, a fraction, 2^52 or more) and for a currency that is not three capitals.
- **`acceptTax` takes `tax_unusual` out of the line's `why`, sets `ok` anew and ends the task when nothing else is wrong.** The brief does not say it. Without it the first line with tax of every account would stay wrong for good, because putting it again clears the acceptance. Its version goes up by one.
- An open task that names a month without any line is not ended by another month that fits: it comes from TADM2's daily job (its Q41.1293), and that month is still open.
- About 1,890 lines in the new files, 599 of them code; the aim is 770. The brief named no cut.

Also changed: none

Skipped: none

(Lines for `docs/DECISIONS.md`: at the end of this file.)

(Lines for `autobuild/FINDINGS.md`: at the end of this file.)

# Part TADMS26c

Built in lane 6 (`/var/tmp/tadm-lanes/6`) on TADMS25a and TADMS25b as built, uncommitted. No `save`, no full `pnpm verify` (contract section 3). Every command that starts Node ran through `lane.sh run 6`, the phases under the lock `phases`. Requirements Q41.1266 and Q41.1262 printed.

## Done when

All on the final files, 30 December 2026.

- **One example per state of a request, a deposit, a line.** `account-views.test.ts`: the nine request states, `none` and `closed`, the sixteen reasons. `money-views.test.ts`: the five deposit states. `invoice-views.test.ts`: not compared, fits, differs with each of the eleven reasons, and the missing row. Each view in the three files is parsed by its schema and compared as it is.
- **Left is at most, the write-off shown is the write-off allowed.** `money-views.test.ts`, the lines A to H of contract section 7's table through `depositAccountOf` (amount shown, its day, the action, `leftAtMostMinor`), line I as the closed account nobody can read (45.00), line J as "no reading a week old" (`too_early` with `mayFrom`) and "the day not settled" (`not_known`, null). The number is the one of `writeOffReading` and `writeOffRoom`, which `writeOff` itself uses.
- **Attack cases.** Marked texts (a platform's message, a token, a name, an amount) in the text members of the facts come out nowhere but in the member made for them (`no text of a column comes out ...`, `the legal name stands in ...`); a row of another tenant at every place of the facts, nested ones too, throws without a value in the error (accounts, detail, deposits, both invoice views; tasks by `taskRowOf`).
- **A null figure never becomes 0.** Tests for the account's money, the closed account, the customer's money, the fee of a line and the figures of a missing line.
- `tadm-checks.mjs needs tadh`: exit 0 (`ok`). `apart`: exit 0, 84 files read. `contract`: exit 0, 5 copies. `tests` with the four files of the brief: exit 0, 4 files, 228 tests.
- Also run: `views.test.ts`, `managed.test.ts`, `managed/tasks.test.ts`, `managed/free-half.test.ts`: exit 0, 4 files, 245 tests.
- `autobuild/steps/phases.sh`: typecheck exit 0, lint exit 0, check exit 0. (An earlier run was red in lint for the format of my own files; formatted, then everything ran again.)
- `tadm-checks.mjs scope TADMS26c`: exit 0 (`ok`).
- **Planted faults:** 38, one at a time (`.tmp/26c/plant.mjs`): a null shown as 0, another customer's or account's row, the least and the most of a range swapped (`mayFrom` of settle and of the write-off, the expected fee, the last ended deposit), the order of the pauses, texts in a wrong member, the name to type, the proof of a Page, the right for money. The first run missed two (money beside no request was not looked at by a test; the text of a protection); a test was added for each and both are caught. On the formatted files 37 were caught and one pattern was not found; with the pattern corrected it is caught. **None is left:** `sha256sum -c` gives `OK` for the three source files against the sums taken before the planting.

Uses of TADMS25b: the type `InvoiceInput` from `@erp/server` (defined by TADMS25a in `invoice-rules.ts`; the export line in `packages/server/src/index.ts` is 25b's). Nothing of `invoices.ts` or `spending-gate.ts` is imported; `StoredInvoiceLine` follows the columns of migration 4123.

Rule 14: nothing generic was built, so nothing was searched for. Used from what exists: `pauseOf`, `actOf`, `currencyOf`, `spendingRefusedOf`, `taskRowOf`; `putIn`, `moneyOf`, `leftMinor`, `maySettle`, `writeOffReading`, `writeOffRoom`, `proofOf`, `accountName`, `tradeOf`, `managedText`, `PLATFORM_RULES`.

Provides: in `packages/server-admin/src/advertising/`: `account-views.ts` (`accountRowOf(facts: AccountFacts): AccountRow`, `accountDetailOf(facts: AccountDetailFacts): AccountDetail`), `money-views.ts` (`depositAccountOf(facts: AccountMoneyFacts): DepositAccount`, `depositRowOf(facts: AccountMoneyFacts, row: DepositRowFact): DepositRow`, `leftAtMostOf(facts): number | null`, `pauseAmong(tenantId, stops: StopFact[])`, `errorOf(stored: Json | null)`, `ownRow`, `checkRows`), `invoice-views.ts` (`invoiceRowOf(facts: InvoiceFacts): InvoiceRow`, `missingInvoiceRowOf(facts: MissingInvoiceFacts): MissingInvoiceRow`, `StoredInvoiceLine`).
- `@erp/server` now also exports `putIn`, `moneyOf`, `leftMinor`, `maySettle`, `writeOffReading`, `writeOffRoom`, `proofOf`, and the types `DepositFact`, `BalanceRow`, `RequestRow`.

What whoever reads the facts (TADMS26, 27, TADM2) has to give:
- `AccountFacts.request` is the row of `tenant.ads_account_requests`, `closed` the row of `ads_closed_accounts()` for that very account; an older closed account is its own entry with `request: null`. `openTasks` are the open tasks of this account only, `stops` its stops of TADS.
- `AccountMoneyFacts.writeOffSpent`: ask `writeOffReading` first for its day, as for `writeOff`. `spentMinor` and `spentThrough` come from TADS; null stays unknown.
- `AccountDetailFacts.money.freeMinor` is null when a figure is unknown: `freeMinor()` of the rules answers 0 then, and that 0 must not be passed on.
- `InvoiceFacts.expected`: the fee that `expectedOf` answers. No column holds it; without it a line that names no fee shows no media and no cost.

Deviations:
- About 920 lines of code and 1,240 of tests, above the aim of 770; the brief named no cut and the step is whole.
- The action `back` stays open while a deposit is in doubt, because staff's ask is kept until the next claim (column `back_asked_at`). The account's and the row's own `mayAct` are `in_doubt` as the brief says.
- `entryOf` choices of a row (`mayTake`) and the code `no_entry` are TADMS27's; `settle` says whether any word with any outside entry is allowed, and `no_entry`, which never refuses every word alone, is not a code here.

Also changed: `packages/server/src/advertising/managed/locales/en.json` (the text `deposit_failed.given`: a row whose entry was given to another deposit must not say "it did not take place"), `packages/server-admin/test/advertising/view-facts.ts` (new: the typed facts that the three test files share).
- `packages/server/test/advertising/managed/attacks/leaks.json` (owned): the third line of `expect` of M7-12 now reads "the exact name to type is in accounts.get and tasks.list, and in no other answer of staff". Q41.1226 says that `accounts.get` shows the name and nowhere "only"; the spec's list of staff screens names it for `admin.advertising.tasks.*`; and contract section 6, point 33 wants each procedure complete in one call. Its step stays TADMS26.

Skipped: none

(Lines for `docs/DECISIONS.md`: at the end of this file.)

(Lines for `autobuild/FINDINGS.md`: at the end of this file.)

Also changed: `packages/server/src/advertising/managed/index.ts` (in place of `packages/server/src/index.ts`: the names given to other packages), `packages/server/test/advertising/managed/second-half.test.ts`, `packages/server/test/isolation/world.ts` (the code of TADMS06c, built and reviewed apart: reviewed steps share one full run, order 159; its reports and its part of `docs/ARCHITECTURE.md` come with that step), `packages/server-admin/src/advertising/money-views.ts` with its test and `packages/server-admin/test/advertising/view-facts.ts` (two gaps the review of TADMS06c mended), `packages/server-admin/test/advertising/invoice-compare.test.ts` (a text search that could meet digits of a random id, about 1 run in 50).

Changed after the full run: nothing but the lists `docs/DECISIONS.md` and `autobuild/FINDINGS.md`.

Lines for docs/DECISIONS.md:
- TADMS25b: attack case M8-6 (staff without money put in an invoice) is taken out of `people.json`: it needs the procedure `invoices.put` and stands word for word in `autobuild/specs/TADM2/SPEC.md`. Its number is not given again, and `cases.test.ts` names it as moved.
- TADMS25b: `InvoiceSource` has a fourth function `accountOf`, because our id of the account stands in the customer's database only, which `compareInvoices` may not open.
- TADMS25b: `compareInvoices` answers `refused` for a line that contradicts itself (a fee above the invoice, an amount that is none, no currency); an id that nobody has is `unknown` whatever else is wrong with the line.
- TADMS25b: accepting the tax of a line takes `tax_unusual` from that line and ends the task when nothing else is wrong; a line with nothing invoiced or with more tax than was invoiced cannot be accepted.
- TADMS25b: the accepted rate is that of the line accepted last by the clock, whatever its month, and never of the line that is being replaced.
- TADMS25b: a month that fits does not open again a task that staff ended by hand after the wrong line was compared; a wrong line that nobody was told of (a kill between line and task) asks for the task whenever a line of the account is compared.
- TADMS25b: the open task of an account whose place lost its customer ends when the line is put again, and one without a customer is put: one more critical mail, at a real change.
- TADMS26c: of several stops the one that must end first is said, in this order: unknown, module_off, plan_over, unpaid, portfolio, page_access, changed_outside, platform, staff, tenant, stopped, funds, total, limit, blind; of one cause the older. An unknown one comes first so that no end is promised.
- TADMS26c: a waiting account waits for the customer (not started, details, identity, funds), for staff (trade, identity with an open page_check, shut, manager, billing, mistake, unclear, by hand) or for nobody (stopped, old account, quota, slot); made, open, leaving, left and closed accounts say who by their open tasks.
- TADMS26c: staff may ask money back while a deposit is in doubt (the ask is kept); at an account that is left or closed money only comes back (`mayAct` false, `closed`).
- TADMS26c: a platform whose only entry is an older closed account also gets the entry of a platform never asked for, and `request` is offered there, not at the closed one.
- TADMS26c: an outside row whose entry was given to a deposit shows the text "Its transfer is counted at another deposit." and the entry's id without `given:`.

Lines for autobuild/FINDINGS.md:
- TADMS25b (open, for TADM2): `autobuild/specs/TADM2/SPEC.md` Q41.1290 and Q41.1292 and section 7 of the contract do not know `accountOf` and the answer `refused`. The source has to find the account of an earlier round too: `ads_account_requests` holds the present one only, and without an account the line is `not_booked`.
- TADMS25b (open, low, for TADM2): lines of other months that were stored as `tax_unusual` before a rate was accepted stay wrong until they are put again; the screen should say so beside "accept".
- TADMS26c (open, for TADMS26): Q41.1266 has `accounts.list` "from slots and tasks", but a row's state, reason and since stand in the customer's `ads_account_requests`; `accountRowOf` needs that row or the closed account, so the list has to read it per customer.
- TADMS26c (note, for TADMS26 and TADMS27): when TADMS26 adds `changed` and TADMS27 adds `mayTake` and `no_entry`, `views.ts` and `money-views.ts` have to fill them.

Verify: exit 0 in 5502 s (3858 test files, 175547 tests)
