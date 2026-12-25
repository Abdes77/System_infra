# TWS9S03 · Connecting a tenant's account

## Outcome

An administrator of a tenant connects its own Stripe account: Stripe's own pages collect everything, we keep the account's id and what it may do. Nobody else can: not a member
without the grant, not somebody with an old sign-in, not support staff, not an administrator of another tenant who knows an id.

## Read

- autobuild/SPEC.md Q45.902, Q45.909; packages/server/src/tenant-payments/{types,config,errors}.ts and provider/index.ts; the four `payment_account_*` methods in packages/db/src/contract.ts (TWS9S02)
- packages/api-contract/src/contract/schedule.ts lines 1 to 40 and 78 to 100, contract/index.ts; packages/server/src/procedures/schedule.ts (`scheduleError`, `calendly.connect`), procedures/index.ts
- docs/HOWTO.md "Require a fresh sign-in", "Set `effect` on a new procedure"; packages/server/src/procedures/signin.ts `policySet`; packages/server/src/procedures/billing.ts lines 20 to 75 (support sessions: `billing.status` answers them, whatever changes something refuses them)
- packages/server/src/domain.ts `tenantOrigin`; packages/server/test/isolation-inputs/schedule.ts, packages/server/test/billing-stage/matrix.test.ts (the list of `read` procedures), packages/server/test/procedures/schedule.test.ts (shape of a procedure test)

## Owns

- packages/api-contract/src/contract/payments.ts and its line in contract/index.ts; packages/server/src/procedures/payments.ts and its line in procedures/index.ts
- packages/server/src/tenant-payments/{accounts,access,index}.ts; packages/server/test/procedures/payments.test.ts, packages/server/test/tenant-payments/accounts.test.ts
- packages/server/test/isolation-inputs/payments.ts, the reader's line in billing-stage/matrix.test.ts; docs/DECISIONS.md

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
- Decisions: lines `- TWS9S03: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.


## Interfaces

Procedures, all `{ feature: 'payments.tenant', scope: 'tenant', grant: 'customize' }`:

- `payments.account.get` (`read`) → `{ configured: boolean, testMode: boolean, state: 'none' | AccountState, updatedAt: string | null }`. `configured` is false when this deployment has no key: the feature says so, it does not fail. It calls nobody. No account id in the answer.
- `payments.account.connect` (`change`), input `{ country }` (two capital letters; Stripe cannot change it later and would otherwise take the platform's country) → `{ state, url }`, the address of Stripe's page.
- `payments.account.disconnect` (`change`) → as `get`.

**Support sessions** (DECISIONS line): `payments.account.get` answers them, as `billing.status` and `connections.list` do; it shows a state and no id. `connect`, `disconnect` and later `payments.refund` are `FORBIDDEN` for them.

**access.ts** `assertMoneyActor(t: TenantContext)`, used by `connect` and by TWS9S07 and TWS10: a support session (`t.actor.staffId`) is `FORBIDDEN`; then `assertFreshSignIn({ authenticatedAt: t.session.authenticatedAt ?? new Date(0) }, SIGNIN_FRESH_SECONDS)`. `disconnect` refuses support sessions but needs no fresh sign-in (it moves nothing).

**accounts.ts**

- `connectAccount(db, actor, { email, name, country })`: not configured → `VALIDATION` path `account`, code `payments_not_configured`.
  A row that is not `closed`: first `refreshAccount`, because the event that says "ready" may be late or never come. Then `ready` → `CONFLICT` reason `payments_connected`; access revoked → `payments_account_revoked` (the way on is `disconnect`, then `connect`); else the account's page again.
  No row, or a `closed` one: `createAccount`, then one `commitChange` (action `payments.account_connect`) whose `apply` calls `payment_account_put` and whose audit holds no more than the state, then the page of the account that `put` answered. When Stripe did not take the losses (`stripeCarriesLosses` false) nothing is stored: code `payments_liability`.
  The idempotency key is `acct_<tenant id>_<accounts>_<UTC hour>_<h>`: `accounts` from `payment_account_get` (0 without a row), the hour from an injectable clock, `h` the first 16 hex characters of the SHA-256 of e-mail, name and country. A double click or a crash gives the same account; another administrator, a corrected country, or a retry after the owner repaired the platform's profile is not answered with an old result. An account made twice at an hour's turn is harmless: `put` binds one, the other stays empty. `returnUrl` and `refreshUrl`: `<tenantOrigin>/?payments=returned` and `?payments=again` (no such screen exists yet).
- `refreshAccount(tenantId, accountId, { deauthorized } = {})`: takes `asked_at` from `payment_account_get`, `readAccount`, then `payment_account_set` with that time.

  | Stripe says | State |
  | --- | --- |
  | closed; or revoked, when called for the signed event that says so (`deauthorized`) | `closed` |
  | revoked without that event | `limited`, alarm `account_revoked`. Never `closed`: a key of another platform would answer the same for every tenant at once |
  | losses not at Stripe, or no card payments | `limited` when the row was `ready` or `limited`, else `open` |
  | else | `ready` |

  Reading Stripe, not the event's content, makes late and swapped `account.updated` events harmless. TWS9S05 and TWS9S06 call it.
- `disconnectAccount(db, actor)`: state `closed` by one `commitChange` (action `payments.account_disconnect`); no call to Stripe (the account is the tenant's own; it removes the platform in its own dashboard). `payment_account_set` answering false is an error here, never success. Payments under way are still worked off. Connecting again makes a new account, by the rule of `payment_account_put`.
- A refusal of Stripe is `VALIDATION` path `account`, code `payments_provider_refused`; no answer is `payments_provider_unavailable`; `message` holds the provider's code only. `ACCOUNT_TAKEN` is reported as an alarm (`reportError`, no ids) and answers `payments_provider_refused`.

`index.ts` exports what other modules may use. Importing it with nothing configured must not throw.

The report has a line `UI deferred:` for autobuild/UI_DEFERRED.md (track, step, what the screen does, procedures): Settings, payments: state in words, "Connect", "Continue at Stripe", "Disconnect", the sentence when the deployment has no key.

## Done when

- payments.test.ts covers: feature off is `NOT_FOUND`; no grant `FORBIDDEN`; sign-in older than 15 minutes `SIGNIN_REQUIRED` for `connect`; support session: `get` answers, `connect` and `disconnect` are `FORBIDDEN`; not configured; country malformed; each state
- accounts.test.ts against the stand-in: two `connect` at once make one account; stopped between Stripe's answer and our commit, then `connect` again: the same account; the same with a second administrator, with another country, and an hour after `payments_liability`: a new account, no refusal; finished at Stripe without any event, then `connect`: `ready`; access revoked with and without the event; `closed` stored although a worker's clock is an hour ahead; onboarding finished → `ready` through `refreshAccount`; restricted → `limited`, and its page still opens; an older look that arrives later changes nothing; losses not at Stripe → nothing stored
- `pnpm test packages/server/test/tenant-payments packages/server/test/procedures/payments.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract` passes
- the gate's commands exit 0, the full verify ran to its end, and the report has `Verify: exit 0` and `UI deferred:`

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
nohup setsid bash .tmp/tws9/verify.sh TWS9S03 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S03.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S03.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. Can an administrator of tenant A read, connect, refresh or disconnect anything of tenant B, or bind an account id it names itself? Does a support session or an old sign-in get a page address? Can a wrong or changed platform key close or lose the accounts of all tenants? Is there an error or audit row with an address of a page, an e-mail address or an account id that does not belong there?
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- The event route (TWS9S05), payments, a screen.
