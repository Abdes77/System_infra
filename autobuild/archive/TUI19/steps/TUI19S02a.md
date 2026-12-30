# TUI19S02a · The confirmation that names customers, and the faked staff API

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
Every `fc.assert` is awaited or returned, else the test cannot fail (board order 118). `git grep -nE '(^|[^.[:alnum:]_])fc\.assert\(' -- apps/admin apps/client apps/workspace packages/blocks packages/blocks-staff packages/i18n e2e tools` lists them: each stands behind `await` or `return`, or is the whole body of an arrow function. One that floats is repaired, and the report says whether its property then holds.
Write under "For the chain session:" of your review: `apps/admin/src/views/page-parts.tsx is in commit <hash>`, the hash from `git log -1 --format=%H -- apps/admin/src/views/page-parts.tsx` (the gate commits the step before your review), and whether you changed the file after it.

The checks of this step:
- `pnpm test --project browser apps/admin/test/page-parts.test.tsx apps/admin/test/care-confirm.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`

**At the same time:** split slow commands into parts that do not depend on each other and start them together in one tool call, as far as 4 CPUs, 15 GB and the shared database bear it without unreliable results. Typecheck, lint and tests of `apps/*`, `packages/ui`, `packages/i18n`, `packages/blocks*` (no database) may run beside each other.
One after the other: two runs on the databases `erp_test*` (`packages/server*`, `packages/db`, `pnpm verify`, `kpi:*`), two browser runs, and any two of `--only check`, `bundle:report`, a browser run (they share `apps/client/dist`). Other worktrees build too: `flock /tmp/erp-test.lock` before database runs, `flock /tmp/erp-e2e.lock` before browser runs. Your own check and measuring scripts end within about a minute, unless a reliable reading needs longer. Every test and check still runs as often as before, the slow ones too.

**Rules that hold in every step:** git only to read, never `autobuild/ab.mjs`, never `playwright install`, every server you start is stopped. No limit raised, nothing skipped, retried or loosened. A server procedure proven missing: `STATUS: BLOCKED` with the proof, not built.
The sentences of SPEC "Decisions" marked (S02a) go to the end of `docs/DECISIONS.md` as they stand; other defaults you take get a line each. After a change of the catalog: `pnpm i18n:test-language`.
Report: `autobuild/reports/TUI19S02a.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`, at its end `## Closing block` with `Deviations:`, `Plan changes needed:`, `Browser seconds:` (as the check printed them, or "none") and `For the chain session:`; "none" where there is nothing. Later steps read only this block.

## Outcome

No confirmation of this track can lose the customer's name, every later step tests its page against one faked staff API, and what is weak in TUI08's page parts is known before eight pages stand on them.

## Read

- autobuild/SPEC.md: section 4 ("Parts of the pages"), section 6, QU19.13, QU19.16
- apps/admin/src/views/page-parts.tsx, apps/admin/test/{page-parts.test.tsx,staff-page.tsx}, `admin.pageParts` (commit 442d25f13, merged before this step)
- apps/admin/test/page-data.test.tsx lines 1 to 80: `CALLS`, `fakeApi`, the `vi.mock` of `@orpc/client` (the pattern of the support file)
- where the wrapper is used: autobuild/steps/TUI19S06.md, TUI19S08.md, TUI19S09.md ("Interfaces")

## Owns

- apps/admin/src/views/care/confirm.tsx, apps/admin/test/{care-support.tsx,care-confirm.test.tsx}, `admin.care`
- in apps/admin/src/views/page-parts.tsx only the additions named under "Interfaces"
- lines at the end of docs/DECISIONS.md; packages/i18n/locales/ar-XB.json only through `pnpm i18n:test-language`

## Do not change

- Every page, route and menu entry of the console.
- `page-parts.test.tsx` and `staff-page.tsx`: they pass unchanged. If `page-parts.tsx` is not in the tree, the merge is missing: `STATUS: BLOCKED`, never write or copy it.
- TUI08's files `apps/admin/src/views/page-parts.tsx` (its exports: SPEC section 4) and `e2e/plan-pages.ts`: used, not copied. Beyond what stands under "Interfaces", changed only by adding, only with a test that fails without it, and named with its reason under "For the chain session:".
- What the step's `protect` list in autobuild/plan.json holds; other steps' files (SPEC section 7); under `autobuild/` nothing but your report.

## Interfaces

- What stands (`page-parts.tsx`) is listed in SPEC section 4 with its real props. Build nothing of it again.
- **Additions to `page-parts.tsx`**, each optional, so that no caller of TUI08 changes: (1) `ConfirmDialog` takes `children?` (drawn between text and reason), `confirmDisabled?` and `destructive?` (the button as `destructive`): TUI19S09 needs a typed subdomain and two boxes, TUI19S06 a reason of at most 200 characters, and today only its own reason of 1 to 500 can hold the button back; (2) `export` before `TOUCH`: the customer page, the customer list and "Upgrades" are no `StaffPage` and need the same 44 px (S03, S04, S05a). An addition that turns out not to be needed is left out. Nothing about customers goes in there.
- `ConfirmCare({ open, onClose, title, subject, names?, more?, reason?: { label, min, max }, children?, confirm, cancel?, confirmDisabled?, destructive?, busy, problem?, onConfirm(reason) })` in `care/confirm.tsx` draws `ConfirmDialog`: `subject`, up to ten `names`, "and N more", and with `reason` its own `Field` with `min` and `max`. `ConfirmDialog` sets `text` in a `<p>`, so names are no list element in there; they go into `children`. What was typed is empty at each opening. `onConfirm` is called once per question, by a guard of its own that opens again when `busy` ends or a `problem` comes: `busy` of a query comes a turn later, and two clicks before that would both go through `ConfirmDialog`.
- `care-support.tsx` adds what `staff-page.tsx` lacks and passes its helpers on, it copies none of them (`mount`, `settle`, `tx`, `dialog`, `button`, `field`, `type`, `click`, `press`, `tabTo`, `refusalAt`, `refusal`): `staffApi(answers)`, the fake behind `createORPCClient`, with the calls counted by name and their inputs kept, an answer that fails (`refusal`), one that waits for a gate, and `staff.me` with the permissions the test names; `renderStaff(address)`, the real router with the app's own `queryClient` inside `mount`. A view alone is drawn by `mount`, without any API. `vi.mock` stands in each test file, one line. No later step writes another fake.

## Done when

- `pnpm verify` was run as the gate note says, and its one line stands in the report
- `page-parts.test.tsx` passes unchanged; each addition to `page-parts.tsx` has a test in `care-confirm.test.tsx` that fails without it
- tests of `ConfirmCare`: subject and names stay visible (this test fails if a merge drops them), 0, 10 and 250 customers, a reason too short and too long, a second opening is empty, busy, a problem, confirm called once by two clicks in one turn
- a test of `care-support.tsx` itself: a page of the console by its address, a counted call, a failing one, one behind the gate
- under "For the chain session:" every changed line of `page-parts.tsx` and why, or "page-parts.tsx: unchanged"

**Reviewer:** commit 442d25f13 had no independent review and no full verify when it was merged. Read `git show 442d25f13` too (page parts, their test, `staff-page.tsx`, `e2e/plan-pages.ts`; focus, keyboard, `stale`, a second click on Save or Confirm before `busy` is drawn, what a test does not prove) and write each problem with file and line under "For the chain session:". Do not rewrite these files: TUI08 owns them. A problem that makes a page of this track wrong stands first and says which step it hits.

## Out of scope

- A page (TUI19S02b). A browser test, `e2e/plan-pages.ts` (S02b). Everything `page-parts.tsx` already does.
