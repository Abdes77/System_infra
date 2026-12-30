STATUS: DONE

# TUI19S02a · The confirmation that names customers, and the faked staff API

Built:
- `apps/admin/src/views/care/confirm.tsx`: `ConfirmCare`, with the props of the brief.
- `apps/admin/test/care-support.tsx`: `staffApi`, `renderStaff`, `orpcMock`, `gate`, `after`; it passes on the helpers of `staff-page.tsx`.
- `apps/admin/test/care-confirm.test.tsx`: 21 tests.
- The catalog object `admin.care`; `ar-XB.json` through `pnpm i18n:test-language`.
- The additions to `page-parts.tsx` (listed in the closing block), and two lines in `docs/DECISIONS.md`. No sentence of SPEC "Decisions" is marked (S02a).

## Done when

1. Full verify, run once as the gate note says, after the last code change (log `.tmp/TUI19S02a-verify.log`, `exit 0 in 1629 s`; 1801 test files passed, 27 skipped; 72721 tests passed, 50 skipped):

Verify: exit 0

2. `page-parts.test.tsx` passes unchanged, and each addition has a test that fails without it.
   - `pnpm test --project browser apps/admin/test/page-parts.test.tsx apps/admin/test/care-confirm.test.tsx apps/admin/src/views/shell.test.tsx apps/admin/test/page-data.test.tsx packages/i18n`: `Test Files 5 passed (5)`, `Tests 71 passed (71)`. `page-parts.test.tsx` and `staff-page.tsx` are not changed (`git status`).
   - With `page-parts.tsx` put back to HEAD for one run of `care-confirm.test.tsx`: `12 failed | 9 passed`. Among the failed are "draws children between the text and the reason", "holds the answer back with confirmDisabled", "draws the answer as destructive" and "gives the pages that are no StaffPage the same 44 px". The file was then restored.

3. Tests of `ConfirmCare` (same run, all passed): subject and names stay visible; 0, 10 and 250 customers; `more` added to names beyond ten; a reason too short and too long; a second opening is empty; busy; a problem; two clicks in one turn call `onConfirm` once.

4. Tests of `care-support.tsx` (same run): a page by its address with a counted call; inputs kept and a fresh cache on the next page; a failing call; `UNAUTHENTICATED` leading to `/login`; an answer behind a gate.

5. The closing block lists every change of `page-parts.tsx`.

Also run: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each exit 0. The two test files and `care-support.tsx` were type-checked once with a temporary tsconfig (no output; the file is removed again), because the app's `tsconfig.json` leaves `test/` out. The `fc.assert` grep of the gate note lists nothing.

## Closing block

Deviations:
- `staffApi(answers, permissions = ['tenants.read'])`: the permissions of `staff.me` are a second argument.
- No browser or accessibility run: the brief leaves the browser test to S02b.

Plan changes needed:
- none

Browser seconds: none

For the chain session:
- `apps/admin/src/views/page-parts.tsx`, additions only:
  - `const TOUCH` is now `export const TOUCH` (S03, S04 and S05a need the 44 px on pages that are no `StaffPage`).
  - `ConfirmDialog` takes `children?`, drawn after the header and before the reason (S09's typed subdomain and boxes, and the names and reason of `ConfirmCare`).
  - `ConfirmDialog` takes `confirmDisabled?`; the answer is `disabled={!ready || confirmDisabled}` (S06's reason of 200 characters, S09's subdomain).
  - `ConfirmDialog` takes `destructive?`; the answer button has `variant={destructive ? 'destructive' : 'default'}` (S09).
  - `ConfirmBody`, its private part, receives `confirmDisabled` and `destructive`; the comment above `ConfirmDialog` names the three props.
- For S02b and S09, not proven here (no browser run): the shared `DialogContent` (`packages/ui/src/components/ui/dialog.tsx`) is centred with no maximum height and no scrolling. Ten names, a reason and S09's fields may be taller than a small phone screen, which would put the buttons out of reach. Look at it at phone width.
- For later tests: the fake is wired by one line, `vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);`. Call `staffApi` before `renderStaff`. A call without an answer fails. A test of an ended session must make `staff.me` refuse too, else the sign-in page leads back to `/tenants`.
