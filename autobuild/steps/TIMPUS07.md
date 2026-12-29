# TIMPUS07 · Attack cases, leaks, stopping at random

## Outcome

Every attack case of the design that concerns what is built is a named test, no text of a document is found anywhere it does not belong,
and a reading stopped at 50 random points gives the same rows at no second cost.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/CORRECTIONS.md 5, 6, 14; autobuild/SPEC.md Q40.478, Q40.479, KIMP36; docs/design/part-40-documents.md section 5 (the table); docs/design/part-40.md 15.4, 15.5 ("With the stand-in")
- packages/server/test/isolation/intake.test.ts and intake-cases/{support,every-procedure,collect}.ts; packages/server/test/intake/{no-values,sweep}.test.ts; packages/server/test/intake/documents/extract-resume.test.ts
- The reports of TIMPUS03a to TIMPUS06

## Owns

- packages/server/test/isolation/intake-documents.test.ts, packages/server/test/intake/{document-leaks.test.ts,document-resume.test.ts} (new); `intake-cases/support.ts` and `document-stand-in.ts` where the cases need more
- packages/server/src/intake/document-*.ts, jobs/intake-extract.ts, procedures/intake/documents.ts: a defect a case finds, with the case

## Do not change

- As TIMPU-common.md says; existing cases

## Interfaces

Every test's title starts `TIMPU case <n>:` with the number of the design's table (16 and 17 are section 15.5's). The owner's own valid call comes first in each, since a procedure that does not work refuses a colleague just as well.

- 1, 2: each of the six procedures with B's project, source and run, an unknown id, a source of another project of A: the same `NOT_FOUND`. 3: job payloads of `intake.extract` pairing A with B's run. 4: a colleague and an administrator. 5: the person leaves or loses access while it reads.
- 6, 12: every pair of `ai.sends` and `documents.sends` changed between estimate, `read` and a run, and before `intake.plan.propose`; count the requests and look at what they hold, the file's name too. 7: files not clean. 8: tokens. 9: page and box.
- 14: a reader ended for memory, for time, one that never answers, one that floods: the slice ends, the host answers another request meanwhile, the next document is read. 15: a refused request and an answer outside the schema.
- 16: A and B read at the same moment, with failures and restarts between, each document with a marker of its own: no marker of A in a result, row, log line, error, metric or audit row of B, and the reverse. 17: a lying reader (another job's page, twice, late) changes only its own document.

The two files below add at most 15 s together to verify (`timpu-gate.mjs added` prints it): few rows and pages, all 50 stops.

**Leaks** (`document-leaks.test.ts`): one document whose text, file name, attachment names, `detail` and hidden lines each hold a marker goes the whole way with errors on it; then the captured console, reported errors, audit, outbox, runs (`cursor`, `progress`, `counts`), usage and job logs are searched for each. After the sweep, after
`files.remove`, after `markStagingStale` (called by the test: nothing in production calls it yet, `Not verified:`) and after a tenant deletion nothing of file, parts, rows or state is left.

**KIMP36** (`document-resume.test.ts`): a seeded generator (print the seed) stops a reading at 50 points, before, in and after a commit, also between `beginObject` and the first rows: rows, places and order equal the unbroken run; no saved piece is asked again; those of runs killed before their commit are counted. It prints `KIMP36: <points> stops, 0 lost, 0 doubled, 0 paid twice, <n> asked again`.

## Done when

- `node autobuild/steps/timpu-gate.mjs cases 1 2 3 4 5 6 7 8 9 12 14 15 16 17` exits 0, and the file takes under 20 s alone (K1's suite is near its 240 s; the report says `K1 file: <s> s`)
- `timpu-gate.mjs tests packages/server/test/intake/document-leaks.test.ts packages/server/test/intake/document-resume.test.ts` passes
- For five cases of your choice, among them 6 and 8, the guard was taken out and the case turned red (then put back): `Proved red:` in the report
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds the `KIMP36:` line, `Defects:`

## Out of scope

- Case 10 (TIMPU2's evaluation), 11 (its unit tests), 13 (TIMPUS12). `kpi:k1 --gate` (TIMPUS09).
