# TWS9S02 · The account of a tenant in the platform database (migration 4530)

## Outcome

The platform knows which connected account belongs to which tenant and what it may do. An account once bound to a tenant never belongs to another
one, also after the tenant disconnected or replaced it, so that a late event still finds its own tenant and nobody else's.

## Read

- autobuild/SPEC.md Q45.901, Q45.902; packages/db/migrations/platform/3722_schedule_hook_routes.sql (the pattern to follow); docs/HOWTO.md "How to add a definer function", "Add a table that names a tenant outside schema tenant"
- `schedule_route` and `ROUTE_TAKEN` in packages/db/src/{contract,platform-api}.ts and packages/db/src/schema/platform.ts; packages/db/test/schedule-routes.test.ts
- `schedule_route` / `schedule_hook_routes` in packages/server/test/isolation/{client-functions.test,world}.ts, packages/server/test/isolation-inputs/platform-api.ts, packages/server-admin/src/restore/outside.ts, packages/server-admin/src/procedures/delete.ts, packages/server-admin/test/export-delete/export-delete.test.ts (about line 850)
- docs/THREAT_MODEL.md line 228 (row CF-8)

## Owns

- packages/db/migrations/platform/4530_payment_accounts.sql, packages/db/test/payment-accounts.test.ts
- one entry or one block each in the files named under Read; `packages/db/test/client-role.extras.json` (four `EXECUTE on platform_api.payment_account_*` lines); one new row `CF-8 (TWS9S02)` in docs/THREAT_MODEL.md; docs/DECISIONS.md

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
- Decisions: lines `- TWS9S02: ...` at the end of the section `## Final build, track TWS9` of docs/DECISIONS.md (make the section at the end of the file if it is missing). Remove no line of a shared document.

- Migrations 4530 to 4534 only; 4534 is kept free for a repair. Additive, never edited once applied.

## Interfaces

Tables (reached by `erp_client` only through the functions):

- `platform.payment_accounts`: `tenant_id` primary key referencing `platform.tenants`, `provider` (check `stripe`), `account_id` text unique (1 to 100 characters, `^[A-Za-z0-9_]+$`), `state` (check `open`, `ready`, `limited`, `closed`), `checked_at` timestamptz not null (when the stored state was asked for), `created_at`, `updated_at`.
- `platform.payment_account_owners`: `account_id` primary key, `tenant_id` referencing `platform.tenants`, `created_at`. Every account a tenant ever had; rows are only inserted (and removed when the tenant is deleted). This second table is an addition to the spec: without it a replaced account would lose its tenant, and its late refunds and disputes their payment (DECISIONS line).

Functions, `security definer set search_path = pg_catalog, platform, pg_temp`, every type schema-qualified, granted by name to `erp_client, erp_admin`:

- `payment_account_get(p_tenant_id)` → `provider, account_id, state, checked_at, updated_at, accounts` (how many accounts the tenant ever had) and `asked_at` (`clock_timestamp()`); no row without an account.
- `payment_account_find(p_account_id)` → `tenant_id` from `payment_account_owners`, nothing else.
- `payment_account_put(p_tenant_id, p_provider, p_account_id)` → the row as it is afterwards. Locks the tenant row `for no key update` and requires `status = 'active'` (`TENANT_NOT_FOUND`). The account is claimed in `payment_account_owners` (`on conflict do nothing`; owned by another tenant: `ACCOUNT_TAKEN`). No row yet, or a row in state `closed`: it becomes this account in state `open`. A row in another state is returned unchanged, so of two calls at once one account wins and both callers see it.
- `payment_account_set(p_tenant_id, p_account_id, p_state, p_asked_at)` → boolean. Only for the tenant's current account. State `closed` always wins, whatever the time. Another state is stored only when the row is not `closed` (only `payment_account_put` opens again) and `p_asked_at`, the `asked_at` a caller got before it asked Stripe, is not older than `checked_at`; `checked_at` becomes `p_asked_at`. All times are the platform database's: clocks of two machines are never compared.

TypeScript: the four methods in `PlatformApi` (contract.ts) and platform-api.ts, camel-case fields, dates as `Date`; `ACCOUNT_TAKEN` in `PlatformErrorCode`.

Other lists: `RESTORE_OUTSIDE` `keep` for both tables ("the provider's account is an outside fact"); tenant deletion removes both; the isolation world gives each tenant one row in both tables named after its tenant id, fingerprinted for B; `at('CF-8')` for the four functions in client-functions.test.ts with a comment as its neighbours have.

## Done when

- payment-accounts.test.ts: each rule above has a case, called as `erp_client`; every verb on both tables as `erp_client` is 42501; two tenants putting one account at once (two connections): one wins, the other gets `ACCOUNT_TAKEN`; one tenant putting two accounts at once: one account in the row, both answers equal
- a closed account is still found by `payment_account_find` and never claimable by another tenant
- `pnpm test packages/db/test/payment-accounts.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/platform-api.test.ts packages/server-admin/test/restore/outside.test.ts packages/server-admin/test/export-delete` passes
- `pnpm test:contract packages/db/test/contract` passes and no file under `packages/*/test/contract` or `docs/contracts` changed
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
nohup setsid bash .tmp/tws9/verify.sh TWS9S02 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tws9/verify-TWS9S02.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tws9/verify-TWS9S02.log
```

Repeat the last line until `VERIFY-END` shows. With `VERIFY-END exit 0` the report gets the line `Verify: exit 0 in <n> s`. A failing test of
another track: run the full verify once more; if it fails again, `STATUS: BLOCKED` with both outputs. Never raise a limit, skip or loosen a test.

## For the reviewer

This step decides which tenant an account belongs to. You did not see the work. Try to move an account: through `put` after a disconnect, through a race, through a tenant that was closed, through `set` with another tenant's account id. This is tenant isolation: Fable reads it again in TWS9S09. Check locks, grants, `search_path` and that no function answers more than it must.
If you changed a file, run this step's tests and the three `node tools/verify.mjs --only ...` phases until they pass; you do not run the
full `pnpm verify` (TWS9S10 runs it on the final code).

## Out of scope

- Tenant tables (TWS9S02b); any call to Stripe; procedures (TWS9S03).
