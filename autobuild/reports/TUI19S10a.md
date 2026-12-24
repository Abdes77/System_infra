STATUS: DONE

# TUI19S10a · Waves and change sets in the browser

A change set is made in its form, previewed and applied through the real server; its button opens the filled-in drawer; the waves are made and started with the keyboard alone, one wave is done, and the upgrade is taken back. The staff journey so far takes 24.4 s of 32 s.

## Done when

**`pnpm verify`.** Run once, last. Directly before it, under `flock /tmp/erp-test.lock` and with no server or test running: `erp_test` dropped (only this one), `pnpm db:setup`, `pnpm db:migrate`. Nothing ran beside it, and no file but this report changed after it began. It took 2533 s. 90743 tests passed and 63 were skipped; this step skips none.

Verify: exit 0

**The journey does what SPEC section 8 says.** `e2e/a11y/staff-care.spec.ts`, one test, one sign-in:
- By hand: the change set (its form, "Paste operations as JSON", the preview, the apply with its confirmation), "Start waves with version 2", the drawer, the start with its confirmation, "Take back..." for "Everybody who has it" with its confirmation. Both lists are opened and checked for the made row.
- Through the staff API, beside the alerts page: a template and a customer of the test's own. `tools/e2e/rollout-tick.ts` does the planning and the wave from outside.
- What the server holds is checked too: the customer is on version 2 after the wave and on version 1 after the taking back (`tenants.get`).

**Three times in a row.** `pnpm test:e2e e2e/a11y/staff-care.spec.ts --repeat-each=3`: 22.2 s, 21.4 s, 21.9 s, "3 passed".

**Alone on a fresh database.** The gate's command rebuilds `erp_e2e` and runs only this file: "1 passed", 24.3 s. Afterwards the database holds no upgrade, target, change set or cursor of the test, and the three seeded customers are the only active ones.

**Scans.** `scans … alerts change-sets change-set waves waves-new wave`: "6 states scanned", no serious or critical finding. The full run (`CARE_FULL=1 CARE_PICTURES=1`) also passed (51.2 s): all of them in the four combinations of width and language, and `wave-take-back`.

**Keyboard.** Tab reaches "Start waves with version 2" and Enter opens the drawer. Arrow key, typing, Tab and Enter choose the customer, set the minutes and send it; then the same for "Start" and "Start the waves". The test asserts that the page's title has the focus after the drawer was sent, after the start, and after the taking back (which is done with the mouse).

**At most 32 s**, from the record `.tmp/TUI19S10a-browser.json`: "Browser seconds: 24.4 (at most 32)".

| `test.step` | Seconds | of which the scan |
| --- | --- | --- |
| sign in | 0.27 | |
| a template and a customer (beside the alerts) | 0.45 | |
| alerts | 5.36 | alerts 2.86 |
| change set: made in its form | 2.95 | |
| change set: in the list, previewed and applied | 4.90 | change-sets 1.95, change-set 2.04 |
| waves: made with the keyboard alone | 3.02 | waves-new 2.05 |
| waves: in the list while the server plans | 3.08 | waves 1.93 |
| waves: started with the keyboard alone, one wave done | 3.82 | wave 2.50 |
| waves: taken back | 0.71 | |

No part of the journey had to go back to the component tests.

**Pictures.** `pictures 1500 …`: "14 pictures, 738.45 kB". I looked at the twelve and at the two of the alerts: no cut text, nothing overlapping. A long form or page goes on below the window where a drawer or dialog is open.

**Other checks.**
- `lazy waves wave change-sets change-set`: "4 marks outside the first load"; first load of the console 475.52 kB gzip.
- `views` on the waves, change sets, alerts and care folders: "10 views get everything by props".
- `--only typecheck`, `--only lint` and `--only check`: exit 0.
- `fc.assert`: none floats; the only bare ones are fixture texts in `tools/checks/test/floating-promises.test.ts`.
- Every `page.`, `locator.` and `expect(locator)` statement in the changed `e2e/` files is awaited; the two without `await` stand inside an awaited `Promise.all`.

## Repaired, by file

**Lost focus, in one place** (`apps/admin/src/views/care/keep-focus.tsx`: `useKeepFocus`, `LoadMore`). `routes/waves/control/control-view.tsx` lost its private copy. Used by `routes/alerts/alerts-view.tsx` (S02b), `routes/waves/waves-view.tsx` (S05a), `routes/waves/wave/{wave-view,targets-view}.tsx` (S05b), `routes/waves/control/{control-view,take-back-view}.tsx` (S06) and `routes/change-sets/change-sets-view.tsx` (S07). The tests are in `apps/admin/test/keep-focus.test.tsx`; with the repair taken out, 18 go red.

**"restore" in a change set** (S07: `routes/change-sets/{ops.ts,form.tsx}`). No longer offered; a pasted one is refused at its operation in words of the catalogue. The three operations and the refusal are tested. The server is unchanged.

**The payment alerts** (`views/care/billing-alert.tsx`, the alerts page, `views/care/health/{health-view,tab}.tsx`), fields as of 24 Dec 04:28:
- Each of the three kinds says what happened and what staff do next, per state or reason. A missing invoice has its own sentence, and an unknown state is shown as it is.
- The ids are copied by mouse or keyboard, and a screen reader hears it.
- There is no refund button and nothing goes to Stripe. "Acknowledge" says that the alert stays open.
- Tests: `apps/admin/test/billing-alert.test.tsx`, `tenant-health.test.tsx`.

**Component tests that failed under load** (S02a, S02b, S03, S04, S05a, S05b, S06, S07: `apps/admin/test/care-support.tsx` and the files that use it).
- While typecheck and lint ran beside them, 34 of the 455 component tests of `apps/admin` and `packages/i18n` failed, all in `change-sets.test.tsx`: `vi.waitFor` left an `act` running at its limit, which spoiled every later test of the file.
- `until` now waits one turn after the other, and the page's chunk is loaded before the page is drawn. The limit is one second, as before; `alerts.test.tsx` had five and now has one. No assertion changed.
- With eight busy processes on four cores, `apps/admin` then passed three times (446 of 446).

## New for the browser tests

- `tools/e2e/rollout-tick.ts`: refuses every database but `erp_e2e` at each of its connections, before it opens one; ticks one upgrade by its id with its own cursor; exits 1 when the upgrade is still open after 20 s. Its refusals are tested in `tools/test/rollout-tick.test.ts`.
- `e2e/care-pages.ts`: `ownTemplate`, `closeCustomer`, `versionOf`, `tickRollout`, `planned`, `tabTo`. `picture` now also works behind an open dialog, and shows the menu down to the end of a long page.
- `e2e/db.ts`: `pinToTemplate`, `removeRollouts`, `removeChangeSets`.

Nothing was copied from another project and no package was added.

## Closing block

Deviations:
- The staff API makes every customer on the newest CRM template. So `pinToTemplate` in `e2e/db.ts` puts the test's own new customer on its own template by writing to the database.
- The template of the test stays in the database, because a published template version cannot be deleted. The customer is closed; the rest is removed.
- One tick process covers both the planning and the wave: it starts after the drawer is sent and ends when the upgrade is done.
- After the wave the test loads the page again instead of waiting for its reading every 5 seconds.
- Existing component tests were changed: how they wait (`care-support.tsx` and eight test files), and in `change-sets.test.tsx` the "restore" operations, which are no longer offered.
- `docs/pictures/TUI19/alerts-*.jpg` were written anew by the same run.

Plan changes needed:
- none

Browser seconds: 24.4 (at most 32)

For the chain session:
- TUI08's branch (620b6d9b7, fetched after the verify) does not hold the names of the payment alerts yet. They are built on the fields of the brief, as of 24 Dec 04:28; compare them when TUI08 is merged.
- For S10b: 7.6 s of the 32 s are free, about four names for `fourTimes` at 1.7 s each if S10b's own part stays within its plan. `fourTimes` is still empty.
- For S10b: `ownTemplate`, `tabTo` and `closeCustomer` can be used again, and `scanned` and `picture` work with an open dialog. The page still says that an acknowledged alert stays open; that changes with `alerts.resolve`.
- `apps/admin/src/views/page-parts.tsx`, `e2e/plan-pages.ts` and `e2e/a11y/scan.ts` are unchanged.
- Seen, not changed: "Next page" of the customer list becomes disabled after the click on the last page, so it may lose the focus too. Not tested.
- `autobuild/state.json` shows as modified; this step did not edit it.
