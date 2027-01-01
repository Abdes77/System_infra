# TOF2S04: review

Reviewed: `git diff 92fa40e214 ff8f961b7f`, with migration 4220, `src/prices/{make,adopt}.ts`, `packages/server/src/billing/{prices,checkout,sale-price,stripe}.ts`, `src/audit.ts`, the alert engine, the fleet tick and its claims, the mail adapter and how the `stripe` package sorts its errors. The commit touches none of the paths the builder was not allowed to change, and no frozen contract file. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Problems found and repaired

### 1. A mail service that hangs stopped every alert rule (high)

`mailWrittenAlerts` ran before the rules, and the call to the mail service has no time limit of its own. With one unsent `billing_price_differs` and a mail service that accepts the connection and does not answer, each tick would have spent its budget there, before any rule was evaluated, and the next tick again: `isolation_defect` and `worker_down` would not have opened.

Now (`fleet/alert-rules.ts`, `fleet/alerts.ts`) the mail comes after the rules, and one call waits at most 5 seconds in all (an `AbortSignal` for the sends), less when less of the tick is left.

### 2. Two ticks at once both sent the mail (medium)

The cron route and the staff worker both run ticks. The mail was the one unit of the tick without a claim; only the mail service's memory of the key kept it from going out twice. It is now claimed like a rule, once a minute (`<prefix>.written_alerts`). A mail that failed is tried again a minute later, not every 30 seconds.

### 3. An alert closed meanwhile was still mailed (low)

Up to 20 alerts were read at once and then mailed one by one. Each is now read again right before its mail: a closed one is left out, one with another reason is mailed with that reason.

Three new tests in `fleet/alerts-resolve.test.ts` cover 1 to 3. With the claim, the second reading and the time limit taken out, these three fail; the code was put back. The test of the hanging mail also asserts that the rule ran first. The helper `tick` of that file now moves one minute per tick, because of the claim; what the older tests assert is unchanged.

## Added at the request of the chain session

`src/prices/adopt.ts`, `holdStartedSince`: when the second look for signups gives nothing, because the line is out of use again or because another line of the plan was put in use, one line goes to the server's log, with the plan's key and the line's id only. Nothing is thrown, nothing goes to `reportError`, and the takeover's answer is the same. The two tests of these cases in `adopt-price.test.ts` expected no log line; they now expect exactly this one, and that no report is sent.

`docs/DECISIONS.md` has a line `TOF2S04 (review)` for all of this. It replaces "within a tick" of the builder's line.

## The questions

- **What can change between the reading of `priceUse` and its lock.**
  - Here: what the line says and its Stripe id never change (trigger of 4220), and "a line was ever in use" never goes back to no. Every other change that matters (a takeover, another line in use or stopped, a line made, the plan saved) changes the version, which is compared under the lock. The version does not hold `used_from`: a line that was used and stopped again gives the old version. That does no harm, because a takeover always adds a line.
  - At Stripe: a price archived or changed, or a price that gets the plan's lookup key, between the answer and the commit. No version can cover that. `chargedPrice` reads a line's price again at each sale; a lookup key set in that moment is not noticed.
- **A write without `plans.write`:** no. The four writes carry the permission in the contract, and `support` is refused before Stripe is asked. `plans.prices` only reads at Stripe.
- **A price in use that was not checked in the same call:** no, neither by `priceUse` nor by `priceAdopt`.
- **The log:** the row is in the transaction of the change; a refused or undone change leaves none. A `priceMake` that did not end has no row, as the brief says.
- **`stale` is compared under the lock** for all four.
- **Locks:** the new transactions take the plan `for no key update`, and none takes `for update` on it. Those of `priceUse`, `priceStop` and `priceMake` touch no signup. `changingPlan` in `plans.ts` still takes `for update`; it was there before and touches no signup.
- **What the mail holds:** the plan's key, one of three reasons and a link to the staff app. No customer, amount, Stripe id or key.
- **S05 can build its page from the answer as it is.** "No line was ever in use" is: no line of the present mode has `usedFrom`. The old amount in the question before "Use" is that of the line `in_use` with the same seller, mode, currency and interval. S05 has to know:
  - `tenantCount` stands where its brief says companies; `unnoted` has to be said beside it, also in that question.
  - `todayProblem` needs words for both values. `not_readable` is not "no price".
  - A `today` with amount 0 can be shown but not taken over (`no_price`).
  - A trial without a stored price is in no number.

## Seen and left

- When one of several addresses in `ALERT_EMAILS` fails for longer than a day, the others get the mail again, because the mail service forgets a key after 24 hours. The same holds if the reason changes while one address fails. This is how the engine treats all its alerts.
- A line Stripe refuses for good stays in `making`. No line can be removed, by design.

## Checks

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck` | exit 0 |
| `node tools/verify.mjs --only lint` | exit 0 |
| `node tools/verify.mjs --only check` | exit 0 |
| `node tools/checks/frozen.mjs` | 54 frozen files match |
| `pnpm test` of `packages/server-admin/test/{fleet,prices,plans,gate}/`, `overrides/no-record-data`, `coverage`, `packages/api-contract-admin/`, `packages/server/test/isolation/fleet.test.ts` | 37 files, 649 passed |

After these runs only a comment in `adopt.ts` was re-wrapped; biome and `test/prices/` (60 passed) ran again on it.

Not run: the whole `pnpm verify`, as told; the other tests of `packages/server-admin/`, `apps/admin/` and the browser suites. Stripe and the mail service themselves were not asked.
