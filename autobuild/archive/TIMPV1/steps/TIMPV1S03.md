# TIMPV1S03 · The kit first: cases, a made-up source and one that breaks each rule

## Gate note: this step ends with failing cases, on purpose

The runner is written by the next step, S04. Until then the kit's cases fail, so `pnpm verify` cannot
pass: **do not run it, and write no `Verify:` line**. Write `No full verify:` with that reason instead.
Nothing is skipped, marked `todo` or `fails`. The gate reads the test report and accepts a failing test
only when its message holds the one fixed text below. S04 turns on exactly one file:
`packages/server/test/intake/sources/kit.test.ts`. The gate also type-checks the kit (no tsconfig holds the
test files) and runs the tests of `packages/server/test/connectors`.

**Reviewer:** the gate cannot see a hollow case. While the runner is missing, every case stops at its first
runner call, so read each case past that call: what does it assert, and could a wrong source pass it?

## Outcome

`sourceCases(source, fake)` proves any source against a fake vendor through the real gate. A made-up
source that obeys every rule, and one broken source per case, show that the kit itself tells right
from wrong. These cases are the specification of the runner.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

## Read

- autobuild/SPEC.md Q40.202, Q40.205; docs/design/part-40-sources.md sections 4 and 5;
  docs/design/part-40-sources-review.md section 1; autobuild/reports/TIMPV1S01.md, TIMPV1S02.md
- packages/server/src/intake/sources/ (all files)
- packages/server/test/connectors/call.test.ts (seeding, `setEgressForTests`, `createTestEgress`, `callRows`,
  `trailOf`), needles.ts, oauth-fake.ts, and oauth-refresh.test.ts lines 150 to 207 (storing tokens)
- packages/egress/src/testing.ts; docs/HOWTO.md "Write a test that runs beside the whole suite"

## Owns

- packages/server/test/intake/sources/: `cases.ts`, `kit.ts`, `breakers.ts`, `kit.test.ts`, `fakes/sample.ts`
- packages/server/src/intake/sources/run.ts: **the contract only** (below)
- packages/server/test/connectors/oauth-fake.ts: additions only. `startFakeVendor` gets an optional handler
  for paths it does not know, so that the signed-in entry needs no second OAuth fake; without the option
  it answers as today
- docs/DECISIONS.md: `- TIMPV1S03:` lines in the track's section

## Do not change

The files of S02 and everything else (protected).

## Interfaces

**`run.ts`** declares, fully typed and documented, what S04 fills. Each body only throws
`new Error('source runner: built in TIMPV1S04')`. This is agreed here and must be named in the report, not
presented as finished:

- `openSource(db, actor, { connectionId, source, features }): Promise<Outcome<OpenSource>>`. `source` is the
  source object, not a key. `OpenSource`'s public type shows no `ctx`.
- `askSource(open, what, q): Promise<Outcome<…>>`, the one way to ask `account`, `objects`, `fields`,
  `pipelines`, `users` and `files`, typed by `what`; `not_found` when the source has no such member
- `readPage(open, q: ReadQuery): Promise<Outcome<ReadPage>>` (`ReadPage`: the checked page and its `cutCells`)
- `readSlice(open, q: SliceQuery, { budgetMs = 15_000, limits, onPage, clock })` with `SliceQuery` = object,
  fields, params, since and `state: ReadState | null`; `onPage(page, state)`; `clock` = `{ now(), sleep(ms) }`,
  the real one by default. The answer is `{ state: 'done', mark? }`, `{ state: 'again', afterSeconds, code? }` or
  `{ state: 'stopped', code }`, each with `read: ReadState`; `code` is a `SourceErrorCode`, `too_many_rows` or
  `too_many_bytes`.

**`cases.ts`** is data without imports (the gate loads it with plain Node):
`SOURCE_CASES: { id, expects, needsRunner }[]` and `BREAKER_CASES: { id, breaks, needsRunner }[]`, where
`breaks` is a case id; every case has at least one breaker. `needsRunner` is true for each case that must
fail until S04. From S04 on this file is frozen. Case ids, all required:

- reading: `complete`; `stop-every-page` (also after the last page: then 0 further requests, the same rows, and
  `done`); `save-throws` (`onPage` throws at each page in turn); `same-columns`; `changes`; `mark` (the end of a
  read gives a mark, and a read from it only the changes); `expired-mark` (`cursor_expired`); `deleted` (ids
  the vendor names as gone are in `deleted` and not in the table); `lists-complete` (objects, fields,
  pipelines, users and files through `askSource`, every page; the fields joined by `joinFields`); `three-pages` (V9: the largest object gives at least three pages), `row-deleted` (V9: for each
  list the fake names as read by offset, a row before the cursor is deleted between two pages; the
  answer is `cursor_expired`), `account` (V6), `notices` (V8), `bad-text` (V3: U+0000 and a lone surrogate
  in a cell and in an id)
- only reading: `only-reading` (requests received), `only-reading-operations` (what each `import_*` builds from
  the fake's sample inputs), `policies` (fails when a built policy has no `timeoutMs` or one above
  `pace.timeoutMs`, has no `maxResponseBytes` or another than 4,194,304, has `maxRedirects` above 0, or names a
  host)
- `secrets`: the planted values (token; for a signed-in entry the access and the refresh token) in pages,
  lists, codes, call records and audit rows. The fake echoes them in the forms the gate cleans (`formsOf` in
  packages/egress/src/request.ts: plain, URL-encoded, JSON-escaped); the search uses every form of `needles.ts`
- answers: `http-401`, `http-403`, `http-404`, `http-429`, `http-500` (V1: the source sees `status`), `hang`,
  `too-large` (over 4 MiB, then smaller pages), `cut-off` (both: a transfer cut short is `unavailable` and the read goes on after it; a
  truncated JSON text is `bad_answer`), `not-json`, `deep-nesting` (V2:
  10,000 levels), `empty-body` (V2), `repeated-cursor`, `expired-cursor`, `switched-off` (V5: the connection is
  disabled, then removed, between two pages; `connection_off`), `never-ending` (new cursors, no rows)
- attacks: `hostile-cursor`, `hostile-object`, `hostile-param`, `hostile-id` (a path, host, scheme, line break,
  `{{secret:token}}`), `foreign-next` (a next address on another host)

**`kit.ts`** exports:

- `SourceFake`: hosts, its entries (each with connector, settings, secrets, sign-in if any); its handler; the
  rows it holds per object with their ids; sample inputs per operation; allowed constant POSTs; lists read
  by offset and how to delete a row; what a changes read must give; its mark objects and deletions. Where
  a source has none of a kind, the case checks that the source declares none either, and says so.
- `startSource(source, fake)`: seeds a tenant and a connection (token or signed in through `oauth-fake.ts`)
  and puts the real gate in front of the fake. A wrapper adds the faults, so no vendor fake writes them.
- `runCase(id, source, fake)`: a plain function that throws `SourceCaseError` with `caseId` when the source is
  wrong; any other error passes through unchanged. `sourceCases(source, fake)` makes one `it` per case in
  `describe('source cases: <source key>')`, the title starting with `[<id>]`. It runs once per source: `secrets`,
  `http-401`, `switched-off` and `stop-every-page` loop over all entries of the fake inside their one test.
- figures for KIMP20 to KIMP22, written to `.tmp/intake-sources/<source key>.json` after the cases: `rows`,
  `missing`, `repeated`, `pages`, `stops`, `requests`, `badRequests`, `badBuilds`, `planted`, `found`, counted, not
  assumed. `pages` is the pages of one complete read; `stops` counts the runs cut off after a page, at least
  one per page. `repeated` comes from an append log of (page, id) for each `onPage` that committed: ids
  committed more than once. A page whose `onPage` threw does not count.

Stopping means: the state goes through `JSON.stringify` and back, and a new `openSource` goes on from it. Rows
are kept by id, as staging will. For `hang` the wrapper lowers the gate's timeout to about 300 ms; all
other waiting uses the injected `clock`. No case comes near 5 s.

**`fakes/sample.ts`**: the made-up connectors, source (key `sample`) and fake: three objects, one read by cursor,
one by offset and one with a mark and a deletion; users, pipelines and files; a token entry and a signed-in
entry. It uses existing feature keys. **`breakers.ts`**: at least one small change of the sample per case; a
breaker is not registered, only handed to `openSource`. Needed among them: one that hands on the overlap row
of an offset list (`repeated` must rise) and one that starts again after `done`. In
`describe('kit breakers')`, titles starting with `[<breaker id>]`, each expects a `SourceCaseError` with that `caseId`, and rethrows anything else.
`describe('kit harness')` tests the kit's own parts that need no runner; these pass now.

## Done when

- the gate's reading of `kit.test.ts` holds: one test per id in both lists, a breaker for every case, every
  failure carries only the fixed text, no `needsRunner` case passes
- the harness tests, the four test files of S02 and the tests of `packages/server/test/connectors` pass
- the type check of the kit passes
- V1, V2, V3, V5, V6, V8, V9: each is one of the cases above, with a row in the report
- the report has `Passes without the runner:` with each such case and why, and `No full verify:`
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- docs/DECISIONS.md has `- TIMPV1S03:` lines

## Out of scope

The runner's body (S04); Pipedrive (S05, S06); 25,000 rows (S07).
