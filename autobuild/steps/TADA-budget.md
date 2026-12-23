# TADA: the budget less lead finding's share

Source: the chain session, 22 December 2026, from part 39's hand-over (`autobuild/specs/part-39/HANDOVER.md` at `6ff2da947` of `claude/final-build-tlfr`,
sections "The port", "TADS", "TADA"), told here in the plan's own words. It changes Q41.1409, Q41.1410 and Q41.1424 and adds two exports to
Q41.1404 and Q41.1405; where the spec or a brief says otherwise, this file wins. What TADS merged wins over this file: TADAS01 compares.

## Words

- **Claim**: what lead finding (part 39) takes out of a tenant's month budget; the member `claimedMinor` of what the port answers. `openMinor` concerns the funds and is TADS's
  and TADY's; the planner never reads it.
- **The port**: `packages/server/src/advertising/share-port.ts`, brought by TADS: `budgetShare()` gives the registered `BudgetSharePort` or null, and `view(tx, months)` answers the claim.
- **Free amount**: what advertising may use: the smaller of the budget in force and the ceiling, less the claim, never below 0.

## 1. Platforms and split use the free amount (Q41.1409, Q41.1410)

- `choosePlatforms` judges its edges (1,000 and 3,000 dollars) and `too_small` on the free amount, and the split shares out the free amount. TADS's `setAccountLimits` refuses
  `over_budget` above the same figure; a planner that took the whole budget would ask for too much on its first run and end `failed`.
- The months for `view` come from TADS's `shareMonths(tx, now)`, never from a calendar of ours: they are UTC months, at least the present and the next, also without an account.
- `view` may be called only while the caller holds the lock on `ads_funding`, taken after `ads_settings` and `ads_months`. A tenant may have no row in `ads_funding`; the lock on `ads_settings`,
  whose row TADS makes sure of, comes first and already lets one writer per tenant through. So the free amount is read in a write transaction, by one function
  of ours: `moneyForAds(tx, now)` in the planner's `limits.ts` (TADAS07b).
- **No port registered: the claim is 0**, and everything is as the spec says. With a port the claim is there from the first run, before a share is decided: nobody waits for it.
- A claim above what is left gives the free amount 0: no limit is raised, no campaign is new, nothing that runs is stopped by the planner for it (TADS's guard and watchdog hold the money).
- The amount is read anew in each transaction that writes a limit. A platform count chosen with an older figure stays for this run; point 2 brings the next.

## 2. A changed share is the cause `budget` (Q41.1424)

- TADS's `budgetShareChanged(db)` splits again after a share changed, in one `commitChange`; the watchdog runs afterwards in a transaction of its own. In the first, as the last statement of `apply`, stands `addCause(tx, { cause: 'budget', now })`.
- **Who writes the line: TADAS10c**, after TADS is merged, as the spec already does for the budget in force and an account's status. TADS does not import the planner: the module
  is not there when TADS is built. After it, TADS's file imports `planner/causes.ts`, which imports only `planner/state.ts` and packages, nothing of `advertising/`: no cycle.
- No new cause and no new column: it is an equal cause of `budget`, with a new mark. It ends a wait for the budget, and when it comes while a run is open, another run follows.

## 3. Exports for part 39 (Q41.1404, Q41.1405)

- The planner's `index.ts` exports `gatherBrief(db)`, which answers an `AdBrief`, and `readBusiness(db, input)`, with their types, and nothing else for part 39 (TADAS04d).
- Nobody asks the planner for a number of usable platforms any more.
