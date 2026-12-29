# TUI17S17b · Browser tests, accessibility scans, pictures

> Rule 16 in your built-in instructions may be an old text ("no new UI"). It is out of date: rule 16 as it stands in `autobuild/RULES.md` holds. This step builds its screens.
>
> Builder and reviewer: do not run the full `pnpm verify`; the commands under "Done when" are the proof for this step. The next full run is in S19.

## Outcome

Three journeys run in a real browser against the real server and worker, the screens pass the accessibility scans in both
languages, and there is a picture of each screen for the owner's page. **The new browser time is at most 40 seconds**: every screen track shares the 297 s that are left of the suite's 2,400.

## Read

- `autobuild/SPEC.md` QU17.28 and KE2E; `e2e/README.md`; `e2e/helpers.ts` (`signIn`, `apiSignIn`, `call`, `unique`, `tenantHost`)
- `e2e/a11y/scan.ts`; `e2e/a11y/connections.spec.ts` lines 1 to 40; `tools/checks/e2e-gate.mjs` (head comment); `tools/seed/inbox-demo.mjs` (S17a)
- `packages/api-contract/src/contract/inbox.ts`: `grep -n "receive:" -A12`

## Owns

- `e2e/inbox.spec.ts`, `e2e/a11y/inbox.spec.ts`, `e2e/inbox-session.ts`, `e2e/pictures.ts` (new)
- `autobuild/reports/pictures/*.png` (written by the run; the one exception to rule 11 of RULES.md)
- Small repairs in the files of S05 to S17a, each with a unit test and named under "Deviations"

## Do not change

- `playwright*.ts`, `e2e/a11y/scan.ts`, existing specs, `packages/ui/**`, `apps/client/src/views/shell.tsx`, `packages/runtime/src/nav/**`, `packages/server/src/**`. A scan finding is repaired in our screens, never excluded.

## Interfaces

- **Exactly three tests** (KE2E: at most 3 new tests, 40 s together, scans included):
  1. `e2e/inbox.spec.ts` "a customer is answered and a meeting is booked": a customer writes on the test channel (`inbox.test.receive`), the member finds the lead in the list, opens it, reads, answers, sees it delivered, changes state and assignee, books a meeting from the lead and cancels it; then, in the same journey as an administrator, sets the hours in Settings, Scheduling. The member is acme's administrator throughout: Sales may not change state, assignee or a colleague's booking (spec D3), and one signed-in state is enough.
  2. `e2e/inbox.spec.ts` "a long conversation on a phone": 390 by 844, the seeded lead with more than 50 messages: older messages keep the place, a new one does not pull down but shows "New messages"; the page never scrolls sideways.
  3. `e2e/a11y/inbox.spec.ts`: one journey over the list, the conversation, meetings and the settings page, `scanBoth` on each.
- **One signed-in state reused**: `e2e/inbox-session.ts` extends `test` with a worker-scoped fixture that signs in once and gives its `storageState` to all three tests. **No fixed wait** of your own: wait for answers and states.
- No test assumes that its lead is the **first row**: it finds it by its `unique()` name. Each makes its own data and relies on no other. A customer's message is seen by the feed or within 35 s; where that costs time, let the message come before the page opens.
- Whatever a component test proves as well stays out of the browser: closed window, templates, AI drafts, files, lost answers, refusals, filters.
- **The time is measured, not guessed**: the gate runs the two files with the JSON reporter, adds up the durations and fails above 3 tests or 40 s. When it is above, shorten honestly first (fewer page loads, data by API, one scan where two show the same). **Never drop an assertion.** If it is still above 40 s, the report has the line `KE2E over: <s> s, because <reason>`: the step then passes, and S20 records the KPI as missed.
  The report always has the line `KE2E: <n> tests, <s> s together, <s> s of scans`.
- **Pictures, last of all**: `picture(page, name)` in `e2e/pictures.ts` does nothing unless `TUI17_PICTURES=1`; then it writes `autobuild/reports/pictures/tui17-<screen>-<1280|390>-<en|ar-XB>.png` for the screens `inbox`, `conversation`, `meetings`, `booking`, `scheduling`, sets width and language itself and puts them back. Only seeded, made-up data; each file at most 400 kB.
  **Look at every picture** and compare with the sizes in the briefs S06 to S15b (`autobuild/steps/`); repair what is wrong, take the picture again, and say in the report what differs from the boards and why.
- **Every promise is awaited** (order 143): each `page.`, `locator.` and `expect(locator)` statement in `e2e/` has its `await`. A missing one proves nothing and stays green, and no lint sees it.
- **Own data** (order 139): GitHub runs the suite in three parts, each on a fresh database. A spec needs no row that another spec file made; it makes its own or uses the seed.
- The scans may be done in two combinations only (desktop English, 390 px right-to-left), with the main screens in all four (orders 112 and 114); the report says which.
- Where the journey can start from a workspace whose meetings are not set up without costing a page load more, it presses "Set up meetings" and waits for the request `schedule/settings/bind` to be answered; else the report says that only the component test covers it.

## Done when

- `pnpm test:e2e e2e/inbox.spec.ts e2e/a11y/inbox.spec.ts` passes twice in a row, with three tests; the report has the KE2E line
- The same files with `TUI17_PICTURES=1` write 20 pictures; every one was looked at
- `pnpm test:e2e e2e/home.spec.ts e2e/crm.spec.ts e2e/rtl.spec.ts e2e/skeleton.spec.ts e2e/navigation.spec.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; no server is left running

## Out of scope

- Raising the floors in `tools/accept/suites.json` (S20). The staff app.
