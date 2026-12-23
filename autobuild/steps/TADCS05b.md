# TADCS05b · The answers of Google and Microsoft

- Mark: **after TADG and TADB** (their packages in `main`, merged here); it does not need TADI. **Written before that merge**:
  read docs/DECISIONS.md, "TADC: names that differ from the spec", first; the merged code wins over this brief. A behaviour that
  is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1716. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1716`

## Outcome

The reading of an answer is proven with the recorded answers of all five wires, not only of the three that were there first.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.17 4.18 4.20 5.answers` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1716
- `packages/server/src/advertising/results/answers.ts`, `packages/server/test/advertising/results/answers.test.ts`,
  `answers-expected.json`
- `packages/ads-wire-google/test/fixtures/sendResults/{answer,error}*.json`,
  `packages/ads-wire-microsoft/test/fixtures/sendResults/{answer,error}*.json`; the comments of both `src/results.ts`;
  `WIRE_NOTES` of `sendResults` in both `src/notes.ts`

## Owns

- `packages/server/src/advertising/results/answers.ts`
- `packages/server/test/advertising/results/answers.test.ts`
- `packages/server/test/advertising/results/answers-expected.json`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Every `answer*` and `error*` fixture of the two wires gets its expected state per entry, written from Q41.1716 **before** the
  test is run. A fixture whose expected output lies in another member than `value`, `error`, `expected` or `result` gets a line
  in the test's reader.
- To look at first: Google's terms on one entry with the others `not_processed` (that row `waiting`, `account`; the others
  `ready`); two named events among several; "too new" (6 hours, not counted, no `noteRateMs`); `error-destination-and-event`.
  Microsoft: `5615` with a named entry (`not_applied`) and without one (`unknown`, default 18); a fault of the whole request on
  every entry; an entry refused by the wire (`no_consent`) beside it, which must not hide that it was the request.
- The codes each wire refuses with by itself are read from its source and compared with our list; one that is missing is added.
- A line of the table that proves wrong is corrected in `answers.ts`, with a DECISIONS line; no line is loosened.

## Done when

- every fixture of the two folders is named in `answers-expected.json`; one without an entry fails the test
- every code the two wires refuse with by themselves is known to the table
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadg tadb`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/answers.test.ts`, `node autobuild/steps/tadc-checks.mjs scope TADCS05b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/tadc-checks.mjs
  save TADCS05b` ends with exit 0 (the full `pnpm verify`) and the report has its line `Verify: exit 0 in <s> s`; the report
  also has `Rule 14:`, `Provides:`, `Deviations:`

## Out of scope

- The simulated platform (TADCS08), the send job (TADCS12b).

## Review

By an agent that did not see the work, on Opus at high effort. Compute the states of `answer-terms`,
`answer-error-without-index` and `error-fault-for-all` by hand, for rows in question and not, with a click id and with hashes
only. Do not run the full `pnpm verify` (section 1).
