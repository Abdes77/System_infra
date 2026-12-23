# TUI19S02a · Page parts shared with TUI08, the confirmation that names customers, the faked staff API

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Depends on: TUI19S01.
Requirements: QU19.13, QU19.15, QU19.16.

## Gate note

The gate does not run `pnpm verify` itself (`autobuild/CHAIN_C.md`, difference 8). It runs the checks below, `--only typecheck`, `--only lint`, `--only check` of `node tools/verify.mjs`, and holds the verify line of your report against the log and the test record of the run. You run the full verify **once**, last, when the step's own tests pass; it takes up to 50 minutes on a loaded machine. Code changed after it began: it does not count, run it again.

1. `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S02a)"` (log `.tmp/TUI19S02a-verify.log`, record `.tmp/TUI19S02a-vitest.json`)
2. Repeat until it prints `exit <code> in <n> s`: `for i in $(seq 1 17); do tail -n 1 .tmp/TUI19S02a-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUI19S02a-verify.log`
3. `exit 0`: exactly one line `Verify: exit 0`. `exit 1` counts only when nothing but tests is red and every red case is a **time limit of the test runner**. Run each such file alone, three times (`pnpm test <file>`). Passes 3 of 3, or its cause is known: `Verify: exit 1, time limits under load only: <path>, <path>` with every red file by its whole path and nothing behind it,
   and per file one line in `docs/DECISIONS.md`: `- TUI19S02a: <path> hit its time limit under load, 3 of 3 alone.` or `- TUI19S02a: <path>, known cause: <cause>.`
   Red under load before (TUI08's baseline): `packages/server/test/inbox/send/window.test.ts` (5 s limit), `packages/permissions/test/matrix/delegation.test.ts`, `packages/ads-wire-tiktok/test/harden/answers.test.ts`.
   A red assertion never passes, also when it is about a duration (`packages/ads-wire-tiktok/test/harden/files.test.ts`: "less than a second"): repair what this step caused; what it did not cause: verify once more on a quieter machine, and if it stays, `STATUS: BLOCKED` with the proof.

**Reviewer:** if the build's line is the `exit 1` form, read the log and write `Log read: no red case is an assertion`. If you changed code (anything but `autobuild/`, `docs/`, `*.md`), run the full verify again with `eval "$(node autobuild/steps/tui19-checks.mjs start TUI19S02a review)"` (log `.tmp/TUI19S02a-review-verify.log`) and write your own `Verify:` line after the same rules. Changed no code: no second verify.

The checks of this step:
- `pnpm test --project browser apps/admin/test/page-parts.test.tsx apps/admin/test/care-confirm.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S02a) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S02a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

Every staff page of this track and of TUI08 has one frame, one drawer and one confirmation, and no confirmation can lose the customer's name.

## Read

- autobuild/SPEC.md: section 4 ("Parts of the pages"), section 6, QU19.13, QU19.16
- `git fetch origin claude/final-build-tui08`, then `git show origin/claude/final-build-tui08:apps/admin/src/views/page-parts.tsx` and `:autobuild/steps/TUI08S04.md` ("Interfaces")
- apps/admin/src/routes/credits/page.tsx (only its no-permission pattern); `EmptyState` in apps/admin/src/views/shell.tsx near line 119; apps/admin/src/routes/operations/toast.tsx
- apps/admin/test/page-data.test.tsx: `CALLS`, `ANSWERS`, `fakeApi` (the pattern of the support file)

## Owns

- apps/admin/src/views/page-parts.tsx, apps/admin/test/page-parts.test.tsx, `admin.pageParts` (TUI08S04's files: see Interfaces)
- apps/admin/src/views/care/confirm.tsx, apps/admin/test/{care-support.tsx,care-confirm.test.tsx}, `admin.care`
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- Every page, route and menu entry of the console.
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- If TUI08's branch has `page-parts.tsx`: take file, test and catalog object unchanged, with their commit in the report. If not: write them at these paths with exactly the signatures of TUI08S04: `StaffPage({ title, intro, action?, permission, children })`, `PageState`, `FormDrawer({ open, title, onSubmit, busy, problem, children })`, `ConfirmDialog` (optional reason, 1 to 500 characters), `TableBox`, `issueText(ns, error)`, with the 44 px classes below `md`.
- The one addition allowed to that file: `ConfirmDialog` takes the optional props `children` and `confirmDisabled`. Nothing about customers goes in there.
- `ConfirmCare` of `care/confirm.tsx`: the props of SPEC section 4. It shows `subject`, up to ten `names`, "and N more", and its own reason field with `min` and `max` when `reason` is given; the button waits for a valid reason; `problem` is a `role="alert"` tied to the dialog.
- `care-support.tsx`: `staffApi(answers)` with the calls counted by name, an answer that fails, one that waits for a gate; `renderStaff(ui | address)` with router, query client, `staff.me` and catalog; `tx(key, values?)`. It is the only fake of the staff API the later steps use.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- tests of the page parts: focus into and out of the drawer, the whole form by keyboard, Escape with typed work, the main button as the only primary one, no permission, loading, error with "Try again", empty
- tests of `ConfirmCare`: subject and names stay visible (this test fails if a merge drops them), 0, 10 and 250 customers, a reason too short and too long, busy, a problem, confirm called once by a double click
- the report says which of the two ways was taken and gives the commit looked at

## Out of scope

- A page (TUI19S02b). A browser test. `e2e/plan-pages.ts` (S02b).
