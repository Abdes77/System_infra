# TBLK2S09 · Attack cases

## Outcome

Every way the design names of getting more out of a view than its twin gives is tried on every view of this track, on PostgreSQL and through the real router, and fails. A later track gets the same cases for its views with one call.

## Read

- autobuild/SPEC.md Q60.30 and "Corrections", 17; docs/design/part-60.md section 5, the whole table (the rows that name a view, a filter, `params` or `recordView`)
- packages/server/test/isolation/{world,registry,procedure-cases,cases,faults}.ts, part-32.test.ts as an example; packages/server/test/module-views/{inputs,support}.ts, twins.test.ts
- packages/permissions/test/matrix/part-32.test.ts and part-32-oracle.ts; tools/kpi/{k1,k2}.mjs and their vitest configs (which files they take)
- packages/server-admin/test/module-views; the reports of S01 to S08, their "left out" lines

## Owns

- packages/server/test/isolation/part-60-views.test.ts, packages/permissions/test/matrix/part-60-views.test.ts with part-60-views-oracle.ts, packages/server/test/module-views/view-cases.ts (all new); the staff cases in packages/server-admin/test/module-views/attacks.test.ts (new)
- a repair in packages/server/src/module-views or packages/server-admin/src/module-views where a case finds a fault, named in the report

### Added after TBLK2S03

- A test that writes many rows into a shared table changes the plans of other tests, also after it deleted them: give it a database of its own, as the plan test of `packages/server/test/module-views/sql.test.ts` does.

### Added after TBLK2S05

- `packages/server/test/module-views/inbox.ts` makes a workspace with a bound inbox and people with a rule, a branch and hidden fields.
- `inbox.leads`: whoever has `lastMessageAt` hidden has `lastInboundAt` hidden too, since it is often the same time (`hiddenWith` of `join`). Expect all three (`lastMessageAt`, `unreadCount`, `lastInboundAt`; autobuild/reports/TBLK2.rights.md) in `hidden`. Look for the same in the other views: a value of a hidden column under another column's name.

### Added after the merge of TBLK1

- TBLK1 and `main` 2efc83bb8f are merged in since TBLK2S06 (e68674a5cb). TBLK1's run files lie in `autobuild/archive/TBLK1/`; main's text of a file it changed counts, not the line numbers here.
- `recordView` also has `except` (records a view gives nobody) and `join.hiddenIf` (a joined column hidden for a reason no column tells): autobuild/reports/TBLK2.merge-1.md and TBLK2.merge-1.review.md.
- `inbox.leads`: `lastInboundAt` is also hidden from a person who may read no message or from whom their text is hidden (`textless`, `messageless` in the seed), and merged leads are in no page: put both among the cases.
- `sqlView` has `lookups`: a filter by a looked-up column (`health`) in every form, `in` with a constant on the left among them.

## Do not change

- a twin or any other procedure of today; tools/kpi/**; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh
- a fault you find in code that is in `main` already: no test, no text and no step of it in any file (the repository is public). Name it in your last message only: `PRIVATE FINDING`, with the procedure's name.

## Interfaces

`viewCases(spec, { twin, people, params?, hidden?, seed })` makes a view's cases from its spec. A view without a call of it fails a test that compares the views of `MODULE_PARTS` with the calls, so a later track cannot forget.

Rows, for each view where they apply:

1. an id, a param and a cursor of another customer; a cursor of another person of the same customer, of another view, with a changed character
2. without its feature, without its grant, a portal user, a support session that may only read, no session, a workspace that is locked: each compared with the twin's own answer, status and code
3. filter and sort by a hidden, an unknown and an unmarked column: the three whole answers equal; hidden compared with `eq`, `lt`, `in`, inside `not` and `or`, on the right side; no statement runs (the statement counter of the suite)
4. the column of the default sort hidden from this person, no sort named: the order says nothing of it (it is the ids', or the view refuses as its twin does), and the decoded cursor holds no value of it; asked of every view that has a default sort, through a fixture that hides it where the product's view cannot
5. a record hidden by a role's rule, by a branch, removed a moment ago; a hidden field; the number of rows, `nextCursor` and `hidden` tell nothing the twin does not tell
6. `params` with SQL words, 200 kB, an unknown member, an id of the wrong kind
7. a role changed between two pages: the second page has the rights of now
8. the assistant and the public API: a `never` view is not offered, no view is in the public contract

The matrix file: for every view × (roles of the oracle) × (feature on, off): allowed or refused as the oracle, written from the table of S03 to S06 and not from the meta, says.

## Done when

- both files are part of K1 and K2 by their place; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` both run to their end and exit 0. K1's whole run takes 211 to 393 s on this machine already without this step (docs/KPI_LOG.md, the last on main), so the 240 s of `accept:run` prove nothing here; that limit is not touched
- what this step adds is small: all its cases in K1 together take at most 40 s, those in K2 at most 10 s, by the times Vitest prints for the two files alone (`--reporter=default`). More than that: fewer sign-ins and one world shared by the rows, not fewer rows. The report says it: `K1: <whole run> s, of it <n> s of this step`, `K2:` the same
- each case was seen to fail once: for each row, break the code for a moment, see it red, put it back; a table in the report says how. No such change stays (`git diff`)
- the test that wants a call of `viewCases` for each view fails with a fixture view that has none
- no case waits by time; no test over 2 s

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
