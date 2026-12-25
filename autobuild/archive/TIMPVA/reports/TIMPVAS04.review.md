# TIMPVAS04 · review

No fault was found in the code of the step; the three Airtable files of `src` are unchanged. Four tests proved less than
their names or the brief say, and one row of the brief was only partly tried. All five are repaired in
`packages/server/test/intake/sources/airtable-harden.test.ts` (91 tests now, 89 before), the only file I changed.

That file is in the gate's hash, so the full verify was run again: exit code 0, 4,550 seconds, 97,468 tests, 97,405
passed, 0 failed, 63 skipped by their own rules.

## Found and changed

| # | Severity | Problem | Change | Seen red |
| --- | --- | --- | --- | --- |
| 1 | medium (test) | Five of the six `known gap:` tests could not turn red when their gap is closed: `an offset that always dies`, `lists refused with the form ...` (3) and `two objects of one connection`. They ask the runner directly, and the gap is closed by a caller of the runner (TIMPVW), which they never saw. The report says that they turn red "from reading the assertions"; that holds for the client secret only. | Each also asserts that no file of `packages/server/src` calls `readSlice(` or `askSource(` yet, as G6 of TIMPVAS04a does. The first caller turns them red, with a message that says what to look for. | With such a call written into `src/hash.ts`: `readSlice(` two of them, `askSource(` the lists. |
| 2 | medium (test) | The repair F1 was proved for two bases a page only. A page is then asked for again just once, so a cursor that loses its hash after the first repeat stayed green, and with it a base could be missing without a word from three bases a page on. | `bases in another order` and `a base that comes or goes` run with 2 and with 3 bases a page. | `page` kept for the first repeat only: green before, red now. |
| 3 | low (test) | `goes on whole from the place that was refused` passed over every list that ended without a code. With `rate_limited` no longer about the whole connection, a base is left out, the list ends, and the test stayed green (tests in `airtable-files.test.ts` do see it). | A list that ended without a code must be whole. | That fault: red now for `objects` and `files`. |
| 4 | low (test) | H9 names the client secret in names, cells and offsets, and log lines, call records and audit rows. It was tried in error bodies and headers, and in one cell for the page only. | New test, both entries: the secret in every free text, in headers and in an offset that is then used; it is in no log line, call record or audit row, and in no cursor of the two lists. In a page it still stands: the known gap F3. | The body of an answer logged; the cursor of a read logged. |

## For the orchestrator: closed files, not changed

- **F3 · medium · kind 1**, as the builder reports it: `secretsOf` in `packages/server/src/connectors/call.ts` does not
  clean the client secret from an answer. I read the lines and agree with place, severity and repair. The line for
  `autobuild/FINDINGS.md` in the report is not there yet.

## Notes

- **A known limit the step's report leaves out**: a token written with `\u0000` inside is not found by the gate, and our
  cleaning then joins it. It is limit 2 of docs/THREAT_MODEL.md and named in the report of TIMPVAS04a. TIMPVAS05 should
  keep it in its list.
- `airtable-connector.test.ts`, "none in an output, a detail, a call record or an audit row" takes 3.2 to 3.4 s of its
  5 s alone. It was red in most of my runs with three suites side by side, by time I believe (I did not see the
  message), and green in every run without a planted fault. Not changed: it is no test of this step.
- H7 uses `process.threadCpuUsage`, which `package.json` (Node 22.12 and later) does not promise: it came in a later
  release of Node 22. It is there on this machine (22.24.0).

## What I ran

- `airtable-harden.test.ts` as built: 89 passed, 60 s.
- **Both repairs taken out**: F2 alone, red in `H4`; the whole source as it was before the step, red in `H4` and in four
  tests of `H5`.
- **46 faults of my own, one at a time, in copies of the repository** (30 in `intake/sources/airtable.ts`, 11 in
  `connectors/types/airtable.ts`, 5 in `airtable-cells.ts`), first against `airtable-harden.test.ts` as built: 35 red, 11
  green. The 11 again, with the repaired file and all other Airtable tests: 10 red. Eight of these are held by the older
  Airtable tests alone (more records than asked, in `read` and in `files`; ids over 500 characters; pages not halved;
  broken fields not counted; 400 of an offset; redirects allowed; braces in an offset), two are rows 2 and 3 above. The
  one still green changes nothing: the hash is written anew only after it was found equal.
- **After my changes, the commands of the gate as the plan holds them, all exit 0**: sources and connectors (38 files,
  1,994 tests, all passed, none skipped), the figures (rows 485, missing 0, repeated 0, badRequests 0, badBuilds 0,
  planted 3, found 0), the rows of the report, the titles of the known gaps, the line with order 159, `tsc`, no file
  outside the track, typecheck and lint side by side, `check`, and last the full run with the gate's look at it.

## What I read

- The brief; the diff; `connectors/types/airtable.ts`, `intake/sources/airtable.ts`, `airtable-cells.ts`, `answer.ts`,
  `run.ts` and `airtable-harden.test.ts`, whole; most of `cells.ts`; the answering half of the fake; of the kit the
  faults, the start and the records; `secretsOf` and the end of `callConnector` in `connectors/call.ts`; the section on
  connected platforms of docs/THREAT_MODEL.md; the brief of TIMPVAS05; the report of TIMPVAS04a and part of its review.
- **F1**: the hash is over the ids as a set, so another order of the same bases is the same page; it is written only when
  a page came after, kept to the last base of its page, dropped with the next offset, and handed through `files` both
  ways. A cursor of before the change is `cursor_expired`.
- **F2**: `fields` only; `objects` still lists such a table, and `files` counts it.
- The two expectations changed in `airtable.test.ts` follow from F1 and are no weaker.
- The step stays in its files. The entries of the connector are unchanged, no dependency was added, nothing was copied,
  and no frozen contract file was changed, by the step or by me.

Open at high: 0
