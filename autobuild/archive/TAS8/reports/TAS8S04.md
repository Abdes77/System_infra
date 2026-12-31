STATUS: DONE

# TAS8S04: Rows, first half: `ai` to `knowledge`

All 94 procedures of the 20 groups have a row. There is one new file per group in `packages/server/src/assistant/rules/`, the imports in `rules/index.ts`, and a title for every row that is not `never` in both catalogs, with `ar-XB.json` regenerated.

## Rows per group

| Group | rows | read | write | always | never |
| --- | --- | --- | --- | --- | --- |
| ai | 1 | 0 | 0 | 0 | 1 |
| aiBuilder | 1 | 0 | 0 | 0 | 1 |
| billing | 6 | 3 | 0 | 0 | 3 |
| branding | 1 | 0 | 0 | 0 | 1 |
| builder | 7 | 1 | 0 | 4 | 2 |
| changes | 1 | 0 | 0 | 0 | 1 |
| config | 1 | 0 | 0 | 0 | 1 |
| connections | 9 | 4 | 0 | 2 | 3 |
| design | 2 | 1 | 0 | 1 | 0 |
| device | 3 | 0 | 0 | 0 | 3 |
| domains | 4 | 1 | 0 | 3 | 0 |
| emailDomains | 4 | 1 | 0 | 3 | 0 |
| emailLog | 1 | 1 | 0 | 0 | 0 |
| emailSenders | 4 | 1 | 0 | 3 | 0 |
| emailSettings | 3 | 1 | 0 | 2 | 0 |
| emailSuppressions | 2 | 1 | 0 | 1 | 0 |
| files | 5 | 2 | 0 | 0 | 3 |
| formulas | 5 | 4 | 0 | 1 | 0 |
| inbox | 24 | 8 | 1 | 13 | 2 |
| knowledge | 10 | 3 | 0 | 7 | 0 |

Total: 94 rows. The classes are those of the brief's table. No `read` output was found to hold a secret or a link that works by itself.

`grounds` of the `read` rows:
- Records named: `files.info`, `inbox.conversations.list`, `inbox.conversations.get`, `inbox.leads.list`.
- `overflow`: `connections.calls`, `emailLog.list`, `inbox.messages.list`, `inbox.leads.timeline`.
- `none`: all others.

## Done when

- `node tools/checks/assistant-actions.mjs . --only-groups=ai,...,knowledge` (all 20 groups): `assistant-actions ok: 94 procedures have a row`, exit 0.
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: `Test Files 4 passed (4)`, `Tests 58 passed (58)`.
- One line per group: the table above.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0 (warnings and infos only). `--only check`: exit 0, `selftest ok: 203 fixtures of 37 checks`.
- Full `pnpm verify`, once, output in `.tmp/verify-TAS8S04.log`: `Tests 62315 passed | 48 skipped`, `verify: ok`.

Verify: exit 0 in 1684 s

## Tests added

`packages/server/test/assistant/rules.test.ts` has two new cases for the grounds of the new rows: the rows that name records, and the rows that are `overflow`.

## Reuse (builder rule 15)

Used what TAS8S03 built: `defineRules`, the helpers of `rules/grounds.ts` (no new helper), the check `assistant-actions`, and the catalog tests. No package search was made, because this is platform-specific code. No screen was built, so there is nothing for `autobuild/UI_DEFERRED.md`.

## Decisions

Two lines in `docs/DECISIONS.md`, for the choice of `repeat`, the `overflow` rows and the pages of `never` rows.

Deviations: none from the brief. One addition outside "Owns": the two test cases in `rules.test.ts` (rule 4).

Skipped: none.
