# TWS9S15 · KWS20: the new kinds of history

## Outcome

KWS20 also plays what the repaired spec added: methods that pay later, sums that differ, refunds and disputes made in Stripe, refunds that fail, access taken away. Its reading judges them, and the whole run is quicker.

## Read

- autobuild/SPEC.md "KPIs of this track", the table of Q45.905; tools/kpi/payments.mjs, tools/kpi/payments-worker.ts, tools/kpi/test/payments.test.ts
- autobuild/reports/TWS9S08.md "Faults put in" and TWS9S08.review.md; the DECISIONS lines `TWS9S08`
- packages/server/src/tenant-payments/{types,accept,look}.ts (heads and signatures); the controls at the end of tools/stripe-mock/connect.mjs

## Owns

- tools/kpi/payments.mjs, tools/kpi/payments-worker.ts, tools/kpi/test/payments.test.ts; docs/DECISIONS.md. No product code (`packages` and `apps` are protected: an edit there is undone and the attempt fails): a fault of the product goes into the report under `Found:` with count, seed and cause (TWS9S08b repairs it).

## Rules of this track

- This step rebuilds what TWS9S01 to S08 built against an older spec. The spec that counts is autobuild/SPEC.md; the table in autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026", says what is kept. Code and tests that still fit stay as they are; a test that states an old rule is changed to the new one and named under `Tests changed:` with the requirement that changed it. No other test is removed or loosened.
- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange` (at least one event); ids from `newId()`; times in UTC; money in whole minor units with a currency.
- No card data, key, pay token, address of a payment page or provider event in a log, an audit row, an outbox event or an answer. What a stranger or Stripe causes leaves **only ids and codes** in the audit row and the event: no amount, no name, no e-mail address. Errors are logged only through `scrubError`.
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`. No call to a real provider, no real key; a missing variable switches the feature off and never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`; the payment is locked before anything else of it. No call to Stripe while a transaction is open.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Migrations 4530 to 4533 were never merged or applied to a hosted database: change their files **in place**, no 4534. After every change of them: `node autobuild/steps/tws9-db.mjs` (drops what the old files made in the local databases and migrates again, about a second; safe to repeat). Without it the migrator stops with `MigrationChangedError`.
- Decisions: lines `- TWS9S15: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts says "replaces ...". Remove no line of a shared document.

## What to do

1. **Histories**, drawn from the seed like the others: a method that pays later and then pays, fails, or whose last event is lost; a sum or currency that differs, then accepted, given back in full, both at once, or left; a refund by hand in parts and beside ours; a refund of ours or by hand that fails after it was done, also ten days after the payment with its event lost; an acceptance after the money was given back or disputed in Stripe with the event lost; a dispute opened, won, lost, also beside a refund; a payment opened after its hour; one tenant whose access is taken away with payments open. TWS9S12 to S14 kept the harness running; what they left out of the reading is this step's. An acceptance of money in another currency is always refused (board order 50): it ends paid back or left, never `paid`; the reading counts an accepted one as an effect without payment.
2. **The reading**, from the books of the stand-in against rows and effects. The five counts stay (`paidWithoutEffect`, `effectWithoutPayment`, `foreignAccount`, `refundedBeyond`, `wrongState`):
   - state and `dispute` as the table of the spec gives them; `received_minor` what came in; `refunded_minor` the live refunds of the charge
   - `paid` once for our sum or for an accepted one, never for a differing sum nobody accepted; `differs`, `waiting`, `expired`, each `disputed` once
   - the sums `refunded` heard add up to the total, negative ones included; no refund `asked` without a next try, unless its `error_code` is `account_closed`; at most one live refund at the stand-in for each of our rows
   - no sum accepted that the books showed as given back or disputed when `acceptPayment` looked
   - given back never more than came in, by `received_minor`
3. **A recording run** (`LEAST`) also needs at least 50 payments that waited, 50 that differed (15 of them accepted), 100 with a refund or dispute made in Stripe and 20 refunds that failed later.
4. **Time.** 1,000 histories took 355 and 424 s. Measure where the time goes and shorten it without doing less (more histories at once, no waits that wait for nothing): aim for 300 s here. Write both times into the report.
5. The five faults of the table "Faults put in" of TWS9S08 were found then. Put in, on a copy outside the working tree, four new ones and see each found: the refunded sum counted up by our own refund instead of taken from Stripe; a differing sum counted as paid; the order of looks not kept; a look that failed counted as a later one. The last needs a failed look between two others: draw such histories.

## Done when

- payments.test.ts: each new rule of the reading from hand-made books and rows, found when broken and silent when right; a run with too little of a new kind records nothing
- `node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate` exits 0 with every kind of history and of kill met; one `--dry --gate` run of 1,000 reaches its end; autobuild/kpi.json and docs/KPI_LOG.md are unchanged
- the four faults were found; the report names the count and the number of histories for each
- no process and no database `erp_payments_kpi` is left, also after SIGINT
- the gate's commands exit 0, and the report has `Verify: exit 0`, `Found:` ("none" when there is nothing) and `Time:`. Each of these stands at the very start of a line, in plain text without `#`, `-` or `**` before it: the gate looks for exactly that.

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check' 'node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S15`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run.
With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. A measurement that always says 0 is worth nothing. For each new rule: from which side of the books does it come, what counts as "not judged", could a history that broke off pass as good? Was anything of the old reading made softer to fit the new states?
If you changed a file, run this step's tests and the command with `tws9-par.sh` until they pass; you do not run the full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- The recorded run, the suite entry, repairs of the product (TWS9S08b). KWS21 (TWS10).
