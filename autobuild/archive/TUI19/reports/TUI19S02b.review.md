# TUI19S02b · review

Verify: exit 0

(Second full run of the review: log `.tmp/TUI19S02b-review-verify.log`, `exit 0 in 1580 s`, 1,802 test files and 72,775 tests passed. It began at 00:31:32 UTC on 24 December; the last change of code was at 23:58:09 UTC on 23 December. The first full run of the review was red with two cases, see "For the chain session".)

## Found and repaired

1. **The focus went to the wrong alert (medium; QU19.14, keyboard and screen reader).** With one alert opened by a click or by the keyboard, opening another one put the focus back on the first. The page remembered only the last clicked alert; until the address had changed, the alert before was still drawn open, counted as "opened by the address" and took the focus. `alerts-view.tsx` now remembers every alert that was clicked.
   Test: "leaves the focus at the alert that is opened while another one is open". It failed before the change.
2. **A second "Acknowledge" was sent while the list was read again (low).** After the first answer the button still stood there, marked `aria-disabled`, but a click on it sent the call once more. The server keeps the first acknowledgement, but writes a staff audit row for each call. `page.tsx` now holds clicks back until the list has been read again.
   Test: "sends no second call while the list is read again after the first". It failed before the change.
3. **A text that was not true (low).** "Not found, neither among the open alerts nor among the latest of all": the server sorts by severity first, so the five pages are not the latest ones. Now: "The alert of the link was not found. At most 500 alerts are looked through, the open ones first." `ar-XB.json` came from `pnpm i18n:test-language`.

Changed files: `apps/admin/src/routes/alerts/alerts-view.tsx`, `apps/admin/src/routes/alerts/page.tsx`, `apps/admin/test/alerts.test.tsx`, `packages/i18n/locales/en.json`, `packages/i18n/locales/ar-XB.json`.

## Checks run after the changes

- `pnpm test --project browser` with the four paths of the brief: 4 files, 80 tests passed.
- `node tools/verify.mjs --only typecheck` and `--only lint`: exit 0. `--only check` was not run by itself; it is part of the full run.
- `lazy alerts`: 1 mark outside the first load, 452.21 kB gzip. `views apps/admin/src/routes/alerts`: 1 view gets everything by props.
- `pnpm test:e2e e2e/a11y/staff-care.spec.ts`, alone: 1 passed. `Browser seconds: 5.1 (at most 7)`; `scans ... alerts`: 1 state; `pictures 300 alerts`: 2 pictures, 123.77 kB. I did not repeat `--repeat-each=3`; the build's report has it.

## Read, and nothing to change

- The rules, subjects and parameters the page links by, against `alert-rules.ts` and `rollouts/alert.ts`; the address in the mail against the route; the refusals against `procedures/fleet.ts`.
- Permissions: without `fleet.read` no call of `fleet`, `alerts` or `isolation`, without `tenants.read` none of `tenants`; support gets a sentence in place of the link to the waves.
- Board order 143: every `page.`, `locator.` and `expect(locator)` statement in the new spec, `care-pages.ts` and `scanTwice` is awaited. The `fc.assert` search lists nothing.
- The one line in `phoneFindings` that leaves out the header of the shared frame names that header alone; the page and its dialogs are measured as before.
- Both pictures: no cut text, nothing overlapping. My changes do not alter what they show.
- No file is copied from elsewhere, and the step changed no frozen contract file.

## For the chain session:

- e2e/plan-pages.ts is in commit 5524dc37f4734222c58a93a83d523076220d4eba. I did not change the file after it.
- **A test that goes red when a run crosses midnight UTC.** My first full run began at 23:59:11 UTC and ended with `exit 1 in 1885 s` (log kept as `.tmp/TUI19S02b-review-verify-first.log`). Two cases were red:
  - `packages/db/test/registry/sealed-path.test.ts`, case "5b. the change feed's heads and expiry and the dated parts' status and owner run reach b (TS6A merge of main)". This is an **assertion**, not a time limit: line 316 expects that `maintainDatedParts('b')` creates nothing, and it created `tenant_time.outbox_v2_d20270207` ("tenant.outbox_v2 from 2027-02-07 to 2027-02-08").
    Proven: the setup of the next run, at 00:31 UTC, created that same dated part in `erp_multi_a` and `erp_moved_tenant`; after it the file passed alone (once) and in the second full run, with no code changed in between. Not proven: I did not repeat the failure with a set clock.
    My conclusion: the parts were made by the migrations before midnight, and the new day needed one more. This step touches nothing in `packages/db`. The test is not repaired here; its owner should make it independent of the date changing during a run. Until then, a full run that crosses midnight UTC can be red here.
  - `tools/db/prune-test-tenants.test.ts`, case "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)": the runner's time limit of 120 s. It passed alone (once) and in the second full run. The cause is not known; the size of the local test database may play a part, which I did not measure.
- **A signed-out reader loses the link of the mail.** `/alerts?id=...` without a session leads to `/login`, and the sign-in always ends on `/tenants`; the mail's link has to be opened again. The console did this before the step, for every address, and `router.tsx`'s existing entries and `views/login.tsx` are not this step's. Worth a small step of its own.
- The build's lines on browser seconds, on TUI01's three controls and on `page-parts.tsx` stand as they are in `autobuild/reports/TUI19S02b.md`.
