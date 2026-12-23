# TADCS12c · First whole: killed anywhere, two at once

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1713, Q41.1716, Q41.1717. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1713 Q41.1716 Q41.1717`

## Outcome

With a stop at each point between a change in the CRM and the recorded answer, and with two workers, every result is counted at
most once and none disappears without a word, as fixed cases in the normal tests.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4 5` (of `autobuild/steps/TADC-common.md`;
  "section" and "default" below mean its sections and the points of its section 4)
- all of `packages/server/src/advertising/results/`; the reports of TADCS09c to 12b
- with `req`: Q41.1713, Q41.1716, Q41.1717, Q41.1729 (what "lost" means)
- `packages/server/test/advertising/sim/world.ts` (fault seams, the set clock)

## Owns

- `packages/server/test/advertising/results/kills.test.ts`
- `packages/server/test/advertising/results/*.test.ts`
- `packages/server/src/advertising/results/*.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `kills.test.ts`, one stop each: before the row, after it and before the hint, after the claim, after the second look, after
  the request arrived, before the record, after the record and before `wakeWon`, while a target is made, after it was made and
  before it was noted, **before a tie, after it arrived, before it was noted**. A stop is a throw at a seam in the same process,
  with the connection ended; not a new process per case.
- After each: the job runs again with the clock moved on, until nothing is due; then the simulator's count is compared with our
  states: counted twice 0; `untied` 0; not taken and not `unsure`, `refused`, `skipped`, `waiting` or in `unmatched`: 0. An
  `unsure` must have a cause of default 11; a stop around a tie never gives one.
- The daily healing: a hint that was lost is put again (`rehint(db, now)` exists here and is proven; TADCS13a calls it).
- Mend a seam at its cause, in the file that has it, with a case. Read all of `results/` once for doubled helpers, a rule that
  stands in two files, an export nobody uses, and mend it.
- `Plan changes needed:` for TADCS13a to 18, or "none".

## Done when

- every point, at Google, Microsoft with hashes only, and LinkedIn; the same with two workers
- the tests of the whole folder pass together and each file alone; none takes 5 seconds
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results`, `node autobuild/steps/tadc-checks.mjs attacks TADCS12c`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS12c`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, `Plan changes needed:`, `Seams:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the
  track session (section 1), never by you**

## Out of scope

- The 10,000 of KAD5 (TADCS16a).

## Review

By an agent that did not see the work, on Opus at high effort. Name three points between two statements that no case stops at,
and try them. Do not run the full `pnpm verify` (section 1).
