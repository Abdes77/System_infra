STATUS: DONE

# TAS8S05: Rows, second half: `limits` to `workflowHooks`; the check goes live

The 98 procedures of the 21 groups have a row, so all 223 procedures of the contract have one. `assistant-actions` is in `tools/checks/index.json` right before `selftest`. There is one new file per group in `packages/server/src/assistant/rules/`, the imports in `rules/index.ts`, and a title for every row that is not `never` in both catalogs, with `ar-XB.json` regenerated.

## Rows per group

| Group | rows | read | write | always | never |
| --- | --- | --- | --- | --- | --- |
| limits | 1 | 1 | 0 | 0 | 0 |
| me | 1 | 1 | 0 | 0 | 0 |
| members | 5 | 1 | 0 | 4 | 0 |
| money | 12 | 5 | 0 | 7 | 0 |
| notifications | 8 | 3 | 3 | 2 | 0 |
| offline | 9 | 4 | 0 | 4 | 1 |
| org | 7 | 3 | 0 | 4 | 0 |
| people | 1 | 1 | 0 | 0 | 0 |
| portalDomains | 4 | 1 | 0 | 3 | 0 |
| portalSettings | 2 | 1 | 0 | 1 | 0 |
| portalUsers | 8 | 1 | 0 | 7 | 0 |
| print | 8 | 5 | 2 | 0 | 1 |
| push | 2 | 0 | 0 | 0 | 2 |
| reports | 1 | 0 | 1 | 0 | 0 |
| schedule | 9 | 3 | 0 | 6 | 0 |
| settings | 3 | 1 | 0 | 2 | 0 |
| signin | 7 | 0 | 0 | 0 | 7 |
| signup | 3 | 0 | 0 | 0 | 3 |
| staffAccess | 1 | 1 | 0 | 0 | 0 |
| tenants | 2 | 0 | 0 | 0 | 2 |
| workflowHooks | 4 | 1 | 0 | 1 | 2 |

Total: 98 rows. The classes are those of the brief's table. No `read` output was found to hold a secret or a link that works by itself.

`grounds` of the `read` rows:
- Records named: `notifications.list`, `portalUsers.list` (the linked record, also when its label is hidden), `schedule.bookings.upcoming`.
- `overflow`: `print.preview`, `print.emailPreview`, `schedule.slots`, `offline.policy`, `offline.settingsGet` (a working set's filter can hold a record's id).
- `none`: all others.

## Done when

- `node tools/checks/assistant-actions.mjs`: `assistant-actions ok: 223 procedures have a row`, exit 0. `tools/checks/index.json` names it, and `pnpm check` lists it.
- `pnpm check:selftest` on its own: `selftest ok: 205 fixtures of 38 checks`, exit 0.

Selftest: 44.9 s

- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: `Test Files 4 passed (4)`, `Tests 62 passed (62)`.
- One line per group: the table above.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- One full `pnpm verify` (run as `node tools/verify.mjs`), in the background, output in `.tmp/verify-TAS8S05.log`: `verify: ok`.

Verify: exit 0 in 1457 s

## Tests added

In `packages/server/test/assistant/rules.test.ts`: two cases for the grounds of the new rows (the rows that name records, the rows that are `overflow`), and the new `once` rows added to the existing list of rows that are never repeated.

## Reuse (builder rule 15)

Used what TAS8S03 built: `defineRules`, the helpers of `rules/grounds.ts` (no new helper), the check `assistant-actions` and the catalog tests. No package search was made, because this is platform-specific code. No screen was built, so there is nothing for `autobuild/UI_DEFERRED.md`.

## Decisions

Two lines in `docs/DECISIONS.md`: the `overflow` rows, and the choice of `repeat` and of pages for `never` rows.

Deviations: none from the brief. One addition outside "Owns": the test cases in `rules.test.ts` (rule 4). The words lists of the `money` rows say `business`, because the check `no-crm-code` refuses the other word in platform code.

Skipped: none.
