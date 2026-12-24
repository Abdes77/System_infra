# TUP5S08 · The check personal-tables: the wall in the code

## Gate note

The gate does not run `pnpm verify` (it takes longer here than the gate's 1,000 s; `autobuild/CHAIN_C.md` difference 8). It runs this step's own tests, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` 
`node autobuild/steps/tup5-checks.mjs verified TUP5S08`, which holds your full run to the source tree as it is, and `... reviewed TUP5S08`, which judges the review's report once there is one. **You run the full `pnpm verify` once, to its end, alone, as the last thing**, when the rest of the report is written and no source file will change:

1. `pg_ctlcluster 16 main start`; then, detached: `mkdir -p .tmp && setsid nohup node autobuild/steps/tup5-checks.mjs verify TUP5S08 >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s, tree <hash>`: `for i in $(seq 1 8); do tail -n 1 .tmp/TUP5S08-verify.log | grep -qE '^exit [0-9]+ in' && break; sleep 30; done; tail -n 1 .tmp/TUP5S08-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` (the same `<n>`) to the report. Else find the failing test in the log, repair what this track caused, and run again. A test that failed only because the machine was busy: run it alone, write both runs into the report, run the
   verify once more; fails it again, write `STATUS: BLOCKED` with the runs. A step is never closed over a failing test. On a retry first run `... verified TUP5S08`: when it passes, the last run still holds.

Nothing else runs beside a verify. No limit is raised, no test removed, skipped, retried or loosened. Tests that use the database run one command at a time. Report labels (`Rule 14:` and the others) stand at the start of a line, with no bullet and no bold. No process you started runs when you finish.
Every test you add makes its own tenants and grants its own feature keys, and passes alone and in any order.

## Outcome

`pnpm check` fails when a file outside the few allowed places names a personal table, makes a `PersonalUser`, writes a statement on a personal table without `ownRows` or `ownColumns`, calls a maker that takes any user's id, registers a webhook event of the part, or lets access code import personal code.

Measuring, which the spec's outline puts into this step, is TUP5S08a.

## Read

- autobuild/SPEC.md: Q47.12, Q47.1; docs/design/part-47.md section 3, points 3 and 4
- docs/HOWTO.md "Add a check"; tools/checks/lib.mjs; tools/checks/log-tables.mjs and tools/checks/test/log-tables.test.ts (the form of a check that looks for table names); tools/checks/auth-imports.mjs (a check on imports); tools/checks/index.json
- packages/db/src/personal.ts, packages/server/src/personal/ (all of it, to know what must pass), packages/db/src/schema/tenant.ts (the Drizzle export `personalUsers`)

## Owns

- tools/checks/personal-tables.mjs, tools/checks/fixtures/personal-tables/, tools/checks/test/personal-tables.test.ts (new); tools/checks/index.json (one entry before `selftest`); docs/DECISIONS.md (`- TUP5S08:` lines)

## Do not change

The `protect` list. If the check finds a real violation in product code, do not teach the check to pass it: repair the code when it is one line, name it in the report, else `STATUS: BLOCKED`.

## Interfaces

The spec (Q47.12): "a file outside `packages/records/src/personal/`, `packages/server/src/personal/`, `packages/db/src/personal.ts`, the table lists and Drizzle definitions, migrations, tests and `tools/kpi/personal/` that names a personal table fails, by its SQL name (`personal_values`, with or without the schema) **or** its Drizzle export name
(`personalValues`); so does an import of `personalUser` outside `makers.ts` and tests, and a statement on a personal table inside the two folders without `ownRows` or `ownColumns`, except in `makers.ts` and `person.ts`; so does an import of personal code from `packages/permissions`, `packages/config/src/resolve.ts`, `packages/records/src/store`,
`packages/server/src/context.ts`, and the folders `workflows`, `reports`, `print`, `ai`, `feed`, `imports`, `jobs` (its own job file aside) and `procedures/search.ts`, `procedures/csv.ts`."

- **Tables**: the six of `PersonalTable` (`personal_users`, `personal_layouts`, `personal_fields`, `personal_values`, `personal_pages`, `personal_page_shares`) and their camel-case names. The check works for tables that do not exist yet: TUP1 to TUP4 do not edit this list. It also fails when the closed map in packages/db/src/personal.ts and its own list differ.
- **Scanned**: `apps`, `packages`, `tools`, `templates`, as log-tables.mjs does; in code the string and template contents for SQL names and the identifiers for Drizzle names; in `.sql` outside comments. A name inside another word (`personal_users_idx` in a migration, `personalFieldsLabel`) is no hit; a feature key (`personal.fields`), a text or a comment neither.
- **Allowed files by full path**: packages/db/src/tenant-tables.ts, packages/db/src/schema/tenant.ts, packages/db/src/personal.ts, packages/db/src/copy/policies.ts (TS6D, not there yet), packages/db/migrations/; tests by `isTestPath` of lib.mjs plus `tools/**/test/`; `tools/kpi/personal/`; tools/checks/. The platform table `personal_switch` is none of the six.
- **Statement rule**, inside `packages/server/src/personal/` and `packages/records/src/personal/`: a template or string that names a personal table must take its condition or its columns from `ownRows(` or `ownColumns(`: it holds an interpolation of the call itself or of a name that is assigned from one of the two **in the same function**. A plain string that
  names a table fails. packages/server/src/personal/makers.ts and packages/records/src/personal/person.ts are exempt by full path.
- **Imports**: of `personalUser` (static, `import type` excepted, namespace import of `@erp/db` used as `x.personalUser`, re-export, dynamic import) outside packages/server/src/personal/makers.ts, packages/db/src and tests. Of personal code (a path with `/personal/` or `personal.ts` of the four packages, or a name that `@erp/db` or `@erp/config` exports
  from there) by the access code listed. The folders stand under `packages/server/src/`; check that each exists (`ai`, `feed`, `imports`, `jobs`, `print`, `reports`, `workflows`, `procedures/search.ts`, `procedures/csv.ts`) and that a missing one fails the check, so that a rename cannot open it. The job file is packages/server/src/jobs/personal-sweep.ts, and `jobs/index.ts`
  may import that file only. Two folders more than the spec names: `assistant` (exempt by full path: packages/server/src/assistant/rules/personal.ts, which TAS6 adds; not there yet) and `webhooks`.
- **Makers**: most makers of makers.ts take the id of any user, so importing one is as strong as importing `personalUser`. A closed map in the check says which file may import which: `sweepUser` packages/server/src/personal/sweep.ts, `forgetUser` packages/server/src/personal/forget.ts, `sharedPageOwner`, `resetUser`, `exportUser` nobody; tests may.
  TUP1, TUP2 and TUP4 add their one file with their maker; that line is all they change here, and it is reviewed. An exported function of makers.ts that is neither in the map nor `personalCaller`, `personalReader` or a statement function listed beside it fails, so that a new maker cannot be forgotten. The same forms of import count as for `personalUser`.
- **Webhooks**: a topic that starts with `personal.` is never registered with `defineWebhookEvent` (design section 19: a customer's receiver would learn who changes their own app). A file that calls `defineWebhookEvent` and holds a string or template starting `personal.`, or takes a name from personal code, fails.
- What the check cannot see stands in its head comment, honestly: a name put together from pieces, a wrong user given to `ownRows`, SQL run in the database by a function.
- Errors have the form `<file>:<line>: <what is wrong and where it belongs>`. No build and no database; about a second at most.
- **Fixtures**, one folder a rule with `expect.txt`: an SQL name outside, a Drizzle name outside, an `.sql` file outside, `personalUser` imported elsewhere, a statement without `ownRows`, access code that imports personal code, a list that differs, a maker imported by another file, a webhook topic `personal.changed`. A fixture that must pass goes into the unit test, not into fixtures/. The self-test has 60 s for all checks in tools/accept/suites.json: measure
  `time pnpm check:selftest` before and after; above 60 s goes under `For the chain session:` (the limit is not raised).
- Rule 14: `tokens`, `isTestPath`, `finish`, `sourceFiles` of lib.mjs; no parser is added.

**Tests.** personal-tables.test.ts titles start `personal tables`: every rule red and green, every allowed place, the edge names above, every fixture refused with its text.

## Done when

- `node tools/checks/personal-tables.mjs` passes on the repository and `pnpm check:selftest` passes
- `node autobuild/steps/tup5-checks.mjs cases tools/checks/test/personal-tables.test.ts 'personal tables=20'` passes
- `node autobuild/steps/tup5-checks.mjs surface` passes; the report has the lines `Rule 14:`, `Selftest:` (seconds before and after) and `Verify:`

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run every command under "Done when" that judges this step (not the full verify). (2) Plant the faults below, and one of your own, in the code; see a test go red for each; one that stays green is a finding: add the
missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each changed or new exported function to **all** its callers (`grep -rn`). (4) Write into your report, each at the start of a line with its content on the same line: `Ran:` (the commands and their results), `Planted:` (each fault and the case that went
red), `Callers:`, `Read:` (the files read whole). `node autobuild/steps/tup5-checks.mjs reviewed TUP5S08` checks these lines. (5) If you changed only test files (`*.test.ts`, `*.test.tsx` under a `test/` folder) or documents (`docs/**/*.md`), the builder's full run counts on: run the changed test files and name each by its full path on the line `Ran:`; the gate runs them once more. Any other change (under `src`, a migration, a tool, a helper or a row file under `test/`): run steps 1 and 2 of the gate note again, alone, and write the new `Verify:` line in your report.
Here the faults are planted in **product code**, and the check must go red for each: a `select … from tenant.personal_users` in packages/server/src/reports, `personalUsers` used in packages/server/src/procedures, `personalUser` imported by packages/server/src/personal/load.ts, `ownRows` taken out of one statement of load.ts or forget.ts, an import of
`loadPersonal` in packages/server/src/context.ts, `import * as db from '@erp/db'` with `db.personalUser`, `forgetUser` imported by load.ts, `defineWebhookEvent({ topic: 'personal.changed', … })` in packages/server/src/webhooks/events.ts, `loadPersonal` imported in packages/server/src/assistant. Then try to get round it in three ways of your own and say which it cannot see and whether the head comment says so.

## Out of scope

- KPIs (TUP5S08a); any other check; changes to the personal code.

## After the merge of main (24 December 2026, commit aaffa6cca; this wins over the text above)

`sourceFiles` takes `folders` (default apps and packages): pass tools and templates too. index.json has two new checks. The limit of the self-test is 70 s, not 60. packages/server/src has the new folders `totals` and `experiments`: they decide or copy record data and are barred from importing personal code like `reports`.
