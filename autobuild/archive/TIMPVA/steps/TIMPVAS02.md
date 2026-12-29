# TIMPVAS02 · The connectors `airtable_signin` and `airtable`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", none failed, skipped or todo, a type check of the step's test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line for your test file too.

**How many tests the whole suite has**, measured on this branch's base by loading every test file; the gates of TIMPVAS02, TIMPVAS04 and TIMPVAS05 take no full run with fewer. A test that is skipped counts in `numTotalTests` in a real run as well.

Base: 96850 tests in 2400 files at b069e2035

(96,863 were counted while TIMPVAS01 was being built, so a few of them may be its own; the floor is set just under.)

**Hold one test file before the full run**: packages/server/test/inbox/ai/kpi.test.ts. `git fetch origin`. If its blob in `origin/main` is no longer `1b9039da489fa4dcd9276eb26234805b9b2214e5`, `main` has the repair: `git checkout origin/main -- packages/server/test/inbox/ai/kpi.test.ts`. Else `git fetch origin claude/keeper-repairs-2-c && git checkout 66ed8d51b -- packages/server/test/inbox/ai/kpi.test.ts` (order 453 allows it).
Take that **one path**, never the commit: it also changes FINDINGS, a report and DECISIONS. The gate takes either blob. Run the file once alone, and write the DECISIONS line (from where the file came, and that it is held until `main` has it, or that `main` has it).

When the step's own tests and the three phases pass, run the full verify **once, last, in the background, to its end**: about 60 to 75 minutes on these machines (3,691 s and 4,234 s were read on the present suite), so never stop it for its time. One CPU stays free, old test tenants go first, and the exit code is written by the same command:

```
mkdir -p .tmp && rm -f .tmp/va-verify-TIMPVAS02.* && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/airtable.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts packages/server/test/intake/sources/kit.ts packages/server/test/intake/sources/kit.test.ts packages/server/test/intake/sources/fakes/airtable.ts packages/server/test/intake/sources/airtable-fake.test.ts packages/server/test/intake/sources/airtable-connector.test.ts packages/server/test/inbox/ai/kpi.test.ts > .tmp/va-verify-TIMPVAS02.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify; e=$?; cp .tmp/verify/vitest.json .tmp/va-verify-TIMPVAS02.json; echo $e > .tmp/va-verify-TIMPVAS02.exit
```

The gate reads these files: exit code 0, nothing failed, at least 96850 tests (the count at `b069e2035`), `airtable-connector.test.ts` in it, begun after the first line above and after the last commit of TIMPVAS01, and every file of the first line unchanged since. Write exit code, seconds and number of tests into your report.
**Beside it only reading** (a check of the briefs of TIMPVAS03a and TIMPVAS03 against the finished connector, a first reading of the connector for the review, and TIMPVAS03a's builder may write in its own worktree without running anything): no test, type check, phase or gate.
**If it is red outside the track**, by time or load: with nothing else running `su postgres -c 'psql -c "drop database erp_test"' && pnpm db:setup && pnpm db:migrate`, then all three lines **once** more. Name every red file and both runs in the report. If it is red outside the track again, stop there and report it: the orchestrator repeats only these lines on a quiet machine, not the step. A red file of the track is repaired.
A red that is time only, with every test passing, is written down as that (autobuild/CHAIN_C.md, difference 5), **never as exit 0**; the gate stays strict and the orchestrator decides. Raise no limit, change no other test. Stop what you started.

**Reviewer.** You did not see the work; try to break it: another host, a path out of an id, a write, a secret in an answer, a scope too many, a token connection that reads while only the sign-in is switched on. Follow every operation to **all** its callers: the runner, a workflow step, data sources, scheduled imports, the connection's test. Run the step's tests even if you change nothing, plant faults of your own and see red, and list in the review what you ran and what you read.
Only the full verify has a limit: repeat it if you change one of the files in the gate's hash, and not otherwise.

## From TIMPVAS01 and its review (this wins where the text below differs)

- `Retry-After` is documented for a 503, not for a 429: the head of the file does not say that no such header exists.
- A refresh ends the previous access **and** refresh token (OAuth reference, read 2026-12-25).
- `INVALID_REQUEST_UNKNOWN` is documented (page of errors).

## Outcome

A connection to Airtable can be made by signing in or by a personal token, tested, and called for reading, nothing else. Two feature keys exist, both off, so that signing in can later be switched on without the token. Nothing ever calls Airtable here.

## Read

- autobuild/SPEC.md Q40.265, Q40.266, Q40.270; docs/design/part-40-sources.md section 4 "In the connector file"; autobuild/reports/TIMPVAS01.md
- packages/server/src/connectors/types/pipedrive.ts (the pattern: head, `only`, `whole`, `textLike`, `odd`, `POLICY`, `readAnswer`, one function for a second entry); registry.ts (`oauth`, `readError`); meta-messaging.ts `graphErrorDetail` (the pattern of `readError`); intake/sources/run.ts lines 262 to 285 (which keys a read needs)
- packages/server/test/intake/sources/pipedrive-connector.test.ts lines 1 to 140; fakes/airtable.ts; packages/server/test/connectors/oauth-fake.ts
- docs/HOWTO.md "Add a connector", "Add a connector with OAuth", "Add a feature key", "Add a source to read from" points 2 and 5

## Owns

- packages/server/src/connectors/types/airtable.ts (new); one line `import './airtable.ts';` in types/index.ts
- packages/server/test/intake/sources/airtable-connector.test.ts (new)
- own lines only: packages/config/src/features.ts; packages/api-contract/test/contract.test.ts (both keys in the list **and** in the long title of that test); packages/server/test/connectors/registry.test.ts (`KEYS` both, `KEYS_WITH_OAUTH` only `airtable_signin`); en.json and ar-XB.json in packages/i18n/locales (`pnpm i18n:test-language` makes the second);
  .env.example (`# OAUTH_AIRTABLE_CLIENT_ID=` and `# OAUTH_AIRTABLE_CLIENT_SECRET=` in the block of the others)
- packages/server/test/inbox/ai/kpi.test.ts, only as the gate note says
- repairs of fakes/airtable.ts and its test, named in the report under `Fake changes:`; `- TIMPVAS02:` lines in docs/DECISIONS.md, one for each: the second feature key `intake.airtable_token` (the spec named one) and why; the token entry against the terms; the held file (order 453); what `readError` gives before TIMPVH

## Do not change

`call.ts`, `registry.ts`, `connectors/oauth/`, define.ts, run.ts, kit.ts, oauth-fake.ts, tools/checks. `src/testing.ts` and `test/billing/support.ts` leave out every `intake.` key already.

## Interfaces

**Feature keys**, after the last `intake.` source key, both descriptions ending `never writing; off unless granted`: `intake.airtable` (reading Airtable; the source and the sign-in, which also needs `connectors.core` and `connectors.oauth`) and `intake.airtable_token` (the pasted token besides; never grant it without `intake.airtable`; Airtable's terms forbid it without its permission).
The runner asks for the key of the source **and** the key of the connector, so **through the source** a token connection is `connection_off` with `intake.airtable` alone, and nothing is read with `intake.airtable_token` alone; no file of the runner changes.
**The direct call is not held by this.** `callConnector` and `createConnection` ask only for the connector's own key (`oauthUsable`, registry.ts 299): with `intake.airtable_token` alone a token connection can be made and tested, and a workflow step can call `import_page` on it. `call.ts`, `registry.ts` and `run.ts` are closed to this track, so say it in the head of the file, and `switches` pins today's behaviour in a test whose name begins `known gap:`. TIMPVH closes it for `import_*`.

**Entries**, both with the operations of one function `airtableOperations({ header })`, no settings:

| | `airtable_signin` | `airtable` |
| --- | --- | --- |
| `feature` | `intake.airtable` | `intake.airtable_token` |
| `hosts.fixed` | `api.airtable.com`, `airtable.com` (`hostOf` takes the first) | `api.airtable.com` |
| secret | none | `token` (personal access token) |
| header | `authorization: Bearer {{secret:oauthAccessToken}}` | `authorization: Bearer {{secret:token}}` |
| `oauth` | flow `code`, `https://airtable.com/oauth2/v1/authorize` and `/token`, `clientAuth: 'basic'`, scopes `data.records:read`, `schema.bases:read`, `OAUTH_AIRTABLE_CLIENT_ID`, `OAUTH_AIRTABLE_CLIENT_SECRET`, no `revokeUrl` | none |

PKCE S256 is what the flow does by itself. No revoke address exists for an integration: removing a connection deletes our tokens, and the person ends the grant in Airtable's account settings (say so in the head). Over the entry `airtable` a comment quotes the terms: an integration may not "Request or make use of a User’s personal access token"
(https://www.airtable.com/company/developer-terms, read on the day of TIMPVAS01); it is built because the spec asks for it, and stays off without Airtable's permission. The same in a DECISIONS line.

### Operations

All GET to `https://api.airtable.com/v0`, built in one place from constants and checked inputs, policy `{ timeoutMs: 6_000, maxResponseBytes: 4_194_304 }`, `output: []`, `read` through `readAnswer`, an unknown input refused (`unknown_input`). Values go into the query with `URLSearchParams` only.
If `ConnectorOperation` has a member `sources` (track TIMPVH; today it has none), every `import_*` sets `sources: ['import']`. `rows` and `raw` stay unset: without `rows` data sources and scheduled imports refuse the operation.

| Key | Inputs | Path and query | Output |
| --- | --- | --- | --- |
| `import_account` | none | `/meta/whoami` | `{ id }` |
| `import_bases` | `offset`? | `/meta/bases` | `{ rows: [{ id, name, permissionLevel }], next?, empty? }` |
| `import_tables` | `base` | `/meta/bases/{base}/tables` | `{ rows, empty? }`: the tables as they came |
| `import_page` | `base`, `table`, `size`, `offset`? | `/{base}/{table}`, `pageSize=<size>`, `returnFieldsByFieldId=true` | `{ rows, next?, empty? }`: the records as they came |
| `current_user` | none | `/meta/whoami` | `{ id }`; the `test` of both, since `import_*` belongs to sources |

- `base` `^app[A-Za-z0-9]{1,60}$`, `table` `^tbl[A-Za-z0-9]{1,60}$` (the length is not documented, so it is not checked closer; `meta` can never be a base); `size` whole, 1 to 100.
- `offset` and a `next` out of an answer: `^[!-z|~]{1,4096}$`, every printable ASCII character but the space and the braces (the gate fills `{{secret:…}}`), handed on unchanged. 4,096 characters stay under the address limit of 16,000 even when all are percent-encoded. Another form in an input is refused with no request; in an answer it is `odd()`.
- No `fields[]`, `view`, `sort`, `maxRecords` and no formula is ever sent: a view would hide records, and the order is not relied on.
- `empty: true` for an answer without a body (204, 304); a 200 without the list is `odd()`. A base id or table id in an answer that does not fit its pattern is `odd()`; an unknown `permissionLevel` stays as text. Record ids are not judged here: the kit sends odd ones, and the source cleans them; they never enter a path.

**Refusals.** `airtableProblem(status, body)`, exported and pure, answers a `SourceErrorCode` or null: `quota_spent` (a 429 whose type is `PUBLIC_API_BILLING_LIMIT_EXCEEDED`, in either form of the body), `rate_limited` (**every** other 429, whatever its word), `cursor_expired` (422 `LIST_RECORDS_ITERATOR_NOT_AVAILABLE`), `not_allowed` (403 `INVALID_PERMISSIONS_OR_MODEL_NOT_FOUND`). Every operation has
`readError` giving `{ error: <that code> }`, or null: the form design 6.5 and Q40.227 fix for TIMPVH; never a text of the vendor. **The runner cannot use it yet:** it sees the status only, `readError`'s detail reaches no source until TIMPVH, and run.ts is closed to this track. So a spent month is `rate_limited` first and `quota_spent` after an hour of refusals (S6); the wait of 30 s and more is right for both. Write it in the head and as a DECISIONS line for TIMPVH.
No `waitMs` in an output: no header is documented that says what is left.

**Head of the file.** The facts the code rests on, each with the address of its page (at least list-records, rate-limits, oauth-reference and the terms) and date, then the words `Not confirmed` and below them only what the pages do not state.

**Labels** (namespace `connectors`): names "Airtable (sign in)" and "Airtable (access token)", operations, inputs, in plain words. Labels have no help text in this catalog, so the label of the secret says it: "Personal access token (only if Airtable has allowed it)".

## Done when

- describes of airtable-connector.test.ts: `registered`, `operations` (each: address, query, header, output, through the real gate), `inputs` (every refusal makes no request), `offsets` (all allowed signs arrive as one parameter, unchanged, over two pages), `refusals` (each code of `airtableProblem`, and `readError` in exactly the form `{ error }`, 401, 403, 404, 406, a body that is no JSON), `sign-in` (exact addresses, scopes, Basic, PKCE, through oauth-fake; no revoke request on removal), `switches` (each key alone and both, through the source and by a direct call, with the test `known gap: …`), `secrets` (none in output, detail, call record or audit row, for both entries), `only reading`
- both keys are off and in no plan; the two shared tests have added lines only (contract.test.ts: its title changes)
- the three phases pass; last the full run of the gate note

## Out of scope

The source; a picker or any screen; a live call; registering an app.
