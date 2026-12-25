# TUI19S14b · Payment alerts to the end: every kind, closing with a note, the closed ones, the count

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S10c.
Requirements: QU19.22, QU19.1, QU19.17, QU19.18, QU19.13, QU19.14, QU19.16, QU19.20.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S14b)"` (log `.tmp/TUI19S14b-verify.log`, record `.tmp/TUI19S14b-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S14b-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S14b-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S14b: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S14b: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S14b review)"` (log `.tmp/TUI19S14b-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.

The checks of this step:
- `pnpm test --project browser apps/admin/test/alerts.test.tsx apps/admin/test/billing-alert.test.tsx apps/admin/test/tenant-health.test.tsx apps/admin/src/views/shell.test.tsx packages/i18n`
- `node autobuild/steps/tui19-checks.mjs views apps/admin/src/routes/alerts`
- the browser run of `e2e/a11y/staff-care.spec.ts` (record `.tmp/TUI19S14b-browser.json`), at most 52 s, with its twelve states
- `node autobuild/steps/tui19-checks.mjs lazy alerts`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S14b) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S14b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

No payment that needs a person is missed: staff see from every page that something is open, read per kind what happened and what to do, and close what a person can close.

## Read

- autobuild/SPEC.md: QU19.1, QU19.22; autobuild/steps/TUI19S10a.md and TUI19S10b.md, their parts about the billing alerts and `alerts.resolve` (shapes as of 24 December)
- `autobuild/handoff/TUI19/alerts-resolve-contract.md`: the exact codes, params, limits and refusals of TUI08; packages/api-contract-admin/src/contract.ts: `alerts` and `alertSchema` AS THEY ARE in the tree; docs/RUNBOOK.md: the query over `platform.alerts`, where TUI08 is in the tree (its words for what to do per kind are taken)
- apps/admin/src/routes/alerts/**, views/care/{billing-alert.tsx,nav.ts}, views/shell.tsx (the one line of `careNav`)

## Owns

- apps/admin/src/routes/alerts/**, views/care/billing-alert.tsx, the count in views/care/nav.ts and in the one place of views/shell.tsx that draws `careNav`
- their tests; `admin.alerts`; lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- No server code, no contract. `packages/ui/src/layout` (TUI01's). TUI08's page parts only by adding, as in the other steps.
- What the step's `protect` list in autobuild/plan.json holds; under `autobuild/` nothing but your report.

## Interfaces

- **Four rules** (chain D, 25 December, 00:37 UTC). `billing_duplicate` (codes `billing_duplicate`, `billing_duplicate_late`; `params.state` `cancelled` or `not_cancelled_yet`): somebody paid twice, the second subscription is cancelled, the money is NOT returned by itself: the invoice and "refund at Stripe by hand". `billing_unattached` (`reason` `workspace_closed`, `other_customer`, `customer_of_another_workspace`). `billing_unmatched`, new (`reason` `other_reference`, `unknown_signup`, `other_subscription`, `other_purchase`; a payment for a workspace that staff deleted comes as `other_reference` with the signup `none`). `billing_unprovisioned` (`reason` `address_taken`, `failed`). A sentence per rule and reason: what happened, what to do. A state or reason nobody knows is shown as it came.
- **Every open alert of every rule is shown**, newest first; a rule the page does not know with the server's title and text, its code and its params, never dropped.
- **Links** to the workspace and the sign-up where the row names them; `none` is said in words and is no link. A sign-up has a link only if a page for it exists.
- **"Close with a note"**: only if `alerts.resolve` is in the contract of the tree. Shown by `resolvable` alone (missing: no), through `ConfirmCare`, note 3 to 500 characters, beside it the hint: no name, e-mail address or card number, because the note cannot be erased. Every refusal of the contract file in words (422 on `note` at the field, 409 `already_resolved` and `not_allowed`, 404, 403); after a 409 the list is read again. Where the server does not let a person close it (`not_cancelled_yet`, `failed`), the row says why, and "Acknowledge" is all it offers. Not in the tree: no button, no cast, no copy of the contract; the report says so, `autobuild/FINDINGS.md` has the line already.
- **Tabs "Open" and "Closed"** (`alerts.list` with `state: 'resolved'`), in the address. A closed alert says when, and who closed it: the system, or "staff" when `params.resolvedBy` says so, with the way to the staff audit log. The person and the note come with the answer of `alerts.list` as `closedBy?: { staffId, name: string | null, note }`, only for a caller with `audit.read` and only once TUI08 is in the tree: shown when present (`name` null: a staff member who no longer exists); absent on a closed alert: "closed by staff" when `params.resolvedBy` is `staff`, else that it ended by itself. While the field is not in the contract of the tree it is not read, and the report says so.
- **A count in the navigation** beside "Alerts": the open alerts of `fleet.overview` (`openAlerts`, a stored figure), for roles with `fleet.read`, read again every 60 s and not in a hidden window, read out as "Alerts, 3 open"; 0 or a failed read shows no number. It adds no reading to the first screen's wait and nothing to a role that may not see it.
- Nothing about a payment beyond what the row holds.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- component tests on planted rows: each rule with each state and reason, open and closed; an unknown rule, state and reason; `none`; the links; "refund by hand" on every duplicate that is cancelled
- with the contract in the tree: `closedBy` present, absent and with `name` null; closing (note too short, too long, `already_resolved`, `not_allowed`, no grant, two fast clicks, once on the real client with `fetch` faked); no button without `resolvable`. Without it: a test that no button is there
- the count: a number, 0, a failed read, a role without `fleet.read`, no reading in a hidden window; every existing test of the shell passes unchanged but for lists that name the entry exactly
- the staff journey stays within 52 s and passes alone on a fresh database; the pictures of `alerts` are taken again and looked at

## Out of scope

- Refunds or anything else at Stripe. Mails about alerts.

## Found by the review of S02a (binding for this step)

Details, with line numbers: `autobuild/reports/TUI19S02a.review.md`, "For the chain session". The page of this step must not show these faults, each with a component test that fails without the guard (`page-parts.tsx` is changed only by adding, and not where TUI08 has repaired it in the meantime):

- Point 1: the focus is lost on pages that are no StaffPage: give their h1 data-slot="page-title" tabIndex={-1}.
- Point 3: two fast clicks on Save in FormDrawer send twice: guard the page, also while the drawer fades out.
- Point 4: a bare ConfirmDialog calls twice on two fast clicks: use ConfirmCare.

## Before the full verify (chain D, 24 December 2026)

The local test database `erp_test` grows with every run and makes cases hit their time limits (`autobuild/FINDINGS.md` line 194). Directly before every full `pnpm verify`, builder and reviewer alike, with no test run and no server of this container still running, under `flock /tmp/erp-test.lock`: drop the database `erp_test` (only this one: it holds nothing but leftovers of test runs), then `pnpm db:setup` and `pnpm db:migrate`. Do it also before a red time limit is called "load". Nothing else runs beside a verify. The report gives the seconds of the verify.

## The call must really be sent (board order 160)

`@orpc/client` 1.17.3 sends no request for a procedure whose last name is `bind`, `valueOf`, `toString` or `toJSON`, and the page takes that for success; a test that fakes the whole client does not see it. Name no procedure so. For every action of this step after which the page shows success, at least one component test runs the REAL client of `apps/admin/src/api.ts` with `fetch` faked under its link, and asserts the request that was sent (path and input) as well as the message shown.

## What the review of this step does (chain D, 24 December 2026)

This replaces any sentence above that lets the reviewer run nothing. The reviewer runs the tests of this step and tries to break them (takes the guard out, sees the test go red, puts it back), follows each new or changed function, procedure or operation to ALL its callers, and lists in the review what was run, with results, and which files were read. A second full `pnpm verify` is needed only when the review changed code. A review of sign-in, permissions, money or isolation that ran nothing is done again.

**Every form of this step (chain session, 24 December 2026, 12:02 UTC).** The builder tests it, the reviewer asks it again AND RUNS it, and both write the answers in their report:
1. Opened and saved without touching anything: what exactly is sent, and is it what the server does by itself for a record made without the form? (Read the server's own defaults, not the test's expectation.)
2. An edit saved untouched changes nothing: no field written, no default over a stored value, no empty over a limit, setting or filter.
3. Does the procedure read a missing or empty member as "none", "all" or "unlimited"? Then the form never sends or leaves out that member by accident (an empty choice is refused, not sent as "everybody").

**State kept on the client (order 387).** What a screen keeps in the browser is never served to another staff member in the same browser: keyed by the signed-in user's id, or dropped when that id changes; nothing in localStorage. The gap of the shared query cache is not ours: do not repair it.

**Browser time (S10c's second review, 25 December).** The staff journey takes 47 to 48.5 s of its 52 on this container: this step adds no page load and no new state to it. Reads go through `standsStill` in `e2e/care-pages.ts`. The closed tab, the links and the refusals are proven in the component tests; the journey only looks at what already stands on `/alerts` when it is there. Do not touch `apps/admin/src/routes/plans/page.tsx` and `routes/credits/month.tsx` (TUI08 repaired both).
