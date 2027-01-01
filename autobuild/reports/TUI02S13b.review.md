Verify: GitHub

Whole run owed: TUI02S13c

## Found and changed

1. **Minor: the audit log showed raw ids for two field types.** In the changes of a record, a value of a field of the type "Legal entity" or "Files" stood as its id, while a reference and a unit read "A linked item". The list in `AuditDetail.tsx` named `file` and `image`, which are no field types, and lacked `legalEntity` and `attachment`. Both now read "A linked item". The list is typed with the field types of the configuration, so a name that does not exist no longer compiles. Nobody saw more than the server allows them: the server cuts the hidden fields before this.
   Test: `apps/client/test/audit-page.test.tsx`, "show a unit, a legal entity and files as linked items, never by their ids"; it failed before the repair.

## Read, nothing found

- This step's diff in full: the page of the networks after a lost right, the empty state of the audit log, the words, the select, `e2e/access-closed.spec.ts` and the waits in `e2e/access-rules.spec.ts`.
- The staff part of S13a in full, as the brief asks: the default and the key of "Roles per user" come from `@erp/permissions` through `@erp/config`, and an override of 0 counts.
- Of the rest of the first part: `access-explain.ts`, `access-viewers.ts`, `procedures/access.ts`, `config-edit-rules.ts`, the contract, the shell entries, the members page, the version history, the refusals in `Builder.tsx`, the runtime and the CSV and PDF rights, and the catalog `access`.
- Three pictures were looked at: the audit log at both sizes and the network page at 1440 px.

## Checks run

- vitest, the two page tests and the two builder tests of this step: 4 files, 113 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.
- `node autobuild/steps/tui02-checks.mjs absent`: passed, before the repair.

## Not checked

- No browser test was run. The repair changes the text of two field types in an open detail, which no browser test looks at; `e2e/audit-log.spec.ts` and `e2e/a11y/access.spec.ts` open details and are covered by the whole run.
- `bundle:report` and the shell limit were not measured again. The changed file belongs to a page that is loaded on demand.
- Of the role, condition and field editors only the diff's file list and this step's tests were read; TUI02S13c reads them in full.

## Review items

- An amount of money in the changes of a record is shown as its stored value (nested values as text, as the brief of S14 says), not as an amount with its currency.

No frozen contract file was changed by this step or by this review.
