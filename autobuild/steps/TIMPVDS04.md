# TIMPVDS04 · Harden: the connector and the source read as an attacker would

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check of the step's test file (the repository's typecheck leaves
tests out, so run the gate's `tsc` line too), and the three phases, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.

When all of that passes, run the full verify **once, last, in the background, to its end**, alone. It takes 20 to 40
minutes here; the gate cannot run it, so it reads the result:

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/monday.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/mo-verify-TIMPVDS04.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/mo-verify-TIMPVDS04.json` and write `Verify: exit 0 in <s> s` at the start of a line of
your report, only if that was its exit code. The gate checks the copy: at least 63,000 tests, none failed, `monday-harden.test.ts` in it,
begun after the first line above and after the last commit of the step before, and the shared files unchanged since. If only
tests outside the track fail, by time or load, repeat the last two commands **once** and name those tests and both runs in the
report. A second failure is reported, not repeated. Raise no limit and change no other test for it. Stop what you started.

**Reviewer.** No change, no run. A change under `intake/sources` only: the step's tests and the three phases. A change to a file
in the first line above: also a new full run, a new copy and a new line in the step's report.

## Outcome

Someone with a monday.com account, with board names, column ids, texts, cursors and answers of their own choosing, gets nothing but wrong text into a
table, and loses no row without a word. What was found is repaired, each with a test. The builder of this step did not build the
connector or the source, and its reviewer saw neither. **monday.com's terms are unread.** No request to `api.monday.com` (its schema file included), no account, no key. Its public documentation may be read.

## Read

- **autobuild/HARDENING_LIST.md whole**: 30 ranked suspicions; each is only that until a test proves it, and "Dropped" says what the kit already holds. It was written before autobuild/VENDOR_FACTS.md was read from
  the vendor's pages: where they differ (rows 9, 10 and 15), the facts win
- docs/THREAT_MODEL.md section "Data from a connected platform (track TIMPV1)"; docs/design/part-40-sources-review.md section 1
- whole: packages/server/src/connectors/types/monday.ts, packages/server/src/intake/sources/monday.ts (and monday-cells.ts if it is there)
- by their describe titles (`grep -n "describe("`), then what you need: monday-connector.test.ts, monday.test.ts, fakes/monday.ts
- packages/server/test/intake/sources/harden.test.ts lines 1 to 130 and its tests A3, A4 and A8: how the same was done for the first vendor
- autobuild/reports/TIMPVDS01.md "Facts that bind the code" and "Not confirmed"; the reviews of TIMPVDS02 and TIMPVDS03

## Owns

- packages/server/test/intake/sources/monday-harden.test.ts (new)
- repairs with a test each in the connector, the source, the fake and their tests; `- TIMPVDS04:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1, `call.ts`, packages/server/src/procedures, tools/checks. A fault in the runner, the kit or the test of a connection is a finding in the report, with file and line, for the chain session. No case, limit or test is loosened.

## Interfaces

**Report** `## Looked at`: a table with one row for each row of the list, `| H1 | what was tried | what happened | the test, by file and name |`, H1 to H30. Rows 1 to 5, 7, 8, 10 to 13, 15 and 29
have tests from the steps before: read them, try to break what they leave open, and name them. Each row below has a describe that starts with its name (`H9 subitems`) and at least one passing test in monday-harden.test.ts:

- H6 a cursor that dies, H9 subitems (null lists on every page, at size 1 too; lists cut short; a child board that changes), H14 rows that move, H16 a query that costs too much, H17 odd and long cursors, H18 3,000 boards and the number of requests, H19 a smaller page in the middle of a list
- H20 columns named like ours, H21 names of the prototype, H22 answers of 4 MiB (count the looks at members, not the time), H23 12,000 links in one cell, H24 teams and agents, H25 numbers and large ids, H26 JSON inside a text
- H27 formulas and mirrors, H28 1,001 and 3,000 items in one board and two boards in one answer (what the kit's `too-many-rows` cannot show here), H30 the vendor's error texts

And `beyond the list`: at least these, and what you think of yourself:

- saved state changed by hand: every member of the source's cursor of another type, very long, `__proto__`; another vendor's cursor
- two tenants with one board id: nothing kept in a module between two reads or two connections (options, maps, documents)
- every request of a whole kit run is `POST /v2` with a document of the closed set; the version header is always there; never two calls for one question
- every regular expression on 100,000 characters under 50 ms
- the feature off: no call; a workflow step calling an `import_*` operation is the known gap until TIMPVH: say so, do not close it

A finding has a severity, the repair and its test. High: rows or values wrong or missing without a word, or something written at the vendor. A high finding is repaired here; a repair that would need a protected file is written in the report with what the read does meanwhile.

## Done when

- the report has `## Looked at` with H1 to H30, `## Findings`, `Known limits:` and the line `Open at high: 0`
- the describes above pass; all tests under packages/server/test/intake/sources and packages/server/test/connectors pass; the figures of the source stay at target
- the three phases pass; last, the full run of the gate note

## Out of scope

New columns or features; the live service; the runner; docs/THREAT_MODEL.md (name in the report what belongs there).
