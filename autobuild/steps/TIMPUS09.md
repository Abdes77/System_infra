# TIMPUS09 · Together and under load

## Outcome

The parts work as one, and several workspaces read at the same time without holding up other jobs.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/CORRECTIONS.md (all); autobuild/SPEC.md Q40.480; the reports of TIMPUS01a to TIMPUS08
- packages/server/test/intake/whole-path.test.ts; packages/server/test/intake/collect.slow.test.ts (the shape of a measure)

## Owns

- packages/server/test/intake/{document-path.test.ts,document-load.slow.test.ts} (new); repairs in this track's files, each with a test

## Do not change

- As TIMPU-common.md says

## Interfaces

- **The path so far** (`document-path.test.ts`), with the real reading of the stand-in and the scripted model: PDF, Word, e-mail with a CSV beside it, pasted text, web page, each from the upload through `collect`, `estimate`, `read`, the job, to `ready` tables with places and a proposed plan (`intake.plan.propose`); with `intake.ai` off; with
  `documents.sends` `none` (no request holds anything of the document, the mapping's neither); with no reader, then a reader, then `collect.start` again. At most 15 s of verify.
- **Load** (`document-load.slow.test.ts`, at most 90 s in all): three short pairs, with and without the readings: six workspaces, one with the real reader and five with the scripted one, while collects, proposals and an `interactive` job run beside them. The test fails only on what is counted (a row lost or doubled, a job not done) and on a run of the job over 18 s.
  It prints under `Load:` the longest run, the wait of the `interactive` job with and without the readings and the spread of the three, peak memory, the longest hold of the event loop. A wait clearly longer than the spread, or a hold over 1 s, is repaired in this track's code or reported with its cause.
- The **reviewer** of this step also reads the repairs of TIMPUS08 (`git log --grep=^TIMPUS08 -p -- packages`): nobody else has.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-path.test.ts` and `ERP_SLOW_TESTS=1 timpu-gate.mjs tests packages/server/test/intake/document-load.slow.test.ts` pass
- `node autobuild/steps/timpu-gate.mjs prune`, then `pnpm kpi:k1 --gate`, then `pnpm kpi:k2 --gate` exit 0: the gate runs them once, you do not
- `node autobuild/steps/timpu-gate.mjs outside`, `fences`, `deleted` and `phases` exit 0
- The report holds `Load:`

## Out of scope

- The documents (TIMPUS09b), the real reader (TIMPUS10), the preview, loading records (TIMPUS11, TIMPUS12).
