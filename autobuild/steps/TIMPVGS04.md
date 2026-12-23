# TIMPVGS04 · The connector `google_sheets`, both feature keys, all labels

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-sheets-connector.test.ts"]}' > .tmp/google-ts-TIMPVGS04.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS04.json`

When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS04.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. If only tests outside the track fail, by time or load, run
`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `taskset -c 0-2 pnpm verify` (one CPU stays free), and name both runs. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer.** Rerun only what your own change touches. No change: no run. A change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

A connection to Google Sheets can be made, tested and called for reading, and nothing else. Both feature keys of the
track exist and are off; the labels of both connectors stand in the catalog.

## Read

- autobuild/SPEC.md Q40.246, Q40.250; docs/design/part-40-sources.md section 4 "In the connector file"
- autobuild/reports/TIMPVGS01.md "Google Sheets facts" and "Not confirmed"
- packages/server/src/connectors/types/pipedrive.ts (the pattern: `only`, `whole`, `POLICY`, `readAnswer`, the head), registry.ts;
  packages/server/test/intake/sources/pipedrive-connector.test.ts lines 1 to 140 (the pattern of the test)
- docs/HOWTO.md "Add a connector", "Add a feature key", "Add a source to read from" (points 2 and 5); fakes/google-sheets.ts (step TIMPVGS02)

## Owns

- packages/server/src/connectors/types/google.ts (new); one line `import './google.ts';` in types/index.ts
- packages/server/test/intake/sources/google-sheets-connector.test.ts (new)
- shared lists, own lines only: packages/config/src/features.ts; packages/api-contract/test/contract.test.ts (a line per
  key and the names in the test's title); packages/server/test/connectors/registry.test.ts (`KEYS`, `KEYS_WITH_OAUTH`); en.json
  and ar-XB.json in packages/i18n/locales (`pnpm i18n:test-language` makes the second); .env.example
- `- TIMPVGS04:` lines in docs/DECISIONS.md

## Do not change

TIMPV1's files; fakes/google.ts. The Sheets fake may get a repair named in the report under `Fake changes:`. `packages/server/src/testing.ts` and
`test/billing/support.ts` already leave out every `intake.` key and need no line.

## Interfaces

**Features** `intake.google_sheets`, `intake.google_contacts`; descriptions end with `off unless granted`.

**Entry.** `google_sheets`; `hosts.fixed`: `sheets.googleapis.com` first (the kit and `hostOf` take the first), `accounts.google.com`,
`oauth2.googleapis.com`; no settings, no secrets. `oauth`: `code`, `https://accounts.google.com/o/oauth2/v2/auth`,
`https://oauth2.googleapis.com/token`, `revokeUrl` `https://oauth2.googleapis.com/revoke`, the one scope
`https://www.googleapis.com/auth/spreadsheets.readonly`, `clientAuth: 'body'`, `extraParams` `access_type` `offline` and `prompt` `consent`,
`OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET` (both as empty lines in .env.example, with a comment: optional, one Google app
for Sheets and Contacts). Put what both entries share into constants, so that TIMPVGS05 only adds its entry.

**Operations.** Every request is a GET built from constants and checked inputs only. `authorization: Bearer {{secret:oauthAccessToken}}`, policy `{ timeoutMs: 6_000, maxResponseBytes: 4_194_304 }`, `output:
[]`, `read` through `readAnswer`. The address is `https://sheets.googleapis.com/v4/spreadsheets/<id>?<query>`; the query always has
`prettyPrint=false` and one of four constant masks. An unknown input is refused (`unknown_input`). If `ConnectorOperation` has a
member `sources` by now (track TIMPVH), every `import_*` sets `sources: ['import']`; today it has none. Its members `rows`, `raw` and `readError` stay unset: the runner hands no error detail on.

| Key | Inputs | Mask (`fields`) | Output |
| --- | --- | --- | --- |
| `import_spreadsheet` | `spreadsheet` | `spreadsheetId,properties(title,locale,timeZone),sheets(properties(sheetId,title,index,sheetType,hidden,gridProperties(rowCount,columnCount)))` | `{ title, locale, timeZone, tabs: [{ id, title, type, hidden, rows, columns }] }` |
| `import_heads` | `spreadsheet`, `tabs` | `sheets(properties(sheetId),data(rowData(values(formattedValue))))` | `{ heads: [{ id, filled }] }` |
| `import_page` | `spreadsheet`, `tab`, `columns`, `rows` | `sheets(properties(sheetId,gridProperties(rowCount,columnCount)),data(startRow,startColumn,rowData(values(effectiveValue,formattedValue,effectiveFormat(numberFormat(type,pattern))))))` | `{ id, rows, columns, blocks: [{ from, rows: [[cell or null]] }] }` |
| `check_access` | none | `spreadsheetId` | `{}` |

- `spreadsheet`: `^[A-Za-z0-9_-]{20,128}$`, else `invalid_spreadsheet`. `tab`: text of 1 to 1,000 characters without control characters, else
  `invalid_tab`. `columns`: whole, 1 to 500. `rows` (json): 1 to 3 items `{ from, to }`, whole, 1 <= from <= to <= 10,000,000, at most
  1,000 rows each, else `invalid_rows`. `tabs` (json): 1 to 20 items `{ tab, columns, to }`, `to` 1 to 20. Items with other members are refused.
- A range is written only here, one `ranges` per item, in order: `'<title, each ' doubled>'!A<from>:<column letters><to>`, put in with
  `URLSearchParams`. Letters: 1 is A, 26 Z, 27 AA, 500 SF. A title is always quoted, so `Data`, `A1`, `Q1!B2` and `it's` stay names.
- `check_access` asks for the constant id `erp-connection-test-no-such-sheet-0000000000`. With this scope Google has no call that
  names the account, so `test` is `{ operation: 'check_access', input: {}, ok: (s) => s === 404 || (s >= 200 && s < 300) }`: 404
  means that sign-in, scope and API work. Say in the file that this is not confirmed.
- `read`: a missing `properties` is `{}`; a missing `sheetId`, `startRow` or `startColumn` is 0. `from` is `startRow + 1`. Not a whole number of at least 0, a
  `startColumn` other than 0, not exactly one tab in `import_page`, or a list that is no list: throw, so that `readAnswer` gives
  `bad_answer`. A tab without `gridProperties` has `rows` and `columns` 0. An empty 204 or 304 is `{ empty: true }`, never an empty list: in the middle of a read the source makes it `bad_answer`.
- A cell of `blocks` is small: `{ v, f, t, p }`: `v` the text, number or boolean of `effectiveValue`, `f` its `formattedValue`, `t` and `p` the type and the
  pattern of its number format, each only if present; `{ e: '<type>' }` for an `errorValue`, the type if it is one of `ERROR`, `NULL_VALUE`, `DIVIDE_BY_ZERO`, `VALUE`, `REF`, `NAME`, `NUM`, `N_A`, `LOADING`, else `ERROR`; `null` for a cell without a value. A formula's text is never asked for.
  `filled` is true when any cell of the tab's block has text. Export the type `SheetCell` and `columnLetters(n)`: TIMPVGS06 and 07 use them.
- Errors are the runner's (`CODES_OF_CALLS` in run.ts): 401 `signed_out`, 403 `not_allowed`, 404 `not_found`, 429 `rate_limited`, 400 `refused` with
  its status, 5xx and timeouts `unavailable`. No operation makes a code of its own.
- The head of the file: where the facts come from, the ways of TIMPVGS01's "Not confirmed" that matter here, and that nothing was
  checked against Google.

**Labels** (`connectors:google_sheets.*`, `connectors:google_contacts.*`, shape as `pipedrive`): names `Google Sheets`, `Google Contacts`; every
operation and input above, and those of TIMPVGS05 (`import_page`, `import_groups`, `import_account`, `import_count`, `check_access`; `size`, `page_token`,
`sync_token`); and `connectors:google_sheets.params.spreadsheets` = `Links to the sheets`, the label of the source's parameter (TIMPVGS07).

`pnpm check` refuses the bare words deal, contact, company, companies in code and strings of src (`no-crm-code`); `google_contacts` passes.

## Done when

- the test runs the real gate against the fake: per operation the exact address and the output; tab names with quote, `!`, space, `å`,
  emoji and `{{secret:x}}`; letters 1, 26, 27, 52, 53, 500; each refused input makes no request; no placeholder in `output`
- describes `registered`, one per operation, `refuses`, `errors`, `secrets`, `no request but GET`; the feature off means `connector_off`
- `registry.test.ts` and `contract.test.ts` pass with only added lines (and the title)
- the three phases pass; last, the full run of the gate note

## Out of scope

The source; the entry `google_contacts`; any screen.
