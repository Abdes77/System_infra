# TUI19S15a · Payment alerts: close with a note

**Start only when `alerts.resolve` is in the contract of the tree, brought by a merge of main:** `git grep -c "ALERT_NOTE_MIN" origin/main -- packages/api-contract-admin/src/contract.ts` and the same on `HEAD` both find it. Missing: `STATUS: BLOCKED` with that output, nothing built, no copy of the contract. (The coordinator gives this step out only after TUI08, pull request 232, and the repair of `packages/ads-wire-google/test/media.test.ts`, pull request 302, are merged from main.)

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. No new page and no new block: `/alerts` is extended.

Depends on: TUI19S14, TUI19S10c, TUI19S14b.
Requirements: QU19.22, QU19.1, QU19.13, QU19.14, QU19.15, QU19.16, QU19.17, QU19.18, QU19.20.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below and holds the verify line of your report against the log and the test record of the run. The step has **one** full verify, last, when its own tests pass. Code changed after it began: it does not count, run it again. The acceptance after this step (TUI19S15b) changes no code and rests on this same run, so nothing may be left for it to repair.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S15a)"` (log `.tmp/TUI19S15a-verify.log`, record `.tmp/TUI19S15a-vitest.json`)
2. Its last line is `exit <code> in <n> s`.
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S15a: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S15a: <path>, known cause: <cause>.`
   A red assertion never passes, also when it is about a duration: repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Who waits for the full verify** (START_29DEC.md, last sections). **The builder** finishes everything else first (its own checks included, no test run and no server left over), renews `erp_test` as "Before the full verify" says, starts the run detached with command 1, writes the report without a `Verify:` line (and no other line that begins with "Verify") and ends at once with the words "verify runs"; it changes nothing after the start. The coordinator waits and adds the line. **The reviewer** never runs a full verify: it runs the tests it doubts and tries to break them; if it changed code (anything but `autobuild/`, `docs/`, `*.md`) it ends with "full verify owed", and the coordinator runs it with `start TUI19S15a review` and adds the reviewer's own line. If the build's line is the `exit 1` form, the reviewer reads the log and writes `Log read: no red case is an assertion`. A green GitHub run (order 1031) does not satisfy the check `report`, which reads the local log: this step's run is the local one.

Every `fc.assert` is awaited or returned (order 118); every `page.`, `locator.` and `expect(locator)` statement in `e2e/` and every promise of a test is awaited (order 143). Builder and reviewer both look.

The checks of this step:
- `node autobuild/steps/tui19-checks.mjs report TUI19S15a`
- `pnpm test --project browser --project browser-isolated apps/admin/test/alerts.test.tsx apps/admin/test/alerts-real-client.test.tsx apps/admin/test/billing-alert.test.tsx apps/admin/test/care-confirm.test.tsx apps/admin/test/tenant-health.test.tsx apps/admin/test/tenants-health.test.tsx apps/admin/src/views/shell.test.tsx packages/i18n` (always both projects: main has split them, and one alone leaves files out in silence)
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/alerts`
- the browser run of `e2e/a11y/staff-care.spec.ts` alone (record `.tmp/TUI19S15a-browser.json`), at most 52 s, with its twelve states
- the same with `CARE_FULL=1` (record `.tmp/TUI19S15a-full-browser.json`), with `alerts-full` and `alerts-close-full`
- `node autobuild/steps/tui19-checks.mjs pictures 3000 alerts alerts-close`
- `node autobuild/steps/tui19-checks.mjs lazy alerts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`

**At the same time:** typecheck, lint and component tests may run beside each other. One after the other: two runs on the databases `erp_test*`, two browser runs, and any two of `--only check`, `lazy`, a browser run. `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
Defaults you take get a line each at the end of `docs/DECISIONS.md`. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S15a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them) and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

Staff close a payment alert that only a person can settle, with a note of what they did, and everybody sees afterwards who closed it and why. Nobody closes one by mistake, and no sentence promises what the server does not do.

## Read

- `autobuild/handoff/TUI19/alerts-resolve-contract.md` (codes, limits, refusals), then packages/api-contract-admin/src/contract.ts AS IT IS in the tree: `alertSchema`, `ALERT_NOTE_MIN`, `ALERT_NOTE_MAX`, `alerts.resolve`. They differ: the tree wins, and the report says so
- packages/server-admin/src/procedures/fleet.ts (`withClosedBy`, `noteIssues`, `alertsResolve`) and packages/server-admin/src/fleet/alerts.ts (`closedByPerson`, `resolveAlertByHand`), to read only
- docs/RUNBOOK.md: "Acknowledge.", "Close by hand." and the query below them; docs/HUMAN_TODO.md 1.TUI08-1 and 1.TUI08-3; packages/server-admin/src/fleet/locales/en.json: the texts of the `billing_*` alerts
- apps/admin/src/routes/alerts/**, views/care/{billing-alert,confirm,keep-focus}.tsx, views/care/nav.ts, views/care/health/{health-view,tab}.tsx, views/page-parts.tsx (`issueText`, `REFUSALS`); their tests
- autobuild/SPEC.md: QU19.1, QU19.13 to QU19.22; the closing blocks of TUI19S14b and its review

## Owns

- apps/admin/src/routes/alerts/**, views/care/billing-alert.tsx, views/care/confirm.tsx (only by adding, all its other callers behave as before), views/care/health/** only for a sentence that is no longer true
- the tests of these; e2e/a11y/staff-care.spec.ts, e2e/care-pages.ts and e2e/db.ts (only by adding, for the part under "In the browser"); docs/pictures/TUI19/alerts*.jpg
- `admin.alerts` of packages/i18n/locales/en.json; ar-XB.json only through `pnpm i18n:test-language`; lines at the end of docs/DECISIONS.md

## Do not change

- No server code, no contract. What the step's `protect` list in autobuild/plan.json holds; under `autobuild/` nothing but your report.
- TUI08 built no screen for this: on its branch (f31e1ecc05, 30 December 2026) apps/admin has no use of `alerts.*`, no route and no catalog text for it. Its `views/page-parts.tsx` is taken as it is (`issueText` with its third argument, `REFUSALS`), never doubled. Has a screen for it come since: reuse it and say so.

## Interfaces

- **The button "Close with a note"** stands on the opened alert where `resolvable === true` and the reader has `alerts.manage`, beside "Acknowledge". The page works out nothing itself: not from the rule, the state or the reason. `resolvable` false or missing, a closed alert, a reader without the permission: no button. The one line for readers without it (`alerts.readOnly`) names closing too.
- **An alert staff can only mark as seen** (`not_cancelled_yet`, `failed`, every rule that is no payment) has "Acknowledge" and nothing that promises more; the sentence why nobody can close it (`stays`) remains.
- **The question** is `ConfirmCare` with its `reason` (not TUI08's `reason` of `ConfirmDialog`: that one has no least length). The limits are `ALERT_NOTE_MIN` and `ALERT_NOTE_MAX`, never numbers of our own. They are imported as values in `page.tsx` and handed to the view by props: the check `views` refuses such an import in a `*-view.tsx` and in what it imports. The question says, before the field: look in Stripe first, the subscription named here (its id) must say "Canceled", except for a payment that was properly for something else; nothing tells you later, a customer who is charged again next month raises no new alert. Beside the field and tied to it (`aria-describedby`): write what was done, when, and Stripe's invoice number; no name, e-mail address or card number, because the note can never be changed or erased.
- **The list read again every 60 s** neither closes the question nor empties the field. Two fast clicks send once.
- **After success** the page says that the alert is closed; the row stays drawn while it is the opened one and shows its new state from a new read of the list (the answer of `alerts.resolve` never holds `closedBy`); the focus stays at the row. The count in the menu is read again (`recount`, as after "Acknowledge"), so is the customer's health tab.
- **Refusals**, from their own object of the catalog (the texts under `alerts.issue` speak of acknowledging and would be wrong here): 422 on `note` (`required`, `too_short`, `too_long`) at the field, by `role="alert"` (the server cleans the note before it counts, so it can refuse what the page let through); 422 on `id` (`invalid_id`), 404, 403, 409 `already_resolved` and 409 `not_allowed` for the whole question. After every 409 and 404 the list and the count are read again, and the question no longer offers to send. An answer that is no refusal (`REFUSALS`), such as a lost connection: it is not known whether the alert was closed; the page says that, reads the list again, keeps the note, and a second try is possible. `alert_resolved` stays the word of `alerts.acknowledge` alone.
- **Who closed it.** On a closed alert with `closedBy`: the name ("you" for the reader's own `staffId`, "a staff member who no longer exists" when `name` is null) and the note, as plain text with its line breaks, never as markup, wrapping at 390 px. Without `closedBy`: "closed by staff" when `params.resolvedBy` is `staff`, else that it ended by itself, as today. The way to the audit log (`alert:<id>`) stays. `closedBy` is used only as it comes with `alerts.list`; no `audit.list`, no `staff.users` is read for it.
- **The words per reason, compared with the runbook** (the tree's text wins over this list, which is of f31e1ecc05). Already right: which subscription, which invoices, a day's wait, "at Stripe by hand". To correct or add:
  - "Then acknowledge this alert." where the server says `resolvable`: then close it with a note. The same holds for `alerts.billing.acknowledgeMeans` and for the message after "Acknowledge", which says of every alert that it stays open until its cause is gone. On the health tab, which has no button, the sentence still leads to the alert.
  - cancel at once, not at the end of the period (every reason where staff cancel);
  - `other_reference`: a payment link that is sold to anybody who puts a signup's number into its address is switched off in Stripe; when it was properly another purchase, nothing is cancelled or refunded, and the note says so;
  - `other_purchase`: it can be an honest customer, on a page opened before its price was replaced;
  - `other_subscription`, `unknown_signup`: look first whether the payer has signed up again and has the workspace; write that signing up again is possible;
  - `address_taken` (docs/HUMAN_TODO.md, 1.TUI08-3): look first whether the same payer already has a workspace at that address; then only the second payment is wrong, and they are not told to sign up again;
  - `billing_duplicate_late`: money that is owed for the period is not refunded, and the note says so.
  The report has a table: code and state or reason, runbook, page, changed or not.
- `KNOWN_RULES` of `alerts-view.tsx` gets `signup_plan_unavailable` and `billing_event_open` if they are in the tree and their server texts name all their params; else they stay shown with code and params.

## In the browser

One real path against the real server, in `staff-care.spec.ts`, on the page that is already open: no further page load and no further reading in the suites. A second planted alert (`billing_unattached`, reason `workspace_closed`, for the same customer, through e2e/db.ts beside `seedAlert`, taken away in `undo`) is opened, closed with a note through the question, and shows "you" and the note (the owner has `audit.read`). Then the first alert is opened again, so that the reading `alerts` sees what it saw before. The open question is read as `alerts-close` only in the full run (`if (fullRun)`) and has its picture `alerts-close`, both as `wave-take-back` does it. S15 measured 36.2 s for the journey, the limit is 52 s.

## Done when

- the full verify was run as the gate note says, and its one line stands in the report
- component tests: the button with `resolvable` true, false and missing, for each payment rule with each state and reason, open and closed, with and without `alerts.manage`; the test that says "no way to close it while the staff API has none" is replaced by these, no other test is loosened
- the note: 0, blanks only, `MIN - 1`, `MIN`, `MAX`, `MAX + 1`, spaces around it, line breaks, an emoji at the limit (the server counts as JavaScript's `length` does); the hint stands and is tied to the field
- every refusal named above, each with its words, its place and the new read; an answer that is no refusal; two fast clicks; a refresh of the list while the question is open
- `closedBy` present, own, with `name` null, absent with and without `resolvedBy: 'staff'`; a note with markup in it stands as text
- `alerts-real-client.test.tsx`: the REAL client of `apps/admin/src/api.ts` with `fetch` faked, awaited: path `alerts/resolve`, input `{ id, note }` with the trimmed note, the message shown, the list and `fleet.overview` read again; and a 409 on the same way
- the menu's number after closing; nobody without `fleet.read` causes a call
- the staff journey within 52 s, alone on a fresh database, leaves no alert behind; the pictures of `alerts` and `alerts-close` are taken and looked at (desktop and phone)
- `lazy alerts` passes, and the contract, which the two limits bring into the page's own chunk, is not in the first load; the report gives the first load as `lazy` prints it, beside the 521.22 kB gzip of S15, which was before the merge of TUI08

## Out of scope

- Refunds or anything else at Stripe. Mails about alerts. A page for the audit log. A closing of several alerts at once. The documents (RUNBOOK, HUMAN_TODO: S16).

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## The call must really be sent (board order 160)

`@orpc/client` 1.17.3 sends no request for a procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON`, and the page takes that for success; a test that fakes the whole client does not see it. For every action of this step after which the page shows success, at least one component test runs the REAL client with `fetch` faked under its link, and asserts the request that was sent (path and input) as well as the message shown.

## What the review of this step does

The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function to ALL its callers (`ConfirmCare`, `BillingAlert`, `closedByStaff`), compares every sentence about money with the runbook of the tree, and lists in the review what was run, with results, and which files were read. This step is about money: a review that ran nothing is done again.

**The form of this step** (chain session, 24 December 2026). The builder tests it, the reviewer asks it again AND RUNS it, and both write the answers in their report:
1. Opened and sent without touching anything: nothing is sent.
2. What exactly is sent, and does the note of an earlier question ever stand in the next one, also for another alert?
3. Does the procedure read a missing or empty member as something? Then the form never leaves it out by accident.

**State kept on the client (order 387).** What a screen keeps in the browser is never served to another staff member in the same browser: nothing in localStorage, and a typed note goes with the question.

## Since this brief was written (chain A, 30 December 2026, 07:20 UTC)

TUI08 (e7da8fba17) and main b7b7de539b are merged; the join and its review: `autobuild/reports/TUI19merge-e7da8fba.md` and `.review.md`. Every change of our staff pages now asks before each request whether the same person is still signed in (`useSameStaff`, commit 025772ce6a, with tests red without it): closing an alert with a note does so too. Vitest uses all but one CPU since today: never two test runs, or a test run and a build, at the same time; typecheck, lint and check may run side by side.

**The reviewer of this step also reads, as the independent review they still lack** (written by a reviewer and by a small repair): commit 025772ce6a, and the commit after it that gave the client's invitation and picker pages a view while they load (`autobuild/reports/TUI19merge-chunks.md`): does the check stand before every request that changes something on alerts, waves, change sets, restore and catalogue, and is a person who is still signed in never stopped by it.
