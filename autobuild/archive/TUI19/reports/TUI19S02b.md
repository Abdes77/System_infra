STATUS: DONE

# TUI19S02b · Alerts: the first page, the places for routes and menu, the first browser part

Built:
- `/alerts`: `apps/admin/src/routes/alerts/page.tsx` (queries, changes, address), `alerts-view.tsx` (draws, by props), `queries.ts`.
- `apps/admin/src/views/care/nav.ts` (`careNav`) and `views/care/routes.tsx` (`careRoutes(authRoute)`), wired in `router.tsx` and `shell.tsx`.
- `e2e/a11y/staff-care.spec.ts`, `e2e/care-pages.ts`, `scanTwice` in `e2e/plan-pages.ts`, `seedAlert`, `removeAlert` and `removeIsolationCheck` in `e2e/db.ts`.
- `apps/admin/test/alerts.test.tsx` (50 tests), the catalog object `admin.alerts` (`ar-XB.json` generated), two pictures, eight lines in `docs/DECISIONS.md` (the four sentences marked (S02b) and four defaults of this step).

## Done when

1. The full run as the gate note says, once, after the last code change (log `.tmp/TUI19S02b-verify.log`, `exit 0 in 1553 s`):

Verify: exit 0

2. Component tests. `pnpm test --project browser apps/admin/test/alerts.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`: `Test Files 4 passed (4)`, `Tests 78 passed (78)`. In `alerts.test.tsx`:
   - "the list of alerts": open, resolved, all; severity; the address; "Load more" and its failure; read again after 60 s and not in a hidden window; a failed refresh is said.
   - "the alert of a link": from the open list, from a later page, resolved, not found after five pages, looking and failed.
   - "the name of a customer": known, unknown, of a resolved alert (`tenants.get`), and no call without `tenants.read`.
3. Acknowledge ("acknowledging"): no dialog; "you", a name with `staff.manage`, else "a colleague"; `alert_resolved` said and the list read again; the focus stays at the alert. Without `alerts.manage` there is no button ("the states of the page").
4. Isolation check ("the isolation check"): asks first; time, databases and defects; a database it could not check; `isolation_running` in words; the last ten checks.
5. States ("the states of the page"): loading, empty, error with "Try again", no permission without any call of `fleet`, `alerts` or `isolation`, read only. "gives support no link to the waves" covers support.
6. Menu entry with `fleet.read` only ("the menu entry"). `shell.test.tsx` and `page-data.test.tsx` are not changed. `node autobuild/steps/tui19-checks.mjs lazy alerts`: `1 marks outside the first load; first load of the console: 26 files, 452.21 kB gzip`. `... views apps/admin/src/routes/alerts`: `1 views get everything by props`.
7. Browser. `pnpm test:e2e e2e/a11y/staff-care.spec.ts` alone on a fresh database: passed; `seconds 7`: `Browser seconds: 5.3 (at most 7)`; `scans ... alerts`: `1 states scanned`. With `--repeat-each=3`: 3 passed (5.3, 4.6, 4.0 s). After it `platform.alerts` and `platform.isolation_checks` held 0 rows. The audit rows of the two actions stay in the staff audit log. No skip, retry or `waitForTimeout` in the new files; every `page.`, `locator.` and `expect(locator)` statement is awaited.
8. Pictures. `pictures 300 alerts`: `2 pictures, 123.77 kB`. I looked at both: no cut text, nothing overlapping. With faked answers I also looked at three severities, defects, `ar-XB` at phone width, the question and the result message at 390 px (throwaway spec, removed).

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0. The last small change after them (a sign beside "Show what was found") is covered by the full run. `alerts.test.tsx` was type-checked once with a temporary tsconfig, because the app's own leaves `test/` out. The `fc.assert` search lists nothing.

### Measured seconds, and what the plan of SPEC section 8 costs with them

| Reading | Measured | Planned |
| --- | --- | --- |
| two readings (`scanTwice`) | 2.1 to 2.7 s; 2.3 to 2.7 s in the first test of a run | 1.7 s |
| four readings (`scanEverywhere`, right after the two) | 3.6 and 3.8 s | 3.4 s |
| sign-in, alert, acknowledge, isolation check | 1.7 to 2.8 s | 4 s |

- Staff journey: 11 states at 2.1 to 2.7 s are 23 to 30 s where 18.7 s are planned. With the rest of the plan as estimated (33.1 s, less about 1.3 s saved here) that is **about 55 to 62 s; the limit is 52 s**.
- Staff workspace: 18 s and two states are 22.2 to 23.4 s; the limit is 22 s.
- A state in `fourTimes` costs about 1.3 s more than two readings, not 1.7 s.
- Only this page is measured; the journeys of the other pages are still estimates. S10a and S10b have to look for room in the order SPEC section 8 gives.

## Closing block

Deviations:
- "Run the isolation check now" stands at the heading "Isolation check", not as the page's main button in the head: its result appears below it and the focus returns to it.
- The last ten checks are read again every 60 s as well, so that the result of a check somebody else started appears.
- `useStaffName` (the rule "you", name, "a colleague") stands in `apps/admin/src/routes/alerts/queries.ts`, with its words in `admin.alerts.who`. S05a and S09 can import it from there.
- Beyond "one line each": `router.tsx` and `shell.tsx` got an import and a word in the head comment, and the line in `shell.tsx` filters `careNav` by permission.
- Empty states name what the list is for; the main action (the isolation check) stands right below them and is not repeated in the box.

Plan changes needed:
- S10a, S10b, S14: two readings cost 2.1 to 2.7 s, not 1.7 s (table above). The staff journey is likely to miss 52 s without the measures of SPEC section 8.
- S03: the link of an alert about a customer is `/tenants/<id>?tab=health`; until S03 it opens the overview.
- S05b: the link of a stopped upgrade in waves is `/upgrades/waves/<id>`; until S05b it answers "not found" for readers with `upgrades.run`.
- All steps with an address: `useSearch({ strict: false })` hands on what the route's `validateSearch` dropped. Pass it through the validating function once more, as `routes/alerts/page.tsx` does.

Browser seconds: 5.3 (at most 7)

For the chain session:
- `e2e/plan-pages.ts` (commit 442d25f13). Ran here for the first time: `scanEverywhere`, `readPhone`, `phoneFindings`, `choose`. `scanPhone` and `scanOpen` have still not run. Changed:
  - added `scanTwice(page, label)`: the two readings of `scanOpen` without waiting for a dialog;
  - in `phoneFindings`, one line with its comment leaves out the header of the shared frame (`main[data-slot="sidebar-inset"] > header`). Proof: the first run of `staff-care.spec.ts` failed with "28 px high: <button data-slot="sidebar-trigger"", "24 px high: <select aria-label=" (the language switch) and "40 px high: <button ... data-slot="user-menu"". `AppShell` draws a `main` around its header and the page's own `main`, so every page would have failed for controls it does not own.
- For TUI01: those three controls of the frame's header are under 44 px on a phone (28, 24 and 40 px). They are no longer measured here; TUI01 should raise and measure them.
- For the owner of `routes/operations/toast.tsx`: at 390 px the message reaches the window's start edge (`max-w-sm` is 384 px beside a gap of 16 px at the end). It is readable; not changed here.
- `apps/admin/src/views/page-parts.tsx` is not changed by this step. TUI19S02a's lines, repeated; additions only:
  - `const TOUCH` is now `export const TOUCH` (S03, S04 and S05a need the 44 px on pages that are no `StaffPage`).
  - `ConfirmDialog` takes `children?`, drawn after the header and before the reason (S09's typed subdomain and boxes, and the names and reason of `ConfirmCare`).
  - `ConfirmDialog` takes `confirmDisabled?`; the answer is `disabled={!ready || confirmDisabled}` (S06's reason of 200 characters, S09's subdomain).
  - `ConfirmDialog` takes `destructive?`; the answer button has `variant={destructive ? 'destructive' : 'default'}` (S09).
  - `ConfirmBody`, its private part, receives `confirmDisabled` and `destructive`; the comment above `ConfirmDialog` names the three props.
  - From S02a's review: `DialogContent` in `ConfirmDialog` has `max-h-[calc(100dvh-2rem)] overflow-y-auto`, so that a long question scrolls in itself on a phone.
