# TIMPVJS05 · The connector `jobber`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS05`
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS05`
- `node autobuild/steps/timpvj-checks.mjs lists`
- `pnpm test packages/server/test/connectors packages/server/test/intake/sources packages/api-contract packages/config packages/i18n`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
Write the report first, then run the commands that read it (`lists`), and correct the report if one fails. This is the named exception to builder rule 13; after them change nothing.
No full `pnpm verify` here: the run of TIMPVJS07b covers this step.

This step changes shared lists, so also run every other test of the package once, in the background: `pnpm test packages/server`. Write `Package run: <n> files, <r> red` at the start of a line of your report, and for each red one what it did alone.

**Reviewer** (an agent that did not see the work). Run the step's tests yourself and try to break them, with a throwaway test that you delete after. Follow each call to everyone who can make it, and read the entry of the sign-in against connectors/oauth.
After a change of yours: the gate's commands above. No new full run: a later one covers it. Name each code file you changed, with its whole path, in your report.

## Outcome

A connection to Jobber can be made, tested and called for reading, and nothing else. Its key is off.

## Read

- autobuild/reports/TIMPVJS01.md ("Jobber facts", "Fields built") and TIMPVJS02.md ("Documents") hold every name, path and number of Jobber with its origin. This brief repeats what
  autobuild/JOBBER_FACTS.md settled; where it differs from a report, **the report wins**, and the difference goes into yours. None of it was confirmed on a current page of Jobber's
- docs/HOWTO.md sections "Add a connector", "Add a connector with OAuth", "Add a feature key"; docs/design/part-40-sources.md section 4, "In the connector file"
- packages/server/src/connectors/types/pipedrive.ts (the pattern) and google-calendar.ts (an entry with `oauth`); connectors/registry.ts; intake/sources/answer.ts
- packages/server/test/intake/sources/pipedrive-connector.test.ts, fakes/jobber.ts, fakes/jobber-schema.ts; packages/server/test/connectors/oauth-fake.ts

## Owns

- packages/server/src/connectors/types/jobber.ts and packages/server/test/intake/sources/jobber-connector.test.ts (new)
- added lines only, other tracks add theirs at the same time: connectors/types/index.ts (`import './jobber.ts';`); `intake.jobber` after `intake.pipedrive` in packages/config/src/features.ts and in the list and the title of packages/api-contract/test/contract.test.ts;
  `jobber` in `KEYS` and `KEYS_WITH_OAUTH` of packages/server/test/connectors/registry.test.ts; `connectors.jobber` in packages/i18n/locales/en.json, then `pnpm i18n:test-language`; two commented lines `# OAUTH_JOBBER_CLIENT_ID=` and `# OAUTH_JOBBER_CLIENT_SECRET=` with one of
  explanation in .env.example beside the calendars'
- repairs of the two fake files and of jobber-fields.ts, with a test each, named under `Changes to earlier steps:`; `- TIMPVJS05:` lines in docs/DECISIONS.md

## Do not change

connectors/call.ts, registry.ts, oauth/; the other connectors; any list in another way than by an added line. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

**Entry** `jobber`, feature `intake.jobber`, fixed host `api.getjobber.com`, `oauth`: flow `code`, `/api/oauth/authorize` and `/api/oauth/token`, `scopes: []` (they are ticked on the app; none is sent), `clientAuth: 'body'`, the two variables, **no `revokeUrl`** (none is known). `secrets: []`: the vendor's own sign-in is the only way in, nobody can paste a token, so there is no key for one (board order 507).
Policy `{ timeoutMs: 10_000, maxResponseBytes: 4_194_304 }`. The house code sends PKCE, refreshes under one lease and stores the new token before use, which rotation needs.

| Operation | Inputs | Output |
| --- | --- | --- |
| `import_page` | `list` (clients, properties, requests, quotes, jobs, visits, invoices, users_activated, users_deactivated, quote_lines, client_notes), `first` 1 to 100, `cursor`, `updated_since` (only clients, requests, quotes, invoices), `newest_first` (only jobs), `ids_only` (only quote_lines, client_notes) | `{ rows, next?, total, old?, waitMs? }` |
| `import_rest` | `list` (quote_lines, client_notes), `id`, `first`, `cursor` | `{ rows, next?, total?, gone?, old?, waitMs? }`; `total` always but with `gone`; without `cursor` from the first row |
| `import_fields` | `object` (the five, and `team`), `kind` (`TEXT`, `NUMERIC`, `TRUE_FALSE`, `AREA`, `DROPDOWN`, `LINK`), `cursor` | `{ rows, next?, old?, waitMs? }` |
| `import_account`, `current_account` | none | `{ id, label }` |

- **Every request** is a POST to the one path with the bearer placeholder, `X-JOBBER-GRAPHQL-VERSION: 2026-09-25` (a constant; a test holds it against the text typed by hand, the fake takes any), `content-type: application/json`, and a body `{ query, variables }` (exactly these two; `variables` is `{}` where the document names none). `query` is one of a fixed set of texts made at load from constants, chosen by closed sets; no input ever becomes part of it. Export the set for the
  tests. Variables: `first`, `after`, `since`, `id`, only those the document names. Nested lists have constant sizes (20 lines, 10 notes, 20 tags, 10 users, 10 jobs; 1 where only `totalCount` is asked)
- `ids_only: true` takes a document of its own that asks the parents' `id` alone, no nested list: TIMPVJS07a passes a parent with it whose nested page is too big. TIMPVJS02's report has none, so write it here; it costs next to nothing and passes `checkDocument`
- Inputs are checked with `ConnectorInputError`; an unknown one is refused, `null` is none. Never more than 100 in `first`: Jobber would cut it without a word. Cursor: printable ASCII without space and braces, up to 2,048 characters unless the facts say more; the id likewise up to 500; the time RFC 3339 in UTC that exists
- **Answers.** First `errors`: a list that is not empty is never rows, whatever `data` holds beside it. In this order: a code `THROTTLED` gives `rate_limited`, but `too_large` when `requestedQueryCost` is above `maximumAvailable` (it would wait for ever); a code `UNAUTHENTICATED` `signed_out`; `INTERNAL_SERVER_ERROR` (F26,
  from memory) `unavailable`; a message with `hidden due to permissions` `not_allowed`; everything else `refused`. The vendor's text is only looked at, never handed on. Status 429 is `rate_limited` (no `Retry-After` is known), 401 `signed_out`
- A `data`, list, `nodes` or `pageInfo` that is missing or of another kind, an item that is no object, or `hasNextPage` without a cursor that fits the pattern is `bad_answer`. The end is `hasNextPage` false, **never** a page with fewer rows than asked. An empty 204 or 304 is `{ rows: [], empty: true }`, so that the source can
  tell it from a last page. In `import_rest` a parent that is null without an error is `gone: true`
- `rows` are the vendor's objects as they come; for `quote_lines` and `client_notes` the parents with their nested list. These two documents also ask `totalCount` of the nested list. TIMPVJS02's do not; here this brief wins. They then cost 4,840 and 2,100. A nested list, its `nodes`, `pageInfo` or `totalCount` that is missing or of another kind is `bad_answer` (the count: no safe whole number).
  `import_rest` gives the `totalCount` of its nested list as `total`.
  Every document of `import_page` asks `totalCount` and gives it as `total`; missing, negative or no safe whole number (`Number.isSafeInteger`) is `bad_answer`, since without it a lost row could not be noticed. `old: true` when `extensions.versioning.version` is there and is not the version sent, or a warning stands beside it: a version that has run out is served by an older one without a word
- **`waitMs`**: when the pool has less left than this answer's `requestedQueryCost` (the next page must fit with its requested cost, not the actual one), the time until it holds that much, from the three numbers of the answer, rounded up, at most a day. A missing, negative or odd number is no wait. It stands beside the rows, never in their place
- `test` is `current_account`, a separate operation. It differs from `import_account` in one thing: its `read` throws `ConnectorInputError` when the answer holds an error or cannot be read. `connections.test` looks only at the status and would call a hidden or throttled answer in a 200 a success; thrown, it records `invalid_answer`. No operation has `rows`, `raw` or `readError`. If `ConnectorOperation` has `sources` by now, every `import_*` sets `['import']`
- The head of the file: where the facts come from, what is not confirmed, that nothing was checked against Jobber; that TINT2 will add sending operations to this file later
- `pnpm check` refuses the bare words deal, contact, company and companies in code and strings of src, documents included; `companyName`, `isCompany`, `contactName` pass. Never build such a word from parts

## Done when

- describes `registered`, `fixed documents` (each passes `checkDocument`, is one of the fixed set for every input, and none is anything but a query), `import_account`, `import_page`, `import_rest`, `import_fields`, `current_account` (through `connections.test`: a good answer passes; a hidden, a throttled and a refused one in a 200 do not)
- describe `refuses`: each bad input makes no request and no call record; `errors in a good answer`: both wordings, with partial and with no `data`, rows beside an error, two errors at once
- describe `limits`: waits reckoned by hand, one where requested and actual cost differ, throttled in a 200, dearer than the pool, 429; an answer of another version
- describe `sign-in`: with the fake vendor's rotating tokens two calls at once make one refresh; 503 at the token address is `unavailable` and the connection stays signed in
- describe `secrets`: no token in an answer, an error or a call record. **Known gap, medium, owner TIMPVG (its step TIMPVGS10a, not in main):** a token the vendor writes in JSON `\u` escapes passes call.ts. Name it in the report; write **no** test that expects it, since that test turns red when TIMPVG merges
- describe `who can call`: a data source and a scheduled import are refused; feature off is `connector_off`. **Known gap until TIMPVH:** a workflow step can call `import_page` on a colleague's sign-in today. Name it in the report; write **no** test that expects the call to succeed, since TIMPVH turns it red
- DECISIONS: `intake.jobber` is granted to no workspace, a test workspace included, before TIMPVH and TIMPVGS10a are in main
- the lists have their lines, the line `Package run:` is in the report, the type check and the phases pass

## Out of scope

The source; anything that writes at Jobber; webhooks; a live call.
