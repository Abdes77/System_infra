# Review of TADMS26a

Verdict: right to join after the repairs below. All are made in lane 4, uncommitted, each with a test. No frozen contract file changed. Nothing here is a fault that was already in `main`.

## Found and repaired

1. **High, money.** `taskRowOf` gave a task about the money at one account the account of the customer's present request when the task named none. After a new round that is another account: staff would look for the transfer there, not find it, and settle it as failed. `deposit_unclear`, `deposit_loss`, `deposit_small`, `deposit_stuck` and `portfolio` now show an account only when the task names it (`params.accountId`), else null.
2. **High, money.** `invoiceRow` accepted "The line fits" with figures or booking unknown, with a reason against it, or never compared; it accepted figures of another currency beside the line's currency, and a sum with tax that is no sum. The schema now refuses each. When `why` has `currency`, `countedMinor`, `ledgerMinor` and `unexplainedMinor` are null.
3. **Medium, money.** `leftAtMostMinor` could stand without its text "at most"; a balance without its instant; a write-off without its day; spending after closing without a currency or without any whole reading (the function answers 0 there). Refused now.
4. **Medium.** An account or deposit in doubt could have `mayAct` true, and so could the money of an account with a deposit in doubt. Refused now.
5. **Medium.** Texts that said more than is known: a failed deposit said "no money was moved", although staff may still settle one that ended in silence as done: now "Not done". A closed account said "Closed" although it can still spend: now "Closed by us, and still watched".
6. **Medium, the brief.** Codes without a text, against "codes come with their text": `waitsFor` of accounts and deposits, `madeHow`, and `for` and `state` of a task. Added: `waitsForText`, `madeHowText`, `forText`, `stateText`. An entry that is no transfer showed only "Done"; `deposit_waits.no_transfer` now says what to do.
7. **Low, the brief of TADMS27.** "Show until when" (`twin_open`) had no member. Added: `mayFrom` in `settle` and `writeOff`.
8. **Low.** `doneBy` and `setBy` handed on every member of the object they got, so a mail address too. Now id and name only.

Two tests of the builder were changed. The example "differs" held all reasons at once, with figures of another currency: it is now one example for each reason. The five tasks of point 1 now name their account.

## The questions

(a) Served by one call: yes for TADMS35, TADMS36, 26, 26b, 26c, 25b and 27, but for what this list names. No member holds:
- the month of an `invoice_mismatch` task: staff see the account and not which month (TADMS25a would have to put it in the params);
- the currency the account should have, when a line has another one;
- the fee that was expected, beside `surcharge_unexpected`, and the tax rate that was accepted before; the table has no column for them;
- the sums of `invoices.get` per currency (TADM2, Q41.1292). `mediaMinor` can be null, so a sum has to say how many lines it leaves out;
- the held trades that a new list frees (answer of `managedSettings.set`, 26b), and the allowed amount in a refusal of TADMS27; the list itself has `writeOffMinor` and `maxBackMinor`;
- a short name for each kind of task, for the filter: only the whole sentence is there;
- the envelopes with a cursor of `accounts.list`, `tasks.list` and `invoices.get`, which their steps add.

(b) Wrong about money: points 1 to 5, repaired. What is not known is null; no view turns null into 0. `putInMinor` now says in its comment that proven tax is not in it. The digits are not checked against the currency by the schema, because `docs/ARCHITECTURE.md` keeps `@erp/money` out of this package: only `currencyOf` may fill them.

(c) What must never leave: no member for a token or a platform's message; strict objects refuse an unknown one. `error.code` takes any word of up to 100 characters without a space, so it is only as clean as the wires' own cleaning. Another tenant's row throws in `taskRowOf`; for accounts, deposits and invoices that is TADMS26c's. From the client contract nothing is reachable: a planted import in `packages/api-contract` and in `packages/server` was refused by `tools/checks/imports.mjs`.

(d) Links: right in form, https, no id and no query, only hosts of the five platforms. I opened all ten pages they were read on: each names its address. Not opened signed in: there is no account.

(e) `settingOf`: the same behaviour. 36,000 values over the nine keys through the old and the new `managedSetting`: same value and same warning each time.

(f) Second copies: no second table of digits, no second list of reasons or states without a test that holds the two together. The form of a uuid stands once more in `views.ts`, as in many files. Unused by a planned step: nothing found; `readOn` of a link is read by its test only.

Planted faults: 26, each caught by a test and taken out again: need of our center not scaled, unknown need as 0, foreign tenant, foreign Page, foreign request, a Page as answer about a trade, account of the request for a money task, unknown cause of a pause, end of `funds`, right for `slots`, mail address of staff, unreadable setting shown as set, raw param as reason, amount without currency, schema not strict, "at most" missing, "fits" with unknown figures, figures of another currency, wrong sum with tax, deposit in doubt sent again, foreign host, id in a link, text "at most", text of `invoice_mismatch`, broken setting called valid, broken `deposits` that opens. Beside them the two planted imports of (c).

For later steps:
- TADMS18 to 21 and whoever puts the five tasks of point 1: give `accountId`, else staff see no account.
- TADMS26b: `nameToType` and `about` stand in tenant tables, so "two queries for 100 rows" cannot fill them. A row whose request was not read must not say `nothing_to_check`. The builder's note on `setAt` stands.
- TADMS26c: fill `waitsForText` of a deposit from `deposit_waits`, of an account from `who`; `madeHowText` from `made_how`; `mayFrom` from the five or seven days. Hold every nested row to the customer of the answer: the schema does not.

Also changed: nothing outside the step's "Owns" but `settings.ts`, which the builder named.

Lines for docs/DECISIONS.md:
- TADMS26a (review): a task about the money at one account (`deposit_unclear`, `deposit_loss`, `deposit_small`, `deposit_stuck`, `portfolio`) shows an account only when its params name it, because the request may be of a later account.
- TADMS26a (review): the schema refuses an invoice line that "fits" without known figures, and figures of another currency than the line's; in that case they are null.
- TADMS26a (review): `waitsForText`, `madeHowText`, `forText`, `stateText` of a task, and `mayFrom` of `settle` and `writeOff` were added before anything used the shapes.

Lines for autobuild/FINDINGS.md: none

Not done: the full `pnpm verify` (not a reviewer's in a lane). The machine restarted during the first run of the planted faults; the tree was compared with its state before (same), the lane was brought back with `lane.sh up 4`, and the whole run was made again.

Ran: all through `lane.sh run 4` on the final code: `tadm-checks` `needs tadh`, `apart`, `contract`, `scope TADMS26a` (exit 0) and `tests` with the three files of the step (ok, 595 tests); `phases.sh` (typecheck, lint, check: exit 0); `pnpm test packages/api-contract-admin packages/server-admin/test/advertising packages/server-admin/test/coverage.test.ts packages/server/test/advertising/managed` (25 files, 1317 tests); the 26 planted faults; `tools/checks/imports.mjs` with and without the planted imports; the comparison of (e). Outside the lane's network: the ten pages of (d).

Read: the briefs TADMS26a, 26, 26b, 26c, 25b, 27, 35, 36, part of 25a and 20d; contract sections 3, 6 (points 6, 10, 14, 16, 24, 25, 29, 30, 31, 33, 36, 37), 7 (views, invoice-rules, invoices, spending-gate, deposit-gap, deposit-settle) and 8; Q41.1204, 1215, 1226, 1243, 1250, 1253, 1260, 1262, 1266; TADM2 Q41.1290 to 1296; the builder's report; the whole diff and its three test files; `managed/{tasks,text,members,settings}.ts`, part of `request.ts`; `managers.ts` of contract and procedures; `AdsClosedAccount`; migrations 4120, 4121, 4122, 4123 in part; `currencyDigits`; `lane.sh`, `phases.sh`.
