# Review of TUI19S10a

Verify: exit 0

The full run covers my changes and took 2648 s: 90745 tests passed, 63 skipped (log `.tmp/TUI19S10a-review-verify.log`). Directly before it `erp_test` was dropped, and `pnpm db:setup` and `pnpm db:migrate` ran under the lock. Nothing was changed after it began, except this report.

## Found and repaired

1. **Medium: the browser test left its rows behind when the server's work from outside failed.** Nobody was waiting yet for the promise of `tickRollout`, so Playwright closed the browser at its rejection. Closing the customer then failed, and that ended the clean-up loop. Shown by giving the tick a wrong id: one more active customer and one open alert stayed in `erp_e2e`. Now the rejection is handled from the start, the test ends at once with the tick's own words, and each clean-up step runs by itself: one that fails is reported, stops none of the others and hides no earlier error. The same failure again, with a clean-up step that throws added: both errors are named, and only the three seeded customers are active, with no alert, upgrade, change set or cursor left. Changed: `e2e/a11y/staff-care.spec.ts`.
2. **Low: "Load more" could send the focus to the top of the list.** When a refresh (every 60 s on the alerts page) took the button away before anybody had pressed it, the focus went to the first row, because the count began at 0. It now goes to the last entry. The same holds when a last page brings nothing new. Changed: `apps/admin/src/views/care/keep-focus.tsx`, one new test.
3. **Low: a payment alert that was already acknowledged still said "Then acknowledge this alert".** There is no button for it any more. The sentence is now a text of its own and is shown only until somebody has acknowledged. Changed: `billing-alert.tsx`, `en.json`, `ar-XB.json` through `pnpm i18n:test-language`, one new test. Three existing expectations in `billing-alert.test.tsx` name the separate sentence now.
4. **Nit:** a comment in `tools/e2e/rollout-tick.ts` named a function that does not exist (`removeRollout`).

One line went into `docs/DECISIONS.md`. No frozen contract file was changed, by the step or by me, and none of the paths the builder may not change was changed by me. The step's commit range also holds the chain's own commit 8d5272448 (`autobuild/SPEC.md`, the brief, the hand-over file).

## What was run

| Command | Result |
| --- | --- |
| The ten test files of the care pages in `apps/admin` and `tools/test/rollout-tick.test.ts`, before my changes | 284 passed |
| The same ten files and the path `packages/i18n`, after them | 292 passed |
| `pnpm test:e2e e2e/a11y/staff-care.spec.ts`, before my changes | 1 passed, 22.9 s |
| The same with `--repeat-each=3`, after them | 3 passed: 23.1, 21.0, 21.3 s |
| The same alone on a fresh database, after them, then `seconds 32` | "Browser seconds: 23.7 (at most 32)" |
| `scans` with the six names | "6 states scanned" |
| `pictures 1500` with the seven names | "14 pictures, 738.45 kB" |
| `lazy waves wave change-sets change-set` | "4 marks outside the first load" |
| `--only typecheck`, `--only lint`, `--only check` | exit 0 each |

After the runs that passed, `erp_e2e` held no upgrade, change set, alert or cursor of the test; its customers were closed.

Not run by me: `CARE_FULL=1` and `CARE_PICTURES=1`. So `wave-take-back` and the four combinations rest on the builder's run, and the pictures are the builder's. I looked at nine of the fourteen: `waves-phone`, `waves-new-*`, `wave-*`, `wave-take-back-*`, `change-sets-phone`, `change-set-phone`. No cut text, nothing overlapping. Nothing I changed is visible in them.

## Guards taken out to see the tests go red

Each was put back.

| Taken out | Red |
| --- | --- |
| the effect of `useKeepFocus` | cases in all four files tried (keep-focus, waves-control, change-sets, alerts) |
| the way to the first new row in `LoadMore` | cases in both files tried (keep-focus, change-sets) |
| the way back to the alert's own button (`AlertRow`) | "Acknowledge" cases in alerts and keep-focus |
| the refusal of a pasted "restore" | 1 |
| `none` counted as missing | 3, one per kind of alert |
| the check of the queue's connection in `rollout-tick.ts` | 1 |
| my repair 2 (count from 0 again) | 1 |
| my repair 3 (the sentence always) | 1 |

## Followed to their callers

- `useKeepFocus` and `LoadMore`: alerts, waves list, one upgrade (page, targets, control, take back), change sets. Each stands in a component that is drawn again when its button goes. The list of change sets uses `LoadMore` only; the stale line of one change set has no button.
- `BillingAlert`, `billingRule`: the alerts page and the health tab. `HealthView`, with its new props, has one caller, `tab.tsx`. `alerts.list` needs `fleet.read`, as `fleet.health` on the same tab does, and no role gets more than before. Neither page sends anything to Stripe.
- `parsePasted`: the form alone. An old change set with "restore" still has its text in the list of operations.
- `runRolloutTick` with `rolloutIds` and `cursorPrefix`: the list of work and the alert rule are both limited to the one id. It uses the `admin` connections and, for the gate, the queue's; both are checked before one is opened.
- `picture`, `scanned` and the new functions of `e2e/db.ts`: used by this spec only.
- Every `page.`, `locator.` and `expect(locator)` statement of the changed `e2e/` files is awaited; the two without the word stand in an awaited `Promise.all`. No `fc.assert` floats.
- TUI08's branch, fetched again today, still holds none of the names of the three payment alerts.

Read: the brief, SPEC section 8 and QU19.14 to QU19.18, the whole diff, the pages, queries and views of alerts and one change set, the views of one upgrade in waves, `views/page-parts.tsx`, `views/care/health/*`, the pager of `views/tenants/list.tsx`, `fleet/rollouts/tick.ts`, and the alerts, fleet and roles parts of the staff contract.

## Seen, not changed

- **For S10b:** "Next page" of the customer list does lose the focus on the last page. The builder supposed it. In Chromium a button that has the focus and becomes `disabled` leaves it on the body (tried with a page of one button). `views/tenants/list.tsx` belongs to S04 and the list to S10b. `useKeepFocus` does not see this case, because the button stays on the page.
- The health tab reads the first 100 open alerts of a customer, critical ones first. A payment alert behind the hundredth would not be shown there; the alerts page shows it.
- `pinToTemplate` writes a configuration of the test's own new customer past `commitChange`. It is test code for `erp_e2e` only and has its line in `docs/DECISIONS.md`.
