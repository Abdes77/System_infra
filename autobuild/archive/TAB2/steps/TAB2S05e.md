# TAB2S05e · The command for the past, and the last reading before a company is deleted

## Outcome

`pnpm billing:revenue --from <date>` stores what companies paid before this code existed. And when a company is deleted, its paid invoices that nobody had stored yet are read first, so its revenue still counts; that reading never holds a deletion up. The owner's two tasks are written down.

This step needs nothing of the tracks TAB1 and TAB7. TAB1 changes packages/server-admin/src/procedures/delete.ts too: your lines there are few.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-money.md, M9, M14, M15 and "Stripe's fields"
- packages/server/src/billing/revenue.ts, packages/server-admin/src/revenue/daily.ts
- packages/server-admin/src/procedures/delete.ts (`deleteTenant`, `cancelTenantSubscriptions`, `DeleteTenantOptions`), src/auth/tenant-data.ts (`openStripeSubscriptionIds`), test/export-delete/delete-cancels.test.ts lines 1 to 80
- packages/server-admin/src/credits/compute.ts lines 55 to 105 (pages of `invoices.list`); tools/credits/run.mjs and tools/credits/test (a command with `--target`, what it prints)
- docs/RUNBOOK.md lines 2066 to 2081; docs/HUMAN_TODO.md item 5.3, point 3; docs/HOWTO.md, "Commands" (the table)

## Owns

- packages/server-admin/src/revenue/{backfill,before-delete}.ts, packages/server-admin/test/revenue/{backfill,before-delete}.test.ts, tools/billing/revenue.mjs, tools/billing/test/revenue.test.ts (new)
- added lines: one call and one option in delete.ts; a function beside `openStripeSubscriptionIds` in auth/tenant-data.ts that answers every Stripe subscription of the tenant, ended ones too; `billing:revenue` in package.json; a row in the table of docs/HOWTO.md "Commands"; a last section `## Revenue from Stripe (track TAB2)` in docs/RUNBOOK.md; item 43-2 in docs/HUMAN_TODO.md

## Interfaces

```ts
// backfill.ts: used by the command
export function backfillRevenue(deps: { stripe: StripeClient; platform: PlatformApi; db?: SqlRunner }, input: { from: Date; now: Date; budgetMs: number; resume?: string | null }): Promise<{ done: boolean; resume: string | null; read: number; added: number; skipped: number; failed: { id: string; code: string }[] }>;
// before-delete.ts: never throws
export function storeRevenueBeforeDelete(tenantId: string, deps: { stripe: StripeClient; platform: PlatformApi; db?: SqlRunner; limitMs?: number }): Promise<{ added: number; complete: boolean }>;
// delete.ts: DeleteTenantOptions gets
/** The Stripe client for the last reading of paid invoices; false: none. Default: the client that cancels, none with `cancelSubscriptions: false`. */
revenue?: StripeClient | false;
```

- **Before a deletion**: after the subscriptions are cancelled and before anything of the tenant is removed, for each of its Stripe subscriptions the list of `paid` invoices, and `putInvoiceRevenue` for each that has no row. Refunds and disputes are not read: they find their person later through the stored invoice (M14).
  It is **best effort**: 10 seconds in all (`limitMs`), no network retry, every error caught. When it did not finish, `complete` is false, a report goes out (`throttledReport`, the code and how many subscriptions were left; no id of a customer), and the deletion goes on. It never makes a deletion fail, wait longer, or leave something of the tenant behind. The procedure's answer and its audit row stay as they are.
- **The command** `pnpm billing:revenue --from YYYY-MM-DD [--target <t>]` reads the lists themselves, because events older than 30 days are gone: paid invoices `created` from 90 days before the date (an invoice may be paid long after it was made) whose `paid_at` is at or after it, refunds and disputes `created` at or after it (disputes from 120 days before), each through the functions of revenue.ts. It prints one JSON line with counts and codes, never a key, an amount or an id of a customer; exit 1 on bad arguments and on any `failed`. It may be run again at any time.
- docs/RUNBOOK.md: what the daily reading does, how to see that it ran (the cursor and what its `detail` says), how to run the command once for the past, what a `failed` code and "given up" mean, that a deleted company's last invoices are read first, that revenue is without tax and only from Stripe.
- docs/HUMAN_TODO.md, item **43-2**: add the events `charge.refunded`, `refund.updated`, `refund.failed`, `charge.dispute.funds_withdrawn` and `charge.dispute.funds_reinstated` to the webhook endpoint (item 5.3, point 3); then run the command once; and the live check: compare one refunded test invoice with its rows. Say that without this item the figures are still complete, a day later.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'a company deleted before the daily reading keeps its first payment|Stripe out of reach does not stop a deletion|a slow Stripe does not hold a deletion up|the command may run twice' packages/server-admin/test/revenue tools/billing/test/revenue.test.ts` passes; more: a tenant with two ended subscriptions; one without any; an invoice that has rows already is not read again; the command with a bad date and with a missing database, no secret in its output
- `pnpm test packages/server-admin/test/export-delete tools/billing tools/credits` passes with no existing test changed; `node tools/verify.mjs --only check` accepts the new command, runbook section and documents
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Open check:`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The daily reading itself (TAB2S05d); anything else in the deletion of a tenant. No review follows this step: the money review of TAB2S10b covers it.
