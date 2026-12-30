# TS6BS15a · Acceptance: the readings of TS6BS15 taken over, the split run corrected

## Outcome

TS6BS15 (autobuild/steps/TS6BS15.md) made every reading of the track's acceptance on 30 December 2026; its report is autobuild/reports/TS6BS15.md. It ended BLOCKED by a mistake in the plan's split command, not by a reading. This step is the same step with the corrected command. **Nothing is measured again, and you start no long run.**

Write autobuild/reports/TS6BS15a.md: the whole of autobuild/reports/TS6BS15.md, word for word, with these changes only:

1. The first line is `STATUS: DONE`; the paragraph on what blocked goes to `Deviations`, in short, with the four attempts of TS6BS15 and what stopped each (the check for `test:e2e`; main's not-compared.test.ts, TS6B-F28; the slow file in the split command; the attempt that was given back).
2. Where it says what a command prints, the output of today's run of `node autobuild/steps/ts6b-checks.mjs suites`, `... floor` and `... fullrun TS6BS15a`. All three print ok.
3. One line that the split run leaves out packages/server-admin/test/fleet/stack.slow.test.ts as every `*.slow.test.ts`: it fails in split mode (TS6B-F29) and passes with one database (3 tests, 30 December 2026).

## Read

- autobuild/reports/TS6BS15.md; the last TS6BS15 lines of docs/DECISIONS.md

## Owns

- autobuild/reports/TS6BS15a.md

## Do not change

- anything else

## Done when

- the three commands of item 2 print ok
