# Review of TUI02S13a

Verify: GitHub

Six problems found: one medium, five small. The five in the code are repaired; the sixth is a number in the report and changes nothing. No frozen contract file and no path under `protect` was changed, by the step or by this review.

## Settings, Network (TUI02S13)

Checked against the brief and against `signin-network.ts`, `signin-shared.ts` and `network.ts`: the entry and the gate, the three situations, what is sent (rows with text, the version, the reason), when the warning comes, every refusal and the place where it is shown, `NotFound`, the error page, the tests and the browser spec, the pictures.

1. **Small, wrong words on screen.** While the question "Remove the list?" (or "Load the new list?") closed, its dialog changed to "Apply this list? From the next minute on, people outside these networks cannot sign in…" until the closing animation ended. The dialog now keeps the words of what was asked. New case in `network-page.test.tsx`.
2. **Small, keyboard and screen reader.** After "Remove the list" (without the key, or in a support session) and after "Load the new list" the pressed button is gone and the focus was lost. It now goes to the card of the list. Two assertions added.

All three cases fail on the code before the repair.

Left as it is: "Save" with no list and no row asks the server and then says "The list is removed.". Nothing is stored or lost by it.

## Settings, Audit log (TUI02S14)

Checked: who is let in; the filters in the address and the days; each kind of "who"; the refused cursor (once, twice, another refusal); what the details show and what the export asks for, compared with `procedures/audit.ts`, `routes/audit-export.ts` and `store/audit-detail.ts` (page and file come from the same masked rows, and the page adds only names from `people.list` and field names from the reader's own configuration); that no value is drawn as markup.

3. **Medium, a "Done when" of the brief not met: actions without a text.** The brief asks for texts for the actions of support access, configuration, imports, files, exports, payments, sign-in and settings. Every action the server can write was listed from the source. Of support access only `staff_access.start` had a text; the 14 others, one for each way staff open a workspace, were shown as raw codes, so the filter "Only support staff" mostly listed codes like `staff_access.audit_read`. Also missing: `config.provision` and `config.upgrade`, `sso.link.confirm`, 5 of files, 5 of imports and 6 of import schedules, 3 of report exports, 3 of documents, 3 of payments, 7 of email domains and senders, 2 of comments. 51 texts added to `audit-words.ts` and `en.json`, `ar-XB.json` generated; the list in `audit-words.test.ts` names the main ones.
4. **Small.** The objects `type` (of every `records.exported`) and `import_schedules` had no text. Added, with a case for `type`.
5. **Small.** A choice or link field that was emptied showed an empty cell in place of "Empty". Repaired, with a case.

Left as it is: codes of modules the brief does not name (inbox, workflows, knowledge, booking, the assistant's files and others) are shown as they are, as the brief says for a code without a text.

## Staff app, plan tab (TUI02S15)

Checked: `DEFAULTS`, `withDefaults`, `effective` and `planChanges` with 0, no value and a value that does not count: 0 holds as plan value and as override and is shown as 0; -1 and 1.5 leave 200, by the same rule as `rolesPerUserLimit`; no form without `plans.write`; the re-export in `@erp/config`; the added assertions of `overrides.spec.ts` (250 as override and as what holds, then 200 again) and the scan in `admin.spec.ts`. Nothing found, nothing changed.

## What the three share

`entries.test.ts`, `shell-of.ts`, `i18n.test.ts`, `access.spec.ts` (the list of `nordic` is emptied in `finally` and asserted), the catalogs, `docs/DECISIONS.md`: nothing found. The change of `procedures/signin.ts` and of `procedures/audit.ts` is the one entry and its import. `tui02-checks.mjs absent` passes. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

6. **Small, in the report only.** The builder's report counts the first load from main at 342.12 kB; the check counts from 341.95 kB, as `docs/DECISIONS.md` says. It is within the allowance either way.

## Run after the repairs

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test apps/client/test packages/server/test/shell packages/i18n/test/i18n.test.ts`: 126 files, 3458 tests passed.
- `PICTURES_DIR=.tmp/gate-pictures pnpm test:e2e e2e/network.spec.ts e2e/audit-log.spec.ts e2e/a11y/access.spec.ts`: 6 passed.
- `pnpm bundle:report` and `tui02-checks.mjs shell 3`: `shell 342.31 kB, at most 344.95 (main 341.95 + 3)`.
- Not run: the suites of the staff app, of which no file was changed. The stored pictures are the builder's; in those of the audit log the closed choice "What happened" may be a little narrower than it is now.
