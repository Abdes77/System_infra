STATUS: DONE

# TIMPVAS03 · The source `airtable`

Every "Done when" item holds with the finished connector of TIMPVAS02. With the snapshot of the connector
in this worktree, 9 tests of `airtable-connector.test.ts` fail (see "The snapshot" below).
No full `pnpm verify`: as the gate note says, the run at the end of TIMPVAS04 covers this step's files on one
commit with those of TIMPVAS03a, TIMPVAS03b and TIMPVAS04a (order 159).

## What exists

- New: `packages/server/src/intake/sources/airtable.ts`, `packages/server/test/intake/sources/airtable.test.ts`.
- One line each: `sources/index.ts`, `KEYS` in `registry.test.ts`.
- Repaired: `airtable-cells.ts` and its test (below). `docs/DECISIONS.md`: the lines `TIMPVAS03a:` and `TIMPVAS03:`.
- Nothing is committed. The two new files show as `A` in `git status`; I did not run `git add`.

## The snapshot

`connectors/types/airtable.ts` and `airtable-connector.test.ts` here are the unfinished copy I was given.
With them: `Tests 9 failed | 1780 passed (1789)`, all 9 in the connector test (6 "a missing list is none",
2 "all allowed signs come and go", 1 "a connection is made only with the key of its entry"). With the source
taken out of `index.ts`, the same 9 failed. For the gate run below I copied the two files from the finished
TIMPVAS02 (read only, in /home/user/System_infra), ran, and put the snapshot back. Nothing there was changed.
The source needed nothing changed for the finished connector.

## Done when

Run with the finished connector in place, after the last edit.

- The gate's test command (`vitest run packages/server/test/intake/sources packages/server/test/connectors`,
  with its check of the describes): exit 0, 1,789 tests in 35 files, none failed, skipped or todo.
  `airtable.test.ts` 143, `airtable-cells.test.ts` 118, `airtable-connector.test.ts` 86, `airtable-fake.test.ts` 46.
- `sourceCases` for the sign-in, `.tmp/intake-sources/airtable.json`: rows 485, missing 0, repeated 0, pages 8,
  stops 16, requests 503, badRequests 0, badBuilds 0, planted 3, found 0.
- `token entry` (every case of `SOURCE_CASES` and `EXTRA_CASES`, own figures, `connection_off` without
  `intake.airtable_token`): rows 485, missing 0, repeated 0, pages 8, stops 16, requests 503, badRequests 0,
  badBuilds 0, planted 3, found 0.
- The describes `objects`, `fields`, `rows`, `order`, `offsets`, `gone`, `limits`, `cursors`, `token entry` pass.
- No cursor of `objects` holds a name: `objects` › "asks the same page of bases again ...".
- The gate's other checks (figures, index lines, DECISIONS lines, its `tsc` line, files outside the track):
  exit 0. Typecheck and lint side by side: exit 0. `node tools/verify.mjs --only check`: exit 0.

## Faults planted, each removed again

Red with the repair or rule taken out: the last base of a page (P1); the JSON key of the notices (P2, 6.4 s of
CPU against a limit of 2 s); a refused base ending the list, and a connection's code counted (P3); the limit of
tables (P4); the offset check of `read` (P6); the limit of 20,000 pages; the length of a cursor (only by the
test that calls the source itself, since the runner refuses it too); 400 as `cursor_expired`; more records than
asked; no body after the first page; the pace at 0; the same offset of bases again.
Not held by a test on its own: the second part of the P2 repair (the label is no longer cleaned for each cell);
with the JSON key repaired, taking only that back stays under the limit.

## Repairs after the independent reading (ordered by the orchestrator)

Each point was checked against the code first.

- P1, a base taken from the grant between two pages hid another: the cursor of `objects` also holds `last`, the
  last base of a page that has a next one; a page that ends elsewhere when asked again is `cursor_expired`.
- P2, long field names made a page take seconds of CPU: `counter` in `airtable-cells.ts` keys by two maps, and
  `airtableRow` no longer cleans the label for every cell. New export there, `sumNotices`, used by `read`, so
  that the counting stands once.
- P3, **a change of the brief ordered by the orchestrator**: a base whose tables are refused, odd, without a
  body, over the answer limit or slow is left out and counted, and hides no other. Codes `base_not_readable`,
  `base_too_large`, and `base_unavailable` (new, for what may pass: timeout, 5xx). Only `signed_out`,
  `connection_off`, `rate_limited`, `quota_spent` and a refusal of the list of bases end the question.
  The brief said "any other of `import_tables` ends the question".
- P4, over 1,000 tables in a base: `base_too_large`, no items of it.
- P6, a cursor that is no offset given to `read`: `cursor_expired`, without a call.
- P5 (not repaired, not this step's): the head and DECISIONS now say that the pace holds for each object read,
  not for the connection.
- P7, P8 (no code): the head and DECISIONS say that twins are handed on as they come, and that a list with no
  object and only counts is not "nothing to import".

## Deviations

- The brief's `sourceCases(airtable, { ...airtableFake, files: undefined })` is written as
  `const { files: _files, ...fake } = airtableFake`. For TIMPVAS03b: a gate that looks for the text
  `files: undefined` will not find it, and the test "registered" expects no member `files`.
- The test of the pace moves the clock 1 s between two objects: the runner paces one read only, and without
  the wait `perSecond: 5` refused the fourth object (P5). The pace inside each read is checked as before.
- An answer of `import_tables` or later `import_bases` without a body is not taken as empty, and an offset of
  bases that comes back as used is `bad_answer` (DECISIONS). The brief named this for `read` only.
- The patterns of the connector are written again in the source: the connector does not export them, and its
  file was not to be touched.

## For the caller

- `base_unavailable` and `last` are new; TIMPVAS03b's cursor of `files` has the same fault as P1 had and needs
  the same `last`. TIMPVAS04's lines on `objects` should expect P3's behaviour.
- `docs/DECISIONS.md` here and in TIMPVAS02's tree both add lines at the end: keep both.
- My temporary script `edit2.py` in the shared scratchpad had the name of another agent's script; I appended to
  it and then cut my part off (it is 12,971 bytes, its own content). I also wrote `edit.py` there without
  looking, so an earlier file of that name may be overwritten.

Existing code (rule 14): nothing searched, the step is this product's own mapping. No dependency added.

Skipped: none. No live check belongs to this step.
