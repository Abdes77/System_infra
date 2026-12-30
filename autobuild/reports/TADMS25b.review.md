This step holds two pieces of work, built and reviewed apart and checked together on the merged `main`: TADMS25b and TADMS26c.

# Part TADMS25b

# TADMS25b · review

Reviewed in lane 2 (`/var/tmp/tadm-lanes/2`), uncommitted, by an agent that did not see the work. The builder's four test files passed
as they were (294 tests). Two faults were found and mended, each with a test: the proof that no production code opens the gate did not
read all production code, and a wrong line could end an alarm that was not its own. 13 of the 31 faults I planted in the builder's
code passed every test of the builder; each has a test now. The gate itself, the procedure, the stored line and `acceptTax` are as
the builder wrote them. No frozen contract file changed. Nothing was copied from elsewhere (rule 7): no row for `THIRD_PARTY.md`.

Changed after the full run: nothing. The review was made in the lane before it.

## Problems found

1. **SHOULD, the gate's proof ("Done when": a test reads every source file outside tests): production code in a folder named `test`
   was not read** (mended, in the test).
   `production code registers no comparison` passed over every folder named `test`, `tests`, `e2e`, `dist` or `coverage` at any depth.
   `packages/server/src/inbox/channels/test/` is production code (the test channel of the inbox: `adapter.ts`, `transport.ts`,
   `webhook.ts`, imported by `routes/inbox-hooks.ts` and `inbox/send/job.ts`). `registerInvoiceComparison('platform-invoices')`
   planted in `adapter.ts` passed all 16 tests of the gate: the gate could have been opened there and the step's own proof stayed green.
   - Now these five names are passed over only at the top of a package or an app, beside `src`; further down such a folder is
     production code and is read. `node_modules` and folders that begin with a dot are passed over everywhere, as before.
   - Tests: `reads production code in a folder named like a folder of tests, and no test` (a tree made in the temporary folder: four
     files that must be read, nine that must not, each holding a call); the real `adapter.ts` is named among the files that must have
     been read. The same plant is caught now.
   - Not closed, and not closable by reading names: a call whose name is put together at run time (`server['register' + '…']`). A
     later builder who takes a short cut writes the name; nothing more is claimed.
2. **SHOULD, the alarm: a wrong line took over the month of a task that waits for a month without a line, and ended it when the
   line fitted** (mended, `invoices.ts`, `taskSteps`).
   The builder decided, and wrote into the lines for `docs/DECISIONS.md`, that an open task naming a month without any line is not
   ended by another month (TADM2's daily job asks for it, Q41.1293). That held only while the other month fitted. A wrong line of
   February replaced `month: January` by February; when February was put right the task ended, with January still without a line.
   Nobody was told again until the job's next run, and that run opened a new task, so a second critical mail.
   - Now a wrong line that meets such a task asks for it again (`count` + 1) and leaves its month. When that month gets a line that
     fits, the same task goes on with a month that is wrong, or ends when none is.
   - Test: `for a month without a line keeps that month while another month is wrong, and does not end when that one fits`.
3. **SHOULD, honest tests: 13 of 31 planted faults passed every test of the builder** (tests added, no code changed for them):
   - the staff user of the first writing kept as `set_by` when another replaces the line: `names who put the line in last, not who
     put it in first`;
   - the accepted rate taken from the latest month instead of the line accepted last, and the rate rounded down instead of to the
     nearest basis point: `is the rate of the line accepted last by the clock, whatever its month, to the nearest basis point`
     (April accepted at 30 %, then February at 10 %; 2 of 3 is 6667 basis points);
   - the same number at another platform taken for the same account, in three places (the accepted rate, the wrong lines, the
     tasks): `the same number at another platform is another account: lines, task and accepted tax are its own`. Only `(platform,
     external_id)` is unique in `platform.ads_slots`, and all five platforms number their accounts;
   - a task that ended by itself counted as "somebody was told": the builder's test of the race stored the other's line but not the
     other's asking, which is exactly the order in which the alarm was lost. It is two cases now (`another stores it`, `another
     stores it and asks for the task`);
   - a task that staff ended for a customer counted for the same account once it is nobody's: `that staff ended for a customer
     tells nobody of the account once it is nobody’s`;
   - the figures and the ledger asked although no account was found: one assertion in `a source whose … leaves the line wrong`;
   - a line that the database refuses passed over in silence: `a line that cannot be written fails the call, after the others were
     stored and have their task` (a trigger refuses one account's line);
   - `acceptTax` ending the task because the accepted line fits, though another month is wrong: `ends no task while another month
     of the account is wrong: the task goes on with that month`;
   - a registration in a production folder named `test`: point 1;
   - what staff are told given only to those with the right to money: `why no money may go in is told to whoever may read the
     settings, without the right to money too` (`managed.test.ts`).

## The builder's choices, judged

- **The fourth function `accountOf`: kept.** The three functions of contract section 7 take our id of the account. The place
  (`platform.ads_slots`) has the platform's id and the customer only; our id stands in the customer's own database, which only a
  staff request may open, with its row in the customer's log, and `compareInvoices` has no request. So the source must give it.
  Followed through: an answer that is no uuid, or a failure, counts as not known; then nothing else is asked (tested now), the line
  is stored for the customer without an account and can never be `ok`. No other reading of the contract's three functions works
  without it. Contract section 7 and TADM2's Q41.1290 need the line (below).
- **The answer `refused`: kept.** The brief itself asks for it ("refused before the write … as an answer of that line"), and the
  contract's three answers have none. `unknown` is decided first, so a line for an id that nobody has says nothing else whatever
  its amounts are. A refused line is not stored and has no task: the member of staff who typed it reads the answer at once.
- **`acceptTax` takes `tax_unusual` off the accepted line and ends the task: kept.** Asked of it:
  - *Can it end a task while another line of the account is wrong?* No. It ends nothing itself: it calls the same `settleTasks`
    as the comparison, which reads every wrong line of the account in every month. With March wrong and February accepted the task
    stays open, goes on with March, and no second task and no second mail come of it (tested now; a fault planted there is caught).
  - *Can it make a wrong bill `ok`?* Only in the one way it is for: a line whose single remaining reason is the tax, by a named
    member of staff, in the present version, with a note. Every other reason stays (`array_remove` of the one code; tested by the
    builder, and a fault that empties `why` is caught). A line with nothing invoiced or with more tax than was invoiced cannot be
    accepted. A line that is put again loses the acceptance and is measured against the other accepted lines, never against
    itself, so a replaced line cannot carry a changed tax through.
  - What it leaves open is 25a's rule and not this step's: beside an accepted rate, tax within 1 % of the invoice fits; and
    accepting a line without tax sets a rate of 0, beside which up to 1 % of tax fits where before only 0 did (line for
    `autobuild/FINDINGS.md`).
- **One transaction for each line, the tasks after all lines, the call throws at the end when a line or a task failed: kept.** One
  line that conflicts or fails keeps no other back; the lines that were written have their task before the error is thrown (tested
  for a task that fails by the builder, for a line that fails now).
- **A task that staff ended by hand is not opened again by a month that fits: kept.** It is opened by a line that is wrong when it
  is compared, and by a wrong line that nobody was told of.
- **An account whose place lost its customer: the customer's task ends and one without a customer is put, at the next comparison:
  kept.** It is one more critical mail, at a real change of whose account it is.
- **A source that throws or answers nonsense counts as not known: kept.** The log line has the customer's id, the platform, which
  figure, and the class of the error; a fault that adds the account or the message is caught.
- **Size** (about 1,890 lines, 599 of them code): no rule was cut to fit, and the brief named no cut. Kept.

## Tried and not broken

- **Opening the gate without a comparison.** By a setting or a row: the module reads none. By the environment: ten values of
  `APP_ENV` and three invented variables are tested; planted and caught: `testing` taken for `test`, `NODE_ENV` taken for `APP_ENV`,
  the name in other letters, a reset that only does nothing outside a test. By an import: importing changes nothing; the package
  gives the question and the registration and not the reset (planted: caught). By a second copy of the module: shut (the builder's
  test). By a helper in production code: planted in `packages/server-admin/src/testing.ts` and where the staff app starts
  (`apps/admin/server/index.ts`): both caught; in a production folder named `test`: point 1. `APP_ENV=test` alone opens nothing:
  a stand-in must be registered, and no production code does.
- **What staff are told.** Asked at each call (planted: an answer kept once the gate was open; caught by the builder's test).
- **Two staff at once on the lines of one account.** The same line: one is told, for a first line and for a later one (the
  builder's test; without the row lock it fails). Different months: every writer of a task reads lines and tasks again after its
  own write, so the last one sees the other's line. Run to break it: three staff at once on one account, 60 rounds each, puts and
  acceptances mixed, in eight runs (one, two, three and four months; three shares of wrong lines; five seeds). After every round:
  no open task without a wrong line, exactly one with one, and it names a month that is wrong. It held in all 480 rounds. The
  hammer is not part of the suite (`.tmp/r25b/hammer-part.ts`).
- **A kill between line and task.** The line is stored, the call throws, no task: put right by the same line again, by an old
  version of it and by another month (the builder's three cases), also for an account that became nobody's in between (new).
  A kill between `acceptTax` and its task leaves an alarm open that should have ended: the next comparison or acceptance of the
  account ends it. Never the other way round.
- **A customer's id or amount reaching another customer, an audit row or a log.** The figures of customer A are written only when
  the place still names A inside the transaction, with A's row locked; else the line is stored without figures. A task holds the
  month and nothing else and is for staff. Neither function writes an audit row. The note is checked before the write, so that no
  error of the table can repeat it; it stands in `accepted_note` and nowhere else (the builder's test reads three tables). Lines and
  tasks of a deleted customer go with it (`lifecycle/delete.ts`), tested in both lock orders against the real `deleteTenant`.
- **Making the comparison say `ok` to a wrong bill.** Each of these stays wrong: a figure that is missing, fails, is no number, is
  in another currency or not complete; a ledger that is missing; an account that is not found; a customer that left while its
  figures were read; a rate taken from another account, from the same number at another platform, from the line's own old version,
  from a line that merely fitted. `ok` is written only from `judgeInvoice`'s verdict or by `acceptTax` as above.
- **The moved attack case.** M8-6 stands word for word in `autobuild/specs/TADM2/SPEC.md` (line 81); the numbering test lets
  exactly that id be missing and nothing else.

## What the next steps must know

**TADMS26c (what a staff screen is told of invoices)**
- A stored line is always compared: `ok` and `compared_at` are never null for a line written here. `counted_minor` and
  `ledger_minor` are both null whenever `why` holds `currency`, also the one that was in the line's currency; `unexplained_minor`
  is null then too. A line that is `ok` always has both. This is what `brokenInvoice` asks.
- After `acceptTax` the line has no `tax_unusual`, may be `ok`, has `accepted_by`, `accepted_at`, `accepted_note`, and **its
  `version` went up by one**: an action built from an older row is refused. A line put again has no acceptance.
- `acceptTax` answers false for a line with nothing invoiced or with more tax than was invoiced: `accept.mayAct` is false there.
- `tenant_id` null: the place names no customer. `account_id` null beside a customer: the source found no account. Both are
  "unknown", never 0, and such a line is never `ok`.
- `set_by` is who put the line in last. The media, our cost and the expected fee have no column: they are computed.
- The task of an account names **one** month, while several may be wrong, and it may name a month that has no line at all. A
  screen lists wrong lines by `ok = false`, never by the tasks.
- Lines of other months that were stored as `tax_unusual` before a rate was accepted stay wrong until they are put again or
  accepted themselves (the builder's finding).
- `spendingRefused` is `managedSpendingRefusal()`, asked in the handler at each call; a view takes it as a fact and keeps none.

**TADMS19b (and 19c)**
- Ask `managedSpendingRefusal()` (`managed/spending-gate.ts`, also from `@erp/server`) under the locks at each claim and keep no
  answer; null: the money may go. The code `no_invoice_comparison` is in `REFUSALS` already.
- In a test: `registerInvoiceComparison('stand-in')`, possible only with `APP_ENV=test` (`.env.test` has it), and afterwards
  `resetInvoiceComparisonForTests()`, which the package does not give: import it from the module's path. A second registration
  throws, so reset before registering again. A test file that calls either runs with its own module context
  (`vitest.config.ts`, "changes module state"), so one file's stand-in never opens the gate for another.
- **A helper that registers the stand-in lives in a folder of tests at the top of a package** (`packages/*/test/**`). Anywhere under
  `src`, also in a `testing.ts` or a folder named `test`, the test `production code registers no comparison` is red, and rightly.
- The gate is state of one copy of the module in one process: every process that asks it must have registered.

**Track TADM2**
- `InvoiceSource` has four functions; `accountOf` must find the account of an earlier round too (the builder's finding). The
  answers are four: `refused` is new for Q41.1292. `conflict` comes without the present line: the procedure reads it.
- `compareInvoices` and `acceptTax` write no audit row, commit line by line, and can throw after lines were stored. The procedure
  writes its rows so that a kill leaves no stored line without one, and scrubs an error of the database before it is logged.
- `comparisonCases(name, sql, worldOf)` of `stand-in-ledger.ts` runs the 21 cases on any `ComparisonWorld` (`source`, `account`,
  `tell`). `sql` must reach `platform.ads_slots`, `ads_invoice_lines` and `ads_tasks` as their owner.
- The daily job of Q41.1293 puts the task with `params: { month }` for a month without a line. The comparison leaves that task and
  its month alone until the month has a line; a wrong line of another month only raises `count`. It is the same task as the
  mismatch of that account, so the alert mails once for both.
- Registering: Q41.1296 as it stands. The test `production code registers no comparison` now reads folders named `test` below
  `src` too; "exactly these starts register it, once" must keep that.
- TADY's alarm of the name `invoice_mismatch` (TADMS25a's review) is still open.

(Lines for `docs/DECISIONS.md`: at the end of this file.)

(Lines for `autobuild/FINDINGS.md`: at the end of this file.)

## Ran:

All through `/home/user/System_infra/autobuild/steps/lane.sh run 2`, on 30 December 2026. Full runs of other lanes held the machine
for about an hour in between; the commands waited.

- The builder's work as it was: `node autobuild/steps/tadm-checks.mjs tests` with the four files of the plan: exit 0, 294 passed.
- On the final files: the same command: exit 0, 4 files, 304 passed (`spending-gate.test.ts` 17, `invoice-compare.test.ts` 77,
  `cases.test.ts` 151, `managed.test.ts` 59).
- On the final files: `node autobuild/steps/tadm-checks.mjs needs tadh`, `apart` (79 files read), `contract` (5 copies),
  `attacks --step TADMS25b` (asked for 3), `attacks --complete` (147 cases), `scope TADMS25b`, `report TADMS25b 'Rule 14:'
  'Provides:'`: each exit 0.
- On the final files: `flock /var/tmp/tadm-lanes/lock/phases … lane.sh run 2 autobuild/steps/phases.sh`: typecheck exit 0, lint
  exit 0, check exit 0. `pnpm exec biome check` on the four files I changed: exit 0.
- Not run, as the rules say: `save`, a full `pnpm verify`.
- **Planted faults**, one at a time by `.tmp/r25b/plant.mjs`, each with a run of the test file concerned, the file put back after
  each; none is one the builder planted. First on the builder's files: 31 (4 in the gate, 1 in the package's exports, 3 calls in
  other production files, 2 in the procedure, 21 in the comparison), of which 13 were not caught (point 3). Then on the final
  files: all 31 again and 2 in the code of point 2: 33 of 33 caught. Among those caught from the start: ids not checked before the
  query, a place without a customer answered as unknown, the time of the first comparison kept, customer and account of the first
  line kept, an acceptance of nothing answered true, the note cut, `ok` left as it was by an acceptance, a line of another month
  taken for the present one, the account in the log, the present line not locked. **None is left**: after the last run
  `sha256sum -c` gives `OK` for the seven source files that were planted in (`invoices.ts` is `af08036d6f2cf27c…`, with the change
  of point 2; the other six have the builder's and `main`'s sums).
- **The hammer** (`.tmp/r25b/hammer-part.ts`, appended to the test file for the run and taken out again): eight runs of 60 rounds,
  three staff at once. The first three used random numbers whose low bits repeat and hit one month only; the five after it used
  better ones. The rule held in every round of all eight. Four runs ended red on my own measure of how much had happened (fewer
  than four tasks ended, or fewer than 61 lines stored), not on the rule; in the three that were green at least 61 lines were
  stored and four tasks ended, in the one-month run nine tasks were opened and nine ended.
- One test of mine was wrong at first (two tasks opened at the same instant, compared in an order that the database does not
  promise); it got a later instant. No test of the builder was weakened; one was split into two cases, one got an assertion more,
  and the revoke and grant of the kill moved into a helper that a second test uses.

## Read:

- `autobuild/steps/TADMS25b.md`; `autobuild/steps/TADM-contract.md` parts 1 to 4, 6.16, 6.24, 6.29, 6.30, 6.37, 7 (`invoice-rules`,
  `invoices`, `spending-gate`), 8; Q41.1262, Q41.1260, Q41.1273; `autobuild/reports/TADMS25b.md`; `autobuild/reports/TADMS25a.review.md`
  ("What TADMS25b must know", its lines and its form); `autobuild/steps/TADMS26c.md`; `autobuild/specs/TADM2/SPEC.md` Q41.1290 to
  Q41.1296, the attack cases and the plan of its steps.
- The work: `git status --short`, `git diff HEAD`, and in full `invoices.ts`, `spending-gate.ts`, `spending-gate.test.ts`,
  `invoice-compare.test.ts`, `stand-in-ledger.ts`; the changed parts of `managed.ts`, `managed.test.ts`, `index.ts`,
  `cases.test.ts` and the three files of attack cases (M1-15, M1-19, M5-22, M8-6); the builder's list of planted faults
  (`.tmp/s25b/plant.mjs`), to choose others.
- Followed to its callers and readers: `judgeInvoice` and `invoice-rules.ts` in full; `tasks.ts` in full (`putAdsTask`,
  `endAdsTask`, the rule of `invoice_mismatch`); the migrations `4121_ads_slots.sql` (the table, the unique key, `ads_slot_extra`),
  `4122_ads_tasks.sql` in full (`ads_task_put`, `ads_task_end`, the open key), `4123_ads_daily_look.sql` (the table
  `ads_invoice_lines` and its checks); `lifecycle/delete.ts` (what a deletion does with places, tasks and lines);
  `fleet/health.ts` (`mapLimit`); `look-times.ts` (`instant`); `deposit-amount.ts` (`big`, `num`); `tenant-access.ts`;
  `procedures/advertising/managed.ts` (`tasks.add`, `managedSettings.get`) and `managers.ts` (where the audit row is written);
  `views.ts` (`spendingRefusedOf`, `settingsViewOf`, `accountOf`); `packages/api-contract-admin/src/advertising/managed.ts`
  (`REFUSALS`, `invoiceShape`, `brokenInvoice`); `transport/connected.ts` (`registerPlatformStop`); every file of `packages/` and
  `apps/` that names the gate, the registration or `spendingRefused`; every reader of `M8-6`.
- For the gate's proof: which folders named `test`, `tests`, `e2e`, `dist` and `coverage` exist in `packages/` and `apps/` and at
  what depth; `packages/server/src/inbox/channels/test/` and its importers; how `APP_ENV` is read elsewhere (`domain.ts`,
  `resolve-tenant.ts`, `signin-providers.ts`); `.env.test`; `vitest.config.ts` (which test files share module state).
- `autobuild/steps/tadm-checks.mjs` (`tests`, `attacks`, `scope`), `autobuild/steps/lane.sh`, `autobuild/steps/phases.sh`.

# Part TADMS26c

# Review of TADMS26c: what a staff screen is told of accounts, money and invoices

Done on 30 December 2026 in lane 1, by an agent that did not see the work. The step is right in its core: the write-off shown, what is
put in and what is left come from the functions that act, no unknown figure of the built facts became 0, and every nested row of another
customer throws. Ten things were wrong or said more than is known. All are mended in the working tree, each with a test. Nothing
was committed. No frozen contract file was changed.

## Found and changed

Money (medium)

1. **`accept` was offered on every line.** The review of TADMS25b and Q41.1292 want it only on a line that holds `tax_unusual`: accepted on
   a line without tax it sets a rate of 0, beside which a tax of up to 1 % passes unasked. Now `not_open` without `tax_unusual`; `done`
   after an acceptance, `not_known` where `acceptTax` answers false (nothing invoiced, more tax than invoiced). (`invoice-views.ts`)
2. **An amount could be shown in the wrong currency.** `leftAtMostMinor` of an account row, and what was spent after closing, took the
   currency of the row (`facts.currency`) whatever the money or the slot said. Likely in practice: the budget's currency was changed, the
   account keeps its own. Now such a figure is null. `DepositRowFact` has the row's `currency` now, and a deposit that is not in the
   currency of the answer throws; before it was shown, and added up, as the other one.
3. **"There is nothing" was said of an account with money in it.** `back` followed a balance of 0 also when a deposit had arrived after
   that balance was read, or one was in silence. Now it needs a balance of 0 that `leftMinor` takes as proof.
4. **`writeOff.mayFrom` promised a day that could not hold.** It was the oldest young reading, also one that a deposit had spoiled for
   good. And an account nobody can read (closed or suspended, no young reading) said "not known, time does not decide it", though the
   day it became unreadable counts as a reading. The view now asks `writeOffReading` itself for each instant. An unknown time zone says
   `not_known`, no longer "the figures do not prove this yet": nobody had looked.
5. **`settle.mayFrom` could lie in the past**, where only the next long read of TikTok's list is waited for. Null then.

Whose row it is (medium)

6. **A closed account of nobody could stand under a customer.** A slot without a tenant (deleted, closed by force, a second account)
   was accepted for any named customer. Now only beside the request that has the same account; else it throws. Money of another account
   (`externalId`) beside a closed one throws too.

What staff are told to do (low)

7. **`waitsFor` said "nobody" where staff must answer:** a request `unknown` with the open task `account_unclear` (Q41.1224) and one
   `refused` with the task `refused`. Every state but `waiting` now follows its open tasks.
8. `closeByForce` was offered to who has the right for money alone. The procedure wants the right to manage too, as the settings do.
9. `request` said "There is an account already" of a request that waits or is ready, where there is none: `done` now. `hold` and `enter`
   said "There is no account" of one that is leaving: `account_exists`.
10. `settle` of a deposit on its way said "This is not open any more": `under_way` now.

Assertions of the builder's own tests that held the faults 1, 4, 8 and 9 were wrong and were corrected for these reasons; none was
loosened. Tests were
added, without a change of code, for the last pause in `leftAtMostMinor`, for an account that `left`, and for a trade that was allowed
before another was named.

Changed after the full run: nothing. The review was made in the lane before it.

## The builder's choices, judged

- **Order of the pauses**: kept. An unknown stop first is the honest side: no end is promised. It has a price: with an unknown stop beside
  `funds` the screen says "we do not know why". Only one is shown, so TADMS26 should not write a stop as unknown that it can name.
- **Who is waited for**: right for the sixteen reasons; for the states see 7.
- **`back` open while a deposit is in doubt**: right. The ask is kept (`back_asked_at`) and the claim refuses a second open movement.
- **The text `deposit_failed.given`**: right; "it did not take place" would be false of a row whose entry counts elsewhere.
- **`mayTake` and `no_entry` in TADMS27**: right. No row is refused by `no_entry` for every word: money back may always be called
  failed, an unclear entry always settled.
- **Attack case M7-12**: right by Q41.1226 and point 33.
- `ourCostMinor` 0 for an account without a proven tax says what its name says and stays.

## Looked for and not found

Another customer's row, a token, a platform's message or an amount in a wrong member or in an error. About 56,000 random accounts and
as many invoice lines on the final code (two runs): each answer is accepted by its schema, the write-off is that of `writeOffRoom`,
nothing is a number while the spending is unknown, no time to wait for lies in the past, verdict, media and cost are those of
`judgeInvoice`.

**Planted faults:** 31 of my own, others than the builder's 38. 28 were caught at first, by the
tests with the ones I had added; 3 were missed (the last pause, the state `left`, the allowed trade), got a test each and are caught now. None is left:
`sha256sum -c` is `OK` for the three files, and the tests and checks below ran after that.

## What later steps must know

- **TADMS26**
  - `AccountFacts.currency` is the account's own currency, not today's budget; for a request without an account it is the budget's.
  - A closed account without a tenant goes in with `tenant: null`, unless the request has the same `externalId`.
  - `openTasks` decides who is waited for in every state but `waiting`: give the open tasks of this very account only.
  - `accounts.request` on a waiting request still does something (`wanted_by` becomes `asked`), while the view says `done`. If staff
    shall use that, open the action there.
  - `changed` of a task is still to be added.
- **TADMS27**
  - Each `DepositRowFact` needs `currency`; `AccountMoneyFacts.currency` is the one `readAccount` answers, and the account's own where
    there is no deposit.
  - `settle.mayFrom` is the first instant for any word; "failed" may be possible only later. The text of `twin_open` speaks of another
    movement also when there is none; your brief has the new text.
  - An unknown deposit waits for staff from the first moment, though we look by ourselves for a day and settling opens after five.
  - `mayMoney` for `writeOff`, `settle` and `back` is `advertising.money` alone.
- **TADM2**
  - `accept` needs `tax_unusual` in the stored `why`. `acceptTax` itself still takes any line with a rate: the procedure has to refuse.
  - Give `expected` as the comparison had it. `setBy` and `acceptedBy` need a name also for staff who are gone: a line that was
    accepted and comes without `acceptedBy` throws, and with it the whole list.

## Checks

- `tadm-checks.mjs tests` with the four files of the brief: exit 0, 236 passed. `views`, `managed`, `tasks`, `free-half`: exit 0, 246.
- `needs tadh`, `apart` (84 files), `contract` (5 copies), `scope TADMS26c`, `report TADMS26c 'Rule 14:' 'Provides:'`: exit 0.
- Typecheck, lint, check: exit 0 each. The first run side by side ended typecheck and lint with 137: the machine had no memory left
  beside another lane's run. They ran again one after the other, under the same lock.
- Not run: `save` and the full `pnpm verify` (lane rule).

`THIRD_PARTY.md`: nothing was copied.

(Lines for `docs/DECISIONS.md`: at the end of this file.)

(Lines for `autobuild/FINDINGS.md`: at the end of this file.)

Ran:

All through `/home/user/System_infra/autobuild/steps/lane.sh run 1`.

- The builder's work as it was: `tadm-checks.mjs tests` with the four files of the brief: exit 0.
- `vitest run` of the three view tests after each round of fixes; the last: exit 0, 85 passed.
- `.tmp/r26c-plant.mjs` (31 faults) and `.tmp/r26c-fuzz.ts` (random facts, last on two seeds: 25,845 and 30,658 rounds, 0 bad).
- On the final files: the commands under "Checks".

Read:

- Callers of the three views: none but each other and their tests (searched in `packages/` and `apps/`); the procedures come with TADMS26, 27
  and TADM2.
- The brief, the contract parts 1 to 4, 6.10, 6.14, 6.29, 6.30, 6.31, 6.33, 6.36, 6.37, 7 (`views`, `invoice-rules`, `deposit-gap`, `deposit-settle`) and 8;
  the builder's report; `TADMS25b.review.md` (its part for this step); the briefs of TADMS26 and TADMS27; Q41.1292 of TADM2.
- Q41.1204, 1215, 1220, 1224 to 1227, 1242, 1243, 1250 to 1253, 1260, 1262, 1266.
- The work in full: the three views, their tests, `view-facts.ts`, `git diff HEAD`; `views.ts`; the shapes in
  `packages/api-contract-admin/src/advertising/managed.ts`.
- What the views follow: `deposit-amount.ts`, `deposit-gap.ts`, `deposit-loss.ts`, `deposit-settle.ts`, `deposit-store.ts`, `invoice-rules.ts`,
  `request.ts`, `page-proof-rules.ts`, `reasons.ts`, `account-name.ts`, `text.ts`, `invoices.ts`; in part `tasks.ts`, `leave-rules.ts`,
  `account-doubt.ts`, `look-times.ts`, `roles.ts`, `procedures/advertising/managed.ts`; the migrations 4120, 4123 and 4126 in part.

Lines for docs/DECISIONS.md:
- TADMS25b review: a wrong line that is compared while the account's open task names a month without any line asks for that task again and leaves its month (built: it took the line's month, and the task ended when that line fitted, with the other month still without a line). When the month gets a line that fits, the same task goes on with a month that is wrong, or ends.
- TADMS25b review: the test `production code registers no comparison` passes over `test`, `tests`, `e2e`, `dist` and `coverage` only at the top of a package or an app; a folder of such a name further down is production code and is read (`packages/server/src/inbox/channels/test/` was not).
- TADMS25b review: `InvoiceSource.accountOf`, the answer `refused`, and that accepting the tax of a line takes `tax_unusual` off that line and lets the task end are kept as built; none of them can end an alarm while a line of the account is wrong.
- TADMS26c review: `accept` of an invoice line is offered only while the line holds `tax_unusual`; else `not_open`.
- TADMS26c review: an amount whose currency is not that of the row is null in an account row, and a deposit in another currency than its account's throws; an account keeps its currency when the budget changes.
- TADMS26c review: a closed account whose slot has no customer is shown under a customer only beside the request with the same account number.
- TADMS26c review (replaces the last part of the builder's line on who is waited for): in every state but `waiting` the open tasks of the account say who has to act.
- TADMS26c review: `mayFrom` of a write-off is the first instant at which `writeOffReading` can answer, with the day an account became unreadable among the readings; `mayFrom` is null where a read of TikTok's list is waited for and not a time.

Lines for autobuild/FINDINGS.md:
- TADMS25b review (open, for the chain session and TADM2): contract section 7 and `autobuild/specs/TADM2/SPEC.md` Q41.1290 and Q41.1292 name three functions of the source and three answers; built and kept are four of each (`accountOf`, `refused`). The builder's two findings stand.
- TADMS25b review (open, for TADM2, Q41.1292): `compareInvoices` and `acceptTax` write no audit row and commit line by line; a call that throws has stored some lines. The procedure must write its audit rows so that a kill leaves no stored line without one, and must not log an error of the database unscrubbed: its detail can hold a row with amounts.
- TADMS25b review (open, low, money; for TADMS26c, TADM2 and the chain session): accepting the tax of a line that has no tax sets a rate of 0, and beside a rate of 0 a tax of up to 1 % of the invoice fits, where without an accepted rate only 0 does. Offer `accept` only on a line that holds `tax_unusual`, or let `acceptTax` refuse a line without it; not changed here, because the brief lets staff accept any line's rate.
- TADMS25b review (open, low; for TADM2 and TADMS12b): whether somebody was told of a wrong line is read from instants (`last_at` of a task that a person ended, `compared_at` of the line). With a decision clock that stands still, a line put again at the very instant of such a task and killed before its own task counts as told. A kill at a standing clock only; with the handler's clock it cannot happen.
- TADMS25b review (closed here): the gate's source test did not read production code in a folder named `test`; a wrong line ended the task of a month without a line. Both mended with tests.
- TADMS26c review (open, money, low; for TADM2): `acceptTax` takes any line with a rate, only the view refuses one without `tax_unusual`; `invoices.accept` has to refuse it too, or a rate of 0 can be set by a direct call.
- TADMS26c review (open, low; for TADMS27): a deposit in doubt is shown as waiting for staff from its first moment, while the server still looks for a day and no word is accepted for five; the text of `twin_open` names another movement where there may be none.
- TADMS26c review (note; for TADMS26): of two stops, an unknown one hides `funds`; whoever reads the stops should name each cause that is known.
