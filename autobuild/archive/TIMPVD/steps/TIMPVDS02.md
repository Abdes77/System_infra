# TIMPVDS02 · The connector `monday`, its feature key and labels

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.

**The full verify, once, last, alone**, when all of that passes. It takes 55 to 75 minutes here, so start it with `run_in_background` and
`timeout: 7200000` (the default stops it after 30 minutes):

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/monday.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/mo-verify-TIMPVDS02.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
(cd / && runuser -u postgres -- psql -d erp_test -c 'vacuum analyze')
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/mo-verify-TIMPVDS02.json` and write `Verify: exit 0 in <s> s` at the start of a line of your report, only if
that was its exit code. The gate reads the copy: at least 90,000 tests in 2,150 files (90,259 were recorded on main 42dad6d6b, docs/BUILD_REPORT.md), none failed,
monday-connector.test.ts and monday-fake.test.ts in it, begun after the first line above and after the last commit of the step before, the shared files unchanged since.
Write `uptime`, `free -m` and the tenants in erp_test before the run beside the result. **Red in a file of this track:** repair the cause and run again.
**Red only outside the track:** run those files alone up to three times, write each reading down (file, test, what it measured), end with
`STATUS: BLOCKED`, and start no second full run: never repeat until it is green. Raise no limit and change no other test. Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: an input written into the document instead of into `variables`) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. After a change of yours under `intake/sources` only: the step's tests and the three phases. After a change to a file in the first line above: also a new full run, a new copy and a new line in the step's report.

## Outcome

A connection to monday.com can be made with a pasted personal token, tested and called for reading, and for nothing else. The key `intake.monday` exists and is off. The token can write and cannot be made read-only,
so the promise is held here: every request is one of a closed set of query texts. **No request to `api.monday.com`** (its schema file included), no account, no key: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its public documentation may be read.

## Read

- autobuild/VENDOR_FACTS.md "Errors", "Limits", "Token, connection test" and "Added at planning"; the reports of TIMPVDS01a and 01b
- autobuild/SPEC.md Q40.286 and Q40.290; docs/design/part-40-sources.md section 4 "In the connector file"
- packages/server/src/connectors/types/pipedrive.ts (the pattern: head, `only`, `whole`, `textLike`, `POLICY`, `waitOf`), registry.ts, intake/sources/answer.ts; pipedrive-connector.test.ts lines 1 to 140; fakes/monday.ts
- docs/HOWTO.md "Add a connector", "Add a feature key", "Add a source to read from" points 2 and 5
- autobuild/HARDENING_LIST.md rows 1, 2, 3, 15, 16, 17, 29 and 30: suspicions; rows 1, 2 and 30 are closed here

## Owns

- packages/server/src/connectors/types/monday.ts (new) and one line in types/index.ts; packages/server/test/intake/sources/monday-connector.test.ts (new)
- added lines only: packages/config/src/features.ts; packages/api-contract/test/contract.test.ts (the key in the list **and** in the long title of that test); `KEYS` in packages/server/test/connectors/registry.test.ts;
  `connectors.monday` in packages/i18n/locales/en.json, and ar-XB.json by `pnpm i18n:test-language`
- repairs of fakes/monday.ts and its test, named in the report under `Fake changes:`; `- TIMPVDS02:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1, `call.ts`, `registry.ts`, packages/egress, the secret box, tools/checks. testing.ts and test/billing/support.ts already leave out every `intake.` key. A need to change sign-in, rights or tenant isolation: do not; say so in the report.

## Interfaces

**Entry** `monday`, feature `intake.monday` (last in the list, description ending "never writing; off unless granted"), host `api.monday.com`, no settings, secret `token`. `mondayOperations({ host, header })` makes the operations, so that TIMPVO can add `monday_signin`; here the header is
`authorization: {{secret:token}}`, bare. No `oauth`. The head of the file lists what was confirmed, from which page, what was not (Q40.285), and the end of the version: a pinned, supported one is sent, `2026-10` at planning; from `2027-04` the API takes OAuth 2.1 tokens only and no page says whether a pasted token still works.

**One place makes a request:** `POST https://<host>/v2`, JSON, `API-Version` from one constant (never a candidate, never `2027-04` or later), body `JSON.stringify({ query, variables })` and no third member. `query` is one of the exported constants, **copied from the block of code in autobuild/steps/TIMPVDS01b.md** and equal to the fake's `DOCUMENTS`, whose test parses and validates them; a text that has to change is changed in both and validated there. An input goes only into `variables`.
No constant holds `mutation` or `subscription`. Policy `{ timeoutMs: 10_000, maxResponseBytes: 4_194_304 }`, `output: []`. Set none of `rows`, `raw`; `sources: ['import']` only if the member exists. Every document also asks `me { id }`: a board is believed gone only when the account is shown alive in the same answer.

| Operation | Inputs | Document by its name in `DOCUMENTS`, and what it asks | Output |
| --- | --- | --- | --- |
| `import_objects` | `limit` 1 to 100, `page` | `objects`: active boards by `created_at`, never by use, always of both kinds, with the subtasks column. From page 2 `objects_next`, which also asks, as `before`, the ids of page n-1 (the operation works the number out) | `{ rows, before? }` |
| `import_fields` | `board`, `parent`? | `fields`: the board, its groups, its columns with `settings` and the function of a rollup; with `parent` `fields_child`, which also asks the parent's subtasks column | `{ board, parent? }` |
| `import_page` | `board`, `limit` 1 to 500, `columns` (ids), `all_levels`? or `group`?, `cursor`? | `page`: the board with its groups and columns, one page of its items, the cost. `all_levels`: `page_levels`, every level, calculated values, `is_leaf`. `group`: `page_group`, one group's page | `{ board, rows, next, group_gone?, cost?, budget?, waitMs? }` |
| `import_children` | `board` (the parent), `child`, `limit` 1 to 100 parents, `columns`, `group`?, `cursor`? | `children`, with `group` `children_group`: the parent board with its subtasks column, one page of parents, each with `subitems_ids` and its `subitems` nested; beside it the child board with its columns | `{ board, child, parents: [{ id, board, createdAt, updatedAt, ids, rows }], next, group_gone?, cost?, budget?, waitMs? }` |
| `import_items` | `ids` 1 to 100, `child`, `columns` | `items`: active items by id, and the child board as above | `{ child, rows, waitMs? }` |
| `import_users` | `limit` 1 to 1,000, `page` | `users`: active, inactive and pending; from page 2 `users_next` with `before` | `{ rows, before? }` |
| `import_account`, `current_user` | none | `account` | those members |

- `items_page` takes the `cursor` under `boards` and `groups` too, so each page says again which board it is and which columns it has, for no further call of the day. No `order_by` (it sorts inside each group only), no `query_params`
- If the vendor refuses `child: boards(ids:)` for a sub-item board in the live check, the other form is `subitems { board { id state columns { id type archived } } }`: written in the head, not built
- Inputs: board, parent, child and item ids `^[1-9]\d{0,18}$`; a group id and at most 500 column ids of 1 to 200 characters; a cursor of 1 to 16,384 characters of any kind except `{{`. An unknown input is `unknown_input`; a wrong type is `ConnectorInputError`, never turned into text

**Answers. `read` sees the answer only, never the question, and nothing is kept between `build` and `read`:** no variable of the module, no map by path (it is always `/v2`). Two reads that overlap would else be judged by each other's input. What needs the question is judged by the source (TIMPVDS03b to 03d): the board's id, more rows than asked,
the field limit at one parent, an empty body after the first page. The connector hands on what it takes:

- An answer with `errors`, or with the older `error_code`, is **never** a page, whatever `data` holds: the output is `{ error }` with one of our codes and never a word of the vendor's. One closed table, for `extensions.code` and `error_code` alike: not signed in is `signed_out`; no right is `not_allowed`; the day's limit is `quota_spent`; minute,
  concurrency, address and "temporarily blocked" are `rate_limited`; one query too costly is `too_large`; an expired cursor is `cursor_expired`, only when the vendor says so; not found is `not_found`; a known refusal of the request is `refused`; everything else `bad_answer`. If there are several, the first of that order counts
- `COMPLEXITY_BUDGET_EXHAUSTED` is `rate_limited`, but `too_large` when the `RateLimit` headers show the window `complexityMinute` at least nine tenths full: such a query never fits, and waiting would go on for a day. This holds for the code inside a 200. As HTTP 429 `read` is not called: a known limit, written in the head; the guard is the limit the source keeps from the cost of the first page (TIMPVDS03b)
- No exception for an error in one column's value (`path`): the page is refused, so one such cell can stop a board: a known limit in the head
- `FIELD_LIMIT_EXCEEDED`: the output is `{ field_limit: true }` and no rows. A null `subitems` without an error is `bad_answer`. An empty 204 or 304: `{ empty: true }`
- `me: null` is `signed_out`, in every operation
- In `import_fields`, `import_page` and `import_children` (and for `child` in `import_items`), with `me`: `boards: []` is `not_found`. `boards` that is null, holds null or more than one board, a missing or null `items_page`, `items`, `columns` or `groups`, a missing `cursor`: `bad_answer`. Only `cursor: null` inside a whole page is the end
- `groups(ids:)` that is an empty list: `{ board, group_gone: true }`, no rows and no error; null, or another group than one, is `bad_answer`
- In `import_objects` and `import_users` an empty list is `rows: []` (in `before` too); only a null or missing list, or a null member, is `bad_answer`. In `import_items` fewer items than ids are no error: the source compares them; a null list or member is `bad_answer`
- `waitMs` from the `RateLimit` header when a minute's calls or points are nearly used: until the window turns, at most 60 s. The page gives `t` for `minuteRate` and `concurrency` only once the limit is exceeded: where `t` is absent the wait is the window `w` of the same name in `RateLimit-Policy`, at most 60 s; without a readable `w` there is no wait, and an odd header is none. `budget` is `q` of `complexityMinute` in `RateLimit-Policy`. No header shows what is left of the **day**, so the design's "stop at half" cannot be built: a line in docs/DECISIONS.md and a finding for TIMPVW, with `account.tier`
- With status 429 the runner sees the status only, so a spent day is `rate_limited` there and, by wait.ts, `quota_spent` from an hour on; `readError` may name the code for later (TIMPVH reads it). The test of the connection judges by status, so a refusal inside a 200 passes it. Both in the head as known limits and in the report as findings

## Done when

- describe `documents`: 20,000 generated inputs over all `import_*` are refused or give exactly `{ query, variables }` with a constant document and declared variables only (list row 1)
- describe `errors`: a table of each code, in both forms, with and without `data`, gives the right code and no row, and none carries the vendor's text (rows 2 and 30); the field limit, both budget cases, and an error whose `path` ends in one cell are in it
- describe `no board`: every absence and null of row 3 gives its code; an empty group is `group_gone`; empty lists of boards and users are lists; `limits`: headers in odd forms, and without `t` (the wait is `w`)
- describe `secrets`: the token, echoed raw and percent-encoded in names, cells, the cursor and error texts of answers that stay **good JSON**, comes out as `[secret]` in each operation's output, and is in no call record or audit row. With the cleaning in call.ts taken out (planted, then restored) it is red; the report says so.
  The token in JSON `\u` escapes is the known limit A5 of harden.test.ts, repaired by track TIMPVG
- describe `refuses`: two calls that overlap, with other inputs, answer as they do alone; describes `registered`, `import_objects`, `import_fields`, `import_page`, `import_children`, `import_items`, `import_users`, `import_account`, `current_user` pass
- the shared lists have added lines only: contract.test.ts `2 1`, connectors/registry.test.ts `1 0`, types/index.ts `1 0` (the gate counts them), the catalogs only under `connectors.monday`
- the three phases pass; last, the full run of the gate note

## Out of scope

The source; a sign-in by OAuth (TIMPVO); any screen; docs/HUMAN_TODO.md.
