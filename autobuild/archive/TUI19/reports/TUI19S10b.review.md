# Review of TUI19S10b

Verify: exit 0

Log read: no red case is an assertion

The full run covers my changes and took 2177 s: 90930 tests passed, 63 skipped (log `.tmp/TUI19S10b-review-verify.log`). Directly before it, under the lock and with no test or server running, `erp_test` was dropped and `pnpm db:setup` and `pnpm db:migrate` ran. Nothing was changed after it began, except this report. In the builder's log the one red case is "Test timed out in 5000ms" in `packages/server/test/csv/import-version.test.ts`; the file passed in my run.

## Found and repaired

1. **Medium: the repaired question before a restore was still untrue for an erased person who has an account.** It said "Whoever still has an account gets their access back". The server gives nobody of `excludedUsers` (the erased persons) their access back, also when the account exists (`planTenantAccess` in `packages/server-admin/src/auth/tenant-restore.ts`; `docs/design/part-38.md` 2.10). It now says: "Whoever still has an account and was not erased gets their access back. An erased person or a deleted account never comes back." The form for one person says the same, and both now agree with the help at the box. Changed: `en.json`, `ar-XB.json` through `pnpm i18n:test-language`, the comment in `start-view.tsx`, one expectation and one new test in `tenant-restore-run.test.tsx`, the pictures `restore-start-desktop.jpg` and `restore-start-phone.jpg`, one line in `docs/DECISIONS.md`.
2. **Low: the repaired title of the customer list had no test.** `tenants-health.test.tsx` now holds that it carries the slot and can take the focus.

No frozen contract file was changed, by the step or by me. None of the paths the builder may not change was changed by me. `autobuild/state.json` was modified before I began; I did not touch it. The step's range also holds the chain's own commit f1e2d554b (SPEC, plan, brief of S10c, hand-over file).

## The repair the orchestrator asked for (`People`)

- With the box ticked nobody stands under "Get access back" any more. The heading "Members then, not now" is true for removed, deleted and erased people, and so is the sentence after repair 1.
- Without the box it stays "Stay removed". The report of a finished restore uses the server's own lists and stays exact.
- Names come only from `tenant.members`, today's members. Every other id is "a former member"; with the id drawn in its place three tests go red.

## The forms, asked again and run

No form is new. The tests of `tenant-restore.test.tsx` and `tenant-restore-run.test.tsx` were run, and the start was driven in Chromium.

| | Preview form | Start of a restore |
| --- | --- | --- |
| 1. Sent untouched | Nothing is sent | The button is off. With only the subdomain typed both boxes go as `false`, which `requestRun` in `engine.ts` takes for a missing one (`=== true`) |
| 2. Edit saved untouched | Edits no stored record | Edits no stored record |
| 3. Missing or empty member | An empty reason or moment is not sent | An empty subdomain never equals the customer's and is refused; a missing box means "no" |

State kept on the client: the step adds none, so there was nothing to try as a second staff member.

"Close with a note" is rightly not built: `alerts.resolve` is not in the staff contract of this branch.

## What was run

| Command | Result |
| --- | --- |
| Five test files of the step, before my changes | 232 passed |
| `apps/admin/test` and `packages/i18n`, after them | 620 passed |
| `staff-care.spec.ts --repeat-each=3` | 3 passed: 45.0, 42.7, 44.7 s |
| The first check of the brief (with `admin.spec.ts` and `e2e/admin`) | 44 passed |
| `seconds 52` | "Browser seconds: 44.9 (at most 52)" |
| `scans`, eleven names | "11 states scanned" |
| The full run with `CARE_FULL=1`, alone on a fresh database | 1 passed, 1.6 min |
| `scans`, twelve names of the full run | "12 states scanned" |
| `pictures 2600` | "24 pictures, 1951.22 kB" |
| `lazy`, ten marks | "10 marks outside the first load"; 56 files, 477.71 kB gzip |
| `--only typecheck`, `--only lint`, `--only check` | exit 0 each |

After the last run, and after a run that I broke on purpose while a restore was open, `erp_e2e` held no restore run, health row or usage row. After the broken run I also looked for restore overrides, alerts and active customers: only the three seeded customers were left. The break was taken out again.

I took all pictures anew with `CARE_PICTURES=1` and kept only the two whose text changed; the builder's others were put back. I looked at six of the new ones: `restore-start` on both, `restore-run-desktop`, `tenants-phone`, `health-phone`, `restore-phone`. No cut text, nothing overlapping. On a phone the question scrolls in itself.

## Guards taken out to see the tests go red

Each was put back.

| Taken out | Red |
| --- | --- |
| "Members then, not now" (back to "Get access back") | 3 |
| the box in `People` (always "Stay removed") | 3 |
| "a former member" (the id instead) | 3 |
| `membersMayReturn` in the report's list | 3 |
| a disabled button counted as gone | 2 |
| a disabled button with the focus counted as nowhere | 2 |
| `keepFocus` on the customer list | 1 |
| `tabIndex` of the customer list | 1 |
| the title's `tabIndex` | 1 |
| the new sentence of the payment alert | 1 |
| repair 1, the form for one person | 1 |

## Followed to their callers

- `useKeepFocus`: alerts (page and row), waves list, one upgrade (page, targets, control), change sets through `LoadMore`, the restore tab, the run, past runs, the customer list. A search for `disabled` in the care, alerts, waves and change-set folders finds one real use, in the dialog of taking back; the others are `aria-disabled` and keep the focus.
- `RestoreReport`: the run's report and the question of the start. The server never sends `membersMayReturn`, so only the question shows it.
- The page title of the customer list: `useKeepFocus`, `page-parts.tsx` and `picture` look for this slot.
- `restoreStateOf`, `typedAs`, `dayAgo`, `seedHealth`, `removeHealth`, `seedRestores`, `seedRunningRestore`, `removeRestores`: used by this spec only (`dayAgo` also inside `e2e/db.ts`).
- Every `page.`, `locator.` and `expect(locator)` statement of the changed `e2e/` files is awaited; the two without the word stand in an awaited `Promise.all`. No `fc.assert` floats.
- Nothing was copied, so `THIRD_PARTY.md` needs no row.

Read: the brief, SPEC section 8, the whole diff except the pictures I did not open, `start-view.tsx`, `report-view.tsx`, `run/index.tsx`, `past-view.tsx`, `keep-focus.tsx`, `views/tenants/list.tsx`, `auth/tenant-restore.ts`, `restore/access.ts`, the hooks of `restore/replay.ts`, `requestRun` in `restore/engine.ts`, `e2e/care-pages.ts`, the new parts of `e2e/db.ts` and of the spec.

## Seen, not changed

- A preview is up to 24 hours old. Somebody who became a member again since then stands by name under "Members then, not now" (or "Stay removed"). It is a member of today, so no name leaks, but the heading is then out of date. The real run decides by the state at that time.
- "Role goes up" with the box ticked has the same gap in theory: a member of today who is in `excludedUsers` keeps the lower role. No provider is registered outside the tests yet (T12I builds it), and an erased person is normally no member.
- The journey compares calendar days (UTC) that it works out more than once. A run that crosses midnight between writing the health rows and reading them, a few seconds a day, can fail.
