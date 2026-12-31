# TIMPVAS03 · The source `airtable`

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Done when", every case of the kit, none failed, skipped or todo, the figures of KIMP20 to KIMP22, all tests of sources and connectors, a type check of the test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line too.

No full `pnpm verify` here: the run at the end of TIMPVAS04 covers this step's files on one commit with those of TIMPVAS03a, TIMPVAS03b and TIMPVAS04a (order 159). Say so in the report.

**What runs beside it.** While this step or TIMPVAS03b is built the orchestrator may start, each with files of its own and none running a test while a phase or a gate runs here:
- a second builder in its own git worktree, who writes packages/server/test/live/intake-airtable.live.test.ts after autobuild/steps/TIMPVAS05.md (it needs only the operations of TIMPVAS02), brought in when TIMPVAS05 is issued;
- a reader of the finished connector against rows H1, H2, H9 and H12 of autobuild/steps/TIMPVAS04.md and H10, H11, H13 and H15 of autobuild/steps/TIMPVAS04a.md; its notes go to those builders;
- a reader who checks the briefs of TIMPVAS04a, TIMPVAS04 and TIMPVAS05 against the code: names, lines, what a closed file really does.

**Reviewer.** You did not see the work; try to lose a record without a word: orders that change, a stop after every page, a base or table that goes in the middle, sizes that are lowered, a refusal at each request. Run the step's tests even if you change nothing, plant faults of your own and see red, and list in the review what you ran and what you read.

## From TIMPVAS01 and its review (this wins where the text below differs)

- A world with `perSecond` or `offsetDies` gets `clock: clockOfWaits(() => s)` from the fake, never `s.clock`: its 200 ms for each request hide a loop that never waits.
- The fake answers a lost base or table with 403 only; Airtable's page of errors also allows 404. Put the 404 in by a fault of your own.
- Options: `tooFast: { form: 'error' | 'errors' | 'spent', count, after? }` and `lostTable: { table, from }`; requests are counted from 1 over all with a good token. For `quota_spent` after the hour: `count: Infinity`, with `after` large enough to let `fields` through.
- The fake's `notices` have `code`, `column` and `count`, no `object`: the source adds none.
- Carry into docs/DECISIONS.md the lines under `## For DECISIONS` of **both** autobuild/reports/TIMPVAS03a.md and TIMPVAS03a.review.md.

## Outcome

Every table of every base the person allowed can be listed, described and read whole, stopped after any page and gone on with. The list of attachments is TIMPVAS03b: here the source has no member `files`. KIMP20 to KIMP22 are at target against the fake without its files, and every case of the kit passes for the sign-in **and** for the token.

## Read

- autobuild/SPEC.md Q40.267 to Q40.271; docs/design/part-40-sources.md sections 4 and 5; docs/design/part-40-sources-review.md section 1; autobuild/reports/TIMPVAS01.md
- packages/server/src/intake/sources/define.ts, pipedrive.ts (the pattern: `placeIn`, `cursorOf`, strict zod schemas, `good`), airtable-cells.ts; run.ts lines 320 to 660 (what a call hands on, what a page and a list are checked for); packages/server/src/connectors/types/airtable.ts
- packages/server/test/intake/sources/pipedrive.test.ts lines 1 to 140, fakes/airtable.ts, kit.ts `sourceCases`

## Owns

- packages/server/src/intake/sources/airtable.ts, packages/server/test/intake/sources/airtable.test.ts (both new); one line each in packages/server/src/intake/sources/index.ts and in `KEYS` of packages/server/test/intake/sources/registry.test.ts
- repairs of airtable-cells.ts, types/airtable.ts, the fake and their tests, each named in the report; `- TIMPVAS03:` lines in docs/DECISIONS.md (at least: `waitMs` is never returned, though the spec's first text wanted it, and why; what `objects` costs and that lists have no pace; `full`), with those of `## For DECISIONS` of autobuild/reports/TIMPVAS03a.md carried over as `- TIMPVAS03a:`

## Do not change

define.ts, run.ts, cells.ts, wait.ts, kit.ts, cases.ts, other sources, `connectors/call.ts`, `registry.ts`, `oauth/`.

## Interfaces

`defineIntakeSource`: key `airtable`, feature `intake.airtable`, connectors `airtable_signin` and `airtable`, kind `sheet`, operations `import_account`, `import_bases`, `import_tables`, `import_page`, no params, no `pipelines`, no `users` (these scopes give no list of people; they stand in their cells). A comment beside the connector `airtable`: Airtable's terms forbid the token without its permission; it has a key of its own.

**Pace** `{ minIntervalMs: 500, pageSize: 100, maxCalls: 2, timeoutMs: 6_000 }`: a **`read`** makes at most 2 calls a second **for one object read at a time**: the runner keeps the wait in the state of the object. Two objects read side by side make 4, three tables of one base 6, and nothing makes the next object wait. So the line for TIMPVW: one object of a connection at a time, 500 ms between two. For one object that is under the 5 per base, under the 15 of all calls the terms call excessive, and under the 2 a second to which a Team workspace is slowed once its month is spent, so a read alone is never refused by our own doing.
No header says what is left, so `waitMs` is never returned: the pace does its work. After a 429 the runner waits 30 s and more (S6), what Airtable asks.
**The pace holds for `read` only.** `readSlice` applies `minIntervalMs`; `askSource`, which serves `objects`, `fields` and `files`, neither waits nor says that one should, and never makes a `quota_spent` of refusals. `run.ts` is closed to this track. So the truth goes into the head of the file, into DECISIONS and to TIMPVW: whoever asks for the next page of a list waits `maxCalls × minIntervalMs` (1 s) first, and after `rate_limited` 30 s, and counts the refusals itself.
What lists cost: `objects` two calls for each base, `files` as many calls as reading all tables once more; a Free workspace has 1,000 calls a month. Many workspaces reading at once can pass 15 a second together: no pace over all of them exists (a line for TIMPVH and TIMPVW).

**account**: `{ id, label: null }`; the e-mail address would need a scope more.

**Object key** `<base>:<table>` by the two patterns of the connector. A key of another form: `not_found`, no request.

**What 403 means.** Airtable answers 403, not 404, for a base or table that is gone, and the runner hands on the status only. So in `fields` and `read` it is `not_allowed`: "gone, or no longer yours to read", of **this object only**. A caller that reads many tables ends that object with the code and goes on with the next; only `signed_out`, `connection_off`, `rate_limited` and `quota_spent` are about the whole connection. A line for TIMPVW in DECISIONS.
The line for TIMPVW also says: a list without a table and with `base_not_readable` is not "nothing to import", every base may have refused.

**Our own cursors** (`objects`; `files` in TIMPVAS03b, so build it as one helper with the limit as its argument) carry `n`, the pages given so far, and end with `bad_answer` over a limit, 20,000 for `objects`: the runner refuses only the place just used, so two offsets of the vendor that take turns would go on for ever. The text of a cursor is measured **after it is written**: over 65,536 characters it is `bad_answer`. No count of bases stands in for that.

**objects.** Cursor, strict JSON: `{ n, at: <offset of this page of bases or null>, left: [base ids] | null, last?: <id of the last base of this page as first listed, only when the page had a next one> }`. One page: `import_bases` with `at`; `left` null means all bases of this answer but those with `none`; take the first, `import_tables` for it, give its tables. Next: the rest of `left`; else the answer's `next` with `left: null`; else the end.
If the page asked again ends with another base than `last`: `cursor_expired`. A base that left the page has pulled the first of the next page into it, which `left` does not name, and it would be missing without a word.
The names of bases are asked again with every page because no text of the customer may stand in a cursor (V7). Item: label `<base name>: <table name>`, `idField: 'id'`, `count: null`, `changes: 'full'`.
**One base never hides those after it.** Left out and counted, the next one comes: `permissionLevel` `none`, and tables that are refused, 403, 404, odd or without a body (`base_not_readable`); a schema over the answer limit or more than 1,000 tables (`base_too_large`); a schema that does not come, by time or 5xx (`base_unavailable`: worth asking again); a base of `left` no longer listed (`base_gone`). No base at all: `no_bases` (a company can block the integration this way).
Only a refusal of `import_bases`, and `signed_out`, `connection_off`, `rate_limited` or `quota_spent` of either call, end the question with their code; a 422 **or 400** of `import_bases` with an offset is `cursor_expired`, as in `read`. No body after the first page: `bad_answer`.

**fields.** One `import_tables`, one page, `airtableFields` (at most 1,000 items, which it sees to). The base answers, but the table is not among them: `not_found`.

**read.** The cursor **is** the vendor's offset, unchanged, checked by the connector's pattern; nothing of our own is added. One that is no offset (a cursor of `objects`): `cursor_expired`, no request. `size` at most 100. Rows through `airtableRow` with the saved fields; a field missing from a row is an empty cell; a field deleted during the read gives empty cells and no error, one added is not seen before the next `fields`. `changedAt` always null:
no member tells it, and TIMPVW stages such a row always and lets its hash decide (Q40.340).
- **Order.** Without `sort` or `view` it is arbitrary. So nothing here rests on an order: no place is counted, no last row compared, and a stopped read goes on **only** with the vendor's own offset, whose iterator holds the order. When it is not taken any more (422, or 400, with a cursor) the answer is `cursor_expired` and the object starts again from nothing; an own place is never made up. That one offset gives the same page twice, and takes another
  page size, is not documented: the live check looks.
- **A lowered size.** After `too_large`, or two timeouts, the runner asks the same offset with half the size. If Airtable refuses that, the answer is `cursor_expired`, and a caller that starts anew at 100 meets the same page again. `stoppedWith` keeps `size`, so the line for TIMPVW is: **start again from nothing, but keep `read.size`**, and only a fixed number of times for one object. A test with `offsetPerSize` shows both: at 100 it stops again, with the kept size it ends whole.
- 422 or 400 without a cursor: `refused`. A record that `airtableRow` calls null, more records than asked, `records` that is no list: `bad_answer`. A record or a table given twice is handed on twice: whoever stores keeps them by id and key (said in the head). An answer without a body: no rows on the first request, `bad_answer` with a cursor. `offset` with no records: go on (the runner counts empty pages).

**What changed: `full`.** Q40.269 takes a formula only if it is confirmed. No page of Airtable says that `LAST_MODIFIED_TIME()` works inside `filterByFormula`, how exact it is or in which zone; it is blank for records never edited, does not move for computed fields and says nothing of deletions. A wrong filter loses changes without a word; a full read costs one call for 100 records.
`since` is ignored and every row given. **No filter is built, not even unused**; the reason stands in the head, and the live check tries the formula.

## Done when

- `sourceCases` with the fake without its member `files` passes: every standard and attack case; `.tmp/intake-sources/airtable.json` has `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0 and `stops` at least `pages`
- further describes of airtable.test.ts: `objects` (also: `basesPerPage: 2` and the first base gone after page 1 is `cursor_expired`; a base that is slow, 5xx, 422, odd, without a body or with 1,001 tables is counted and the next one comes; a code of the whole connection ends it), `fields`, `rows` (also a field that is there on page 1 and gone on page 2; a page with names of 8,000 characters and a notice in every cell costs about what short names cost), `order` (a world with `order: 'changing'`, stopped after every page: whole, each once), `offsets` (422 and 400, with and without a cursor, for `read` **and** for `objects`; those of `files` are TIMPVAS03b; `offsetPerSize`), `gone` (a base or table lost at each stage of `objects`, `fields` and `read`: 403 and 404, the others go on), `limits` (every form of 429: 30 s first, `quota_spent` after the hour; the calls of a read at least 500 ms apart; with `perSecond: 5` a whole read is never refused),
  `cursors` (n over its limit; two offsets that take turns; the longest cursor one under and one over 65,536), `token entry`: **every** case of `SOURCE_CASES` and `EXTRA_CASES` through `runCase` with the same fake whose `entries` are reversed and `Figures` of its own, so that `.tmp/intake-sources/airtable.json` is not overwritten; afterwards `missing`, `repeated`, `badRequests`, `badBuilds`, `found` 0 there too; `connection_off` without `intake.airtable_token`
- no cursor of `objects` holds a name
- the report has the figures, of both entries; the three phases pass

## Out of scope

The member `files` (TIMPVAS03b); staging, profiles, the bytes of files, any screen, a live call.
