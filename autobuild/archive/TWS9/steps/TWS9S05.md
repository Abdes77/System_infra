# TWS9S05 · Events: what happened at Stripe becomes a state and its effect, once

## Outcome

When a customer pays, the payment's state and the effect of its purpose (an order marked paid) are one transaction. Events that come late, twice, in the wrong order, from another account or
about something that is not ours never change that: the result is always what is true at Stripe, applied once.

## Read

- autobuild/SPEC.md Q45.905, Q45.908, Q45.909; packages/server/src/tenant-payments/{types,errors,accounts,rows,purposes,prepare,open,index}.ts and provider/index.ts; packages/db/migrations/tenant/{4531_payments,4532_payment_events}.sql
- packages/server/src/routes/inbox-hooks.ts (open route, exact bytes, uniform answers), packages/server/src/routes/index.ts; packages/server/src/billing/webhook.ts; packages/db/src/write-path.ts `commitChange`, `writeEvent`
- tools/stripe-mock/connect.mjs (controls: holding, reordering and repeating events)

## Owns

- packages/server/src/tenant-payments/{facts,apply,events}.ts and exports in index.ts; packages/server/src/routes/payments-hook.ts and its line in routes/index.ts
- packages/server/test/tenant-payments/{facts,apply,hook}.test.ts, payments-rig.ts (stand-in, app and a test purpose together; later steps reuse it), hook-child.ts; docs/DECISIONS.md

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
- Decisions: lines `- TWS9S05: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## Interfaces

**The rule** (DECISIONS line): a signed event only says *which payment to look at*. What happened is read from Stripe (`readPayment`), then merged into the row under its lock. So a swapped or late event cannot take a payment back, a lost one is healed by the next look, and TWS9S06 uses the same code.

**`POST /api/hooks/payments`** (module `payments-hook`, stage `open`, body at most 1 MiB), in this order:

1. Not configured → 404 like an unknown path. Signature missing or wrong, or older than 5 minutes → 400. Nothing was read or written before this.
2. `livemode` other than the provider's → 200, ignored (a live endpoint also receives test events of connected accounts: a test card must never pay a real order). No `account` → 200, ignored.
3. `payment_account_find(account)` → the tenant; unknown → 200, ignored. The body names no tenant.
4. `account.updated` → `refreshAccount(tenant, account)` (TWS9S03); `account.application.deauthorized` → the same with `{ deauthorized: true }`; 200. For an account that is not the tenant's current one it changes nothing.
5. `checkout.session.*` and `charge.dispute.*` → the payment **of that tenant**: by `session_id`; else by the claim `paymentRef`, only while the row has no session. A dispute names the intent: by `intent_id`, else `paymentOfIntent` and then as before. Not found, or `account_id` of the row is not the event's account → 200, ignored: a tenant may sell elsewhere with the same account.
6. The event id is in `tenant.payment_events` → 200, no call to Stripe. Else `readPayment` with the row's own account and session (the event's session only while the row has none), then `applySnapshot`.
7. Any failure (database, Stripe, the purpose's handler, a purpose this process does not know) → 500, and **nothing** is stored, so Stripe's repeat works. Every answer is an empty body; a log line holds the event type and our ids only.

**facts.ts** (pure, no import): `mergeFacts(row, snapshot)` → the new facts and what became newly true.
- The snapshot's `paymentRef` must be the payment's id and its session the row's (or the row has none: it is adopted). Else outcome `mismatch`, alarm `session_mismatch`, no change.
- Paid at Stripe with another amount or currency than ours → `mismatch`, alarm `amount_mismatch`, the state stays, no handler. The event id is stored and the answer is 200.
- `paid`: `paid_at` is set once and never unset. `expired`: an expired session, or a finished one whose payment failed, sets `expired_at` only while not paid. Paid after expired is paid: money wins. Never expired after paid.
- Disputes: `dispute_count` is the number at Stripe; the snapshot counts when its number is larger, or equal with a later state (`open` < `lost` < `won`). Refunds are left for TWS9S07.
- `stateOf(facts)` is the order of the check constraint in 4531.

**apply.ts** `applySnapshot({ commit, actor, paymentId, snapshot, event, after })` → `{ result: 'changed' | 'no_change' | 'mismatch' | 'already_done', payment: PaymentRow }`. `commit` is `(change) => commitChange(db, change)`, or `ctx.commit` in a job; `event` is `{ id, type }` or null; `after?: (tx, payment: PaymentRow) => Promise<void>` runs last inside `apply`, with the row as it is then (TWS9S06 queues the next look there). One change (action `payments.event`, object `payment`), in this order inside `apply`:

1. `select ... for no key update` of the payment, never `for update` (4531 says why). Then what the handler locks.
2. With an event: insert its id, `on conflict do nothing`. It was there: another process won; the change is rolled back by a private error and the call answers "already done".
3. `mergeFacts` on the locked row, `update` of the facts, the state, `looked_at`, `intent_id`; `email` becomes null when the payment is no longer `started`.
4. The handler of the purpose, in the same transaction: `paid` exactly when `paid_at` went from null to a value (also when it is disputed already), `expired` exactly when `expired_at` did.
5. Events: `payments.paid`, `payments.expired`, `payments.disputed` with payment id, purpose, reference, amount and currency (part 15 will listen), else `payments.checked`. Audit: ids, old and new state, outcome.

The feature is not asked: a tenant that is switched off keeps its running payments (Q45.909).

## Done when

- facts.test.ts: every sequence of up to 5 snapshots drawn from {open, paid, failed, expired, dispute opened, won, lost, other amount}, in every order and with repeats, ends in the state of the furthest snapshot; `paid` and `expired` are reported at most once, and never `expired` after `paid`
- hook.test.ts through the whole app: each numbered rule above; body changed by one byte; signature of the billing secret; event of B's account about A's payment, of A's account about B's; an unknown account; a test-mode event on a live provider; one event 20 times at once → one handler call; the handler throwing → 500, nothing stored, the repeat works; paid while the feature is off
- hook-child.ts, a real process, is killed with SIGKILL while reading from Stripe, inside the handler before the commit, and after the commit before the answer: after the repeat there is exactly one effect each time. An effect is an event `test.effect` written with `writeEvent(tx, ...)` by the test purpose
- `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/procedures.test.ts` passes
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
nohup setsid bash .tmp/tws9/verify.sh TWS9S05 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S05.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S05.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

This code decides that money was paid. You did not see the work. Check above all: account to tenant to payment (three matches, none from the body alone); an administrator of a tenant who makes a session of their own with another payment's id, a smaller amount or a test card; the event id stored without its effect, or the effect without the id; two processes at once; a handler that is slow or throws; what a leaked webhook secret alone could do.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- Refunds and `refund.*` events (TWS9S07; until then 200, ignored), jobs (TWS9S06).
