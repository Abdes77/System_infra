# TWS9S06 · Looking again: a lost event is found

## Outcome

If an event of Stripe never arrives, the payment is still worked off: 31 minutes after it was started a job asks Stripe, and once a day everything of the last days is compared again.
A payment page that nobody opened ends as `expired`, so that its purpose can release what it held. No failure, not even a Stripe that never answers, leaves a payment that nobody looks at again.

## Read

- autobuild/SPEC.md Q45.906, Q45.909; packages/server/src/tenant-payments/{types,errors,apply,prepare,accounts,rows,index}.ts and provider/index.ts (`budgetMs`); packages/server/test/tenant-payments/payments-rig.ts
- docs/HOWTO.md "Add a job", "Add a schedule"; packages/server/src/schedule/jobs.ts (shape), packages/server/src/jobs/index.ts; packages/jobs/src/registry.ts (`JobContext`), packages/jobs/src/enqueue.ts; packages/jobs/src/run.ts lines 193 to 300 (a run is cut after 20 s and refuses every later commit)
- packages/server/test/isolation-jobs/README.md and schedule.ts; packages/server/test/background/invitation-email.test.ts (`runJobsUntilIdle`)

## Owns

- packages/server/src/tenant-payments/{look,jobs}.ts; in prepare.ts the lines that queue the job and set `look_at`; one line in packages/server/src/jobs/index.ts; exports in index.ts
- packages/server/test/tenant-payments/look.test.ts, look-child.ts; packages/server/test/isolation-jobs/payments.ts; docs/DECISIONS.md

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
- Decisions: lines `- TWS9S06: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## Interfaces

Both jobs: queue `automation`, **feature `core`**, never `payments.tenant`: the runner skips a job whose feature is off, and a tenant that was switched off must keep its running payments. Say so in a comment.
Each talks to Stripe through `paymentProvider({ budgetMs })`, so that it can still commit when Stripe hangs.

**"The next look at T"** always means, in one transaction: `enqueueJob(tx, 'payments.look', { paymentId }, { runAt: T })` and `look_at = T`. **"No further look"**: `look_at = null`.

**`payments.look`**, one per payment (budget 8,000 ms). `preparePayment` sets the next look at 31 minutes in the caller's transaction, only for a new payment. So a tenant without payments costs nothing. The handler takes the payment id from its event and the row from its own tenant:

| Found | Does |
| --- | --- |
| no such row, or not `started` | done |
| no session, before `expires_at` | next look at `expires_at` + 5 minutes |
| no session, after `expires_at` | gives up locally, one `ctx.commit`: lock the row (`for no key update`), check it is still `started` without a session, set `expired_at`, call the purpose's `expired`, event `payments.expired` |
| a session | `readPayment`, then `applySnapshot` with `commit: ctx.commit`, `event: null` and `after`, which sets the next look when the row is still `started` |
| still `started` after that | next look 2 hours later, but not past `expires_at` + 5 minutes; after `expires_at` once a day (a bank payment can take days). Older than 14 days: alarm `payment_stuck` unless the row has an alarm, no further look |
| not configured | next look in 6 hours |
| **any** failure: Stripe unavailable or `refused` (access revoked), a handler that throws, an unknown purpose | throw, so that the queue repeats; on `ctx.lastAttempt` instead one `ctx.commit` with the next look in 1 hour (`refused`: in a day), the 14 days counted as above |

The next look is written in the same commit as the result, so a killed run leaves the old job or the new one, never none. Two runs at once are harmless: `applySnapshot` locks the row and merges.
No session although Stripe made one (killed between the two): nobody was sent there, so giving up is right.

**`payments.daily`**, a schedule every 86,400 seconds for every tenant; the net under everything above. In this order, each part with commits of its own through `ctx.commit`:

1. An account that is not `closed`: `refreshAccount` (budget 4,000 ms; a failure is logged and the run goes on).
2. **Overdue looks**, without a call to Stripe: every `started` payment, with or without a session, whose `look_at` is more than 1 hour past (its job died for good, was cut, or got lost) gets a next look now, at most 200 a run. One older than 15 days gets `payment_stuck` (unless it has an alarm) and no further look.
3. **Compare**: payments with a session made in the last 3 days whose `looked_at` is null or before today (UTC), oldest first, at most 25 a run, each through `readPayment` (budget 6,000 ms) and `applySnapshot`. No new one is started after 10 seconds. Stripe unavailable: throw, the run is repeated. Any other failure is logged (scrubbed) and `looked_at` is set all the same, so that one bad payment never blocks the others. More left → `{ again: { afterSeconds: 5 } }`.

A tenant without an account and without payments costs one read of each and nothing else.
`lookAgain(ctx, paymentId)` and `lookDaily(ctx)` are exported for the measurement (TWS9S08).

## Done when

- look.test.ts: each line of the table; the event of a payment lost → paid by the job with one effect; the job and the event at the same moment → one effect; a lost `expired`; a lost dispute found by the daily run; 60 payments in 3 daily runs, each compared once; feature off → still worked off
- look.test.ts, **the last attempt**: the stand-in hangs (`hang`), refuses, and the handler throws → each time a next look exists afterwards; a look cut off by the runner, and a look job deleted with plain SQL → `payments.daily` revives it, also for a payment that was never opened, which then expires; a payment that fails every time does not block the 26th
- look-child.ts, a real process, is killed with SIGKILL after Stripe's answer and before the commit, and right after the commit: the next run finishes with one effect, and a next look exists while the payment is `started`
- the payments' jobs have their entries in isolation-jobs/payments.ts with events that name B's and C's payment ids
- `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/registry.test.ts packages/jobs` passes
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0`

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
nohup setsid bash .tmp/tws9/verify.sh TWS9S06 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S06.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S06.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Look for a payment that ends up without any further look (go through every way a run can end: result, throw, last attempt, cut after 20 s, SIGKILL), for a look that gives up a payment a customer can still pay, for a run that reads another tenant's payment from its payload, and for what 5,000 tenants without payments cost.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- Refunds (TWS9S07 adds its own job and extends the daily run). Any change to `mergeFacts` or `applySnapshot`.
