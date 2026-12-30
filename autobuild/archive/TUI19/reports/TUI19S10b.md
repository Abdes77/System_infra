STATUS: DONE

# TUI19S10b · Health, customer list and restore in the browser; all staff pages together

The one staff journey now walks all eight staff screens against the real server and takes 47.5 s of 52 s beside the old staff suites. Five defects of earlier steps are repaired.

## Done when

**`pnpm verify`.** One full run, last. Directly before it, under `flock /tmp/erp-test.lock` and with no test or server running: `erp_test` dropped (only this one), `pnpm db:setup`, `pnpm db:migrate`. Nothing of this step ran beside it. It took 3015 s and ended with exit 1. Typecheck, lint and check were ok; of 90,991 tests 90,927 passed, 63 were skipped (none by this step) and one was red: "IVC-06 records.importStart stores lines with exactly commandId and cells", "Test timed out in 5000ms". `erp_test` was then made anew and the file run alone three times: 36 of 36 passed each time (25, 24 and 22 s).

Verify: exit 1, time limits under load only: packages/server/test/csv/import-version.test.ts

**The staff journey does what SPEC section 8 says.** `e2e/a11y/staff-care.spec.ts`, one test, one sign-in. New by hand:
- from the figure "Customers in trouble" to the filtered list, the customer, the health tab, 90 days (a day of two months ago is drawn only then);
- "Allow restoring", with its question;
- date, time and reason, "Show what would change", its question, and the server's own refusal `source_unavailable` at the moment;
- a past restore opened, its undo point filled into the form to the second;
- the finished preview's report;
- the start with the typed subdomain (the button is off before it) and both boxes; the test compares the whole request that was sent;
- the running restore over a reload; "Stop allowing" is not there while it is open;
- its cancel, checked with `tenantRestore.get`; then "Stop allowing".

Only the answer of `tenantRestore.start` comes from the test. The finished runs, the running one and the health rows are written by `e2e/db.ts`.

**Three times in a row** (`--repeat-each=3`): 48.2 s, 44.1 s, 45.1 s, "3 passed".

**Scans.** `scans … alerts … restore-run`: "11 states scanned". Full run (`CARE_FULL=1`): passed, "12 states scanned". No serious or critical finding.

**Alone and beside the others.** The full run ran nothing else on a rebuilt database: passed. The first check (`staff-care`, `admin.spec.ts`, the whole folder `e2e/admin`): "44 passed"; no file of the old suites was changed. After it the database held no restore run, health row, usage row, upgrade, alert, active customer or restore override of the journey.

**At most 52 s**, from the record of the first check: "Browser seconds: 47.5 (at most 52)".

| `test.step` | Seconds | of which the scan |
| --- | --- | --- |
| sign in | 0.10 | |
| a template and a customer (beside the alerts) | 0.20 | |
| alerts | 4.83 | alerts 2.49 |
| change set: made in its form | 1.89 | |
| change set: in the list, previewed and applied | 5.08 | change-sets 2.08, change-set 2.08 |
| waves: made with the keyboard alone | 3.51 | waves-new 2.32 |
| waves: in the list while the server plans | 3.68 | waves 2.13 |
| waves: started with the keyboard alone, one wave done | 4.34 | wave 2.78 |
| waves: taken back | 0.71 | |
| customers: from a figure to the customer | 3.22 | tenants 2.47 |
| health: 90 days | 3.27 | health 2.32 |
| restore: allowed, a preview asked for | 2.09 | |
| restore: a past run and its undo point | 0.22 | |
| restore: the report of a preview | 2.85 | restore 2.72 |
| restore: started | 5.74 | restore-start 4.88 (four readings) |
| restore: under way over a reload, cancelled | 5.12 | restore-run 2.92 |
| restore: switched off again | 0.62 | |

- `fourTimes` holds one name, `restore-start`. The slowest of three runs: 44.4 s with no name, 48.2 s with one, 51.3 s with `wave` as well, which is over the 50 s of the plan.
- Runs of the same code differ by several seconds. Two earlier measurements without a name, before the page was opened by the menu instead of by its address, were 48.1 s and 49.8 s.
- Nothing went back to component tests.

**Pictures.** `pictures 2600 …`: "24 pictures, 1949.56 kB". I looked at the ten new ones: no cut text, nothing overlapping. On a phone the start's question is longer than the window and scrolls in itself.

**First load.** `lazy …`: "10 marks outside the first load; first load of the console: 56 files, 477.71 kB gzip" (476.89 kB at S09).

**Other checks.** `--only typecheck`, `--only lint`, `--only check`: exit 0. Component tests of `apps/admin` and `packages/i18n`: 618 of 618. `views` on care, alerts, waves and change sets: "16 views get everything by props". `fc.assert`: none floats. Every `page.`, `locator.` and `expect(locator)` statement of the changed `e2e/` files is awaited (two stand inside an awaited `Promise.all`).

## Repaired defects

The tests of 1 to 3 were run against the old code: five go red.

1. **The start of a restore promised access to people who may not get it** (S09, `views/care/restore/run/start-view.tsx`, `report-view.tsx`; asked for by the orchestrator during this step). With "Give removed people their access back" ticked they now stand under "Members then, not now": "Whoever still has an account gets their access back. A deleted or erased account does not come back." Without the box it stays "Stay removed", and the report of a finished restore stays "Get access back". `tenant-restore-run.test.tsx` holds all three, and that such a person is only ever "a former member". Its older test that expected "Get access back" at the ticked box was corrected.
2. **Lost focus in the customer list** (S04, review of S10a; `views/care/keep-focus.tsx`, `views/tenants/list.tsx`). When "Next page" or "First page" becomes disabled, the focus goes to the list. Tests in `keep-focus.test.tsx` and `tenants-health.test.tsx`; also seen once in Chromium with a spec that was not kept.
3. **Alert of a second subscription that is not cancelled yet** (S10a, catalog): it now says that it stays open when it is cancelled by hand in Stripe, and can only be acknowledged.
4. **"The moment is filled in above"** (S09, catalog) stood above the form; it now says "into the form". No test of its own.
5. **The customer list's title** (S04) had no `data-slot="page-title"` and could not take the focus, as every other page's can; `picture` waits for it. No component test of its own.

## The forms of this step

No form was added; these two are S08's and S09's.

| | Preview form | Start of a restore |
| --- | --- | --- |
| 1. Sent untouched | Nothing: refused in the page (`tenant-restore.test.tsx`, "sends nothing for a form left untouched…") | Nothing: the button waits for the subdomain. With only that typed, both boxes go as `false`, which is what the server takes for a missing one (`=== true` in `engine.ts`) |
| 2. Edit saved untouched | Does not apply: it edits no stored record | Does not apply |
| 3. Missing member read as "all" or "none" | `tenantRestore.list` without a customer lists every customer's runs; the page always sends the customer. An empty moment or reason is not sent | An empty subdomain is refused by the server; missing boxes mean "no" |

**State kept on the client:** this step adds none.

**Existing code:** nothing qualified for a search, nothing was copied, no package was added.

Skipped: none

## Closing block

Deviations:
- "Close with a note" is not built: `alerts.resolve` is not in `packages/api-contract-admin/src/contract.ts` of this branch (shape as of 24 Dec 04:37). Its hint about names and card numbers belongs to the same field and is not built either.
- No sentence of SPEC "Decisions" is marked (S10b), so none was added; the defaults taken here have their lines in `docs/DECISIONS.md`.
- The journey opens the customer list by the menu, not by its address, which saves a page load.
- The test makes its own customer 100 days old in the database, because no restore reaches a moment before the customer was made.

Plan changes needed:
- none

Browser seconds: 47.5 (at most 52)

For the chain session:
- "Close with a note" is still to be built once TUI08's `alerts.resolve` is merged. The sentence "it stays open and can only be acknowledged" (`admin.alerts.billing.state.not_cancelled_yet`) then has to be read again.
- The full run with `CARE_FULL=1` took 1.7 min and 1.9 min with pictures; the test's own limit is 2 min and was not raised. A slower machine, or one more named state (S10c's `catalogue`), can reach it.
- Little room is left for S10c in the staff journey: 4.5 s by the gate's record, 3.8 s by the slowest of three runs. The name `restore-start` in `fourTimes` costs about 2 s and is the first thing to give back.
- `apps/admin/src/views/page-parts.tsx`, `e2e/plan-pages.ts` and `e2e/a11y/scan.ts` are unchanged.
- `autobuild/state.json` was already modified when this step began; this step did not edit it.
