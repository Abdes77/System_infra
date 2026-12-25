# TWS9S08 · Measuring: the harness and the reading of KWS20

## Outcome

`node tools/kpi/payments.mjs --only KWS20` can run histories of payments against the real code in real processes that are killed, with events repeated, late, lost, swapped and foreign, and compares at the end what the stand-in's books say with what the tenants' rows and effects say.
This step builds the harness and proves its reading on a small run. TWS9S08b does the full run and repairs what it finds.

## Read

- autobuild/SPEC.md "KPIs of this track"; packages/server/src/tenant-payments/{types,index,look,refunds,rows}.ts; tools/stripe-mock/connect.mjs; packages/server/test/tenant-payments/{payments-rig,pay-child,hook-child,refund-child}.ts
- tools/kpi/billing.mjs (grep `spawn`, `record`, `logRow`, `SIGINT`: own database, children, clean-up), tools/kpi/billing-worker.ts lines 1 to 80 (modes, why `node --import tsx`); tools/kpi/lib.mjs lines 1 to 90; tools/kpi/test/billing.test.ts (head); `logRow` in tools/kpi/k3.mjs

## Owns

- tools/kpi/payments.mjs, tools/kpi/payments-worker.ts, tools/kpi/test/payments.test.ts; docs/DECISIONS.md

## Rules of this track

- The tenant comes from the host, the connected account, the handle or the job, never from an input. Tenant rows only through
  `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`
  (at least one event); ids from `newId()` of `@erp/db/id`; times in UTC; money in whole minor units with a currency code.
- No card data, no key, no pay token, no address of a payment page and no provider event or answer in a log, an audit row, an
  outbox event or an answer. Errors are logged only through `scrubError` (`packages/server/src/adapters/scrub.ts`).
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`: the owner's company takes no fee.
- No call to a real provider, no real key. A missing `STRIPE_CONNECT_*` variable switches the feature off; it never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Lists several tracks add to get one line each. Tracks TWS5, TWS7 and TWS18 are built at the same time on other branches: touch only what "Owns" names.
- Decisions: lines `- TWS9S08: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## Interfaces

**The harness** makes a database of its own (`erp_payments_kpi`, dropped, created and migrated), runs the stand-in in its own process with `enforceRefundLimit: false`, and at least 4 children (`node --import tsx tools/kpi/payments-worker.ts app|worker`) that hold the real app (`/api/pay`, `/api/hooks/payments`, `payments.refund`) and the real job worker. 25 tenants with an account each, two of which lose the feature after their payments started. The test purpose writes its effects with `writeEvent(tx, { topic: 'kpi.effect', payload: { paymentId, kind, amountMinor } })`, so an effect lives and dies with its transaction.

**A history** is one payment and a drawn list of happenings (one seed, printed; `--seed` repeats it): opened 0 to 3 times, also at once; paid, failed, left alone, or paid with another amount; dispute opened, won, lost; 0 to 3 refunds by us, at once, beyond the amount, and with a command repeated after `forgetKeys()`; refunds by hand; each event delivered in order, swapped, 1 to 5 times, late, or never; events of another tenant's account about this payment, and of this account about another tenant's; an id of another tenant on `payments.refund`. Kills with SIGKILL land while a child works: at the stand-in's `received` and `done` for a session and for a refund, inside a handler before the commit, after the commit before the answer, and at random. A killed child is replaced from a ready spare.

**The end of a run, in this order** (else lost events outlive the daily job's 3 days and the reading blames the product):
1. held events are delivered or dropped, as drawn; 2. `lookDaily` for every tenant until none asks for `again`, while all sessions are younger than 3 days; 3. the clock moves past every look and the looks run until idle, then past `expires_at`, and again; 4. `lookDaily` once more; 5. the reading.
The clock is moved with plain SQL as the migrator (`created_at`, `opens_until`, `expires_at`, `look_at`, `looked_at` of payments, `updated_at` of refunds, `available_at` and `run_at` of queued jobs), never by a switch in product code.

**The reading**, from the stand-in's books and the database, all of which must be 0:

| Count | Meaning |
| --- | --- |
| `paidWithoutEffect` | money at the stand-in with our amount and currency, and no `paid` effect, or a state that is not one of paid, partly refunded, refunded, disputed |
| `effectWithoutPayment` | a `paid` effect without that money, a second effect of one kind for one payment or refund, an `expired` effect after `paid` |
| `foreignAccount` | a request of ours that named another account than the payment's tenant's, or a row, effect or event stored because of a foreign event |
| `refundedBeyond` | our refunds above what was paid less those refunds by hand that the stand-in had when it answered the look before our reservation. A hand refund after that look is Stripe's to refuse (its limit is off here), so it is counted apart and shown, not judged |
| `wrongState` | a state other than the books give; a payment left `started`, or a refund left `requested`, with neither a next try nor an alarm; more than one session per payment or refund per command |

`value` is the object of these five; `pass` needs all 0, at least 1,000 histories, at least 100 landed kills with at least 10 of each kind, 200 lost events, 100 foreign ones and 100 races for refunds. A recording run that measured less throws and records nothing. It writes `KWS20` with `writeReading` and a row of docs/KPI_LOG.md (step from `KWS_STEP`, default TWS9S08b).
Options: `--gate` (a miss exits 1), `--seed <n>`, `--histories <n> --dry` (a small run: prints the counts, records nothing, exits 0 when it reached its end; with `--gate` 1 when a count is not 0). `--only KWS20` is the only name now; leave room for more. It removes its database and stops its processes also after SIGINT and SIGTERM.

Never adapt the measurement to the product. A difference that is the product's fault goes into the report under `Found:` (count, seed, cause as far as you see it); TWS9S08b repairs it.

## Done when

- payments.test.ts proves the reading: from hand-made books and rows each of the five counts is found, the hand refund after the look is not judged, and a recording run that is too small throws
- `node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry` reaches its end with every kind of happening and of kill at least once, and leaves autobuild/kpi.json and docs/KPI_LOG.md unchanged
- `pnpm test tools/kpi/test/payments.test.ts` passes; no process and no database `erp_payments_kpi` is left
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0` and `Found:` ("none" when there is nothing)

## Commands

First the tests of this step, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs these again).
`pg_ctlcluster 16 main start` before any database command; after a new migration `pnpm db:setup && pnpm db:migrate`.
Last, when every file is final, one full verify to its end, in the background, with nothing edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tws9; cat > .tmp/tws9/verify.sh <<'SH'
L=.tmp/tws9/verify-$1; rm -f $L.json; pg_ctlcluster 16 main start; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?; cp .tmp/verify/vitest.json $L.json
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tws9/verify.sh TWS9S08 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S08.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S08.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. A measurement that always says 0 is worth nothing: read how each count is made, from which side of the books, and whether a skipped or crashed history is counted as good.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- The full run, the suite entry, repairs (TWS9S08b). KWS21 (TWS10).
