# TIMPVGS09 · Harden: both sources read as an attacker would

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours with a command of its own, as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-harden.test.ts"]}' > .tmp/google-ts-TIMPVGS09.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS09.json`

This step's full run also covers TIMPVGS05a, 06, 07, 08 and 08a, which had none that was green: google-connectors.test.ts, google-sheets-cells.test.ts, google-sheets.test.ts, google-contacts.test.ts and connectors/call.test.ts must be in it, passed.
When all of that passes, run the full `pnpm verify` **once, last, in the background, to its end**, with nothing beside it: 20 to
40 minutes here, so never stop it for its time. Then `cp .tmp/verify/vitest.json .tmp/google-verify-TIMPVGS09.json` and
write `Verify: exit 0 in <s> s` at the start of a line of your report, only if that was its exit code. The gate reads the copy: the
whole suite, none failed, this step's tests in it. Right before it, with nothing else running: `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, then `vacuum analyze` on erp_test (many old tenants made KINB9 red, measured on 24 December). Then write `uptime`, `free -m`, `df -h /`, the number of databases and the tenants in erp_test into your report.
If it is red only in files outside the track, run those files alone up to three times, write all of it down, end with STATUS: BLOCKED and start no second full run. Raise no
limit and change no other test for it. Stop what you started.

**Reviewer, call.ts.** Cut the old `cleanData` (`git show 6007dd8d2:packages/server/src/connectors/call.ts`) and the new one out side by side and run them on generated answers, as the review of TIMPVGS08a did, with random and planted marks:
the result is the same each time. Measure 1.7 million empty texts with a mark cut once (about the 0.6 s of an uncut one) and cut three times (about 35 s), and write both down. Plant "one draw only" and "a cut result is taken" and see red.

**Reviewer.** Try to break it: run the step's tests yourself, follow each call to everyone who can make it, and feed each rule an input it was not written for (a throwaway test,
deleted after). Say in your report what you ran, read and tried. The full run is not repeated for that. After a change of yours: a change only under `intake/sources` (src or test):
the step's tests and the three phases. A change to `connectors/types`, features.ts, the catalogs, contract.test.ts or
registry.test.ts: also a new full run, with a new copy and a new line in the step's report.

## Outcome

Someone with a Google account and with links, tab names, cells and contact texts of their own choosing gets nothing but
wrong text into a table. What was found is repaired, each with a test. The step's review is made by an agent that saw
neither this step nor the build.

## Read

- docs/design/part-40-sources-review.md section 1 (V1 to V11); docs/design/part-40-sources.md sections 4, 5, 10; docs/THREAT_MODEL.md
  lines 114, 115 and 182 to 185 (connectors, their secrets, OAuth) and "Data from a connected platform (track TIMPV1)"; harden.test.ts beside the kit (the pattern;
  what it shows of the runner is not shown again)
- packages/server/src/connectors/types/google.ts; intake/sources/google-sheets-cells.ts, google_sheets.ts, google_contacts.ts, run.ts; the Google tests and fakes
- autobuild/steps/TIMPVGS04.md to TIMPVGS08.md; autobuild/reports/TIMPVGS01.md "Not confirmed"

## Owns

- packages/server/test/intake/sources/google-harden.test.ts (new); repairs with a test each in the four Google files of src, the two fakes and their tests
- `- TIMPVGS09:` lines in docs/DECISIONS.md
- `cleanData` in packages/server/src/connectors/call.ts, nothing else of that file, with packages/server/test/connectors/call.test.ts and the entry TIMPVG-F2 in autobuild/FINDINGS.md

## Do not change

TIMPV1's files; tools/checks. A fault in the runner or the kit is written in the report for the orchestrator, with file and line.

## Interfaces

Look at each row, try it, and give the report a table `| H1 | what was tried | the test, or why none is needed |`:

- H1 links: every shape of host, user name, port, `..`, encoded slash, other script's letters, 100,000 characters, 21 links, lists that are no list
- H2 tab names: quotes, `!`, `:`, line breaks, `{{secret:oauthAccessToken}}`, 1,000 characters, a name like a range, two tabs alike but for case
- H3 cursors and marks: none holds a title, a header, a cell or another text of the customer's; changed by hand: other tab, other spreadsheet, other columns, `n` below `l`, sizes, `__proto__`, valid JSON of another source
- H4 answers of the wrong kind at every member either source reads: missing, null, number for text, list for object, 1e308, -0, deep, empty; an empty 204
  and 304 in the middle of every list read by cursor is `bad_answer`, never its end; a million empty rows or cells in 4 MiB
- H5 a sheet that changes at every page; one of 10,000,000 rows without content; `rowCount` that grows for ever: the read ends and says so; 429 in the
  middle of `objects` and `fields`, which have no pace (a known limit): the same cursor works later
- H5, more, from the review of TIMPVGS07: a row moved from below the last row handed on to above it, while another above it is deleted, is missing without a word, since that row, the header and `rowCount` stay; and a search of `fields`
  in small pieces compares nothing between two pages. Say whether a cheap check closes either (no more calls, no customer text in a cursor); if one does, build it with a test, else put it under `Known limits:`
- H6 slow patterns: every regular expression on text of 100,000 characters under 50 ms; no quadratic work over 1,000 rows of 500 columns
- H7 row numbers and ids: no id twice in one read; a deleted id is never a row of the same page; the hexadecimal fallback on huge numbers and `c0`
- H8 dates: day 60 and 1900, the hour skipped and repeated in Stockholm, zones by offset, an unknown zone, 23:59:59.7, years outside 1 to 9999
- H9 who can call: every operation from a workflow step, a data source, a scheduled import and the test button, as TIMPVGS05a left it; no two answers share an object. Secrets: tokens in no error, notice, log line, mark or cursor; the scope asked for is read-only and one per entry
- H10 no operation builds anything but a GET to its one host from constants and checked inputs, whatever the input; no code path uses an address out of an answer
- H11 sizes: a cell of 100,000 characters, a page near 4 MiB, a contact with 500 entries; size lowered to 1 still moves on;
  the smallest first page and `fields` of a sheet whose header row alone is too large
- H12 scopes granted in part (403 everywhere, or only on `people/me`), API switched off, blocked by an administrator: a code a screen can explain
- H7, more: pages that hold only deletions, more than 6,000 in a row: the read of changes goes on to `done` (TIMPV1's repair of TIMPVM-F1 in run.ts, which is not ours)
- H13 tenant and feature: with the feature off nothing is called; no data of the source is kept in module variables between two connections

**`cleanData`, first, before the full run** (ordered by the chain session after the review of TIMPVGS08a). With a cut mark it goes text by text, about 20 microseconds a text, so 1.7 million empty texts hold the thread 35 s. A tenant that picks a password
with a private-use character gets there about once in 1,000 calls. So: draw a fresh mark up to three times, each time the same one pass over the joined texts, and only when the mark was cut three times go text by text. No result changes.
- Each mark is drawn from the same random source, after the texts are known.
- Tests in `a cut mark`, with a planted random source: the first and second mark cut and the third fits gives the joined result (one that text by text would not reach: count the passes); three cut marks give text by text; in both the output equals the
  cleaning text by text. Planted faults "one draw only" and "a cut result is taken" are red.
- DECISIONS says that with three cut marks the time stays about 35 s, as main's output place costs on every such call today. TIMPVG-F2 stays open for the owner of call.ts for that remainder only.

## Done when

- the tests of `cleanData` above, and all of packages/server/test/connectors

- the report has `## Looked at` with a row H1 to H13, `## Findings` (severity, repair, test), `Known limits:` and `Open at high: 0`
- google-harden.test.ts and all tests under packages/server/test/intake/sources pass; the figures of both sources stay at 0
- describes `H1` to `H13`, one for each row that a test can show; a row without one says why
- the three phases pass; last, the full run of the gate note

## Out of scope

New columns or features; the live service; the runner.
