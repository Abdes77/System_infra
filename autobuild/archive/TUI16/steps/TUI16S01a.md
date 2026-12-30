# TUI16S01a · A green verify: the limits fit again, and the AI action tests remove their staff member

## Outcome

`pnpm verify` is green at the start of the track. This replaces TUI16S01, which did the first part and was not allowed to do the second:

- The limits of the core suites add up to 12,640 s, at most 12,600, because main and T13B each filled the same room (`pnpm test tools/accept/test` fails).
- `packages/server/test/ai/actions.test.ts` (T13B) makes a staff member through `supportSession(app, …)` and does not remove it. Main has a rule for that since T12G, which `packages/server/test/support/staff-member.test.ts` checks ("every test file that makes one removes them at its end").

**Rules of the track.** No suite is dropped, the caps (12,600 and 16,200 s) and `minPassed` stay, no limit is raised (`autobuild/CHAIN.md`, "Room in the acceptance time budget"). No test is weakened, skipped or given a longer timeout. Your lines in `docs/DECISIONS.md` and `autobuild/FINDINGS.md` go to their end with `cat >>` (`DECISIONS.md` has 3 MB: never open it).

1. The finished work of TUI16S01 is saved as a patch under `autobuild/failed/` (`ls autobuild/failed/`). Apply only its changes to `tools/accept/suites.json`, `docs/acceptance/suites.json`, `docs/DECISIONS.md` and `docs/KPI_LOG.md` (`git apply --include=<file> …`): the measured reading of `rehearse:split` (283.9 s, pass), its limit 600 to 560, the heading `## Final build, track TUI16` with its line, and two KS1 rows. Look at the diff before you go on. If the patch does not apply, measure again: `pg_ctlcluster 16 main start; pnpm accept:run --only rehearse:split --strict`, then the same limit, heading and line.
2. In `packages/server/test/ai/actions.test.ts` add `import { removeSupportStaff } from '../support/staff-member.ts';` beside the other imports, and `afterAll(removeSupportStaff);` on a line of its own beside the other top-level `afterAll`. Nothing else in that file.
3. Add one line under the track's heading in `docs/DECISIONS.md`: `- TUI16S01a: …` for point 2.
4. Add to `autobuild/FINDINGS.md`, in the form of its last lines, two findings for the keeper, both outside the track: `packages/server/test/sso/entry.test.ts`, "SAML: the code is mailed only once the answer has been sent", red once in a full verify (the mail was there before the answer was finished), green alone; and `rehearse:split`, 1 of 10,878 requests lost once (an update answered 502, "proxy: A failed: socket hang up", while build A was switched out), 0 of 10,866 in the next run.
5. The full `pnpm verify` in the background with the tool's `timeout` set to 3600000 (35 to 40 minutes), nothing beside it. Put the line `Verify: exit 0 in <seconds> s` into the report.
   When a test this step does not touch is red: run it alone. Green alone: add it to `autobuild/FINDINGS.md`, name it in the report with the figures of that run, and run the full verify once more; the line of the report is that of the complete run that was green. Red alone, or a second full run that is red: report it as it is, with the message, and STATUS: BLOCKED. Never write the line for a run that did not end with exit 0.

## Read

- `autobuild/reports/TUI16S01.md` if it is there; `tools/accept/test/accept.test.ts` lines 170 to 186
- `packages/server/test/support/staff-member.test.ts`; `packages/server/test/ai/actions.test.ts` lines 25 to 75 and 265 to 275

## Owns

- `tools/accept/suites.json` (one `timeout`), `docs/acceptance/suites.json`, `docs/KPI_LOG.md` (the readings), `docs/DECISIONS.md`, `autobuild/FINDINGS.md`, `packages/server/test/ai/actions.test.ts` (two lines)

## Do not change

- Everything else.

## Interfaces

- Provides a green start to every later step.

## Done when

- `pnpm verify` exits 0, with its line in the report.
- `pnpm test tools/accept/test` passes and `node autobuild/steps/tui16-checks.mjs limits 4dc8235d3` passes.
- `pnpm test packages/server/test/support/staff-member.test.ts packages/server/test/ai/actions.test.ts` passes.
- `docs/DECISIONS.md` has the heading and both lines; `autobuild/FINDINGS.md` has both findings.

## Out of scope

- Any other suite, any product code.
