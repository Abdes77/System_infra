# TWS9S05 review

One problem found and fixed. No frozen contract file was changed by the step or by the review.

## Problem found

**A leaked webhook secret alone could write any text into our log, the table of events and the audit row** (security, low: it needs the secret; no state of a payment could be changed with it).

`receivePaymentEvent` took the id and the type of a signed event as they came. The type was only compared with `/^(checkout\.session|charge\.dispute)\./`, which says nothing of what follows the prefix. So an event signed with the right secret and typed `checkout.session.completed\n<any line>` was worked off, and its type was stored in `tenant.payment_events.type`; its id, any text, went into `event_id` and into the audit row (`eventId`). On a failure the type went unscrubbed into the log line `payments hook: <type> {...}`, and an id or a type over 255 characters failed the insert, which gave a 500, such a log line (up to 1 MiB of the sender's text) and a `reportError`. That is more than "a leaked webhook secret alone can only cause a look" (docs/DECISIONS.md, TWS9S05) and against "a log line holds the event type and our ids only".

Fixed in `packages/server/src/tenant-payments/events.ts`: an event whose id is not `[A-Za-z0-9_-]{1,255}` or whose type is not `[a-z0-9_.]{1,100}` is answered 200 and ignored before anything is read, stored or logged. Every id and type Stripe sends passes.

Test: `packages/server/test/tenant-payments/hook.test.ts`, "signed, with a type or an id that Stripe never writes: nothing is stored or logged" (six forged events, then the real one still pays once). It failed before the fix (the forged event was worked off, 3 calls to Stripe) and passes now. Decision line added at the end of `## Final build, track TWS9` in `docs/DECISIONS.md`.

## Checked and found right

- **Account to tenant to payment.** The tenant comes from `payment_account_find` (our table), the payment is read through `getTenantDb` of that tenant only, and the row's `account_id` must be the event's account; `readPayment` uses the row's account and the row's session. The snapshot must then name the payment (`paymentRef`) and the row's session. None of the three comes from the body alone. Tests cover both directions between two tenants, a replaced account and "sold elsewhere".
- **An administrator's own session.** With another payment's id it is found only while that payment has no session, and taken over only with our amount and currency; one session names one payment (`client_reference_id` before metadata, and a row with a session is found before one by reference), so a paid session cannot pay two payments, also after its metadata is edited. A smaller amount: `amount_mismatch`, state stays, payment can still be paid. A test card: `livemode` of the event, and a live key cannot read a test session. A payment that has its session never takes another.
- **Event id and effect together.** Lock (`for no key update`), insert of the id, facts, handler, `after`, audit and events are one `commitChange`; a repeat is taken back by the private error `AlreadyDone`. A handler that throws, an unknown purpose that has to run, a database or Stripe failure store nothing. The three SIGKILL cases run a real process and count committed outbox rows.
- **Two processes at once.** Both wait on the row's lock; the second finds the fact or the event id. Merging is monotone (`paid_at` and `expired_at` once, disputes by count and then by state), so a late or swapped snapshot takes nothing back; I checked the dispute order with several disputes by hand.
- **A slow handler.** Stripe's repeat waits on the lock and ends as "already done"; nothing runs twice.
- **The route.** 404 without key or secret before the body is read; exact bytes to the signature check; 400 before any read or write; empty answers; `/api/hooks/payments` is mounted in the open stage, before `POST /api/hooks/:hookId` of the host stage, so the two do not collide.
- **Logs, audit, outbox.** Ids, states, purpose, reference, amount and currency only; errors through `scrubError`.
- **Tests.** They assert stored rows, outbox and audit, not mocks; the trial removals listed in the builder's report match what I would expect to fail. No test was weakened, no stub, no copied file (`THIRD_PARTY.md` needs no row), no UI.

## Notes for later steps (nothing changed)

- The limiter row `/api/hooks/*` (600 calls a minute per address and hostname, `middleware/route-limiter.ts`) also covers `/api/hooks/payments`, where Stripe delivers the events of all tenants from few addresses. Beyond it Stripe gets 429 and repeats, and the jobs of TWS9S06 look again, so nothing is lost; TWS9S10 may want a row of its own for this path.
- Every forged-but-well-formed event about a real payment still causes one look and one row in `payment_events`, audit and outbox (`payments.checked`); the limiter bounds it.
- A permanent failure (a purpose missing in the web process, a handler that always throws) answers 500 on every repeat and is reported each time, as the brief wants; the web process must import every purpose.

## Commands run after the last edit

- `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/procedures.test.ts`: 10 files, 1070 tests passed.
- `node tools/verify.mjs --only typecheck`: ok. `--only lint`: ok (no finding in the changed files). `--only check`: ok.
- The full `pnpm verify` was not run, as the brief says for the reviewer (TWS9S10 runs it on the final code).

Files changed by the review: `packages/server/src/tenant-payments/events.ts`, `packages/server/test/tenant-payments/hook.test.ts`, `docs/DECISIONS.md`.
