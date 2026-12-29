STATUS: DONE

# TIMPVDS01a · What exists, and the facts settled at planning

No code and no test changed. No request to `api.monday.com`, no account, no key.

## Done when

1. **VENDOR_FACTS.md has the table, each row with its page, and no line above it changed.** `git diff --numstat autobuild/VENDOR_FACTS.md docs/DECISIONS.md` gave `22 0 autobuild/VENDOR_FACTS.md` and `11 0 docs/DECISIONS.md` (added lines only). The new last section is `## Added at planning, 24 December 2026`.
2. **DECISIONS.md has the eight lines.** New last section `## Final build, track TIMPVD`, eight lines starting `- TIMPVDS01a: `.
3. **The report has its three headings:** `## What exists`, `## Not confirmed`, `## Plan changes needed`, below. The table has more than 15 rows, each with a full `packages/` path.
4. **Gate note:** `node tools/verify.mjs --only check` gave exit 0 (`verify: pnpm check ok in 83.6 s`).

Pages opened in this attempt (each as `<address>.md`, all answered 200): under `D` = `https://developer.monday.com/api-reference`: `reference/groups`, `reference/items-page`, `reference/items`, `reference/status`, `docs/working-with-multi-level-boards`, `reference/columns-other-types`, `docs/migrating-to-version-2025-04`, `reference/subitems`, `docs/error-handling`, `reference/boards`, `reference/date`, `docs/rate-limits`, `reference/connect`, `reference/subitems-column`; under `A` = `https://developer.monday.com/apps/docs`: `migrating-to-the-new-oauth-flow`, `oauth-2-1`. Also the npm package `@mondaydotcomorg/agent-toolkit` 5.81.0 (MIT), read as text. `support.monday.com` was not asked.

Corrections and additions to the brief's table, as written in VENDOR_FACTS.md:

- A status value's `index` is the label's ID, which the column settings call `id`. The settings' `index` is the display order (a row of its own).
- The sentence "accepts only OAuth 2.1 tokens" stands on `A/migrating-to-the-new-oauth-flow`, not on `A/oauth-2-1`.
- The sub-item board row names `D/docs/error-handling`, which gives "you're querying a subitem board ID" as one cause without naming the query.
- Added: the error table gives the four limit errors HTTP 429, not 200.
- Corrected in review: `key` of a `BatteryValue` is our reading, not the page's words; rollup is off by default on dropdown and people; `is_leaf` false means calculated only in a column with rollup; `t` of `RateLimit` is absent for `minuteRate` and `concurrency` until the limit is exceeded.

Files behind the table that were opened: whole `define.ts`, `cells.ts`, `answer.ts`, `wait.ts`, `pipedrive.ts`, `registry.ts`, `text.ts`; parts of `run.ts`, `connectors/types/pipedrive.ts`, `call.ts`, `kit.ts`; `cases.ts` and `cases-extra.ts` by their names; the two `index.ts` files; `table.ts` by its exports only.

Deviations: the facts table has two rows beyond the brief's (the two label numbers, HTTP 429) and five corrected rows (the status battery, the rollup columns, the `RateLimit` headers, the sub-item board, the OAuth page), as listed above.

Skipped: none. This step has no live check; `docs/HUMAN_TODO.md` is out of scope (05b writes it).

Existing code (rule 14): the step writes no code, so no search was needed. `packages/*/src`, `templates` and `tools` hold no monday.com code.

## What exists

Short paths in the text above are under `packages/server/src/intake/sources/`, `packages/server/src/connectors/` and `packages/server/test/intake/sources/`.

| Thing | File | Used by step |
| --- | --- | --- |
| `defineIntakeSource`, `getIntakeSource`, `intakeSources`; `READ_OPERATION` (`import_*` only) | packages/server/src/intake/sources/define.ts | 03b |
| Types `IntakeSource`, `SourceContext`, `CallOutcome`, `Outcome`, `ReadQuery`, `PageQuery`, `Paged`, `SourceErrorCode` | packages/server/src/intake/sources/define.ts | 03b, 03c |
| Types `SourceObject`, `SourceField`, `SourcePage`, `SourceUser`, `SourceNotice`, `ReadState` | packages/server/src/intake/sources/define.ts | 03a, 03b, 03c |
| `SOURCE_LIMITS` (1,000 rows a page, 500 fields, 65,536 cursor characters, 100,000 cell characters, 4 MiB an answer, `pageMs` 12,000) | packages/server/src/intake/sources/define.ts | 02, 03a, 03b, 03c |
| `readAnswer(res, pick)`: never throws; `{ error: 'bad_answer' }`; an empty 204 or 304 is `pick(null)` | packages/server/src/intake/sources/answer.ts | 02 |
| `cellOf`, `cleanText` | packages/server/src/intake/sources/cells.ts | 03a |
| `choiceCell` (labels joined by a bar, unknown id gives the id), `hasOption` | packages/server/src/intake/sources/cells.ts | 03a |
| `isoTime` (UTC with milliseconds; a plain day stays; else `null`) | packages/server/src/intake/sources/cells.ts | 03a, 03b |
| `joinFields`, `uniqueColumns` | packages/server/src/intake/sources/cells.ts | 03a, 03b |
| The runner: `openSource`, `askSource`, `readPage`, `readSlice`; judges every answer; halves the size after `too_large`; a connector output with `error` is a failed call | packages/server/src/intake/sources/run.ts | 03b, 03c, 05a |
| `nextWait`: waits after `rate_limited` and `unavailable`; `quota_spent` from an hour on; stops after 24 hours | packages/server/src/intake/sources/wait.ts | 03b, 04 |
| `Cell`, `SourceTable` | packages/server/src/intake/sources/table.ts | 03a, 03b |
| Registration of sources: one import line each | packages/server/src/intake/sources/index.ts | 03b |
| `defineConnector`, `getConnector`, `ConnectorDef`, `ConnectorOperation`, `ConnectorInputError` | packages/server/src/connectors/registry.ts | 02 |
| Registration of connectors: one import line each | packages/server/src/connectors/types/index.ts | 02 |
| `connectorText(key)`, reads `locales/en.json` beside it; a missing key throws | packages/server/src/connectors/text.ts | 03a |
| The catalog `connectorText` reads (a member `monday` is added there) | packages/server/src/connectors/locales/en.json | 03a |
| Labels of connectors, operations and, later, notices (namespace `connectors`) | packages/i18n/locales/en.json | 02, 03c |
| The connector pattern: `only`, `whole`, `textLike`, `POLICY`, the answer readers | packages/server/src/connectors/types/pipedrive.ts | 02 |
| `callConnector`: cleans the answer; a status of 400 or more is `http_<status>` and `read` is not called | packages/server/src/connectors/call.ts | 02, 03b |
| The source pattern: `failureOf`, `columnsOf`, `readByCursor`, `readLines` (all private) | packages/server/src/intake/sources/pipedrive.ts | 03a, 03b, 03c |
| Feature keys (`intake.pipedrive` is the pattern) | packages/config/src/features.ts | 02 |
| The kit: `SourceFake`, `FakeWorld`, `FakeObject`, `sourceCases`, `runCase`, `startSource`, `prepareKit`, `kitClock`, `badRequest` | packages/server/test/intake/sources/kit.ts | 01b, 03c, 04 |
| Its faults: `status`, `hang`, `tooLargeOver`, `cutTransfer`, `halfText`, `notJson`, `empty`, `deep`, `edit`, `ids`, `echo`, `flood` | packages/server/test/intake/sources/kit.ts | 01b, 03c |
| Its figures: `Figures` (`rows`, `missing`, `repeated`, `pages`, `stops`, `requests`, `badRequests`, `badBuilds`, `planted`, `found`), `writeFigures` to `.tmp/intake-sources/<key>.json` | packages/server/test/intake/sources/kit.ts | 03c, 04, 05a |
| Case names: `SOURCE_CASES`, `BREAKER_CASES` | packages/server/test/intake/sources/cases.ts | 01b, 03c |
| Case names: `EXTRA_CASES`, `EXTRA_BREAKER_CASES` | packages/server/test/intake/sources/cases-extra.ts | 01b, 03c |
| The list of registered source keys | packages/server/test/intake/sources/registry.test.ts | 03b |
| The list of connector keys (`KEYS`) | packages/server/test/connectors/registry.test.ts | 02 |
| The list of feature keys, also in a test title | packages/api-contract/test/contract.test.ts | 02 |
| The live-check pattern | packages/server/test/live/intake-pipedrive.live.test.ts | 05a |

**Private in `packages/server/src/intake/sources/pipedrive.ts`** (only `pipedrive` is exported), so this source writes its own: `fieldPage` (each key once, at most 1,000 a page, `too_many_fields`), `notTooMany` (refuses a page with more rows before they are looked at), `DESCRIBED` (20,000 field descriptions in one answer), `PAGE_CHARS` (64,000,000 characters of cells a page, then `too_large`), and `readLines` (a list finished by ids kept in the cursor; the pattern for a cut subitem list in 03c).

**`ConnectorOperation` has no member `sources`**, neither on this branch nor on `main` at `b069e2035` (24 December 2026), so TIMPVDS02 does not set it.

## Not confirmed

None of these was seen in a live answer.

| Point | Value built | How the live test settles it |
| --- | --- | --- |
| Largest page of boards | 100 asked; the list ends at an empty page | Boards by 100 a page: an error or a short page with more behind it shows a lower cap |
| Error of an expired cursor | `cursor_expired` only when the vendor says so; the source also holds the 60 minutes by its own clock; another 400 stays `refused` | Not in the list of 05a. A manual check: use a cursor after 61 minutes and read the code |
| Default order of items | No `order_by`; a read that lost rows gives `rows_moved` | No row lost or twice over two pages; this cannot prove the order is stable |
| A cursor taking another `limit` than the one that made it | 100 first, then 500 | A cursor made with 100 rows and used with 500 |
| `boards(ids:)` for a sub-item board | `child: boards(ids:)`; the other form is only written down in the connector's head | Ask it for one sub-item board |
| Nested `subitems` cut | Never trusted: `subitems_ids` is compared and the rest asked by `items(ids:)` | Subitems against `subitems_ids` |
| What `items_count` counts | Used as the object's count, for `rows_moved` and for the calls of a long board. If it counts subitems or inactive items, `rows_moved` would fire with no row lost | `items_count` against the rows read |
| One address for EU accounts | `api.monday.com` only | The same run with a token of an EU account |
| Form of an item's `updated_at` | Read with `isoTime`; any other form gives `changedAt` null | Count the rows with a null `changedAt` |
| Size of an answer | Capped at 4,194,304 bytes; over it is `too_large` and fewer rows are asked | Two pages of each of the first boards: a `too_large` shows it |
| `key` of a `BatteryValue` being the label's `id` | Read as the `id`; a key that is no option gives an empty cell and a notice (TIMPVDS03a) | Not in the list of 05a. Compare the keys of leaf items with the `id`s in the column's settings on a multi-level board: count those that are no option |
| HTTP status of `FIELD_LIMIT_EXCEEDED` and `DAILY_LIMIT_EXCEEDED` | Read inside a 200; as 429 the runner says `rate_limited`, and `field_limit` would never reach the source | Cannot be provoked safely; the call record holds the status when it happens |

## Plan changes needed

1. **TIMPVDS03a, "status: option value and cell both by `index`", and its reviewer's planted fault.** The page gives two numbers: the value's `index` is the label ID (settings `id`), the settings' `index` is the display order. Taken as written, the settings' `index` would give wrong labels. Wording: "status: the option value is the label's `id` in the settings (in the older text form, the map key); the cell is looked up by the value's `index` (in a `BatteryValue`, the entry's `key`), which is that id; the settings' `index` only orders the options. Both forms of the settings." Reviewer: "the status label looked up by the settings' `index` instead of its `id`".
2. **TIMPVDS02, "`COMPLEXITY_BUDGET_EXHAUSTED` is `rate_limited`, but `too_large` when the `RateLimit` headers show...".** The error page gives this error HTTP 429, and `packages/server/src/connectors/call.ts` returns `http_429` without calling `read`, so the rule cannot act on such an answer: the runner says `rate_limited` and, from an hour on, `quota_spent`. Wording to add: "This holds for the code inside a 200. As HTTP 429 `read` is not called: a known limit, written in the head; the guard is the limit the source keeps from the cost of the first page (TIMPVDS03b)."
3. **TIMPVDS01b, "Errors come inside a 200, with `extensions.code`".** Wording: "Application errors come inside a 200, with `extensions.code`; concurrency, minute rate, complexity budget and address limits come with HTTP 429, as the error page gives them. The field limit comes inside a 200 (assumed)." A fake that sends the budget error only in a 200 is kinder than the vendor.
4. **TIMPVDS04, H16 "a query that costs too much, on an account with a small budget".** Add: "with the error as HTTP 429 too: the read must not wait for a day on a page that can never fit".
5. **TIMPVDS02, "`waitMs` from the `RateLimit` header when a minute's calls or points are nearly used: until the window turns, at most 60 s; an odd header is no wait".** For `minuteRate` the page gives `t` only once the limit is exceeded, so while calls are nearly used there is no `t`, and taken as odd that wait would never be given. Wording to add: "Where `t` is absent the wait is the window `w` of the same name in `RateLimit-Policy`, at most 60 s; without a readable `w` there is no wait."
6. **TIMPVDS01b, "`complexity` and the two `RateLimit` headers are given".** Wording to add: "`t` stands on `minuteRate` and `concurrency` only when that limit is exceeded, on `complexityMinute` unless a test leaves it out (the page: 'when available'); `RateLimit-Policy` has `w=60` on `minuteRate` and `complexityMinute`." A fake that always gives `t` hides point 5.
7. **TIMPVDS03a, "A cell with `is_leaf` false is empty".** It stands under **rollup**, and must stay there: `is_leaf` is false for every item with subitems, on classic boards and with the function `NONE` too, where the value is the item's own. Wording: "In a column with rollup, a cell with `is_leaf` false is empty, ...; in any other column `is_leaf` is not looked at." Test: a classic parent with subitems keeps its status, number and date.
8. **TIMPVDS05a, live test.** Add to what it prints: "on the first multi-level board, how many `key`s of leaf items are no `id` in the column's settings".
