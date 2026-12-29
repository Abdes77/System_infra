# TWS9S02b · The payment tables of a tenant (migrations 4531 to 4533)

## Outcome

A payment, its pay tokens, the events worked off for it and its refunds are rows whose rules the database itself holds: a state that always follows from
the facts beside it, an amount that never changes, a refund that never exceeds what was paid. Code written later cannot break these by mistake.

## Read

- autobuild/SPEC.md "Rules that hold for every step", Q45.903, Q45.904, Q45.907; docs/design/part-45.md section 4, first paragraph
- docs/HOWTO.md "Add a migration", "Add a tenant table"; packages/db/migrations/tenant/0250_*.sql lines 1 to 95 (guard trigger, `revoke` on whole tables), 3721_schedule_holds.sql (style)
- packages/db/src/tenant-tables.ts, packages/db/test/tenant-tables.test.ts lines 70 to 125, packages/db/test/tenant-rows.ts (`schedule_holds`, and one factory with `parents`), `scheduleHolds` in packages/db/src/schema/tenant.ts, packages/db/test/client-role.extras.json
- packages/db/test/contract/{support,sql-isolation.test}.ts (frozen, read only: a refusal must be SQLSTATE 42501); packages/db/test/schedule-tables.test.ts

## Owns

- packages/db/migrations/tenant/{4531_payments,4532_payment_events,4533_payment_refunds}.sql, packages/db/test/payments-tables.test.ts
- the four Drizzle tables in packages/db/src/schema/tenant.ts, four entries `keep` in packages/db/src/tenant-tables.ts, four factories in tenant-rows.ts, four lines in client-role.extras.json, the counts in tenant-tables.test.ts (a `PAYMENTS_KEEP` list beside `FEED_KEEP`); docs/DECISIONS.md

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
- Decisions: lines `- TWS9S02b: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.

- Migrations 4531 to 4533 here; 4534 stays free for a repair. Additive, never edited once applied. No grant on single columns and no `erp_client` call into `tenant_fn` (docs/contracts/tenancy.md 1.5): whole verbs are revoked, everything finer is refused by a trigger.

## Interfaces

Every table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, `created_at timestamptz not null default now()`.

**4531 `tenant.payments`**, key `(tenant_id, id)`: `purpose` (`^[a-z][a-z0-9_.]{0,39}$`), `reference_id` (1 to 200 characters), `command_id` uuid (unique with `tenant_id`), `amount_minor` bigint (1 to 99999999), `currency` (`^[A-Z]{3}$`), `lines` jsonb, `email` null, `automatic_tax` boolean, `success_url`, `cancel_url` (at most 2000), `account_id`, `opens_until`, `expires_at` (after `opens_until`), `session_id` null, `session_url` null, `intent_id` null (both unique per tenant by **partial** indexes, `where ... is not null`: an update of a column in a plain unique index takes the stronger lock that waits for key-share locks), `paid_at`, `expired_at` null, `refunded_minor` bigint default 0 (0 to `amount_minor`, and 0 while `paid_at` is null), `dispute_count` int default 0, `dispute_state` null (`open`, `won`, `lost`), `state`, `alarm_code` null (at most 64), `looked_at` null (last compared with Stripe), `look_at` null (when the next look is due; written by TWS9S06), `updated_at`. Indexes for: started payments by `look_at`; a purpose's reference; payments with a session by `created_at`.

A **check constraint** ties `state` to the facts, in this order: `dispute_state` `open` or `lost` → `disputed`; `paid_at` set → `refunded` when `refunded_minor >= amount_minor`, `partly_refunded` when it is above 0, else `paid`; `expired_at` set → `expired`; else `started`.

**4531 `tenant.payment_tokens`**, key `(tenant_id, token_hash)`: `token_hash` (64 lower-case hex characters, the SHA-256 of the token), `payment_id`. The token itself is never stored. A table of its own, not a column (DECISIONS line): `preparePayment` called again with the same command must answer a working address, and a stored hash cannot give the first one back.

**4532 `tenant.payment_events`**, key `(tenant_id, event_id)`: `payment_id`, `type`, `outcome` (`changed`, `no_change`, `mismatch`), `at`. No payload.

**4533 `tenant.payment_refunds`**, key `(tenant_id, id)`: `payment_id`, `source` (`own`, `provider`), `command_id` uuid null (unique per tenant, set exactly for `own`), `amount_minor` (above 0), `state` (`requested`, `pending`, `succeeded`, `failed`), `provider_refund_id` null (unique per tenant), `error_code` null, `created_by` uuid null, `told_at` null (when the purpose's handler was called), `updated_at`.

The three later tables reference `tenant.payments (tenant_id, id)`. Because such a reference takes a key-share lock on the payment, every lock on a payment, here and in all code of the track, is `for no key update`: it shuts out a second writer and does not wait for the insert of a token (DECISIONS line).

**Rights.** Revoke from `erp_client, erp_admin`: `delete` on payments and refunds; `update, delete` on events; `update` on tokens. **Guard triggers** (row level, `security invoker`, `search_path = pg_catalog, pg_temp`, types qualified; `current_user` other than the two app roles passes, so the tenant's deletion and the restore work; every refusal has `errcode = '42501'`):

- payments, insert: a new payment is `started` with no session, intent, date, refund or dispute. Update: `id, purpose, reference_id, command_id, amount_minor, currency, lines, automatic_tax, success_url, cancel_url, account_id, opens_until, expires_at, created_at` never change; `session_id`, `intent_id`, `paid_at`, `expired_at` go from null to a value once; `email` only to null; `dispute_count` never falls.
- refunds, insert of source `own`: locks the payment row `for no key update`, then refuses when the payment is not paid or when this amount plus all its refunds that are not `failed` exceeds `amount_minor`. A `provider` refund is a fact and is never refused. Update: `payment_id, source, command_id, amount_minor, created_by` never change; `provider_refund_id` and `told_at` are set once; the state only goes `requested` → `pending` → `succeeded` → `failed`, forwards, steps may be left out.

## Done when

- payments-tables.test.ts, as `erp_client`: every line above has a case that passes and one that is refused with 42501 (or 23514 for a check); all 6 states against all combinations of the facts; two refunds at once on two connections that together exceed the amount: exactly one is stored; a token inserted on one connection does not wait for a payment locked `for no key update` and updated (`session_id`, `intent_id`, `paid_at`, `state`) on another
- `purgeTenant` removes a tenant with rows in all four tables
- `pnpm test packages/db/test/payments-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/isolation/tables.test.ts` and `pnpm test:contract packages/db/test/contract` pass; no frozen file changed
- a second `pnpm db:migrate` applies nothing; `node tools/checks/migrations.mjs` exits 0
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
nohup setsid bash .tmp/tws9/verify.sh TWS9S02b > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S02b.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S02b.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

You did not see the work. As `erp_client` with plain SQL, try to change an amount, to make a paid payment unpaid, to store more refunds than was paid (two connections, a failed refund brought back to life, a refund whose payment is of another tenant), to delete a trace. Check that the guard also holds for `insert ... on conflict do update`.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- Code that writes these tables (TWS9S04 on).
