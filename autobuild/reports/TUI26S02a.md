STATUS: DONE

Verify: whole run of the group owed
Deploy: the servers need migrations 5987 and 5990 to 5992 first (the fallback for a database without them is gone). No migration, variable or online step of this step's own. After the release the billing sweep goes once through Stripe's list by itself, where 5990 made the cursor `billing.ends_pass`.

Attempt 2. The code is the first attempt's, unchanged. New are the three functions in the hand-made platform of `packages/server/test/billing/clock-model.test.ts` and their line in `docs/DECISIONS.md`. The first report was no longer in the working tree; I took its text from this session's log. "First attempt" below marks what I did not run again.

## Changed lines of `packages/server/src/billing/events.ts`

- `import { endWhatIsOver }`: the asking that `changeClock` needs.
- `export` on `ENDED`, `isCurrent`, `endMissing`: used by the asking.
- Comment of `endsWithPeriod`: another day has a place in our row now.
- `cancelAt: dateOf(sub.cancel_at)` in `subscriptionFields`: the field of D9.
- Comment of `attachPaid`: said that an ended workspace stays active.
- `type Occasion` with `given_up`, and its use in `changeClock` and `invoiceEvent`: a voided or written-off invoice is no payment.
- Comment of `changeClock`: the hold and why it comes before the stop.
- In `changeClock`, after "nothing owed": with a running clock and another occasion than `given_up`, `endWhatIsOver` (starts again when a row was written meanwhile), then `billing_end_hold(tenantId, null)`.
- `invoice.voided` and `invoice.marked_uncollectible` pass `given_up` instead of `settled`.

## Done when

1. **Every check passes; `events-order.test.ts` and `events-again.test.ts` unchanged.** The checks of `autobuild/plan.json`, run on this tree:
   - `pnpm test` of `ended-sweep` and `ended-paid-late`: 2 files, 36 passed.
   - `pnpm test` of `advance-notices`, `advance-support`, `subscription-end`, `clock-model`, `clock`, `events-order`, `events-again`, `ended-debt`, `debt-settled`: 9 files, 261 passed. `advance-notices.test.ts` keeps its 5 s on the new `erp_test`.
   - `pnpm test` of `nonpayment`, `deleted-workspace`, `checkout-once`, `checkout-tenant`, `region-webhook`, `loops`, `fixed-dates` and `tools/stripe-mock`: 15 files, 232 passed.
   - `ERP_SLOW_TESTS=1 pnpm test packages/server/test/billing/advance-notices.slow.test.ts`: 3 passed.
   - `node tools/checks/frozen.mjs --reviewed`: `frozen ok: 54 frozen files match the manifest and are reviewed`.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
   - `git diff --stat` of `events-order` and `events-again`: empty.
   - Not met by me, and not mine: the plan's last check reads the line of TUI26S01b in `autobuild/reports/TUI26-whole-runs.md`. That file does not exist yet; the track session writes it.
   - First attempt, beside the plan: the other users of the sweep and the stand-in (export and deletion, revenue, isolation, stages, signup, job registry), 32 files, 1361 passed.
2. **`clock-model.test.ts`: only its platform.** `git diff --numstat`: 6 lines added, 0 removed, all in `World.deps()`:

   ```ts
      billing_current_subscriptions: async () =>
        [...this.rows]
          .filter(([, status]) => RUNS_ON.includes(status))
          .map(([subscriptionId]) => ({ subscriptionId, customerId: 'cus' })),
      billing_end_hold: async () => null,
      billing_end_answered: async () => {},
   ```

   The three statuses of `RUNS_ON` are those migration 5987 answers for. It passes in the run above, and with `ERP_SLOW_TESTS=1` (the whole table, 6000 lives): 2 passed, its limit on reads included. The model keeps no holds, so it proves nothing about them; `ended-paid-late.test.ts` does.
3. **A lost end.** `ended-sweep.test.ts`, "an end whose event was lost": every case of the brief, and also a subscription Stripe does not have and a cancellation taken back unheard.
4. **Cost.** The same file, "what the asking may cost". 300 late rows and a server that never answers: the notice goes out, one question is asked, more than 10 of 20 s are left. Nothing new: row, token and `billingChanges()` are the same, and the plan staff set stays.
5. **The pass.** The same file, "the pass over Stripe's list". 250 subscriptions; the runs ask 20, 4, 0 and 12; the kept rows have the same `xmin`; each of the 36 that lacked their end has its 14 days; a later run reads no list. The end that comes by event first has a test of its own.
6. **`cancel_at`.** The same file, "`cancel_at` by the events": the whole row is compared.
7. **Paid late.** `ended-paid-late.test.ts`, "a debt paid after the end", 7 tests.
8. **No payment, and a process that dies.** The same file, "what is no payment" and "between the hold and the clock". "Paid with another still owed" is in "two open invoices".
9. **`period-end`: shut at once.** `ended-sweep.test.ts`, "the stand-in ends the period and its event arrives". The stand-in has its own `tools/stripe-mock/test/cancel-dates.test.ts`.

**S01a's note, the later of the end and the period's end:** the test is "a period we had not heard of either". First attempt: the code was broken on purpose to see the tests fail. With the end alone that one fails; without the hold in `changeClock` 8 of the 14 late payments fail. Both restored.

Known limits:
- A late `payment_failed` or subscription event that is the first to hear that a debt was voided gives the 14 days too. D6 excepts only the two events of an invoice; it errs on the customer's side.
- While the pass runs, an `updated` event can store an end that is already near without a hold. It cannot be told from a cancellation made now.
- A list of Stripe that cannot be read is logged only; the place stays.
- `advance-notices.test.ts`, "each reminder, ...", went over its 5 s in the first attempt, on an `erp_test` with about 6,600 workspaces left by the day's runs: its seven sweeps walk over all of them. Timed there: 575 to 825 ms a sweep before this step's part, 3 to 4 ms in it. It was not timed without this change on the same database.

Deviations:
- The pass tests keep the cursor in memory, and "an end that comes by its event before the pass" writes and removes it within one transaction: committed, it would change every other file's saves in the shared database.
- `subscription-end.test.ts`: the case for a database without migration 5987 is replaced, since that fallback is gone by the brief.
- `store.ts` got `storedSubscription`, and `ended-support.ts` is a new helper file of the two tests.

Existing code searched: the installed packages. The Stripe SDK and `throttledReport`/`reportableError` of `@erp/jobs` are used; no new dependency, nothing copied. Stripe's pages on cancelling, the subscription object, update and list were read on 30 December 2026.

Skipped: none

## Closing block

- Decisions: twelve lines `- TUI26S02a: ...` at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `SubscriptionFields.cancelAt`; `packages/server/src/billing/ask-end.ts` with `askAboutSubscription(api, deps, id, {onlyIfOver?, read?})`, `endWhatIsOver`, `askAboutEnds`, `ENDS_PASS_CURSOR`; `asked` and `ended` in the result of `runBillingAdvance`, and its options `stripe` and `report`; the stand-in's `endPeriod(id)` and `POST /mock/subscriptions/:id/period-end`; test helpers `daysPass`, `endOf`, `holdOf`, `rowOf`, `atStripe` in `packages/server/test/billing/ended-support.ts`.
- Changed older tests: `packages/server/test/billing/clock-model.test.ts` (three functions in its hand-made platform, nothing else), `packages/server/test/billing/debt-settled.test.ts` (four questions, not three), `packages/server/test/billing/subscription-end.test.ts` (the day in `cancel_at`; one case replaced), `packages/server/test/billing/advance-support.ts` (helper only). No limit changed.
- Plan changes needed: none
- For the chain session: the line of TUI26S01b in `autobuild/reports/TUI26-whole-runs.md` is still missing, and the gate's last check needs it. `advance-notices.test.ts` can time out on an `erp_test` that many runs have filled. `autobuild/plan.json`, `autobuild/state.json` and the brief were already changed when I began; not mine.
