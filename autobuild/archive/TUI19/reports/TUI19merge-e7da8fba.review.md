# Review of the merge of main e7da8fba17 (e67ef38d19) and of ae9b2deb52

Read: every file both sides changed or that differs from both parents, line by line and by a script (added lines lost, deleted lines revived; both catalogs compared key by key as a three-way join: no difference in either merge). The sign-in pages of apps/client were left to the other reviewer.

## Found and repaired

1. **Serious. "Take back" of waves went on as somebody else.** A signs a taking back of 250 customers off, B signs in in another tab of the same browser during it: the remaining requests were sent under B's session and stood in the audit log as B's (test without the repair: 3 requests instead of 1). Nothing in the page noticed, because `staff.me` is not read during the loop. Not made by the join, but TUI08's rule forbids it and TUI08 repaired the same loop of `/upgrades`. Now `takeBack` asks `sameStaff` before each request, repeats included, and ends as `staff` with its own sentence and the number of customers left. A stop or a closed page during that question sends nothing either.
2. **Middle. The single changes of our pages had the same gap.** What A had typed or confirmed (reason of a pause, of a removal, of an undo; the subdomain before a restore) was sent as B's. The same check stands now right before each call: acknowledge, isolation check, new wave, start/pause/resume/cancel, new change set, apply, put into use, undo, take a business out, restoring allowed/stopped, preview, start and cancel of a restore. When somebody else is signed in, the page is drawn anew for that person (`Root`, as on TUI08's pages) and nothing is sent; when it cannot be read who is, the page says so and the same person can try again.
3. **Small. Repairs of the join without a test.** No test was red when these were taken out: "a failed refresh is said once" (alerts, checks, catalogue, change set, restore run, past restores), "a failed Load more is said at its button only" (waves, change sets, customers to take back), and the hold of the change-set form against a second save after a successful one. Tests added.

Files: `routes/alerts/page.tsx`, `routes/catalogue/{queries.ts,releases.tsx,removals.tsx,undo.ts}`, `routes/change-sets/page.tsx`, `routes/change-sets/set/page.tsx`, `routes/waves/page.tsx`, `routes/waves/control/{index.tsx,take-back.ts}`, `views/care/restore/{tab.tsx,switch.tsx}`, `views/care/restore/run/index.tsx` (all under `apps/admin/src`), one text in `en.json` and `ar-XB.json`, seven test files, `test/care-support.tsx` (`somebodyElse`; its `click` waits for two calls one after the other), one line in `docs/DECISIONS.md`. No frozen contract file changed.

## The questions asked

- **Vanished behaviour, guards, tests:** none found. Lost lines are older forms of what the other side rewrote.
- **Sent twice, dead button, silent failure:** not found. The one hold in `ConfirmDialog`/`FormDrawer` covers what `ConfirmCare` did itself.
- **Permissions of tabs, pages, menu entries:** all there, those of ae9b2deb52 (automations) too.
- **Reversed expectation in `wave.test.tsx`:** right by TUI08's rule (`FORBIDDEN` takes the old answer away, also on `rollouts.get`). In a running upgrade it is harmless: the server's waves do not depend on the page. A taking back that runs in the page stops after the request under way, which is right for somebody who lost the right; the page then says "not allowed", not how many customers are left.
- **e2e readings:** not weaker than either side; phone sizes and the place of a dialog are measured more strictly for our journeys.

## Taken out to see a test go red

Each alone, whole apps/admin run. Red: the hold against a second answer, its part for a closing window, the busy drawer of "Take a business out", `FORBIDDEN` in `PageState`, permission of the care tabs, of usage, of the care, Limits and Automations menu entries, hold of the wave form, new address wins over the clicked tab, failed refresh keeps the customer's page, `withoutOld`, "switched off" keeps the run, staff check of `/upgrades` and of the isolation check. Together in one run: all twelve files' `sameStaff` calls (22 red), and the repairs of point 3 (9 red).
Not red: `past.tsx`, "switched off keeps the past restores". The tab reads the customer again at that moment and takes the list away itself, so it shows for a moment only. Left as it is, without a test.

## Not repaired

- The report of the merge says our exception for the frame's header in `e2e/plan-pages.ts` was dropped. It still stands in line 202; it matches nothing today (the frame is a `div`), so no reading is weaker.
- A further page of waves, change sets or customers that is refused with `FORBIDDEN` is said as "could not be loaded" and the rows already read stay until the next reading. Small.
- `docs/acceptance/suites.json` holds main's older record of `test:pwa` (9 December) in place of ours of 30 December. The suites have to be recorded anew on the joined tree in any case.
- In the run with `readOff` taken out, `alerts.test.tsx` "says that the alert was resolved in the meantime" was red once, although that change does not touch it. Most likely cause (not reproduced): my extra call before the acknowledgement needs more turns than its click waited. That is why `click` of `care-support.tsx` waits longer now; the whole suite was green in both runs after it.

## Commands

| Command | Result |
|---|---|
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each |
| Component tests of apps/admin (`browser`, `browser-isolated`) | 50 files, 1,522 passed (1,497 before) |
| `packages/i18n` | 12 passed |
| `pnpm test:e2e e2e/a11y/staff-care.spec.ts` | 1 passed, journey 42.3 s |

Not run: `pnpm verify`, `accept:run`, KPI commands, the other browser suites, `bundle:report`.
