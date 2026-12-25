# TAB2S02a · Migration 4312: the table of what was paid, and its three functions

## Outcome

`platform.revenue_entries` keeps one row per paid invoice line, refund and dispute, written only through `platform_api.revenue_put`, which decides itself which company and person a row belongs to. Staff processes can read the rows of given persons and companies. Deleting a company keeps its rows without its id.

This step needs nothing of the tracks TAB1 and TAB7. It changes what the client role may do, so it is reviewed on its own in TAB2S10b and TAB2S09: list in your report every place where an id from outside enters SQL.

## Read

- autobuild/steps/TAB2-common.md; autobuild/steps/TAB2-money.md, sections "The row" and "Who a row belongs to"
- docs/HOWTO.md: "How to add a definer function", "Add a table that names a tenant outside schema tenant", "How to change a frozen contract"
- packages/db/migrations/platform/0645_*.sql (a definer function that reads `auth.subscription`) and 1400_money_fx_rates.sql with 1499 (a batch in `jsonb` that is refused as a whole)
- in packages/db: src/contract.ts and src/platform-api.ts around `billing_event_once` and `fx_rates_put`; src/schema/platform.ts around `signups`; test/contract/platform-api.test.ts lines 15 to 45 and 150 to 165; test/client-role.extras.json
- in packages/server/test: isolation-inputs/platform-api.ts (`billing_event_once`, `billing_subscription_attach`), isolation-inputs/definer-functions.ts lines 1 to 45, isolation/client-functions.test.ts around `billing_event_once`, isolation/world.ts where it plants rows of `platform` and fingerprints them
- packages/server-admin/src/procedures/delete.ts (`deleteTenant`), src/restore/outside.ts; test/export-delete/export-delete.test.ts (its style)

## Owns

- packages/db/migrations/platform/4312_revenue_entries.sql; packages/db/test/revenue-entries.test.ts (new)
- added lines in the files named above, each **next to `billing_event_once`** (or `signups`, `billing_notices`) and never at the end of a list, where track TAB1 adds its own; `tools/contract-frozen.json` by `pnpm contract:record`

## Interfaces

```ts
// packages/db/src/contract.ts
export interface RevenueRowInput { source: 'invoice' | 'refund' | 'refund_failed' | 'dispute' | 'dispute_won'; sourceId: string; line: string;
  invoice: string; subscription: string; amountMinor: number; currency: string; paidAt: string; periodFrom: string; periodTo: string }
export interface RevenueEntry { source; tenantId: string | null; userId: string | null; signedUpAt: string | null;
  amountMinor: number; currency: string; paidAt: string; periodFrom: string; periodTo: string }
/** `unknown`: rows of a subscription no company has; nothing is written for them. `INVALID_BATCH` refuses all. */
revenue_put(rows: readonly RevenueRowInput[]): Promise<{ added: number; unknown: number }>;
/** `erp_admin` only. The entries of these persons and of these companies; at most 500 ids of each. */
revenue_of(userIds: readonly string[], tenantIds: readonly string[]): Promise<RevenueEntry[]>;
/** `erp_admin` only. When these persons made a workspace. */
revenue_workspaces_of(userIds: readonly string[]): Promise<{ userId: string; signedUpAt: string }[]>;
```

- **Table** `platform.revenue_entries`: `source`, `source_id`, `line` (primary key), `tenant_id`, `user_id`, `signed_up_at` (all three may be null), `amount_minor bigint`, `currency` (`^[A-Z]{3}$`), `paid_at`, `period_from`, `period_to`; checks on `source`, lengths (1 to 255), `amount_minor <> 0`, `period_to >= period_from`. No foreign key. Indexes: `(user_id)` where not null, `(tenant_id)` where not null, `(paid_at)` where `user_id is not null`. Rights: `erp_client` none; `erp_admin` select, and update of the columns `tenant_id` and `user_id` only (0001 gives it every verb by default: revoke first).
- **`revenue_put(p_rows jsonb)`**, for `erp_client` and `erp_admin`: an array of at most 500 objects with exactly the ten keys in snake case. Any malformed item (a missing, extra or null key, an unknown source, a number that is no whole number or 0, a currency, a time that cannot be read, a period that ends before it begins, a `paid_at` more than a day ahead) refuses the whole call with `INVALID_BATCH`: check all before the first write. `on conflict do nothing`: a row that exists stays as it is, whatever is sent.
  **No tenant, user or signup id is taken from the caller.** The function finds them (M14): for the four sources that are no `invoice` first from **any** stored row with the source `invoice` of that invoice (the line itself may have no row, when its share was 0), else, and for `invoice`, from `auth.subscription.stripe_subscription_id` → `reference_id` and the oldest row of `platform.signups` of that tenant. No tenant found: the row is not written and counted in `unknown`.
- **A company that is being deleted at the same moment.** `revenue_put` takes `for key share` on the row of `platform.tenants`; for an `invoice` a tenant that is gone counts as not found; a refund or dispute whose stored invoice row still names a tenant that is gone is written with `tenant_id` null and the person kept. `deleteTenant` sets `tenant_id` null in `platform.revenue_entries` **after** its `delete from platform.tenants`, in the same transaction. So no row can keep the id of a deleted company. Prove it with two connections, in both orders.
- `revenue_workspaces_of`: signups of these persons that have a tenant, and the distinct (`user_id`, `signed_up_at`) of the entries (a deleted company has no signup any more).
- `RESTORE_OUTSIDE`: `keep`, "what a company paid is a record of the outside world; Stripe is the truth for money". `revenue_put` gets its isolation input (another company's subscription id is trusted like any id the server passes; ids of another kind reach nothing) and its line in client-functions.test.ts; the other two their entry in `definers`. The world plants one row per tenant and fingerprints the table by `tenant_id`.
- **The frozen list**: only the name `revenue_put` is added to `FUNCTIONS` in packages/db/test/contract/platform-api.test.ts, on the line that begins with `billing_set_past_due` (TAB1 adds its names at the end of that list). Then `pnpm contract:record`, and its line completed at the end of docs/DECISIONS.md: clause "§3, the list of platform functions", reason "tests of everything: the webhook runs in the client process and stores what a company paid", review `autobuild/reports/TAB2S10b.review.md`.

## Done when

- the three `pnpm db:migrate` commands exit 0, a second time too with nothing to apply; `pnpm check:migrations`, `pnpm check:frozen` exit 0
- `revenue-entries.test.ts`: each malformed item alone among good ones writes nothing; 500 rows and 501; a repeated and a changed repeated row; a refund before and after its invoice's row, on a line that has no row, and for a tenant that went away while the call waited for its lock; an unknown subscription; two signups of one tenant; a signup without a user; `erp_client` is refused (42501) on the table, on `revenue_of` and on `revenue_workspaces_of`; `erp_admin` cannot change an amount; the Drizzle definition equals the catalog
- export-delete.test.ts has a case titled `a deleted company keeps what it paid`: `tenant_id` null, `user_id` and `signed_up_at` kept although its signup is gone, a late refund still finds its person; and the race above in both orders
- `pnpm test packages/db packages/server-admin/test/restore packages/server-admin/test/export-delete packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts` passes
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Frozen files changed:`, `Ids from outside:`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Everything that talks to Stripe; the deletion of `user_id` after 400 days (TAB2S05d); the tables of totals.
