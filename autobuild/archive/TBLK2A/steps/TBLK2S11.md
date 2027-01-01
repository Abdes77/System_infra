# TBLK2S11 · The review of the change to permissions

## Outcome

An agent that did not see the work has judged, before the merge, whether any person can get through a view what they cannot get today. Every fault is shown by a test that fails. Nothing is repaired in this step.

## Read

- docs/REQUIREMENTS.md section 12; docs/design/part-60.md section 5 (what the reviewer examines, and the table); autobuild/SPEC.md whole
- docs/contracts/{tenancy,permissions,records}.md, the parts a view touches; docs/THREAT_MODEL.md, its headings
- the code itself: `git diff $(git merge-base origin/main HEAD)...HEAD -- packages apps ':!**/test/**'` (it holds TBLK1's code too while that is not in `main`); packages/server/src/module-views, packages/server-admin/src/module-views, packages/runtime/src/data/modules.ts
- apps/client/src/module-call.ts and apps/admin/src/module-call.ts, read again, with their tests
- only after your own list is written: the reports of S01 to S10

## Owns

- autobuild/reports/TBLK2S11.md; packages/server/test/module-views/review-60.test.ts, packages/server-admin/test/module-views/review-60.test.ts, packages/runtime/test/modules/review-60.test.tsx (each only if a finding needs it)

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.
- `recordView` also has `except` (records a view gives nobody) and `join.hiddenIf` (a joined column hidden for a reason no column tells): autobuild/reports/TBLK2.merge-1.md and TBLK2.merge-1.review.md.
- Read `apps/client/src/api.ts` too, where `call` is wired in, and `packages/server/src/procedures/views/inbox.ts`, whose rules follow a change main made to the twin. `mergedAmong` there is a copy of a statement of `inbox/leads.ts`.

## Do not change

- any file that is no test; any test that is there; TBLK1* files, tblk1.sh, tblk2.sh
- **The repository is public.** A finding in code of this track, which is not in `main`, gets its failing test. A fault that is open in `main` gets neither test nor text nor step in any file: name it in your last message only, as `PRIVATE FINDING`, with the procedure's name and what it gives away.

## What to examine

1. Each view beside its twin: feature, grant, narrowing, what is masked, what an error says. `members.all`, `members.invitations`, `members.seats`, `roles.all`, `people.all`, `audit.entries`, `inbox.leads`; staff `tenants.all`, `plans.all`.
2. The order in a view's procedure: session, stage, feature, access, grant, input, query. Does a person without the right learn from a `VALIDATION` that a column is there?
3. Hidden columns through filter, sort, error text, cursor, `hidden`, the number of rows, `truncated`, the log line, the time an answer takes.
4. The makers against every row of the table; what `join`, `finish`, `can`, `where` and `hidden` could be given by the author of a later view that breaks a rule without an error at start.
5. The cursor: what it holds, for whom it works, after a role changed.
6. The staff makers: the optional `effect`, the two names in `READ_ONLY_PROCEDURES`, a view that opens a customer.
7. In the browser: the catalogue as the only way from a name to a procedure, `call` in both apps (own property, prototype names, `bind`, a preview's headers), whose answer the cache gives after another sign-in.
8. The assistant's rows: a view that says more to the model than its twin.

## Done when

- the report has a line per point 1 to 8 with what was tried and the verdict, then one line per finding, at the first column: `Finding: F1 | must | <test file> | <full name of the test>` (`must`: more than the twin gives, or a rule of tenant isolation or permissions broken; `should`: a trap for the next author), or the one line `Findings: 0`
- every named test fails by its own expectation, not by an error of loading or by time: `bash autobuild/steps/tblk2.sh findings red` exits 0
- the report has `Verdict:` with one sentence, and `Read again: apps/client/src/module-call.ts, apps/admin/src/module-call.ts` with what was found
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass with the new tests

## Commands

- `pnpm test <your file>`; `bash autobuild/steps/tblk2.sh findings red`

You do not run `pnpm verify`: this step's red tests are meant, and the whole run comes with S13, after S12 repaired them. No product code is changed for a trial that stays.

## Out of scope

- Style, speed, names; operations and settings, which are not built.
