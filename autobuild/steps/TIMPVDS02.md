# TIMPVDS02 · The connector `monday`, its feature key and labels

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file (the repository's typecheck leaves
tests out, so run the gate's `tsc` line too), and the three phases, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.

When all of that passes, run the full verify **once, last, in the background, to its end**, alone. It takes 20 to 40
minutes here; the gate cannot run it, so it reads the result:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/monday.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/mo-verify-TIMPVDS02.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/mo-verify-TIMPVDS02.json` and write `Verify: exit 0 in <s> s` at the start of a line of
your report, only if that was its exit code. The gate checks the copy: at least 63,000 tests, none failed, `monday-connector.test.ts` in it,
begun after the first line above and after the last commit of the step before, and the shared files unchanged since. If only
tests outside the track fail, by time or load, repeat the last two commands **once** and name those tests and both runs in the
report. A second failure is reported, not repeated. Raise no limit and change no other test for it. Stop what you started.

**Reviewer.** No change, no run. A change under `intake/sources` only: the step's tests and the three phases. A change to a file
in the first line above: also a new full run, a new copy and a new line in the step's report.

## Outcome

A connection to monday.com can be made with a pasted personal token, tested and called for reading, and for nothing else. The key
`intake.monday` exists and is off. The token can write and cannot be made read-only, so the promise is held here: every request is one
of a closed set of query texts. **monday.com's terms are unread.** No request to `api.monday.com` (its schema file included), no account, no key. Its public documentation may be read.

## Read

- autobuild/reports/TIMPVDS01.md and its review: their facts win over this brief; autobuild/VENDOR_FACTS.md "Errors", "Subitems", "Limits", "Token, connection test"
- autobuild/SPEC.md Q40.286 and Q40.290; docs/design/part-40-sources.md section 4 "In the connector file"
- packages/server/src/connectors/types/pipedrive.ts (the pattern: head, `only`, `whole`, `textLike`, `POLICY`, `readAnswer`, `waitOf`), registry.ts, intake/sources/answer.ts
- packages/server/test/intake/sources/pipedrive-connector.test.ts lines 1 to 140 (the pattern of the test); fakes/monday.ts
- docs/HOWTO.md "Add a connector", "Add a feature key", "Add a source to read from" points 2 and 5
- autobuild/HARDENING_LIST.md rows 1 to 3, 9, 15 to 17, 27, 29 and 30: suspicions; rows 1 and 2 and the connector's part of 3 are closed here

## Owns

- packages/server/src/connectors/types/monday.ts (new) and one line in packages/server/src/connectors/types/index.ts
- packages/server/test/intake/sources/monday-connector.test.ts (new)
- added lines only: packages/config/src/features.ts; packages/api-contract/test/contract.test.ts (the key in the list **and** in the long title of that test);
  `KEYS` in packages/server/test/connectors/registry.test.ts; packages/i18n/locales/en.json, and ar-XB.json by `pnpm i18n:test-language`
- repairs of fakes/monday.ts and its test, named in the report under `Fake changes:`; `- TIMPVDS02:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1, `call.ts`, `registry.ts`, the secret box, tools/checks. packages/server/src/testing.ts and packages/server/test/billing/support.ts already leave out every
`intake.` key. If the work seems to need a change to sign-in, rights or tenant isolation, do not make it: say so in the report.

## Interfaces

**Entry** `monday`, feature `intake.monday` (last in the list, description ending "never writing; off unless granted"), host `api.monday.com`, no settings, secret `token`.
`mondayOperations({ host, header })` makes the operations, so that TIMPVO can add `monday_signin`; here the header is `authorization: {{secret:token}}`, bare. No `oauth`.
The head of the file lists what was confirmed, from which page, and what was not (Q40.285).

**One place makes a request:** `POST https://<host>/v2`, `content-type` JSON, `API-Version` from one constant (the current version of the facts, never a candidate), body
`JSON.stringify({ query, variables })` and no third member. `query` is one of the exported constants, equal to the fake's `DOCUMENTS`; an input goes only into `variables`. No constant holds `mutation` or
`subscription`. Policy `{ timeoutMs: 10_000, maxResponseBytes: 4_194_304 }`, `output: []`. Set none of `rows`, `raw`; `sources: ['import']` only if the member exists.

| Operation | Inputs | Document | Output |
| --- | --- | --- | --- |
| `import_objects` | `limit` 1 to 100, `page` | active boards by `created_at`, never by use, always `hierarchy_types: [classic, multi_level]`; `id name type items_count columns(types: [subtasks]) { id title settings }`. From page 2 a second document that also asks, as `before`, the ids of page n-1 | `{ rows, before? }` |
| `import_fields` | `board`, `parent`? | `boards(ids:)` with `id name state type hierarchy_type`, groups, columns with `settings`; with `parent` a second document that also asks the parent's subtasks column | `{ board, parent? }` |
| `import_page` | `board`, `limit` 1 to 500, `columns` (ids), `all_levels`?, `cursor`? | `boards(ids:) { id state type hierarchy_type columns { id type archived } items_page(limit:, cursor:) { cursor items { id name created_at updated_at group { id title } parent_item { id } column_values(ids:) } } }`, one inline fragment for each column type that is read; `all_levels` picks the document with `hierarchy_scope_config: "allItems"` | `{ board, rows, next, waitMs? }` |
| `import_children` | `board` (the parent), `limit` 1 to 100 parents, `columns`, `cursor`? | the same guard and `items_page` over the **parents**: `items { id column_values(types: [subtasks]) { ... on SubtasksValue { subitems_ids } } subitems { id name created_at updated_at board { id } column_values(ids:) } }` | `{ board, parents: [{ id, ids, rows }], next, waitMs? }` |
| `import_users` | `limit` 1 to 1,000, `page` | `users(status: [ACTIVE, INACTIVE, PENDING])`; `id name email kind status`; from page 2 with `before` | `{ rows, before? }` |
| `import_account`, `current_user` | none | `me { id name account { id name slug tier } }` | those members |

- A sub-item board may refuse to be read itself (`InvalidArgumentException`), so subitems are read inside their parents. A multi-level board gives every level by `import_page` with `all_levels`
- `items_page` takes the `cursor` under `boards` too, so each page says again which board it is and which columns it has, for no further call of the day. No `order_by` (it sorts inside each group only) and no `query_params`: what changed is read whole
- Inputs: board and parent `^[1-9]\d{0,18}$`; at most 500 column ids of 1 to 200 characters; a cursor of 1 to 32,768 characters of any kind except `{{` (a variable is safe, and a narrow pattern
  would refuse a good cursor). An unknown input is `unknown_input`. A wrong type is `ConnectorInputError`, never turned into text

**Answers.**

- An answer with `errors`, or with the older `error_code`, is **never** a page, whatever `data` holds beside it: the output is `{ error }` with one of our codes and never a word of the vendor's. One closed table, for `extensions.code` and `error_code`
  alike: not signed in is `signed_out`; no right is `not_allowed`; the day's limit is `quota_spent`; minute, complexity budget, concurrency, address and "temporarily blocked" are `rate_limited`; one query too costly is `too_large`, so that the runner asks for half; an expired cursor is
  `cursor_expired`, only when the vendor says so; not found is `not_found`; a known refusal of the request is `refused`; everything else `bad_answer`. If there are several, the first of that order counts
- `FIELD_LIMIT_EXCEEDED` comes with a **partial** answer in which `subitems` is null. It means "ask for fewer", never "none": `too_large`, and at `limit` 1 `rate_limited`. A null `subitems` without an error is `bad_answer`
- `me: null` is `signed_out`. `boards: []` is `not_found`. `boards` that is null, holds null or more than one board, another board's id, a missing or null `items_page`, `items` or `columns`, a missing `cursor`, more items than `limit`: `bad_answer`. Only `cursor: null` inside a whole page is the end
- An empty 204 or 304 is `bad_answer` except where the kit's `empty-body` asks for no rows: read that case first, and allow it on the first page only
- `waitMs` from the `RateLimit` header when a minute's calls or points are nearly used: until the window turns, at most 60 s; an odd header is no wait. No header shows what is left of the **day**, so the design's "stop at half" cannot be built: one line in docs/DECISIONS.md
- With status 429 the runner sees the status only, so a spent day is `rate_limited` there and `quota_spent` after an hour. `readError` may name the code for later (TIMPVH reads it); `run.ts` stays as it is
- The test of the connection judges by status, so a refusal inside a 200 passes it: written in the head as a known limit, and as a finding in the report

## Done when

- describe `documents`: 20,000 generated inputs over all `import_*` are refused or give exactly `{ query, variables }` with a constant document and declared variables only (list row 1)
- describe `errors`: a table of each code, in both forms, with and without `data`, on page 1 and page 2, gives the right code and no row; none carries the vendor's text; the null `subitems` is in it (rows 2 and 30)
- describe `no board`: every absence and null of row 3 gives `not_found` or `bad_answer`, on both pages
- describes `registered`, `import_objects`, `import_fields`, `import_page`, `import_children`, `import_users`, `import_account`, `current_user`, `refuses`, `limits`, `secrets` (the token in no answer, call record or audit row) pass
- the shared lists have added lines only: contract.test.ts `2 1`, connectors/registry.test.ts `1 0`, types/index.ts `1 0` (the gate counts them)
- the three phases pass; last, the full run of the gate note

## Out of scope

The source; a sign-in by OAuth (TIMPVO); any screen; docs/HUMAN_TODO.md.
