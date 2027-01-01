STATUS: DONE

Verify: whole run of the group owed
Deploy: the release runs platform migration `5995_end_follows.sql` with `pnpm db:migrate` after 5994 and before the new servers. It adds seven columns (four on `platform.billing_end_wishes`, three on `platform.billing_end_checks`) and eight functions, three of them called by servers, and replaces ten function bodies. It changes no row. No online step, no new variable.

`events.ts`: untouched. `change.ts` and `ask-end.ts` are untouched too: the sweep covers a change of plan, since the older end is an hour or more after the old last day.

U is the older `unpaid` subscription with the debt; M is the one the workspace runs on.

## What was built

- **That U's end is ours stays on record** until U is paid or over (`billing_end_wishes`: `set_end`, `set_for`, `ours`, `asked_end`). The end is noted before Stripe is asked, so one whose answer was lost is known as ours too.
- **What to do is read from our rows each time** (`billing_end_follow`): take it back when something runs without a planned end, set it anew when the last paid day moved, put it on record, or leave it. An end of staff is never touched; when it comes before the last paid day, staff see it.
- **The 14 days of a payment** go only once something runs that has no planned end.
- **An end at once** is noted in `billing_end_checks.now_asked_at`, no longer in U's row.
- The alert `billing_end_refused` has three more reasons: `back_refused`, `back_no_answer`, `ends_too_early`.

## Done when

**The four findings, red before and green after.** `pnpm test packages/server/test/billing/end-follows.test.ts`. On the old code: 24 failed, 10 passed (34). Now: 36 passed (36), two cases were added since.

1. *Another plan before U's end.* Before: Stripe was asked nothing and U's end stayed. Cases: U's end an hour after, and with its own longer period; the answer lost, with Stripe having done it and not; refused three times; the new plan cancelled again before the sweep, after it, and after one whose answer was lost.
2. *Debt paid between the last paid day and U's end.* All six orders of the three events, each event twice and once more under another id, with less and with more than 14 days left of U's period. Red before: the three orders in which "runs again" is told before U's end, with less than 14 days left; and that the 14 days go once U's end is taken back. **Not red before:** the other three orders, and all six with more than 14 days left, because U's own period is then longer than the 14 days. They are kept as guards.
3. *The last day moves later.* A change of plan after the cancellation; a renewal during the press, and the second press after it; an end that staff set before the last day. Setting it anew is also tried refused and with the answer lost.
4. *Our own mark.* The end at once fails twice in a row, and fails with Stripe not readable; a later wish is asked for and set.

**The debt stays owed** through (1) and (3), `billing.status` names it, paying opens the workspace: asserted in those cases (`isOwed`, `payingOpens`) and in every story.

**At the same time.** Two sweeps at once, a sweep beside two presses, and a sweep that dies after Stripe did it (before our row, and before it is settled): one end, one audit row for each change.

**Random stories: 640 passed.** `ERP_SLOW_TESTS=1 pnpm test packages/server/test/billing/end-stories.test.ts`: 9 passed (9), 1,562 s. Each has nine steps and goes through the whole app; answers are lost, requests refused, events told late, twice and shuffled. Each normal run does 32. The rule and its model in the database also agree over 2,400 lives of 14 steps, with a new step "runs again".

**Without an older debt Stripe is asked nothing more.** A press and a take-back ask two reads and one change each, the sweep none. The same case passes with the old sources put in place for one run, so the count is the old one.

**An old server beside the new database.** The three changed sources of before were put in place for one run of `end-refused.test.ts`: 28 of 29 pass; the other expects the new alert, which an old server does not raise. The sources were then put back and compared.

| Check of the plan | Result |
|---|---|
| `pnpm test packages/db/test/platform packages/db/test/contract` | 39 files, 2,181 passed (`ended-cost.test.ts` with its limits is in it) |
| `pnpm test` of the second line, with `packages/server-admin/test/overrides`, `packages/server-admin/test/revenue` and `email.test.ts` | 99 files, 2,969 passed |
| `node tools/checks/frozen.mjs` | `frozen ok: 54 frozen files match the manifest` |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |

After the first of these runs only `end-stories.test.ts` and its line in `docs/DECISIONS.md` changed. `pnpm verify` was not run, as told.

## Added by the track session

- **`packages/server/test/procedures/email.test.ts`**: `billing.resume` is in the list, with its feature `core`. One search for other lists of procedures, alerts, tables or functions by name found none that lacks something of S03, S03a or S03b.
- **`packages/server-admin/test/overrides/fixed-dates.test.ts`**: your reading is right. The six cases failed with `ECONNREFUSED 127.0.0.1:9` in `invoices.retrieve`, called by `paidPeriod`, because the made-up invoice had neither total nor lines. The product stays as it is. The invoice now has both; the "extra invoice" is one of a separate item. No expected day changed.
- The other test files that send their own `invoice.paid` pass: billing, `advertising-funds`, `funds/events`, `jobs/registry`, server-admin revenue, `tools/stripe-mock`, and `revenue` and `revenue-histories` of `tools/kpi`. `packages/server/test/live/ads-funds.live.test.ts` is a live test and was not run.

Deviations:
- `billing.resume` no longer takes back an end that staff set on U. The brief asks that such an end is left alone; before, it was cleared.
- `ended-paid-late.test.ts` is listed as owned but protected by the plan, so new cases are in new files.
- An end that staff removed at Stripe is not set again by the sweep, only by the next press.
- I made the local test databases `erp_test`, `erp_multi_*` and `erp_moved_*` anew, because 5995 changed while I worked. `erp_dev` was left alone.

Known limits:
- Who buys in the last minutes before U's end, before a sweep ran or while Stripe fails, still loses the debt, as in D18 c. The stories leave that window (40 minutes) and purchases after U ended out.
- An end that staff set in the moment between our note and our request is taken for ours.

Skipped: no live call to Stripe. That the real Stripe takes a new `cancel_at` over an existing one on an `unpaid` subscription is not tried; if it refuses, staff get the alert.

Existing code searched (rule 14): none, all of it is specific to this platform.

## Closing block

- Decisions: the lines `TUI26S03b` at the end of `docs/DECISIONS.md`, and one contract record for `docs/contracts/tenancy.md` (row `billing_end_hold`, new sum in `tools/contract-frozen.json`).
- Fields and names for later steps: `platform_api.billing_end_next`, `billing_end_asking`, `billing_end_at_once`; `EndNext`, `EndTodo`; columns `set_end`, `set_for`, `ours`, `asked_end`, `back_at`, `hold_from`, `now_asked_at`; test helpers in `packages/server/test/billing/older-support.ts`.
- Changed older tests: `packages/server/test/billing/end-refused.test.ts`, `packages/server/test/billing/ended-support.ts`, `packages/db/test/platform/ended-workspace.test.ts`, `packages/db/test/platform/ended-support.ts`, `packages/server/test/procedures/email.test.ts`, `packages/server-admin/test/overrides/fixed-dates.test.ts`; lists that grew: `packages/db/test/client-role.extras.json`, `packages/server/test/isolation/client-functions.test.ts`, `packages/server/test/isolation-inputs/platform-api.ts`.
- Plan changes needed: none.
- For the chain session: (1) the review names `docs/contracts/tenancy.md` by its full path; its record points to `autobuild/reports/TUI26S03b.review.md`, which does not exist yet. (2) The alert's text in `packages/server-admin/src/fleet/locales/en.json` is protected here and does not describe the three new reasons; `docs/RUNBOOK.md` does. (3) The name of one case in `email.test.ts` changed, which a comparison with `tools/test/count-baseline.json` reports as missing. (4) `autobuild/state.json` and `autobuild/archive/TUI26/handoff/NOW.md` show as changed; not by me.
