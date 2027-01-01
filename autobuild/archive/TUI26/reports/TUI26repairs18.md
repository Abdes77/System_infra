STATUS: DONE

Repairs of the join of TUI26 (d0b1603821) with chain E's repairs 18 (0b3d77875e), on head 561b948cea. Nothing is committed.

## Findings

The repairs of F1 to F5, F7 and F8a, b and d were each taken out once and their tests seen red; what was taken out stands at "red". F8c (texts) and the new cases of F9 were not tried that way. F6 was repaired before.

**F1, `dayStands` (`packages/server/src/billing/events.ts`).** The end of a period nobody paid counted as the day that stands. Now a day to come does not stand when it is the end of this subscription's own present period; any other day, and every day that is past, stands.
Tests (`ended-unpaid.test.ts`): a year nobody paid with Stripe silent after the save, told again; the same with the sweep first; a day another subscription was paid for. Red: the comparison gone, 2 cases.

**F2, the customer cancels while the mark of a closing stands.** Helper `takeOver` in `billing/closing.ts`, used by `cancelWorkspace` and `resumeWorkspace` through `changeEnds`. Cancelling takes the mark off alone, and the audit row has no end before it. Going on takes the end and its mark back in one request, so that a failure in between leaves no end without a mark. A later day of his own from before the closing stays remembered and is put back by the opening. An older `unpaid` subscription is put back first and then gets the end of step 5, known as ours.
Tests (`cancel-closing.test.ts`, new): cancel, resume and cancel, doing nothing, a failing Stripe, his own later day, beside an older debt. Red: `takeOver` does nothing, 4 cases.

**F3, a closing beside an `unpaid` subscription.** Those that run are set first; the `unpaid` one then ends an hour after the last of their days (`endAfter` of D18). The mark is `none`, `<before>`, or with `@<day>`; old values are read. An end at another day than the mark's is somebody's and stays. One that has an end late enough is left alone. `CHARGES` no longer names an `unpaid` one with a day of its own; paid while closed it runs again, is named, and the hourly part ends it with its period.
Tests: `cancel-closing.test.ts`, `close-subscription.test.ts`. Red: the last day not handed on, 5 cases; the old `CHARGES`, 3 cases.

**F4, the sweep of wished ends.** Migration 5997: `platform.billing_end_follow` answers `wait` while the workspace is closed, and also while its closing is not settled (between the opening and Stripe's answer a sweep would have noted the closing's end as one of staff). `billing_end_wish_settled` then changes nothing. A day put back equals `set_end`, since a closing leaves such an end alone or remembers it to the second.
Tests: `packages/db/test/platform/ended-closing.test.ts` (new), `cancel-closing.test.ts`. Red: the follow of 5995, 4 and 3 cases; the settled of 5995, 3 cases.
An open alert of the kinds `back_refused`, `back_no_answer` or `ends_too_early` is closed while it waits, and opens again afterwards if it is still so.

**F5, the notice `ending`.** `billing_notices_take` claims none for a planned end while `platform.billing_closing_waits` says that a closing may have left one. His own press is noted in `tenant_billing.end_pressed_at` by the new `platform_api.billing_end_pressed`, only while a closing waits; then his mail goes out. The log is read only for a notice that is not there yet, by a small partial index. It is a file of its own (`5997_closing_end_idx.sql`), because `pnpm check` asks for `concurrently`.
Tests: both new files. Red: the body of 5991, 2 cases; the press not noted, 3 cases.

**F7, a closed workspace.** `dayStands` takes `endedAt` where it is gone and has no day it is open until. Test: the paid day of another subscription, also while closed. Red: without it, that case.

**F8, staff pages.** (a) `reopen.saidShut` instead of "reaches its members" (red: 2 cases). (b) `shut` is read after Stripe was asked (red: 1 case). (c) The sentence about the Billing tab is gone from both texts. (d) `ended` where one is over and only `unpaid` ones are left (red: 1 case).

**F9.** `heard` says that it is the save alone; `swept` is new and goes the sweep's own way (`askAboutSubscription`). Added: the sweep heard `unpaid`, an event tells the end. docs/DECISIONS.md, autobuild/SPEC.md (D19), docs/ARCHITECTURE.md and the query in docs/RUNBOOK.md are corrected.

## Found besides

- `clock-model.test.ts` failed in both cases on the joined tree: its stand-in of the database had no `workspace_end`, which the join asks for. The function is added; what the cases expect is unchanged.
- One of the three uncommitted cases of `ended-unpaid.test.ts` ("an older one that was given up, and the newer one he left is over") failed: the first paid month of the stand-in kept the workspace open for 9 days. The unpaid period of the older one now lies in the past, and the newer one is cancelled before it ends. What it expects is unchanged.
- The new column made the export's list of columns fail (`export-delete.test.ts`): `end_pressed_at` is named in `packages/server-admin/src/lifecycle/export.ts` among those no archive holds, as the server's own note.
- `reopen.test.ts:771`, the case that timed out at 5 s in the staff suite: alone 130, 135 and 123 ms; with 12 busy processes on 4 cores 239, 276 and 226 ms. It asks Stripe nothing, and the note that repairs 18 added to the opening comes after the lock the case is about. So nothing in the join makes it wait, and it passed in both whole runs here. Not reproduced. A likely cause, not proven: the opening locks the table `tenant_operations`, so any other open transaction on the same database that writes it holds the opening up. The limit is unchanged.

## Commands

On databases made anew after the last change of the migration:

| Command | Exit | Result |
| --- | --- | --- |
| `npx vitest run packages/server/test/billing` | 0 | 1389 passed |
| `npx vitest run packages/db` | 0 | 5721 passed, 1 skipped |
| `npx vitest run packages/server/test/isolation` | 0 | 5086 passed |
| `npx vitest run tools/stripe-mock` | 0 | 213 passed |
| `npx vitest run apps/admin packages/i18n` | 0 | 1843 passed |
| `npx vitest run packages/server-admin` | 0 | 3979 passed, 4 skipped |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0 each | |

Not run: `pnpm verify` as one command, and the browser suites (`pnpm test:e2e`, `pnpm test:a11y`).

`node tools/checks/frozen.mjs --reviewed` exits 1, and only for this: `docs/contracts/tenancy.md` changed (section 3, row `billing_notices_claim`), and `autobuild/reports/TUI26repairs18.review.md` does not name that file yet. The record line is in docs/DECISIONS.md. The review that comes next has to name the full path; `platform-api.test.ts` did not have to change.

## Deviations

- Two files with the number 5997 instead of one (the index, see F5).
- F5 holds back only planned ends. One that has come is told at once: nothing takes it back, and its day passes whether he is told or not.
- F2: going on takes end and mark in one request, not the mark first.

## Stays open

- While a closing waits, an hour at most as a rule, the billing page and the shell still show the customer its end as planned.
- A trial with a card in that hour can get the trial mail in the words of a cancelled one.
- If the hourly part has read a subscription and the customer cancels before its request reaches Stripe, his end can still be taken back: Stripe has no conditional request.
- This changes permissions of the database (a new function for both servers) and who pays, so it needs the independent review.

Skipped: none. Searched for existing code: nothing here is generic.
