# Part 39: what it asks of tracks of part 41

For the sessions of TADY and TADS, which are running, and for those who plan TADA, TADC, TADI, TADO and TADX.
Written 22 December 2026 by track TLFR. You need nothing else of part 39. Sent on by the chain session of
chain E only after the design of part 39 passed its Fable review; until then nothing here is to be built.

**Why.** One budget of a tenant now pays for two things: advertising, and lead finding (part 39). Lead finding
gets a share of each month. The money stays in `ads_funds`. The share is kept free by the advertising guard until it
is spent, and what is spent is booked in the same ledger.

## TADY (steps TADYS10, S11; a constraint of migration 4105 that is not merged)

1. A ledger kind **`shared`** in `ads_funds`: `media_minor` only, either sign, no charge id. It lowers `left` and
   `receivedMinor` (your view already counts everything except `spent` and `corrected`). It never creates `absorbed`: a row that
   would bring `left` below 0 is refused with `below_zero`, as `adjusted` is. Places: the check `ads_funds_kind_check`,
   `LedgerKind`, `isWellFormed` (its default refuses), `absorbedBy` (its default would absorb).
2. A positive `shared` row on a stopped tenant sets `refund_after` as other raises of `left` do.
3. Renewal: no change. `need` counts the whole budget in force, share included, and the share's money is still in
   `left`. Add one test that says so.
4. Export `bookEntry` for this kind to `packages/server/src/finder/money/` (source keys `finder:<day>:<n>`).
5. The staff ledger names the kind "lead finding", not "correction".

## TADS (steps TADSS12, TADSS13, TADSS19, TADSS20)

1. A port, in `packages/server/src/advertising/share-port.ts`; none registered means zero:

   ```ts
   export interface BudgetSharePort {
     /** After the locks on ads_settings, ads_months, ads_funding. */
     view(tx: TenantWriteTx, months: string[]): Promise<{ grantedMinor: Record<string, number>; openMinor: number }>;
   }
   export function registerBudgetShare(port: BudgetSharePort): void;
   export function budgetShare(): BudgetSharePort | null;
   /** Shares changed: splits the account limits again, then runs the watchdog. */
   export function budgetShareChanged(tx: TenantWriteTx): Promise<void>;
   ```

2. `limits/guard-input.ts` (your only builder): `total.limitMinor` = min(budget in force, ceiling) less
   `grantedMinor` of the month; `funds.receivedMinor` = the port's `receivedMinor` less `openMinor`. The guard takes one total for this
   and the next month: use the larger granted amount of the two. So claim, preview, watchdog and end days all count it.
3. `limits/split.ts`: `setAccountLimits` and the new split refuse `over_budget` above budget less granted.
4. `limits/budget.ts`: the part collected in advance is the budget less the limits of connected accounts. It includes the
   share, so the funds port must be called also when no managed account exists and a share does.
5. `fundsNeeded` for a tenant, readable in a transaction (part 39 asks it before it grants).
6. `advertisingStopped(tx): Promise<{ level: 'tenant' | 'all'; cause: string } | null>`, from `ads_settings` and the row `all` of
   `ads_platforms`. Part 39 calls it before each letter.
7. The lock order of Q41.1151 gets one more row after `ads_funding`: `finder_shares`. Then accounts, changes, objects.
8. The terms text says that we may also write to businesses in the tenant's name, from its mailbox.

## Tracks without a spec yet

- **TADI**: `ads_origins.platform` also takes `finder`, with `account_id` null; `recordFinderOrigin(tx, { typeId, recordId, prospectId })`;
  `advertising.leads.origin` returns it.
- **TADC**: results with origin `finder` are not sent to any platform.
- **TADX**: its step 7 (hand-over to part 39, `recordOutcome`) falls away.
- **TADA**: `gatherBrief(db)` is exported from the planner's `index.ts`; the planner takes the budget less the share.
- **TADO**: the overview shows a tenant's share of the month.

If you are past one of these steps, say so to the chain session: TLFM or TLFN then makes the change with an additive migration.
