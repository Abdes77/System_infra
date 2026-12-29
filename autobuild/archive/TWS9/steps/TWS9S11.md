# TWS9S11 · The account, and tax inside every price, by the repaired spec

## Outcome

One table says which connected account belongs to which tenant, closed ones included. An account counts as `ready` only when Stripe says it may take payments **and** pay out. Every price goes to Stripe with the tax inside it, so Stripe's sum is ours in every country.

## Read

- autobuild/SPEC.md Q45.901, Q45.902, Q45.910; autobuild/reports/TWS9S02.review.md "For TWS9S09"
- packages/db/migrations/platform/4530_payment_accounts.sql, packages/db/test/payment-accounts.test.ts; `grep -rln "payment_account" packages docs --include=*.ts --include=*.json --include=THREAT_MODEL.md`
- packages/server/src/tenant-payments/accounts.ts, provider/{index,stripe}.ts, types.ts (`ProviderAccount`); tools/stripe-mock/connect.mjs (grep `card_payments`, `TAX_RATE`, `taxOf`, `paySession`, `setAccount`); packages/server/test/live/payments.live.test.ts

## Owns

- 4530 and its test; the places `payment_account` is named in packages/db, packages/server/test/isolation*, packages/server-admin (delete, restore/outside, export-delete test), packages/db/test/client-role.extras.json, the row `CF-8 (TWS9S02)` of docs/THREAT_MODEL.md
- accounts.ts, provider/**, `ProviderAccount` in types.ts and their tests; tools/stripe-mock/{connect.mjs,fixtures/connect,test}; the live test and its line under 12.TWS9-1 in docs/HUMAN_TODO.md; in tools/kpi/payments* only what these changes break; docs/DECISIONS.md

## Rules of this track

- This step rebuilds what TWS9S01 to S08 built against an older spec. The spec that counts is autobuild/SPEC.md; the table in autobuild/PLAN_REVIEW.md, "Replan of 23 December 2026", says what is kept. Code and tests that still fit stay as they are; a test that states an old rule is changed to the new one and named under `Tests changed:` with the requirement that changed it. No other test is removed or loosened.
- The tenant comes from the host, the connected account or the job, never from an input. Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange` (at least one event); ids from `newId()`; times in UTC; money in whole minor units with a currency.
- No card data, key, pay token, address of a payment page or provider event in a log, an audit row, an outbox event or an answer. What a stranger or Stripe causes leaves **only ids and codes** in the audit row and the event: no amount, no name, no e-mail address. Errors are logged only through `scrubError`.
- Never send `application_fee_amount`, `application_fee_percent`, `transfer_data` or `on_behalf_of`. No call to a real provider, no real key; a missing variable switches the feature off and never throws at start-up.
- Every lock on a payment row is `for no key update`, never `for update`; the payment is locked before anything else of it. No call to Stripe while a transaction is open.
- No screen and no browser test. The check `no-crm-code` refuses the words company, contact and deal in `src`.
- Migrations 4530 to 4533 were never merged or applied to a hosted database: change their files **in place**, no 4534. After every change of them: `node autobuild/steps/tws9-db.mjs` (drops what the old files made in the local databases and migrates again, about a second; safe to repeat). Without it the migrator stops with `MigrationChangedError`.
- Decisions: lines `- TWS9S11: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md. A line that an older one contradicts says "replaces ...". Remove no line of a shared document.

## Interfaces

**4530, one table** (`payment_account_owners` goes): `platform.payment_accounts`: `account_id` primary key (checks as now), `tenant_id` not null, `provider`, `state`, `checked_at`, `created_at`, `updated_at`; a unique index on `tenant_id where state <> 'closed'`, an index on `tenant_id`. `erp_admin` keeps `select` and `delete` (the deletion of a tenant) and loses `insert`, `update`, `truncate`: so no role of an app can move an account. That settles the first note of TWS9S02's review.

| Function | What changes |
| --- | --- |
| `payment_account_get(tenant)` | the account that is not closed, else the newest closed one; `accounts` counts the rows |
| `payment_account_find(account)` | also `state` and `updated_at` (TWS9S13 needs "closed for a day") |
| `payment_account_put(tenant, provider, account)` | another tenant's id, closed or not: `ACCOUNT_TAKEN`. The tenant has an open one already: the new id is stored as `closed`, so that it is known and counts, and the open one is the answer. This tenant's own closed id again: `ACCOUNT_TAKEN` (a closed account never opens again) |
| `payment_account_set(tenant, account, state, asked_at)` | as now; a closed row never changes again, `updated_at` included; `closed` on it answers true |

**Kept**: locks, `TENANT_NOT_FOUND`, whole milliseconds, the database's own clock, `connect` (creates the account, stores its id, only then asks for the page; the return address has no id), its idempotency key (tenant, number of accounts, and the hour and input that DECISIONS explains: it does more than the spec asks), `closed` only when Stripe says so or refuses access after its signed event.

**The second note of that review, "deleting a tenant frees its account ids"**: stays, and is written down in the CF-8 row and in DECISIONS: no input takes an account id, `put` only ever gets the id Stripe has just made for this tenant, and Stripe never gives an id twice. A test: after the deletion `find` answers nothing, so a late event is ignored.

**ready**: `ProviderAccount.payouts` from `configuration.merchant.capabilities.stripe_balance.payouts.status === 'active'` (types of the installed SDK). `ready` needs `cardPayments`, `payouts` and `stripeCarriesLosses`. The stand-in shows the capability and `setAccount(id, { payouts })` changes it; its fixture gets the member.

**Tax**: `checkoutParams` sends `tax_behavior: 'inclusive'` for every line, with Stripe Tax on or off. The stand-in's `paySession(id, { country })` works with the rates SE 25, DE 19 and FR 20 (default SE) and refuses another country. The live test's first run opens three more pages with automatic tax and says "pay with an address in Sweden, Germany, France"; its second run reads them (`LIVE_STRIPE_CONNECT_SESSIONS` takes further ids) and compares `amount_total` with ours, and for the refunded session `charge.amount_refunded` with the sum of the listed refunds (TWS9S14 relies on that).

## Done when

- payment-accounts.test.ts: each rule above as `erp_client`, the races of the old test, `insert`, `update`, `truncate` as `erp_admin` are 42501; no file outside docs names `payment_account_owners`
- accounts.test.ts: cards without payouts is `open` or `limited`, never `ready`; losing payouts turns `ready` into `limited`; after a disconnect a new account is made and the old one still finds its tenant
- provider.test.ts: with tax on, in three countries, and with tax off, Stripe's sum is ours and every line was sent `inclusive`; a line sent `exclusive` would not pass the same comparison (shown in the stand-in's own test)
- `pnpm test packages/db/test/payment-accounts.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server/test/tenant-payments packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete tools/stripe-mock tools/kpi/test/payments.test.ts` passes, and the dry run of KWS20 shows 0 for every count
- the gate's commands exit 0, and the report has `Verify: exit 0`, `Tests changed:` and `Not confirmed:`

## Commands

`pg_ctlcluster 16 main start`, then `node autobuild/steps/tws9-db.mjs`, then the tests of this step. Then at the same time, as they share no database and no port:

```sh
bash autobuild/steps/tws9-par.sh 'node tools/verify.mjs --only typecheck' 'node tools/verify.mjs --only lint' 'node tools/verify.mjs --only check' 'node tools/kpi/payments.mjs --only KWS20 --histories 150 --dry --gate'
```

Last, when every file is final, one full verify in the background, with nothing edited meanwhile (15 to 25 minutes): `bash autobuild/steps/tws9-verify.sh TWS9S11`. The same command again waits on, until `VERIFY-END` shows; `--new` starts another run.
With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of another track: run it once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. This decides which tenant an account belongs to. Try to move one: through `put` after a disconnect, in a race, as `erp_admin`, through a closed or deleted tenant, through anything a browser or Stripe sends back. Can a late event of an old account reach another tenant, or no tenant? Is there a way to `ready` without payouts?
If you changed a file, run this step's tests and the command with `tws9-par.sh` until they pass; you do not run the full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- Payments and their tables (TWS9S12 on).
