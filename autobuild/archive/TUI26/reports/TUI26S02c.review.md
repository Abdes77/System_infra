# Review of TUI26S02c

Frozen file changed by the step: `docs/contracts/tenancy.md` (hash in `tools/contract-frozen.json`, record line of 30 December at the end of `docs/DECISIONS.md`). This review did not change it again.

**Judgement of that change: right, it can stay.** Only the row of `workspace_end` differs: the last column `cancelled boolean`, and what it says. I compared each sentence with the SQL: true with a day in `ended_at`; with a debt that decides, by the subscription that was over last; at the same moment each one has to be asked for; one left behind counts by its `period_end`; a closed workspace by the same rule; no say in access. No earlier sentence of the row was changed or removed.

I found no order, repeat or loss of events that shuts a customer who pays. One race in the new hold is repaired, and the cost test measures more steadily.

## Found and changed

1. **Small: two subscriptions given up at the same moment got no hold.** `auth_subscription_save` asked whether another subscription is current before it took the lock of the workspace. Two direct saves at once each took the other for running, neither set the 14 days, and the old day shut the workspace at once. Shown by a test that failed ("two subscriptions given up at once"). The question is now asked under the lock. The servers of this branch do not reach it: `billing_subscription_save` holds that lock already. Only a direct call of `auth_subscription_save` could. Changed: migration 5990, that one condition.
2. **Medium, a test: `ended-cost.test.ts` scattered and could go red without a fault.** See "The measurement". Changed: how it measures. Limit, workspaces and cases are the same.
3. **Tests added** to `ended-cancelled.test.ts`, green without a change of the code: given up, charged again and given up again (14 days from the last time, never more); an old server that names no `cancel_at` writes the end.

Two lines `- TUI26S02c (review): ...` stand at the end of `docs/DECISIONS.md`.

## The measurement

**The step made nothing dearer.** `billing_state`, `platform.subscription_end` and the helper below them are the same text before and after the step. `workspace_end`, which the claims call, took 287 ms before and 290 ms after for 5,000 workspaces (medians of 45 rounds).

**The measurement scattered.** The test compared the fastest of 9 rounds of each body. This machine is now and then much faster for a moment, so one lucky call decided. Three runs of the unchanged test gave 1.55, 1.45 and 1.15 for one claim with a limit, so one of them was over 1.5.

**Now** it takes the median of the ratios of 15 rounds, and the order of the two calls changes each round. Four runs of the file: the highest ratio with a limit was 1.24, and each figure moved by at most 0.08 between runs. In my samples the median came out higher than the old way for `billing_state` (1.21 against 1.12), so it is not the milder of the two. The figures without a limit have 5 rounds instead of 9. The file takes about 25 s longer (109 s against 84 s).

## Tried without a finding

- **Repeats:** `unpaid` three times, `unpaid` to `paused` and back: the day stays. Only a real return to a current status followed by a new `unpaid` gives 14 days again, counted from then.
- **Locks:** 12 connections for 60 s on 6 workspaces, 222,549 calls: saves of old and new servers, holds, clocks, questions, sweep, notices. The new code met no deadlock. One came from an older line, see below.
- **The sweep and an event about the same subscription:** each writes one note of its own; the question does not wipe `end_asked`.
- **`cancelled` for a workspace that runs again:** false while anything is current; after that the subscription that was over last decides.
- **Late failed payment, clock first, payment after the end:** as the brief says.
- **`ended-workspace.test.ts`:** its model changed for D13 and D15 only; no expected day became weaker.

## Seen and left

- **For the track session: `unpaid` alone, then cancelled, shuts at once.** With no older subscription and no debt known, the workspace is open while `unpaid` and shut in the moment that one is cancelled, without 14 days (run and seen). It was so before this step, and D15 is worded only for one beside an older end. The outcome of the brief ("shuts nobody without 14 days") reads wider. It would need a change of D15.
- **The same when the older ended subscription has no day at all:** the hold of D15 does not outlive the cancellation of the one that was given up (run and seen). Also as before the step.
- **After D15's 14 days `cancelled` is true** for a company that only does not pay (run and seen; it is true within them too, but access is open then). That is D13 as worded, and the builder reported it. With TWS1's choice `keep` its website goes offline. To decide before that gate is wired.
- **One deadlock in the older code of S01a:** while the pass is open, a direct save of an end can lock the subscription before the workspace, when that row became current between its two looks. It needs a direct save and a row that is revived. PostgreSQL ends one of the two calls.

## Local databases

5990 was edited, so `erp_test`, `erp_multi_*` and `erp_moved_*` were dropped and made anew with `dropDatabase` and `node tools/db/ensure.mjs`; the test runs migrated them. `erp_dev` and `erp_test_platform` were left alone and still hold an older checksum of 5990: `pnpm dev:stack` and `pnpm test:split` need them made anew.

## Checks

Run on the reviewed tree, each with exit 0:

- `pnpm test packages/db/test/platform packages/db/test/contract`: 38 files, 2124 passed
- `pnpm test packages/server/test/billing` with the two isolation files and `subscription-end.test.ts`: 49 files, 2081 passed
- `node tools/checks/frozen.mjs`; `verify.mjs --only typecheck`, `--only lint`, `--only check`

`frozen.mjs --reviewed` needs this file, so it is left to the gate. No whole `pnpm verify`, as the gate note says. No protected path was changed. `autobuild/state.json` was already changed when I began; not mine.
