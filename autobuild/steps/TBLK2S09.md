# TBLK2S09 · Attack cases

## Outcome

Every way the design names of getting more out of a view than its twin gives is tried on every view of this track, on PostgreSQL and through the real router, and fails. A later track gets the same cases for its views with one call.

## Read

- autobuild/SPEC.md Q60.30; docs/design/part-60.md section 5, the whole table (the rows that name a view, a filter, `params` or `recordView`)
- packages/server/test/isolation/{world,registry,procedure-cases,cases,faults}.ts, part-32.test.ts as an example; packages/server/test/module-views/{inputs,support}.ts, twins.test.ts
- packages/permissions/test/matrix/part-32.test.ts and part-32-oracle.ts; tools/kpi/{k1,k2}.mjs and their vitest configs (which files they take)
- packages/server-admin/test/module-views; the reports of S01 to S08, their "left out" lines

## Owns

- packages/server/test/isolation/part-60-views.test.ts, packages/permissions/test/matrix/part-60-views.test.ts with part-60-views-oracle.ts, packages/server/test/module-views/view-cases.ts (all new); the staff cases in packages/server-admin/test/module-views/attacks.test.ts (new)
- a repair in packages/server/src/module-views or packages/server-admin/src/module-views where a case finds a fault, named in the report

## Do not change

- a twin or any other procedure of today; tools/kpi/**; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh
- a fault you find in code that is in `main` already: no test, no text and no step of it in any file (the repository is public). Name it in your last message only: `PRIVATE FINDING`, with the procedure's name.

## Interfaces

`viewCases(spec, { twin, people, params?, hidden?, seed })` makes a view's cases from its spec. A view without a call of it fails a test that compares the views of `MODULE_PARTS` with the calls, so a later track cannot forget.

Rows, for each view where they apply:

1. an id, a param and a cursor of another customer; a cursor of another person of the same customer, of another view, with a changed character
2. without its feature, without its grant, a portal user, a support session that may only read, no session, a workspace that is locked: each compared with the twin's own answer, status and code
3. filter and sort by a hidden, an unknown and an unmarked column: the three whole answers equal; hidden compared with `eq`, `lt`, `in`, inside `not` and `or`, on the right side; no statement runs (the statement counter of the suite)
4. a record hidden by a role's rule, by a branch, removed a moment ago; a hidden field; the number of rows, `nextCursor` and `hidden` tell nothing the twin does not tell
5. `params` with SQL words, 200 kB, an unknown member, an id of the wrong kind
6. a role changed between two pages: the second page has the rights of now
7. the assistant and the public API: a `never` view is not offered, no view is in the public contract

The matrix file: for every view × (roles of the oracle) × (feature on, off): allowed or refused as the oracle, written from the table of S03 to S06 and not from the meta, says.

## Done when

- both files are part of K1 and K2 by their place; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0 within the times of tools/accept/suites.json (240 s and 100 s), with the seconds before and after in the report as `K1:` and `K2:`
- each case was seen to fail once: for each row, break the code for a moment, see it red, put it back; a table in the report says how. No such change stays (`git diff`)
- the test that wants a call of `viewCases` for each view fails with a fixture view that has none
- no case waits by time; each file under 60 s alone, no test over 2 s

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server/test/isolation/part-60-views.test.ts packages/permissions/test/matrix/part-60-views.test.ts`
- `pnpm test packages/server-admin/test/module-views packages/server/test/module-views`
- `pnpm kpi:k1 --gate`, then `pnpm kpi:k2 --gate`, each alone

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S13 (order 1214): it comes after the review of TBLK2S13, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Add a row the table has not and see what happens. Which case would pass with a view that answers nothing at all? Is any figure of the matrix taken from the code it judges?
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- Operations, the buttons, standard pages and settings of the same table (TBLK3 to TBLK5).
