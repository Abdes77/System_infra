# TIMPV1S04 · The runner, and the word import in the call source

## Gate note (chain C, differences 5 and 8)

The gate runs the step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint` and
`--only check`. It asks for proof of one full `pnpm verify` (about 1,150 to 1,370 s here):

- Run it **once, last**, in the background, after everything else passes (`pg_ctlcluster 16 main start`
  first). Run it again only if a file changed after it. A failing test is not `exit 0`.
- Right after it ends: `cp .tmp/verify/vitest.json .tmp/timpv1-verify-TIMPV1S04.json`. The gate reads the
  copy: no failed test, and a passing entry for `packages/server/test/intake/sources/kit.test.ts`.
- Write `Verify: exit 0 in <s> s` at the start of a line of your report, with the file and test counts.
- One known failure is not this track's: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9
  with 404 on a new database (chain B's pull request 103 repairs it). Never repair, change or skip it. If it
  is the **only** failing file, write the true exit code instead, exactly
  `Verify: exit <code> in <s> s, only packages/server/test/limits/import-start.test.ts failed`; the gate
  accepts that line when the copy agrees, and never `exit 0` beside a failure.
- If only test files outside this track fail, run those files alone. If they pass, run the full verify once
  more and name both runs in the report. The gate still wants a clean copy, or the known failure alone.
- **Reviewer:** no change, no full run. A change only under `packages/server/src/intake/sources` or
  `packages/server/test/intake/sources`: the step's tests and the three `--only` phases. A change to
  `call.ts`, `connectors/types`, features.ts, the catalogs, `registry.test.ts` or `oauth-fake.ts`: a new full
  run, with a new copy and a new line in the step's report.
- Leave no vitest or verify process running that you started.

## Outcome

`run.ts` drives a source through the connector gate: one connection, only its read operations, every
answer checked, waiting and stopping by rule. The kit's cases, written before it, pass. The review is
done by an agent that did not see this work, because the runner decides which connection is reached.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

## Read

- autobuild/SPEC.md Q40.202, Q40.203; docs/design/part-40-sources.md sections 3 (S1, S4, S5, S6), 4, 5;
  docs/design/part-40-sources-review.md section 1 and findings 1 to 4
- autobuild/reports/TIMPV1S01.md, S02 and S03; packages/server/src/intake/sources/ (all files)
- packages/server/test/intake/sources/ (all files); packages/server/src/connectors/call.ts, store.ts
  (`readConnection`), oauth/refresh.ts (`refreshConnection`), index.ts

## Owns

- packages/server/src/intake/sources/run.ts, and define.ts and index.ts where the runner needs it
- packages/server/src/connectors/call.ts: **one word**
- packages/server/test/intake/sources/run.test.ts (new); kit.ts, breakers.ts, kit.test.ts and fakes/sample.ts
  for repairs only
- docs/DECISIONS.md: `- TIMPV1S04:` lines in the track's section

## Do not change

- `cases.ts`: the specification; the gate compares it with S03's commit, also after the review. The tests of
  S02. `registry.ts` and `tools/checks/connector-call-sources.mjs` stay as on `main`.
- `kit.ts`, `breakers.ts` and `kit.test.ts` ran for the first time against nothing, so they may be repaired
  when they are wrong. No case is ever loosened. Each change is a line under `Kit changes:` in the report
  (or "none"): what, why, and why nothing became easier to pass. The reviewer checks each one.

## Interfaces

**`call.ts`**: the type becomes exactly
`export type ConnectorCallSource = 'test' | 'workflow' | 'schedule' | 'import';`. If `main` has gained a
word meanwhile, keep it and add `'import'` at the end. The gate allows this one word and nothing in
`registry.ts`: other chains have unmerged work in both.

**`openSource`**: `connection_off` unless the connection exists for this tenant, is active, is of one of the
source's connectors, and `connectors.core`, the connector's own feature and the source's feature are all on.
The public type of the result shows no `ctx`; the source gets it only for the time of one question.

**`ctx.call`** refuses an operation outside `operations` without calling, and more than `pace.maxCalls` calls
in one question, and any call after its question has ended. It calls with `source: 'import'`. Codes:

| From `callConnector` | To the source |
| --- | --- |
| `oauth_refresh_failed`, `oauth_not_connected`, `oauth_no_refresh_token`, `secrets_unavailable`, 401 | `signed_out` |
| `connection_missing`, `connection_disabled`, `connector_off` (V5) | `connection_off` |
| 403; 404; 429 | `not_allowed`; `not_found`; `rate_limited` |
| `response_too_large` | `too_large` |
| `oauth_refresh_busy` and every other transient code | `unavailable` |
| an output `{ error: <SourceErrorCode> }`; an unknown word there | that code; `bad_answer` |
| everything else | `refused` |

A failure keeps its HTTP `status` (V1), so a source can turn a 400 on a used cursor into `cursor_expired`.
Thrown errors never leave the runner (V2, made narrower): an error from reading or judging an answer, or from
the source's own code, is `bad_answer`; an error of our own database or connection inside `callConnector` is
`unavailable`, so that a short fault of ours does not end a customer's read. Only the class name of the error
is logged, never its text. Say in a decision line how the two are told apart. A thrown `onPage` is
different: it ends the slice with `again`.

**`readPage`** checks against `SOURCE_LIMITS`: rows, columns equal to the `fields` given and in their order,
row lengths, one non-empty id and one `changedAt` per row, cursor and mark at most 65,536 characters (V7),
the cursor not the one just used, `waitMs` 0 to a day (V11), notices of the right shape (V8). Else
`bad_answer`. Cells, ids, deleted ids, cursor and mark go through `cleanText`; an id left empty is
`bad_answer` (V3). A cell over 100,000 characters is cut, without splitting a pair, and counted.

**`askSource`** asks everything but pages, with the same cleaning, limits, catching and call cap through one
shared function, and the same token refresh first.

**`readSlice`**:

- A state with `done` answers `done` with its `mark` and calls nothing. A state with `notBefore` in the future
  answers `again` with the seconds left.
- The time counts everything (V4). For a connector with `oauth` it first calls `refreshConnection` with
  `within` = the 60 s of `callConnector` (`OAUTH_REFRESH_WITHIN_SECONDS`) plus the slice's budget plus a margin,
  at least 80 s, so that no page of the slice refreshes again. A page starts only while the time used
  plus `maxCalls * timeoutMs` is under 15,000 ms; otherwise the answer is `again`, also when no page was
  read yet. The first page needs no exception, since the worst case is at most 12,000 ms.
- Two timeouts of the gate in a row halve `size` too: a page may simply be too slow.
- `too_large` halves `size` down to 1; the smaller size stays in `ReadState`. At 1 it stops with `too_large`.
- Pace: waits up to 2 s inside the slice, else `again` with the seconds left. `waitMs` of a page counts as
  such a wait, and what is left of it goes into `notBefore`. A page that worked clears `refusals` (V11).
- A refusal goes through `nextWait` with the state's `refusals`.
- `again` hands on nothing twice: the state moves only after `onPage` returned.
- Rows and bytes are counted in the state; reaching a limit stops with `too_many_rows` or
  `too_many_bytes`, and what was handed on stays.
- A read that never ends stops: pages without rows in a row are limited (choose the number so that
  250,000 parents, 100 at a time and two pages for each hundred, all without children, still pass; a
  decision line). The code is `bad_answer`.

## Done when

- every case of the kit passes for the sample and every breaker is caught; `.tmp/intake-sources/sample.json`
  shows 0 missing, 0 repeated, 0 bad requests, 0 found
- `run.test.ts` has describes `openSource` (another tenant's connection, wrong connector, disabled, each
  of the three features off), `ctx.call` (every row of the table, a call after the question ended),
  `askSource`, `readPage` (every limit) and `readSlice` (each rule above)
- V1, V2, V3, V4, V5, V7, V8, V11: a named test and a report row for each; V4 with a slow token endpoint
  of the fake vendor: the slice answers `again` in time; and a token with 65 s left is refreshed once, before
  the first page, and not between two pages
- the fixed text of S03 is gone from packages/server/src, and `call.ts` differs from `main` by the word only
- the report has `Kit changes:`; the decisions section has `- TIMPV1S04:` lines
- the three `--only` phases exit 0; last, one full `pnpm verify` as in the gate note

## Out of scope

The job that calls `readSlice` and the check of the person's right (TIMPVW: say so in the doc comment of
`openSource`). `ConnectorOperation.sources` (TIMPVH). Pipedrive.
