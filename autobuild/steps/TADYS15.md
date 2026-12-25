# TADYS15 · Harden: an agent that did not see the work looks for lost money

## Gate note (`autobuild/CHAIN_C.md` differences 5 and 8)

**docs.stripe.com is reachable here and is to be read; a full `pnpm verify` takes about 20 minutes, whatever RULES.md says.** That is more than a gate may use, so the gate runs
this step's checks, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, and asks for the proof of one full run of yours. Make it **once, last**, and again only if a source file changed after it.
**Before every full run rebuild the local test database**, which grows with every run. No test, measure or server may be running then: `dropdb` refuses while anything is connected; stop what you started, nothing else.

```bash
pg_ctlcluster 16 main start; mkdir -p .tmp
su postgres -c 'dropdb erp_test' && pnpm db:setup && pnpm db:migrate --target test
nohup node autobuild/steps/verify-proof.mjs run TADYS15 > .tmp/run-TADYS15.out 2>&1 &   # log: .tmp/tady-TADYS15.log
```

One command of yours may last about 10 minutes: wait for `.tmp/tady-TADYS15.exit` in several calls and **never end your turn while it runs**. It says `exit 0 in <s> s`: write `Verify: exit 0 in <s> s` as a line of its own in your report, then run
`node autobuild/steps/verify-proof.mjs check TADYS15 packages/server/test/advertising/funds/dodges.test.ts`; it must pass before you report. The proof keeps the time of the run: a source file changed later makes it void.

A failing test of this track is fixed at its cause; never raise a limit, add a retry or loosen a test. **If only tests outside your files fail and each passes alone, rebuild the test database the same way, run the full verify again, at most twice more, and
name the tests in the report**; do not edit them. Leave no vitest or verify process running.
Lint refuses a promise nobody awaits, in tests too (docs/HOWTO.md): await `expect(...).rejects`, `fc.assert(...)` and every call that writes.

## Outcome

You did not see this track being built. Read the code as someone who wants to lose us money or reach another tenant, and try each of these for real, against the
stand-in: charge a period twice (also by asking for three budgets in a row while the first is paid); spend above a budget that was lowered; keep a customer's credit; get credit without paying (credit balance, zero invoice, paid out of band, currency, edited metadata, an old void invoice); refund more than was paid,
twice, or while it is spent; spend beyond the ledger; keep a refund and win a dispute; get money back, or spend it on advertising, that lead finding has used or still keeps; make a renewal collect more every month; block a tenant's lock from another tenant; void while a payment runs; touch a subscription, its stage or a service credit; act
without agreement or with a higher fee; use the key switched off; have the key taken away and given back again and again (TADYS12b: is money kept for ever, or collection ended while the key is on?); overflow or round amounts; leak a name, address, link or key into a log, an event, an audit row or an error; stop the server from starting
when a variable is missing. Repair what you find at its cause, each with a named test. The report lists every attempt, also those that failed.

## Read

- autobuild/SPEC.md (rules at the top, requirements)
- autobuild/steps/TADY-contract.md sections 0, 3, 6 to 13, 17 (what the code promises: test the promises, do not trust them)
- docs/design/part-41.md lines 921 to 955
- packages/server/src/advertising/**, packages/server/src/billing/events.ts, packages/server-admin/src/procedures/advertising/funds.ts, procedures/delete.ts, packages/db/migrations/tenant/4105_ads_funds.sql, 4107_ads_funds_shared.sql, 4108_ads_charges_paid_at.sql, 4109_ads_funding_alarms.sql, platform/4106_ads_fees.sql
- packages/server/test/advertising/funds/support.ts; the titles of the other tests there (`grep -rn "describe(" packages/server/test/advertising`)
- Do not read `autobuild/reports/TADY*`: your view must be your own.

## Owns

- packages/server/test/advertising/funds/dodges.test.ts
- repairs in the files of this track named in autobuild/SPEC.md "Own files" and "Existing files edited"; a schema fault only by a new additive migration numbered 4172 to 4176 (4105 to 4109 are used, 4110 to 4171 belong to others): only this track's own tables, needing no other new migration, named under `For the chain session:`; a repair in code is preferred
- the text `delete.advertisingOpen` of the staff app (`packages/i18n/locales/en.json`, then `pnpm i18n:test-language`)

## Do not change

The frozen expectations of S02; existing tests of other tracks; limits, retries and timeouts of tests.
Also protected in the plan: the frozen contracts, `tools/checks`, `verify-proof.mjs`, the contract file, `tools/accept`, the verify runner, `vitest.config.ts` and the existing billing tests.

## Interfaces

- Cases are titled `TADY dodge <n>: ...`; a fault found and repaired is also a line `- TADYS15: ...` in docs/DECISIONS.md.
- A fault outside this track's ground is written under `For the chain session:` and not repaired.
- Run a measure in the background, one at a time and never beside `pnpm verify`, and wait for the exit file in several calls:
  `nohup bash -c 'node tools/kpi/ads-funds.mjs --only KAD15 --gate > .tmp/kad15.log 2>&1; echo "exit $?" > .tmp/kad15.exit' >/dev/null 2>&1 &` (KAD16 the same way).

- **A known small gap to close** (review of TADYS12, line `- TADYS12 review:` in docs/DECISIONS.md): after a loss made outside, the tax left in the ledger can be one minor unit short of Stripe's credit note over the rest (up to 0.15% of random cases), and our refund then ends in `tax_above_rest`, also when staff try again. Reproduce it with one of those amounts; make the refund go out with the ledger exact to the unit (in `refund.ts` or `splitLoss`), as a `TADY dodge` case. If it cannot be done without a wrong unit somewhere, the report says why.
- **A suspicion that must be run**, found by reading and never tried. The renewal for next month is open (27 December, 100 a day in force). The tenant stops while Stripe does not answer, so the void stays unsettled; it sets a budget again on the same day, and fewer than 10 days are left, so the new `first` covers January too; only then the renewal turns out to be paid. `countVoid` in `sync.ts` lets a paid void `renewal` make no unpaid `first` cheaper, since contract section 7 says so in step 4. Run it with the new `first` already paid, still unpaid, and refused by the card; with the payment told by an event, found by the job, and found by the close-out job. Then compare with what was agreed: is January collected twice, or is money taken earlier than the agreement allows (Q41.504, Q41.507; contract sections 7 and 8)?
  If so, repair it at the cause: what was paid for a month makes an unpaid charge that covers the same month cheaper, and a `first` already paid leaves the money in what is left for the next renewal. The contract file is protected, so the difference from section 7 goes into docs/DECISIONS.md. If the contract allows it, the report shows with the numbers of the case why nobody is charged more than agreed. The case stays in either way.

- **Many invoices without a deletion** (read in the code by TADYS14b, never measured). The job and `funds.refund` of staff plan all refunds of a stopped tenant at once and ask Stripe about each invoice first; the rows are written only after that. Measure it at the stand-in with 300 paid invoices and 150 ms for each answer (the clock and delay of the rig, not by waiting): does a run that is cut off (30 s for a request of the staff app, the slice of the job) begin from the start each time, so that the money never goes back? If so, repair it: every run gets further than the one before; `RefundSlice` of the deletion can serve. What must hold: nothing is paid back twice, `refund_after` goes only when all is planned, and the share of lead finding is settled before the first refund.
- **A deletion trusts what it read for 7 days** (`READ_DAYS` in `deletion.ts`), so that many invoices come to an end. Above about 70 invoices a refund, dispute or payment made at Stripe in those days whose event was lost can be missed. Try to make money of it: which order of a lost event and a deletion leaves a customer unpaid or us short, and how much? Either close it cheaply (for example ask Stripe once for the changes since the oldest reading, by listing events, credit notes, refunds and disputes) or write the size of the gap under `Probed:`.
- **The staff text** `delete.advertisingOpen` ("Try again later, at the latest after 35 days") does not say that with many invoices the next call may follow at once: say it in one plain sentence; no other text changes.

- **One place where money is taken** (board orders 677, 688). Later the question "may this tenant be charged now?" (TADS's `chargeRefusal`) is asked at one seam, so every try has to pass it: `attemptCharge` in `attempt.ts` (its `mayTry` under the lock, then `pay`), called by `setBudget` and by the job, retries and renewals included. Prove it with a case `TADY dodge <n>: every try passes one place`: a first try, a retry after a declined card, a renewal and a try asked for by a person each reach Stripe's `pay` only through it, and with `mayTry` answering no none of them does; Stripe itself never tries (`auto_advance` false on every invoice of ours). A second path to `invoices.pay`, or one that skips `mayTry`, is repaired. Do not build the question itself.
- **Stripe's rate for a currency with 0 digits** (read in `dispute.ts`, `movedBy`, never run). `amount / exchange_rate` takes the rate to be between the smallest units. Stripe's page shows it for EUR and USD only, where both readings are the same. For a dispute in JPY with our account in USD a rate between whole units makes the part that came back 100 times wrong, and the ledger would call the whole dispute lost or won. The first withdrawal is known in both currencies (the dispute's `amount` and the transaction's), so it shows which reading holds: use the rate only when it brings the first withdrawal back to `amount` within a unit, else the proportion. A case for each reading in JPY, and one in a currency with 3 digits; read Stripe's page again and quote it in the report.
- **A lost event about an old invoice.** The job reads a paid invoice for 150 days. A refund or dispute decision made at Stripe later, whose event never arrives, stays unbooked. Can someone make money of it, and how much? A cheap repair (one listing of Stripe's refunds and disputes since the last run, instead of reading old invoices) also closes the 7 days of a deletion above; choose, or write the size of the gap under `Probed:`.

## Done when

- `dodges.test.ts` with `describe` title `advertising funds: dodges` and at least fifteen cases `TADY dodge`
- `dodges.test.ts` has the cases `TADY dodge <n>: a renewal paid after a stop and a new start …` (the suspicion under Interfaces, run in all its forms), and the report has a line `Renewal paid after a new start:` with what each form collected for January, the verdict, and the repair or the reason
- a case `TADY dodge <n>: many invoices of a stopped tenant …` (cut off, begun again, all paid back once), and a line `Many invoices:` in the report with the measured numbers
- the report has a line `Rate of a dispute:` with Stripe's words and the cases
- the report has `Probed:` (every attempt with its result) and `Repaired:` (each fault, cause, test) or "none"
- `packages/server/test/advertising`, `packages/server/test/billing`, `packages/server-admin/test/advertising`, `packages/server-admin/test/export-delete` and the isolation file of the track pass
- `node tools/kpi/ads-funds.mjs --only KAD15 --gate` and `--only KAD16 --gate` still exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/verify-proof.mjs check TADYS15 packages/server/test/advertising/funds/dodges.test.ts` passes

## Out of scope

New features; documents.

## Review

**Required of this review** (board order 231; a review that ran nothing does not count): run the step's own tests yourself; plant faults of your own in the code (at least five in the money path), see that a test catches each, take each out again and add a test where none does; follow each new or changed procedure, function, table and component to all its callers and readers. End the report with two lists: what you ran (commands and results) and what you read (files).

You did not see the work either. Pick five attempts from `Probed:` and repeat them your own way; then look for one nobody tried. Do not run KAD15 or KAD16 yourself: the gate runs them after you.

This review would have run on Fable; it runs on Opus at high by an agent that did not see the work (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). The
reviewer appends one line at the end of `autobuild/FABLE_OWED.md`:

`| TADY | TADYS15 | second look at the hardening pass of the money track (independent review done on Opus at high) | git log --oneline --grep '^TADYS15' |`

A reviewer who changed a source file makes the full run again as in the gate note (the gate refuses the builder's old proof) and says so in the review report; one who changed none need not.
