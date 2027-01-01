# Part 39: what it asks of tracks of part 41

For the sessions of TADY and TADS, which are running, for TADA and TADP, whose specs exist, and for those who plan TADO and TADX.
Written 22 December 2026 by track TLFR. You need nothing else of part 39. The
design of part 39 had its Fable review on that day; this text is what came out of it. The chain session of chain E sends it on.

**Why.** One budget of a tenant now pays for two things: advertising, and lead finding (part 39). Lead finding gets a share of each
month. The money stays in `ads_funds`. The advertising guard keeps the share free until it is spent, and what is spent is booked in the
same ledger.

## The port, `packages/server/src/advertising/share-port.ts`

Word for word in whichever track writes it first; the later merged keeps one.

```ts
export interface BudgetSharePort {
  /**
   * Reads only. The caller holds the row lock on `ads_funding`; TADS's callers took `ads_settings` and `ads_months` before
   * it. months: what TADS's `shareMonths` returns; they decide `claimedMinor` alone. Both answers are 0 or more.
   */
  view(tx: TenantWriteTx, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
  /**
   * Books what is used and closes what can be closed. The caller holds `ads_funding` for update. Runs in the caller's
   * transaction and can be repeated: after a commit it finds nothing more to book. 'open': something is still under way.
   */
  settle(tx: TenantWriteTx): Promise<'settled' | 'open'>;
  /**
   * The same two sums for a staff page, read without any lock. For display only: nothing may decide on it; the guard uses
   * `view` under the lock. Optional, so that stand-ins need not have it; without it the page says "not known".
   */
  look?(db: TenantDb, months: string[]): Promise<{ claimedMinor: number; openMinor: number }>;
}
export function registerBudgetShare(port: BudgetSharePort): void;
export function budgetShare(): BudgetSharePort | null;
```

- `view` and `settle` lock nothing but `finder_shares` and finder tables after it, and call nothing that locks. (`budgetShareChanged` and the watchdog run later, in a
  transaction of their own.) `view` reads only; only `settle` writes, and its caller holds `ads_funding` for update.
- `look` reads only and takes no lock; the staff overview (TADO) is its one caller.
- The two amounts: **`claimedMinor`** is what lead finding takes from the month's budget; **`openMinor`** is money kept free for it that the ledger does not show yet.
- TLFM registers it with `startBudgetShare()` in `createApp`, `createAdminApp` and `registerServerJobs`; a test starts the staff app and finds the port.
- **None registered**: `claimedMinor` and `openMinor` are 0, and everything is as without part 39; for refund and deletion see TADY 5.

## TADY

1. **The kind `shared`** in `ads_funds`: `media_minor` only, 0 or below, no charge id. TADY writes it, with an additive migration of its own, **4107** (4105 is not edited), and the places that list the kinds: `packages/db/src/schema/tenant.ts`,
   `funds/types.ts` (`LedgerKind`), `isWellFormed` in `funds/ledger.ts` (its default refuses an unknown kind; above 0 is refused), `packages/db/test/ads-funds-tables.test.ts`, and the test oracle `ledger.reference.ts`. `ledgerView`, the SQL `VIEW` in `book.ts` and `absorbedBy` need no
   change: received is everything that is not `spent` or `corrected`, so a `shared` row lowers it already, and a kind `absorbedBy` does not name is treated as spending. Part 39 writes no migration for it.
   A second additive migration of TADY, **4108**, adds **`ads_charges.paid_at`** (4107 is already applied in its databases), set with the track's clock in `applyPaid` (also for a charge of 0), and in `countVoid` (`sync.ts`) for a void charge whose money came, because `applyPaid` throws for a void one: the day a month was paid is stored nowhere today, and point 3 needs it.
2. **The port's `view`** is built from the same code as `ledgerView`. The comment inside `FundsPort` (Q41.523; design 14.8 of part 41) stays word for word, because TADS compares it. Below the block stands: "`receivedMinor` is `ledgerView`'s: everything but `spent` and
   `corrected`; a `shared` row lowers it." Q41.503's own wording is corrected the same way. Test: book a `shared` row; `view` falls by the same amount. (A `view` that leaves `shared` out would let the same money be spent twice.)
3. (TADYS09d) **One reader**, inside a transaction: `paidDays(tx, month: string): Promise<{ days: number; of: number }>`. `of` is the number of days of that UTC month. `days` is how many of them the money covers, counted from the day it was there to the end of the month, both included:
   - paid before the month began: `days = of`; the first charge of an order: from its paid day; a renewal that is paid late: from the day it is paid;
   - not paid: 0. **0 for every month while `stopped_at` is set**, whoever stopped it: the tenant, a dispute, a first charge that stayed unpaid (`windDown`). After a new start only the newest `first` charge and later ones count, not a renewal paid before the stop. A charge also counts when its money came after the newest `first` was made: a `first` that was replaced because the tenant changed the budget before paying, and whose money arrives afterwards, does pay the month. A raise never counts;
   - otherwise it does not change as the month goes on, also not with a raise or a lowering of the budget, and it is not an amount.
   - It does not matter what paid: a charge, money carried over, `adjusted`. A renewal whose charge is 0 is paid. A tenant that has no charge at all and got its money from staff: the present month from the day the money was put in.
   Part 39 multiplies: share = percentage × TADS's budget in force × `days` ÷ `of`. So the share does not depend on what was collected, which depends on the share. (It replaces `monthMedia` and `paidThrough` of the earlier text.)
4. **The renewal's need**, Q41.516. Today's rule, budget ÷ days × days left, does not know that lead finding may still use the rest of its share, which does not run evenly. With a share port: `need` = the larger of today's rule and (what advertising
   still needs by that rule on the budget less `claimedMinor`, plus `openMinor`). When no managed account booked a day in the last **14** days, and the newest `first` charge is older than 14 days too (else a first account that starts between the renewal and the end of the month would be taken for none), the rule would grow month by month: there `need` = `openMinor`. TADS books every day of an open managed account, also with 0, and 0 for the day before an
   account's first day, so a new account is never taken for none. TADY asks `view(tx, [the present UTC month])`. Without a share port: today's rule, unchanged. A `shared` row has no account and must not move "the last settled day". For a test: budget 1,000, day 26, advertising spent 500, lead finding used 100 of 400: `left` 400; `need` is at
   least 300 plus advertising's days, so the charge brings January to 1,000.
5. **Before money goes back.** `settle(tx)` is called, before `left` is read, in the first transaction of every refund (the planned one, and `funds.refund` by staff) and in `settleFundsForDeletion`. While it says `open`, no refund is made (`spend_open`) and a deletion is refused with
   `advertising_not_settled`. Else money for letters already sent is paid back, and their later booking becomes our loss.
   - **No port registered, but `shared` rows exist or the tenant has the key `finder.core`**: the answer is taken as `open`. A tenant without any row in `ads_funds` and `ads_charges` still passes: there is no money to give back.
   - **Still `open` after a stop**: the job (also the one that closes a tenant) asks `settle` from the first time it looks after a stop, which for a tenant that paid is day 7, because late advertising spending is waited for first; then once a day. The alarm `share_open` is raised once for each stop, the first time a due refund meets `open`, not every day. 35 days after `stopped_at` refund and deletion go on as if it were settled, and a letter booked later is our loss. That is bounded: after a stop no hold is taken, so only what was held at the stop can still be charged,
     one letter for each mailbox and one call entry for each hand-over under way.
6. After `funds.adjust` puts money in, an unpaid renewal is made anew: with enough money at hand its charge is 0 and it counts as paid. Else a tenant whose money comes only from staff (the owner's own company) stands still after its first unpaid renewal. Test it over two turns
   of the month.
7. `packages/server/src/finder/money/` uses `bookEntry` for this kind (source keys `finder:<day>:<n>`).
8. The staff ledger names the kind "lead finding", not "correction".

## TADS

The step ids are those of TADS's plan (58 steps), as the chain session gave them on 22 December. The port's file and its contract: TADSS12a.

1. (TADSS13) **The guard's input** (`limits/guard-input.ts`, the only builder): `total.limitMinor` = min(budget in force, ceiling) less `claimedMinor`; `funds.receivedMinor` = the funds port's `receivedMinor` less `openMinor`; **both never below 0** (a budget lowered under
   what is used, or a dispute, would give a negative figure: the kernel then refuses everything as `unknown_budget`, which is safe and shows the wrong reason). So claim, preview, watchdog and end days all count it.
2. (TADSS12a) **One helper for the months**: `shareMonths(tx, now): Promise<string[]>`, every UTC month, 'YYYY-MM', that this month or the next month of any account of the tenant can touch in its own zone, and **always at least the present and the next UTC month**, also when there is no account yet (the planner's first run). The
   kernel compares one total with both months of every account. Guard input, split, TADA and TADP all use it. TADY passes the present UTC month alone: its rule for the renewal looks at this month.
3. (TADSS12a) **The split** (`limits/split.ts`): `setAccountLimits` refuses `over_budget` above min(budget, ceiling) less `claimedMinor`, and a new split fills only that.
4. (TADSS12a the splitting, TADSS23 the watchdog after it) **A changed share**: exported `budgetShareChanged(db: TenantDb): Promise<void>`, called after the share's own transaction: splits again and runs the watchdog, in a transaction of its own.
5. (TADSS12b) **What is collected in advance does not change** (Q41.1130: the budget less the limits of connected accounts, and nothing where there is no managed account). A tenant is never asked for more because of lead finding. **A tenant with an open connected account has no share in this version** (the share would lower the limits of the connected accounts and so raise what is collected), and neither has one that paid nothing in advance (`paidDays` 0). That no managed account is there *yet* is no reason: at a new order it comes
   after the money.
6. (TADSS13) **`adsNeeds(tx)`**, from the guard's own figures (`worstCase`; `fundsNeeded` is not exported from `@erp/ads`, its figure is the verdict's `fundsNeededMinor`):

   ```ts
   export function adsNeeds(tx: TenantWriteTx): Promise<{
     /** min(budget in force, ceiling): the tenant's row in ads_limits, with the ceiling. 0 when no budget is in force. */
     budgetMinor: number;
     /** Connected accounts whose status is not `closed`. */
     connected: number;
     /** Per account the larger of its limit and what it spent and can still spend this month; the sum, converted. */
     monthMinor: number | 'unknown';
     /** Spent, and still to spend up to the end days, by managed accounts. */
     fundsMinor: number | 'none' | 'unknown';
   }>;
   ```

7. (TADSS15c) **The lock order** of Q41.1151 gets one more row after `ads_funding`: `finder_shares`. Then accounts, changes, objects.
8. (TADSS19c; the order of the two stops TADSS19d) **`advertisingStopped(tx): Promise<{ level: 'tenant' | 'all'; cause: string } | null>`**, from `ads_settings` and the row `all` of `ads_platforms`. Part 39 asks it before each letter. At a stop TADS writes its own stop **before** it calls the funds port's `stop`, so that this answers
   whenever TADY counts days after a stop.
9. (TADSS22c) **Booking days**: every day of an open managed account is booked, also with 0, and 0 for the day before an account's first day (TADY 4 rests on it).
10. (TADSS19d) **The terms text** (`packages/server/src/advertising/core/terms.ts`) says that we may also write to businesses in the tenant's name, from its mailbox. **A tenant that runs already must be able to accept a newer version**: a `start` by one of its admins stores version, person and time (today "a second `start` changes nothing", Q41.1140). It must be the current `TERMS_VERSION`, as `start` checks today, not just a newer one: else a client could store a number whose text was never shown.
    Nothing else changes: no `advertising.started` (it would start the pending share and a run of the planner again), no settling of funds, and no new agreement on the fee, which stays with TADY's `setBudget` although the version carries the fee after the dot. Exported: `acceptedTerms(tx): Promise<number | null>`, the number (before the dot) of the version the tenant accepted, and
    `TERMS_NAME_FINDER`, the first number whose text says so. Part 39 asks a tenant with older terms to accept again before its first letter.
11. (TADSS25c) **`registerNeeds`**: a need may have `platform: null` (part 39: `mailbox`), listed after those of the platforms.

## TADA (Q41.1405, Q41.1409, Q41.1410, Q41.1424)

1. (TADAS02b, 06, 07b, 07c, 10d, 11b, 12a) `choosePlatforms` and `limits.ts` work with min(budget, ceiling) less `claimedMinor` (months from TADS's `shareMonths`). Else the first run asks for more than `setAccountLimits` allows
   and ends `failed`. The port answers also before a share is decided (it then claims 10 %, or the share staff confirmed), so nobody has to wait.
2. (TADAS10c) A changed share is a cause `budget`. TADA adds the call itself, `addCause(tx, { cause: 'budget', now })` after a changed share, once TADS is in `main`. TADS's `budgetShareChanged` splits again and runs the watchdog and calls nothing of the planner: that does not exist yet when TADS is built,
   and TADS must not import it.
3. (TADAS04d; `readBusiness` itself in TADAS04a) Exported from the planner's `index.ts`: `gatherBrief(db)` and `readBusiness(db, …)`.

## TADP (Q41.1320)

(TADPS11c) `split_accounts` divides min(budget, ceiling) less `claimedMinor` among the accounts (months from `shareMonths`). Part 39 decides the split between advertising and lead finding one level above,
under a switch of its own and only when `meta_data_rule` is set too. At a turn of the month the share can rise: TADP then makes the day's budgets smaller; a
test for that is welcome in your track and is repeated in TLFM.

## For the later tracks of part 39: what TLFC built

Read in `main` on 24 December 2026.

- **`count` is an upper limit** (`packages/server/src/finder/catalogue/reader.ts`). "Fewer than 200 places: no share" is decided on distinct businesses read page by page: TLFS's `atLeastPlaces`, used by TLFP and TLFM.
- **An empty page can have a `next`**, and a missing file can come as `store_failed` (the same file). TLFS follows the one and never takes the other for an empty answer.
- **Out of the catalogue is not a stop** (`packages/server-admin/src/finder/removals.ts`). A business that asks to be removed gets both, `finder.removals.add` and `stops.add`: TLFG, TLFS.
- **A region misses businesses whose address names none** (`docs/research/finder-places.md`, "Packed"). TLFP prefers cities.

## Others

- **TADI, TADC, TADV**: nothing. Part 39 calls `recordOrigin` with the source `lead_finding` (Q41.1605, Q41.1608). It holds no click id, so TADC sends nothing for it,
  and the public report stays advertising only.
- **TADX**: its step 7 (hand-over to part 39, `recordOutcome`) falls away.
- **TADO**: the overview shows a tenant's share of the month through `look`; no port or no `look`: "not known".

If you are past one of these steps, say so to the chain session: TLFM or TLFN then makes the change.
