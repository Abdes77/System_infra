# Part 39: what it asks of tracks of part 41

For the sessions of TADY and TADS, which are running, and for those who plan TADA, TADO and TADX. Written
22 December 2026 by track TLFR. You need nothing else of part 39. Sent on by the chain session of chain E only after
the design of part 39 passed its Fable review; until then nothing here is to be built.

**Why.** One budget of a tenant now pays for two things: advertising, and lead finding (part 39). Lead finding gets a
share of each month. The money stays in `ads_funds`. The advertising guard keeps the share free until it is spent, and
what is spent is booked in the same ledger.

## TADY (step TADYS09b, and the check in migration 4105, which is not merged)

1. A ledger kind **`shared`** in `ads_funds`: `media_minor` only, 0 or below, no charge id. Places: the check
   `ads_funds_kind_check`, `LedgerKind`, `isWellFormed` (its default refuses). A row that would bring `left` below 0 is followed by
   `absorbed`, as for `spent`: `absorbedBy` does that already for a kind it does not name.
2. **`receivedMinor` is also less `shared`**, in `ledgerView` and in the port's `view` (Q41.503 and Q41.523 list the kinds one by
   one and leave it out). Without this the guard does not see the money leave and it can be spent twice. Test: book a
   `shared` row; `view` falls by the same amount.
3. Renewal: no change. `need` counts the whole budget in force, share included, and the share's money is still in `left`
   until it is used. Add one test that says so. A `shared` row has no account and must not move "the last settled day".
4. Let `packages/server/src/finder/money/` use `bookEntry` for this kind (source keys `finder:<day>:<n>`).
5. The staff ledger names the kind "lead finding", not "correction".

## TADS

1. (TADSS12, TADSS13) A port in `packages/server/src/advertising/share-port.ts`; none registered means zero:

   ```ts
   export interface BudgetSharePort {
     /** After the locks on ads_settings, ads_months, ads_funding. month: this one, 'YYYY-MM', UTC. */
     view(tx: TenantWriteTx, month: string): Promise<{ claimedMinor: number; openMinor: number }>;
   }
   export function registerBudgetShare(port: BudgetSharePort): void;
   export function budgetShare(): BudgetSharePort | null;
   /** The share changed: splits the account limits again, then runs the watchdog. */
   export function budgetShareChanged(tx: TenantWriteTx): Promise<void>;
   ```

2. (TADSS13) `limits/guard-input.ts`, the only builder: `total.limitMinor` = min(budget in force, ceiling) less `claimedMinor`;
   `funds.receivedMinor` = the port's `receivedMinor` less `openMinor`. So claim, preview, watchdog and end days all count it.
3. (TADSS12) `limits/split.ts`: `setAccountLimits` refuses `over_budget` above budget less `claimedMinor`, and a new split fills only that.
4. (TADSS12) `limits/budget.ts`: the part collected in advance is the budget less the limits of connected accounts. It includes the
   share, so the funds port must be called also when no managed account exists and a share does.
5. (TADSS13) `adsFundsNeeded(tx): Promise<number | 'none' | 'unknown'>`: what `fundsNeeded` of `packages/ads` says for the tenant
   now (spent, and still to spend up to the end days). That function is not exported from `@erp/ads` today; the
   guard's verdict carries the figure as `fundsNeededMinor`.
6. (TADSS15) The lock order of Q41.1151 gets one more row after `ads_funding`: `finder_shares`. Then accounts, changes, objects.
7. (TADSS19) `advertisingStopped(tx): Promise<{ level: 'tenant' | 'all'; cause: string } | null>`, from `ads_settings` and the row `all`
   of `ads_platforms`. Part 39 asks it before each letter.
8. (TADSS19) The terms text says that we may also write to businesses in the tenant's name, from its mailbox.
9. (TADSS25) `registerNeeds`: a need may have `platform: null` (part 39: `mailbox`), listed after those of the platforms.

## Tracks still being specified

- **TADI, TADC**: nothing. Part 39 calls `recordOrigin` with the source `lead_finding`, as TADI's spec offers (Q41.1605, Q41.1608). It
  holds no click id, so TADC sends nothing for it.
- **TADX**: its step 7 (hand-over to part 39, `recordOutcome`) falls away.
- **TADA**: `gatherBrief(db)` is exported from the planner's `index.ts`; the planner takes the budget less the share.
- **TADO**: the overview shows a tenant's share of the month.

If you are past one of these steps, say so to the chain session: TLFM or TLFN then makes the change with an additive migration.
