# Review of the server repair "fixed dates end with the debt" (migration 5985), 24 December 2026

Three faults found and repaired, one fault of another step found and not repaired.

## Findings

1. **Serious, repaired. The clean-up opened customers whom staff had shut on purpose.** It took every date from before the
   start of the running debt for a left-over. But `overrides.setGrace` takes any date in the past, and the billing tab of the
   releases before this one sent it ("shut since last week", a negative number of days). Such a customer would have been open
   again after the release, without a word. Now `staff_audit` decides: a date given while the present debt ran stays. An
   older lock date stays too when staff gave a shut date for this debt (`billing_state` shuts nobody before the lock date), and
   so does a shut date already passed when it was given to a trial that still runs. `overrides.setStage` (the form of today)
   takes only future dates, so its dates of this debt were never at risk by themselves. The trigger needs no change: it
   acts only when a debt ends or starts. `packages/db/migrations/platform/5985_billing_fixed_dates_settled.sql`.
2. **Moderate, repaired, older than 5985. A real deadlock:** `trials.extend` and the first save of staff for that customer
   (`setStage`, `setGrace`, `setPlan`, no overrides row yet) at the same moment. 11 of 15 tries gave staff a 500 and lost the
   save; none after the repair. `trials.extend` now makes the overrides row before it locks the customer.
   `packages/server-admin/src/procedures/trials.ts`.
3. **Small, repaired (words).** The head of 5985 said the shut date of a trial that ended unpaid stays "in both" cases; a
   clock that stops clears it. That is right (it was paid; kept, the sweep could close a customer who has just paid).
4. **Serious, NOT repaired (gate of TUI08S12c, `invoiceEvent` in `packages/server/src/billing/events.ts`).** The second known
   limit is worse than described. A paid invoice without any subscription (a one-off made by hand at Stripe) stops the
   clock too; and when Stripe has stopped trying, no failed try follows, so the customer stays open without having paid the
   debt, also one staff had shut. Run through the signed webhook: `shut` became `ok`, and stayed so with the subscription
   `unpaid`. Older than 5985, which adds only that staff's date is lost with it. Repair: ask Stripe for the subscription before
   a running clock is stopped.
5. The first known limit is described truly but is final: the trial closes at its new end, the sweep sets the workspace to
   `closed`, a second extension is refused (422), and the 30 days to its deletion begin 30 days early. Not repaired.
6. Only listed: `overrides.setGrace` accepts a past date for a customer who owes nothing; the next debt clears it. A date
   written into the table by hand during a debt has no audit row and is cleared if it lies before the debt (RUNBOOK says so).

Findings 4 to 6 and the choices are in `docs/DECISIONS.md`; `docs/RUNBOOK.md` names the exception.

## What was run (own database `erp_rev_gr`, one worker, dropped)

- The chain session's three conditions, through the webhook and the staff API (tests of the repair): hold.
- `pnpm db:migrate` itself from 5984 with rows made by the staff API and 100,000 more customers with 300,000 audit rows: about 6 s
  of work (10.8 s with the start), the second run applies nothing, the file by hand again changes nothing. My first two wordings
  of the new condition did not end within minutes at that size; the final one joins by equality. `tenant_billing` takes no
  write while the file runs; a payment event waits or is sent again by Stripe.
- Two at a time, ten operations in every pair, with and without an overrides row (pay, fail, `billing_clock_save`, `setStage`,
  `setGrace`, `setPlan`, `extend`, `billing_advance`, close, delete): only the deadlock of finding 2; none after the repair.
- Roles: only `erp_admin` (select, insert, update, delete) and the owner `erp_migrator` may change `tenant_billing`; `erp_client` only
  through the definer functions, which run as `erp_migrator`. The trigger works for all of these; no payment event fails.
- Removals: 11 parts of the new conditions taken out one by one; 10 turn a test red. The eleventh (the action name in the second
  clean-up) changes no result: a date of `setStage` always lies after its own audit row. The old order in `trials.extend`: red.
- Suites: `packages/db/test/platform`, the contract test of the platform API, overrides, trials, export-delete, billing and
  billing-stage: 57 files, 1,816 tests passed. Checks migrations, db-access, imports, auth-imports, frozen, markers, contract;
  types and lint of `packages/db` and `packages/server-admin`: passed.

## What was only read

Every write of `past_due_since` in the migrations and the servers (all pass the trigger); the form in `apps/admin` (sends only changed
fields, by `setStage`). No page changed, so no browser was opened. The full verify was not run.

No frozen contract file was changed.
