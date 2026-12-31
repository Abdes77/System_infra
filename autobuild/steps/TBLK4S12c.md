# TBLK4S12c · The repair of what the review found

## Outcome

Every finding of the review of who reads and who writes a setting is repaired at its cause, each with a test that failed before. This step is in the plan only when that review said `Verdict: fail`.

## Read

- autobuild/reports/TBLK4S12b.md; autobuild/steps/TBLK4S12b.md "What to ask"; autobuild/SPEC.md, the requirement each finding names
- the files the findings name, and their tests

## Owns

- what a finding needs in the files of this track, with its test; docs/DECISIONS.md

## Do not change

- docs/contracts/**, packages/*/test/contract/**; e2e/plan-and-settings.spec.ts, e2e/plan-pages.ts; what no finding names; autobuild/steps/tblk4*

## Interfaces

Repair the rule, not the way in: a finding says one way, look for its neighbours. A right is decided on the server; what the browser does is comfort. Where the reviewer is wrong, say so with the evidence and leave the code: the second reading judges it.

## Done when

- the report has `Findings:` with, for each: the cause, the change, the test by name, red before and green after (or why nothing changed)
- the tests of every file you touched pass; the browser suites of the track pass unchanged
- the gate's commands exit 0; a whole run follows the review

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). After the review one whole run covers every test of the repository, on GitHub or here, and the step does not end before it is green; a red one costs an hour, so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Read the findings first and the repair after. Is each repair at the cause, with its neighbours? Does the test fail without it? Did anything change that no finding names?
You never run the whole verify and never wait for one. If you are called because a whole run of this code was red (`.tmp/tblk4/whole.log`, or the jobs the track session names): repair its cause, prove it with the test that failed, and add it to the review report. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.
