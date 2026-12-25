# Review of TUI08S13c: a plan change never overwrites what happened meanwhile

Independent review; the reviewer did not see the work being made. No critical or high fault.

## Found and changed

1. Medium. A change asks Stripe for two previews. When the subscription was cancelled between them the customer heard
   `preview_unavailable` instead of `changed_meanwhile` (nothing was sent or charged), and what Stripe had was not
   saved. `movedOn` in `packages/server/src/billing/change.ts` looks once more after a refused preview. Test:
   `change-race.test.ts`, "the cancellation while the amount is asked for" (two cases).
2. Low, the test. The helper `beforeAsking` acted after the first preview, not after the last as it says. It now acts
   after the second; no assertion changed.
3. Low, a missing case. Taking out the check of a replayed answer left every test green. New case: "and the seats
   changed at Stripe since: the used key answers the old state, which is not believed"; without the check it is red
   (the customer hears `changed`, which is false).
4. The order of a change was missing in `docs/ARCHITECTURE.md`: added. One line in `docs/DECISIONS.md`.

No frozen contract file was changed by the step or by the review. Nothing was copied from elsewhere.

## Parts taken out one by one (all undone)

Each turned at least one test red (the replay check only with the new case): the second token check; the check of the
state at Stripe; the idempotency key; the save after a refusal; the replay check; the repeat in `follow`; the look
after a lost answer; `stands`; `movedOn`; the answer for a key in use; the answer for a used key with other terms; the
page's branch for `changed_meanwhile` (`billing-change.test.tsx`).

## Run

On a database of the reviewer's own, one worker:
- `change-race` with `events-order`: three times, 56 of 56 each time.
- A scratch test, not kept: 80 workspaces with three truly parallel changes each, beside seat changes, cancellations and
  events delivered twice. Stripe made 71 changes and invoiced 37, never more than one invoice per change; each change
  was on record; 73 customers heard `changed`, 109 `changed_meanwhile`, 10 `amount_changed`; no 5xx.
- The suites, isolation files, typecheck and check named in `TUI08S13b.review.md`, with the one red explained there.
- `apps/client/test/billing-{change,page,link}.test.tsx`: 187 of 187.

The full verify was not run by the reviewer after these changes.

## Only read

The contract and both catalogs, the audit row, the retries of the installed Stripe SDK, a key older than 24 hours (the
state is read from Stripe before every change, so it cannot charge twice). Stripe is the stand-in in every run.

## Left open, low

- After a failure 500 that Stripe itself kept under the key, the next try hears "updated in the meantime" although
  nothing changed; the try after that goes through. No double charge.
- The same change sent twice at once is charged once but leaves two audit rows.
- The two known limits in `docs/DECISIONS.md` stand as written.
