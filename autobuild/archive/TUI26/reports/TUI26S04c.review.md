STATUS: DONE

# Review of TUI26S04c: prepaid advertising money of a workspace that is over

By a reviewer who did not see the work, 1 January 2027, the uncommitted change on bf4b67060e. Verdict: good to go. No CRITICAL, HIGH or MEDIUM finding. The two source files were not changed by this review.

## Findings

CRITICAL, HIGH, MEDIUM: none.

LOW, repaired:

1. `docs/ARCHITECTURE.md`, "A closed workspace gets its advertising money back", spoke of closed workspaces only. A paragraph on `isOver` was added after it; the other track's text stands.
2. `docs/RUNBOOK.md`, last sentence of "After reopening, look at the advertising money": "shut for a debt keeps its collection" is true only with the key; without it collection ends after 7 days (`key-off.ts`, `endAfterKeyOff`). The sentence now says so.
3. Cases that had no test: an end that is held without a day, an end whose day is unknown, and a closing by staff that is opened and bought again before the daily run. Three tests added to `ended.test.ts`; the code was right in all three.

LOW, left as they are:

4. `closing.ts:58` to the lock: the workspace and its money are in two databases. Order: the run asks and hears "over", the customer's purchase is saved, the run takes the lock. He set no new budget, so `agreedAt` is the same and collection ends. The same holds while Stripe's event of the purchase is still on its way. Nothing is charged, the money goes back once after 7 days, and a budget set before then keeps it. The RUNBOOK tells staff; no page tells the customer.
5. A closing by staff that was refused, or was opened again, while Stripe stays silent (`server-admin/src/lifecycle/closing.ts`, `undoEnds`, `takeEndsBack`): when the paid period runs out before the hourly part takes the end back, the subscription is over although the customer never cancelled. The workspace is then shut with a `gone_at`, and the next daily run ends collection. This follows from D14 ("`gone_at` alone"); the fault is the lost subscription, which `billing_end_left` tells of. Read in the code, not run.
6. Who stopped by himself before the end waits up to 30 days from his stop, not 7 from the end. It is the rule for closed workspaces and is in DECISIONS.

## What was asked

- Twice, wrong one, too early, never: not found. Both jobs decide under the lock on `ads_funding`; refunds go by the charge that was paid. The days count from the stop, and from the daily run, so never before 7 days. Days of spending that are missing hold it for 35 days at most, as before.
- Ending for somebody who pays or is in paid days: `gone_at` is null while a subscription runs, before the open-until day, while held, with an unknown day, and with an open debt.
- Order and isolation: state before key in `runCloseout`. Every question takes the tenant of the job; money is read through its own `TenantDb`; no new SQL.
- Brief: all of it built, nothing beyond it but the RUNBOOK passage the builder names.

## Reversed, each alone, then put back

`job.ts` e4610ea2a0e9 and `closing.ts` b80fd33d7e7e before and after each.

| Reversed | Red |
| --- | --- |
| key asked before `isOver` | 18 |
| no second question before the end | 3 |
| `agreedAt` not compared under the lock | 1 |
| `endedAt` in place of `goneAt` | 2 |
| stage `shut` in place of `goneAt` | 8 |
| `workspace_end` asked for a closed one too | 1 |

The first, second, third and fifth ran while the new held test was itself wrong (its row did not exist); that red is left out of the numbers. It was corrected, and the fourth and sixth ran after that.

## Commands

- Before any change, `pnpm test packages/server/test/advertising/funds packages/server/test/billing/ended-debt.test.ts`: exit 0, 42 files, 1,655 tests.
- At the end, the same with `packages/server/test/jobs/accounts.test.ts`: exit 0, 43 files, 1,667 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. The first typecheck was killed (137) when the machine ran out of memory, and was repeated.

Not checked: the real Stripe; `pnpm verify` and the whole run (the brief forbids it here); browser suites (no screen changed); the deletion (S04b). No frozen contract file changed, no file copied.
