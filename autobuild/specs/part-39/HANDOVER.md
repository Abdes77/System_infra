# Part 39: what it asks of tracks of part 41

For the sessions of TADY and TADS, which are running, for TADA and TADP, whose specs exist, and for those who plan TADO and TADX.
Written 22 December 2026 by track TLFR. You need nothing else of part 39. The
design of part 39 had its Fable review on that day; this text is what came out of it. The chain session of chain E sends it on.

**Why.** One budget of a tenant now pays for two things: advertising, and lead finding (part 39). Lead finding gets a share of each
month. The money stays in `ads_funds`. The advertising guard keeps the share free until it is spent, and what is spent is booked in the
same ledger.

## The port, `packages/server/src/advertising/share-port.ts`

Word for word in whichever track writes it first; the later merged keeps one. None registered means zero.

```ts
export interface BudgetSharePort {
  /**
   * After the locks on ads_settings, ads_months, ads_funding. months: every UTC month, 'YYYY-MM', that this month or the
   * next month of any account of the tenant can touch in its own zone: three for one account away from UTC, four when a tenant has accounts on
   * both sides of it. Both answers are 0 or more.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /** Books what is used and closes what can be closed. 'open': something is still under way, ask again. */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
}
export function registerBudgetShare(port: BudgetSharePort): void;
export function budgetShare(): BudgetSharePort | null;
```

## TADY

1. (4105, not merged; TADYS09b) A ledger kind **`shared`** in `ads_funds`: `media_minor` only, 0 or below, no charge id. What must change is exactly this: the check
   `ads_funds_kind_check`, the type `LedgerKind`, and `isWellFormed` in `funds/ledger.ts`, whose default refuses an unknown kind. **`ledgerView` and the SQL `VIEW` in `book.ts` need no change**: they take as
   received everything that is not `spent` or `corrected`, so a `shared` row lowers it already. `absorbedBy` needs none either: a kind it does not name is treated as spending.
2. (TADYS09b) The wording of Q41.503 and Q41.523 lists the kinds one by one and leaves `shared` out. Correct it to "everything but `spent` and `corrected`", and **build the port's `view` from the same code as `ledgerView`, not from
   that list**. A `view` that leaves `shared` out would let the same money be spent twice. Test: book a `shared` row; `view` falls by the same amount.
3. (TADYS09b) Two readers, inside a transaction: `paidThrough(tx): Promise<string | null>`, the last month 'YYYY-MM' that a paid charge covers (for a tenant whose money comes only from
   staff, `adjusted`, and that has no charge: the present month);
   `monthMedia(tx, month): Promise<number>`, the advertising money there is for that
   month: the budget in force; for a first month, and for a month paid late, budget × days left (that day included) ÷ days in the month.
   It does not matter what paid it: a charge, money carried over, or `adjusted` (a renewal whose charge is 0 is paid all the same).
4. (TADYS10) Renewal, Q41.516. `need` = budget ÷ days × days left does not know that lead finding may still use the rest of its share, which does not run evenly. New: `need` = the larger of today's rule and (what advertising still needs by that
   rule on the budget less the share, plus `openMinor` of the port). Without any managed account no day is ever settled and the rule would grow month by month: there `need` = `openMinor`. A `shared` row has no account and must not move
   "the last settled day". Example for a test: budget 1,000, day 26, advertising spent 500, lead finding used 100 of 400: `left` 400; `need` is at least 300 plus advertising's days, so the charge brings January to 1,000.
5. (TADYS11, S13a, S13b) `settle(tx)` of the port is called **in the first transaction of every refund** (the planned one, and `funds.refund` by staff) and in `settleFundsForDeletion`. While it says `open`, a refund is not made (`spend_open`) and a
   deletion is refused with `advertising_not_settled`. Else money for letters already sent is paid back, and their later booking becomes our loss.
6. (TADYS13a) After `funds.adjust` puts money in, an unpaid renewal is made anew: with enough money at hand its charge is 0 and it counts as paid. Else a tenant whose money comes only from staff (the owner's own company) stands still after its first unpaid
   renewal. Test it over two turns of the month.
7. Let `packages/server/src/finder/money/` use `bookEntry` for this kind (source keys `finder:<day>:<n>`).
8. The staff ledger names the kind "lead finding", not "correction".

## TADS

1. (TADSS13) `limits/guard-input.ts`, the only builder: `total.limitMinor` = min(budget in force, ceiling) less `claimedMinor`; `funds.receivedMinor` = the funds
   port's `receivedMinor` less `openMinor`; **both never below 0** (a budget lowered under what is used, or a dispute, would give a negative figure: the kernel then refuses everything as
   `unknown_budget`, which is safe and shows the wrong reason). Which months to pass: the comment of the port; the kernel compares one total with this and the next month of every account. So claim, preview, watchdog and end days all count it.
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
   and ends `failed`. The port answers also before a share is decided (it then claims 10 %, or the share staff confirmed), so nobody has to wait.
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
