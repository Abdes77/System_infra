STATUS: DONE

Verify: GitHub

The patches S13, S14 and S15 are applied in that order (no `--3way` needed) and proven on the joined code: `/settings/network` (QU02.9), `/settings/audit-log` (QU02.10) and the row "Roles per user" on the staff's plan tab (QU02.4). Each part was compared with its brief.

## Checks on the joined code

- `pnpm test apps/client/test packages/server/test/shell packages/i18n/test/i18n.test.ts`: `Test Files 126 passed (126)`, `Tests 3431 passed (3431)`.
- `pnpm test apps/admin/test packages/config`: `Test Files 134 passed (134)`, `Tests 3657 passed (3657)`.
- `PICTURES_DIR=.tmp/gate-pictures pnpm test:e2e e2e/network.spec.ts e2e/audit-log.spec.ts e2e/a11y/access.spec.ts`: `6 passed`.
- `PICTURES_DIR=.tmp/gate-pictures pnpm test:e2e e2e/admin/overrides.spec.ts e2e/a11y/admin.spec.ts`: `13 passed`.
- `node autobuild/steps/tui02-checks.mjs pictures network network-warning network-refused audit-log audit-log-export audit-log-empty plan-roles-per-user`: `14 pictures, 551 kB`. The stored ones were taken again on this code and each was looked at.
- `pnpm bundle:report && node autobuild/steps/tui02-checks.mjs shell 3`: `shell 342.33 kB, at most 345.12 (main 342.12 + 3)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

First load: 342.03 kB before the step, 342.33 kB after it. By part, from builds of an export of HEAD with the patches added one by one: S13 +0.14 kB (the sentence of the error page, the name of the namespace `access`, the route of the new file of `screens/`), S14 +0.15 kB (the route of its new file of `screens/`), S15 -0.01 kB (nothing). Both pages are chunks of their own (`settings.network-*.js` 3.61 kB, `settings.audit-log-*.js` 7.68 kB).

Browser seconds: network.spec.ts 4.5
Browser seconds: audit-log.spec.ts 30.2
Browser seconds: a11y/access.spec.ts 50.5
Browser seconds: admin/overrides.spec.ts 110.9
Browser seconds: a11y/admin.spec.ts 73.0

NOT FROM BLOCKS: /settings/network: a list with its own guard, version and warning, which the settings registry cannot hold; part 60 converts it
NOT FROM BLOCKS: /settings/audit-log: the block list reads records only; part 60 converts it (audit.entries)
NOT FROM BLOCKS: staff app, plan tab: coded before the rule, one row added; TBLK11 converts the staff app

## What the joining changed

- Catalog: several codes of the audit log had one wording, so two choices of a filter looked the same. Now "Kept file deleted" / "Infected or failed file removed"; "Member" / "User account"; "Workspace details" / "Workspace"; "Document request" / "Created file" / "Money document". `audit-words.test.ts` has a new case that each code of a group has a text of its own.
- Catalog: three keys nothing reads are gone (`access:audit.detail.name`, `.value`, `access:audit.problem.invalid_cursor`). `ar-XB.json` generated again.
- `docs/DECISIONS.md`: the six lines of the patches and the line of the joining.
- `audit.entries` and `viewProcedure` are still not in `packages/api-contract/src`, so the page reads `audit.list`.
- `git diff` of `procedures/signin.ts` and `procedures/audit.ts`: the one entry and its import, nothing else.

## Settings, Network (TUI02S13)

- Every "Done when" item: the cases are in `apps/client/test/network-page.test.tsx` (every state, situation and refusal; kept list by address; `NotFound` without key and list; no address; IPv6; 50 and 51 ranges; conflict with typed text; a sign-in grown old). `network.spec.ts` and the a11y test each assert that `nordic` has no list afterwards. Pictures, first load and `Verify: GitHub`: above.

Changed tests: `packages/i18n/test/i18n.test.ts` (namespace `access`); `packages/server/test/shell/entries.test.ts` (key `signin.network` and its rows); `apps/client/test/shell-of.ts` (the entry's row); `e2e/a11y/access.spec.ts` (one new test).

Deviations:
- `signin.account` is not read: it is of scope `app` and answers `NOT_FOUND` on a workspace host (`middleware/rpc.ts`). A sign-in grown old is shown from `SIGNIN_REQUIRED` at the save; what was typed stays. There is no notice before the save.
- With no address, "Save" is off while a row holds text, with a line that says how to save an empty list.

Review items:
- `docs/RUNBOOK.md`, "Network allow-lists (track T12F)", still says there is no screen for the workspace's admin; the step does not own that section.

## Settings, Audit log (TUI02S14)

- Every "Done when" item: `audit-page.test.tsx` (every kind of "who", days at summer time and ahead of UTC, 366 and 367 days, unknown action and object, details as list, null, deep, 10,000 characters and markup; the three cases of a refused cursor); `audit-words.test.ts` fails for a code without a text; browser specs, pictures, first load and `Verify: GitHub`: above.

Changed tests: `entries.test.ts` (key `audit.log` and its rows); `shell-of.ts` (the entry's row); `e2e/a11y/access.spec.ts` (one new test).

Deviations:
- A member without a name reads "A member" and cannot be picked in the person filter (`people.list` only, as the brief says).
- In the changes of a record a user's id is the person's name, and the id of a reference, unit or file reads "A linked item". Choice options show their label.
- The export counts its 366 days in milliseconds, as the server does.
- The browser spec sets the admin's name in the database and empties it again: a workspace host has no route that sets one.

Review items:
- Members who signed up by email have no name, so the log cannot tell them apart. `members.list` (same grant) holds their email; the brief names `people.list`.

## Staff app, plan tab (TUI02S15)

- Every "Done when" item: `apps/admin/test/plan-limits.test.tsx` (no value 200, plan value, override, override 0, plan value 0, -1 and 1.5 leave 200, no `plans.write`); browser specs and picture `plan-roles-per-user`: above.

Changed tests: none. Added: assertions in the first test of `e2e/admin/overrides.spec.ts`, a scan of the plan tab in `e2e/a11y/admin.spec.ts`.

Deviations:
- No text added: the row, its name, key and form were already on the tab (`admin:limitNames.roles_perUser`), so `admin:planTab.limitName.*` would have been a second copy.
- The tab takes key and default from the re-export of `@erp/config`. `apps/admin/src/routes/plans/limit-names.ts` (not owned) still writes 200 itself; `plans.test.tsx` compares it with the source.
- The picture is taken with a `resize` listener that brings the row into view.

Review items: none.

## The whole step

Existing code: the shell's registry and gate, `PageFrame`, `problem.ts`, `useReturnFocus`, `Dialog`, `Sheet` and `Table` of `@erp/ui`. Nothing was searched outside; nothing was copied.

A permission check refused one command of the first-load measurement (it removed files in a scratch copy through a shell variable). Nothing of it ran; the measurement used a fresh `git archive` export instead, which needs no removal. That export is still at `/tmp/claude-0/s/986051577608/scratchpad/s13a-head` (2.1 GB).

Skipped: none.
