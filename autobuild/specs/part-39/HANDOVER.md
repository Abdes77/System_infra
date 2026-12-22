# Part 39: what it asks of tracks of part 41

For the sessions of TADY and TADS, which are running, for TADA and TADP, whose specs exist, and for those who plan TADO and TADX.
Written 22 December 2026 by track TLFR. You need nothing else of part 39. Sent on by the chain session of chain E only after the
design of part 39 passed its Fable review; until then nothing here is to be built.

**Why.** One budget of a tenant now pays for two things: advertising, and lead finding (part 39). Lead finding gets a share of each
month. The money stays in `ads_funds`. The advertising guard keeps the share free until it is spent, and what is spent is booked in the
same ledger.

## The port, `packages/server/src/advertising/share-port.ts`

Word for word in whichever track writes it first; the later merged keeps one. None registered means zero.

```ts
export interface BudgetSharePort {
  /**
   * After the locks on ads_settings, ads_months, ads_funding. months: every month an account of the tenant is in now,
   * 'YYYY-MM'; one, or two at a turn of the month.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /** Books what is used and closes what can be closed. 'open': something is still under way, ask again. */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
}
export function registerBudgetShare(port: BudgetSharePort): void;
export function budgetShare(): BudgetSharePort | null;
```

## TADY

1. (4105, not merged; TADYS09b) A ledger kind **`shared`** in `ads_funds`: `media_minor` only, 0 or below, no charge id. Places: the check
   `ads_funds_kind_check`, `LedgerKind`, `isWellFormed` (its default refuses). A row that would bring `left` below 0 is followed by `absorbed`, as for
   `spent`: `absorbedBy` does that already for a kind it does not name.
2. (TADYS09b) **`receivedMinor` is also less `shared`**, in `ledgerView` and in the port's `view` (Q41.503 and Q41.523 list the kinds one by one and
   leave it out). Without this the guard does not see the money leave and it can be spent twice. Test: book a `shared` row; `view` falls by the same
   amount.
3. (TADYS09b) `paidThrough(tx): Promise<string | null>`: the last month, 'YYYY-MM', that a paid charge covers.
4. (TADYS10) Renewal. `need` counts the whole budget in force, share included, and the share's money is still in `left` until it is used: no change
   where a managed account exists. **Where none exists** no day is ever settled, and `need` would grow month by month while the full budget is
   charged: there `need` is `openMinor` of the port. A `shared` row has no account and must not move "the last settled day".
5. (TADYS11, TADYS13b) Before a refund is planned, and in `settleFundsForDeletion`, call `settle(tx)`; while it says `open`, wait. Else money for approaches
   already made is paid back.
6. Let `packages/server/src/finder/money/` use `bookEntry` for this kind (source keys `finder:<day>:<n>`).
7. The staff ledger names the kind "lead finding", not "correction".

## TADS

1. (TADSS13) `limits/guard-input.ts`, the only builder: `total.limitMinor` = min(budget in force, ceiling) less `claimedMinor`; `funds.receivedMinor` = the funds
   port's `receivedMinor` less `openMinor`. So claim, preview, watchdog and end days all count it.
2. (TADSS12) `limits/split.ts`: `setAccountLimits` refuses `over_budget` above min(budget, ceiling) less `claimedMinor`, and a new split fills only that. Export
   `budgetShareChanged(tx)`: splits again, then runs the watchdog.
3. (TADSS12) `limits/budget.ts`: the part collected in advance is the budget less the limits of connected accounts. It includes the share, so the funds port
   must be called also when no managed account exists and a share does.
4. (TADSS13) `adsNeeds(tx)`, from the guard's own figures (`worstCase`; `fundsNeeded` is not exported from `@erp/ads`, its figure is the verdict's `fundsNeededMinor`):

   ```ts
   export function adsNeeds(tx: TenantWriteTx): Promise<{
     /** min(budget in force, ceiling). */
     budgetMinor: number;
     /** Per account the larger of its limit and what it spent and can still spend this month; the sum, converted. */
     monthMinor: number | 'unknown';
     /** Spent, and still to spend up to the end days, by managed accounts. */
     fundsMinor: number | 'none' | 'unknown';
   }>;
   ```

5. (TADSS15) The lock order of Q41.1151 gets one more row after `ads_funding`: `finder_shares`. Then accounts, changes, objects.
6. (TADSS19) `advertisingStopped(tx): Promise<{ level: 'tenant' | 'all'; cause: string } | null>`, from `ads_settings` and the row `all` of `ads_platforms`. Part 39 asks
   it before each letter.
7. (TADSS19) The terms text says that we may also write to businesses in the tenant's name, from its mailbox.
8. (TADSS25) `registerNeeds`: a need may have `platform: null` (part 39: `mailbox`), listed after those of the platforms.

## TADA (Q41.1405, Q41.1409, Q41.1410, Q41.1424)

1. `choosePlatforms` and `limits.ts` work with min(budget, ceiling) less `claimedMinor`. Else the first run asks for more than `setAccountLimits` allows
   and ends `failed`. The port answers also before a share is decided (it then claims 40 %), so nobody has to wait.
2. A changed share is a cause `budget`: `budgetShareChanged` calls `addCause(tx, 'budget')`.
3. Exported from the planner's `index.ts`: `gatherBrief(db)`, `readBusiness(db, …)`, and how many platforms the tenant can use (what `choosePlatforms` gives).

## TADP (Q41.1320)

`split_accounts` divides min(budget, ceiling) less `claimedMinor` among the accounts. Part 39 decides the split between advertising and lead finding one level above,
under a switch of its own and only when `meta_data_rule` is set too. At a turn of the month the share can rise: TADP then makes the day's budgets smaller; a
test for that is welcome in your track and is repeated in TLFM.

## Others

- **TADI, TADC, TADV**: nothing. Part 39 calls `recordOrigin` with the source `lead_finding` (Q41.1605, Q41.1608). It holds no click id, so TADC sends nothing for it,
  and the public report stays advertising only.
- **TADX**: its step 7 (hand-over to part 39, `recordOutcome`) falls away.
- **TADO**: the overview shows a tenant's share of the month.

If you are past one of these steps, say so to the chain session: TLFM or TLFN then makes the change with an additive migration.
