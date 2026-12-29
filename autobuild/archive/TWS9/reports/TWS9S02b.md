STATUS: DONE

Verify: exit 0 in 1140 s

The full `pnpm verify` ran to its end on the final code (`.tmp/tws9/verify-TWS9S02b.log`: `verify: ok in 1139.5 s`, `VERIFY-END exit 0 in 1140 s`); only this report was written after it.

Rule 14: no search. The step is tenant isolation and rules in the database, specific to this platform. No dependency added, no file copied.

## Done when

1. **payments-tables.test.ts, as `erp_client`** (`packages/db/test/payments-tables.test.ts`). It passes in the default run and, with `pnpm test:split`, on two tenant databases.
   - Each limit has a case that passes and one that is refused: 42501 from a guard or a missing right, 23514 from a check. Not-null, unique and foreign keys give 23502, 23505 and 23503.
   - State: all 6 states against all 64 combinations of the facts (dispute state, paid, expired, refunded 0 / 1 / all but 1 / all). Exactly the one state that belongs to the facts is taken, and none when there is a refund without money.
   - Changes: a case checks against the catalog that every column of `payments` is in one of the lists "never changes", "set once" or "other". The never-changing columns are tried as `erp_client` and as `erp_admin`.
   - `insert ... on conflict do update` (payments, refunds, tokens, events) and `merge` (payments) meet the same refusals.
   - Two refunds of 600 of 1000 at once: the second is seen waiting for the first (`pg_blocking_pids`), then gets 42501; one row is stored. Also 10 rounds of six at once without a fixed order: exactly two of 400 are stored each time.
   - A token is inserted while another connection holds the payment `for no key update`, before and after it updates `session_id`, `intent_id`, `paid_at` and `state`. As a contrast, `for update` holds the token up (55P03).
2. **`purgeTenant`** removes a tenant with rows in all four tables: the case of that name, and `packages/db/test/tenant/base-tables.test.ts` through the row factories.
3. **Tests**
   - `pnpm test packages/db/test/payments-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/isolation/tables.test.ts`: exit 0, `Test Files 9 passed (9)`, `Tests 591 passed (591)`.
   - `pnpm test:contract packages/db/test/contract`: exit 0, `Test Files 7 passed (7)`, `Tests 1520 passed (1520)`.
   - No frozen file changed: `git status` shows nothing under `packages/*/test/contract` or `docs/contracts`.
4. **Migrations**: a second `pnpm db:migrate` gave `migrate: ok, 0 file(s) applied`; `node tools/checks/migrations.mjs` gave `migrations ok: 150 migration files`, exit 0.
5. **Gate**: `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exit 0. Full verify: see the top.

## For the next steps

- Refusals of the guards are SQLSTATE 42501 with a plain sentence and no data in it.
- An own refund needs a read committed transaction (the default). In repeatable read or serializable it is refused.
- A `provider` refund is never refused, also above the amount and on an unpaid payment; TWS9S07 raises the alarm for it.
- `session_url` may be changed by the app role; the brief does not list it as fixed.
- `payment_events.at` defaults to `now()`; `payments.state` has no default and must be given.

Deviations:

- The guard refuses an own refund in a repeatable read or serializable transaction. The brief does not name it; there the sum comes from a snapshot older than the wait for the lock, and two refunds at once could exceed the amount.
- The guards also hold fixed: `tenant_id` on both tables, and `id` and `created_at` of a refund. A new payment may not have `session_url` or `looked_at` either.
- Limits the brief does not name: provider ids 1 to 255 characters, event type 255, e-mail address 320, refund error code 200, `account_id` as in platform 4530, `lines` must be a list. `session_url` has no limit.
- Indexes the brief does not name: `payment_id` on tokens, events and refunds (foreign key, sum, purge), and requested or pending refunds by `updated_at` (for the daily job of TWS9S07).
- All but the extra indexes have a line in docs/DECISIONS.md, as have the two decisions the brief asks for (token table, lock strength).

Skipped: none.
