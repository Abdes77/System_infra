# TIMPUS08 · Independent review of what is built

## Outcome

An agent that saw none of the work has tried to break it from the outside, and what it found is repaired with a test each. The six
procedures, the job and the port can be merged.

## Read

- autobuild/steps/TIMPU-common.md; docs/REQUIREMENTS.md section 12; docs/design/part-40.md 15.2 to 15.5; docs/design/part-40-documents.md section 5 (the reviewer's list at its end); autobuild/CORRECTIONS.md
- `git diff origin/main...HEAD -- packages tools .dependency-cruiser.cjs`: the code first, the reports and tests after your own list of attacks is written

## Owns

- Every production file of this track (`git diff --name-only origin/main...HEAD`), packages/jobs' one field, and for a proven defect `packages/server/src/intake/documents/` (say so under `For TIMPU3:`); their tests; autobuild/FABLE_OWED.md; autobuild/FINDINGS.md

## Do not change

- `packages/intake-docs`, `adapters/model.ts`, tools/checks, egress-allow.json

## Interfaces

You are the independent reviewer of a change to tenant isolation and permissions. If you built any step of this track, stop and report BLOCKED. Write your own attacks before you read the tests, and run them. At least:

1. Can text, a page picture or a row of one tenant's document reach another tenant, or a person without the project? Also through the port (two documents at once, late answers), object keys, `already_read`, the attachments and the sweep.
2. Is anything sent to the model without a stored confirmation, against either setting (the mapping's turn too), with marked text, over the allowance, for another page than agreed, or twice for a saved piece? Every ending, two clicks at once, a changed file, a reopened reading.
3. Can the content of a document, or a lying reader, change anything but the staging of its own source? `__proto__` names, numbers past the checks, 10,000 tables, names of 1 MB, `resume` of another file, tables that swap their numbers, an attachment called `../../x.csv`.
4. Can a hostile file or reader stop the job host, hold a database transaction, or keep the project locked?
5. Does text, a file name or `detail` reach a log, an error, a metric, a notice, an audit row or an event?
6. Can any production path reach `process/host.ts` or decode a picture? Try to write an import that `outside` and the dependency rule miss.
7. Restore, erasure, removal, deletion: what is left?

Repair what you find by its cause, each with a test that was red before. A finding that belongs to another track goes into autobuild/FINDINGS.md with its owner. The line for autobuild/FABLE_OWED.md is in TIMPU-common.md. Nobody reviews this step itself: the reviewer of TIMPUS09 reads your repairs, so list them with their commits' files.

## Done when

- The report has the seven headings above, each with what was tried and what happened, and `Findings:` with severity, repair and test, or none
- `node autobuild/steps/timpu-gate.mjs cases 1 2 3 4 5 6 7 8 9 12 14 15 16 17` exits 0
- `timpu-gate.mjs tests packages/server/test/intake/document packages/server/test/intake/collect packages/server/test/intake/uploads.test.ts packages/server/test/intake/sweep.test.ts packages/server/test/intake/settings.test.ts packages/server/test/intake/no-values.test.ts packages/server/test/intake/closed-account.test.ts packages/server/test/isolation/intake.test.ts packages/server/test/isolation/jobs.test.ts packages/server-admin/test/restore/intake.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs owed TIMPUS08`, `outside`, `fences` and `phases` exit 0
- The report holds `For TIMPU3:`, `For TIMPUR:`

## Out of scope

- New features; speed (TIMPUS09); the real reader (TIMPUS10); the preview (TIMPUS11).
