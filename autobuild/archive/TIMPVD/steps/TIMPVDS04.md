# TIMPVDS04 · Harden: the connector and the source read as an attacker would

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under
"Done when" (each of them **top level**, its title the name alone or the name and then a space), every test of the files it names passed,
none skipped or todo, a type check of the step's test file (the repository's typecheck leaves tests out, so run the gate's `tsc` line
too), and the three phases, two at once: `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
Take a time in a test as the shortest of five runs or as CPU time, never as one reading of the clock; limits stay as they are.
It runs all of packages/server/test/intake/sources and packages/server/test/connectors once. This step's full run also covers TIMPVDS03a to 03d, which had none.

**The full verify, once, last, alone**, when all of that passes. It takes 55 to 75 minutes here, so start it with `run_in_background` and
`timeout: 7200000` (the default stops it after 30 minutes):

```
mkdir -p .tmp && git hash-object packages/server/src/connectors/types/index.ts packages/server/src/connectors/types/monday.ts packages/config/src/features.ts packages/i18n/locales/en.json packages/i18n/locales/ar-XB.json packages/api-contract/test/contract.test.ts packages/server/test/connectors/registry.test.ts > .tmp/mo-verify-TIMPVDS04.sha
pnpm exec tsx tools/db/prune-test-tenants.mjs --all
(cd / && runuser -u postgres -- psql -d erp_test -c 'vacuum analyze')
taskset -c 0-2 pnpm verify
```

Then `cp .tmp/verify/vitest.json .tmp/mo-verify-TIMPVDS04.json` and write `Verify: exit 0 in <s> s` at the start of a line of your report, only if
that was its exit code. The gate reads the copy: at least 90,000 tests in 2,150 files (90,259 were recorded on main 42dad6d6b, docs/BUILD_REPORT.md), none failed,
monday-harden, -cases, -subitems, -cells, -connector, -fake and monday.test.ts in it, begun after the first line above and after the last commit of the step before, the shared files unchanged since.
Write `uptime`, `free -m` and the tenants in erp_test before the run beside the result. **Red in a file of this track:** repair the cause and run again.
**Red only outside the track:** run those files alone up to three times, write each reading down (file, test, what it measured), end with
`STATUS: BLOCKED`, and start no second full run: never repeat until it is green. Raise no limit and change no other test. Stop what you started.

**Reviewer.** You did not see the work and are asked to break it. Run the step's tests yourself; plant at least three faults in the code (one of
them named here: a rule of the list below that you expect no test to hold) and see a test go red for each, then restore the file; follow each operation or export to everyone who
can call it; feed each rule an input it was not written for. Throwaway tests are deleted. The report lists what you ran, planted and read;
a review that ran nothing does not count. After a change of yours under `intake/sources` only: the step's tests and the three phases. After a change to a file in the first line above: also a new full run, a new copy and a new line in the step's report.

## Outcome

Someone with a monday.com account, with board names, column ids, texts, cursors and answers of their own choosing, gets nothing but wrong text into a table, and loses no row without a word. What was found is repaired, each with a test.
The builder of this step did not build the connector or the source, and its reviewer saw neither. **No request to `api.monday.com`** (its schema file included), no account, no key: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its public documentation may be read.

## Read

- **autobuild/HARDENING_LIST.md whole**: 30 ranked suspicions; each is only that until a test proves it, and "Dropped" says what the kit already holds
- docs/THREAT_MODEL.md section "Data from a connected platform (track TIMPV1)"; docs/design/part-40-sources-review.md section 1
- whole: packages/server/src/connectors/types/monday.ts, packages/server/src/intake/sources/monday.ts, monday-cells.ts, monday-long.ts, monday-subitems.ts
- by their describe titles (`grep -n "describe("`), then what you need: the track's other tests and fakes/monday.ts; harden.test.ts lines 1 to 130 and its tests A3, A4, A5 and A8
- the reviews of TIMPVDS02 to 03d; `git show origin/claude/youthful-faraday-hk8jed:autobuild/handoff/reviews/timpvg-fable-s09.md`, "MUST" and "SHOULD", as questions to this source

## Owns

- packages/server/test/intake/sources/monday-harden.test.ts (new)
- repairs with a test each in the track's own files; added texts under `connectors.monday` and `connectors.importNotices`, with NOTICES.md; `- TIMPVDS04:` lines in docs/DECISIONS.md

## Do not change

Files of track TIMPV1, `call.ts`, packages/egress, packages/server/src/procedures, tools/checks. A fault in the runner, the kit or the test of a connection is a finding in the report, with file and line, for the chain session. No case, limit or test is loosened.

## Interfaces

**Report** `## Looked at`: a table with one row for each row of the list, `| H1 | what was tried | what happened | the test, by file and name |`, H1 to H30. Rows 1 to 5, 7, 8, 10 to 13, 15 and 29 have tests from the steps before (10 is closed: changes are `full`): read them, try to break what they leave open, and name them.
Each row below has a describe that starts with its name (`H9 subitems`) and at least one passing test in monday-harden.test.ts:

- H6 a cursor that dies, in a board, a group and a page of parents, twice too, and an answer for another group than the one asked for; H9 subitems (null lists on every page, at one parent too; lists cut short on every page; `ids: null` on every parent; a child board that changes); H14 rows that move, between groups too, with a loss and a gain that cancel out (one case is a known limit of 03c and no finding: a cursor that stands for a row, and just that row is moved); H16 a query that costs too much, on an account with a small budget, with the error as HTTP 429 too: the read must not wait for a day on a page that can never fit (every page after the first; what remains of the first is a known limit and a finding, since the runner sees only the status; assert that no page after the first is refused, never the wait itself); H17 odd and long cursors; H18 3,000 boards and the number of requests; H19 a smaller page in the middle of a list
- H20 columns named like ours, H21 names of the prototype, H22 answers of 4 MiB (count the looks at members, not the time), H23 12,000 links in one cell, H24 teams and agents, H25 numbers and large ids, H26 JSON inside a text
- H27 formulas and mirrors, H28 1,001 and 3,000 items in one board and two boards in one answer (what the kit's `too-many-rows` cannot show here), H30 the vendor's error texts

And `beyond the list`: at least these, and what you think of yourself:

- saved state changed by hand: every member of the source's cursor of another type, very long, `__proto__`; waiting ids of another board; another vendor's cursor
- two tenants with one board id, two reads that overlap: nothing kept in a module between two questions (options, maps, inputs)
- every request of a whole kit run is `POST /v2` with a document of the closed set; the version header is always there; never two calls for one question. The same refused question goes out again only at one row, one id or one parent; a wait after `rate_limited` or `unavailable` is not meant
- every regular expression on 100,000 characters under 50 ms, as the shortest of five runs (one reading alone went red twice for TIMPVG in a full run, 76 and 92 ms, where a quiet machine needs 11)
- the feature off: no call
- **three gaps are closed by sister tracks**: a token in JSON `\u` escapes (TIMPVG, call.ts), an `import_*` operation called from a workflow step, and the code of a refusal with HTTP 429 (both TIMPVH). Name them under `Known limits:`. No test may expect the open state through the runner or `callConnector`: it would go red at the merge of main, and 05a may not change it. Test the connector's own `readError` and `build` instead. This wins over rows 15, 16 and 30 of the list

A finding has a severity, the repair and its test. High: rows or values wrong or missing without a word, or something written at the vendor. A high finding is repaired here. **If its repair needs a protected file, the step ends with `STATUS: BLOCKED`**, the file and line, and what the read does meanwhile: the chain session decides. The line `Open at high: 0`, alone on its line, is written only when it is true.

## Done when

- the report has `## Looked at` with H1 to H30, `## Findings`, `Known limits:` and the line `Open at high: 0`
- the describes above pass; all tests of the two folders pass; the figures of the source stay at target
- the three phases pass; last, the full run of the gate note

## Out of scope

New columns or features; the live service; the runner; docs/THREAT_MODEL.md (name in the report what belongs there).
