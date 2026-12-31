STATUS: DONE

The fleet rules, the isolation check, the parts rules, the hourly look at the parts and the archive runs now take their databases from one list, those in state `active` or `draining`.
An export no longer looks for a tenant's rows in the platform's Neon project: a database without a project of its own, or that only the registry knows, is read live.

## Done when

**1. `pnpm verify` exits 0.**
Verify: exit 0 in 2173.4 s
(`.tmp/ts6bs09a-verify.log`: `Test Files 1808 passed | 27 skipped`, `Tests 72575 passed | 50 skipped`; one run, on the final code.)

**2. `node autobuild/steps/ts6b-checks.mjs tests …` with all eleven files of the brief, `NEON_API_KEY` unset**
`ts6b tests: ok, 131 test(s) of 11 file(s) passed, none skipped`, run after verify.
`databases.test.ts` has 2 cases, `registry-rows.slow.test.ts` 10, `branch.test.ts` 10 (2 new).

The new tests fail without the change. Each part was taken out for a moment and put back:

| Taken out | Failed, of the 22 cases of the three files |
| --- | --- |
| the condition on the state in `servedDatabaseIds` | 7 |
| the environment check in the export's choice, with the old fallback to `NEON_PROJECT_ID` back | 5 |
| the filter on the dispatch URL | 2 |

**3. Every hit of `git grep --untracked -n "platform.databases" -- packages/server-admin/src`** (without `--untracked`, the new file is missing until it is committed)

| Hit | Class |
| --- | --- |
| `fleet/databases.ts` 8, 11 | served: the one query, and its comment |
| `fleet/alerts.ts` 141 | every state on purpose: a comment on the form of an id; it reads no list |

The former hits in `fleet/alert-rules.ts`, `fleet/isolation.ts`, `lifecycle/alert-rules.ts`, `lifecycle/archive.ts`, `lifecycle/parts-tick.ts` and `app.ts` are changed: they call the list, or their comment names it.

**4. docs/DECISIONS.md** has four lines `- TS6BS09a: …`: the one list, the export without a fallback, where the export's choice is made, and what stays with TS6E.

## Deviations

- **`exportSourceFor` does not ask whether the environment names the database; a second function, `sourceOf`, does.** The brief wants one function to decide, and also wants the existing assertion `exportSourceFor('b', { key, project, project of b })` = `branch` unchanged. That call gives no database URL, and the environment's ids come from an async function, so both cannot hold in `exportSourceFor`. An export takes its decision from `sourceOf` only. `exportSourceFor` is exported from the package, and its answer `branch` means "the Neon variables allow it"; its comment says so.
- `exportProjectIdFor` is gone: without the fallback it was `neonProjectIdFromEnv`.
- The log line comes once per process, id and rule, because it names the rule. A database without a dispatch URL gives two lines, one for `worker_down` and one for `jobs_failing`.
- Outside "Owns": one comment in `packages/server-admin/src/app.ts` that said the hourly look takes every id of `platform.databases`.
- No case was added to `fleet/alert-rules.test.ts`, `fleet/isolation.test.ts`, `lifecycle/alert-rules.test.ts` or `lifecycle/archive.test.ts`. The new cases of these rules run without a restriction and are in `registry-rows.slow.test.ts`. `logged.test.ts` needed no change.
- In `branch.test.ts` the second environment database is checked at the source's `open` (its answer, and the projects it called), not with a full export, because its variable points at the shared test database. The full live export of an environment database without a project is in the slow file.

## For the reviewer

- **Can one row stop an alert or keep one open for a database that serves nobody?**
  - Not through the lists of this step.
  - One rule outside the brief still can: `archive_refused` reads `platform.archive_runs`, so a refused drop on a database that is retired later stays open. I left it, because the refused month may still hold rows someone must look at.
  - A database in use that cannot be reached still stops `worker_down` for the others, as before.
- **Is there a path left on which an export asks a project for rows that are not there?**
  - Only a `NEON_PROJECT_ID_<ID>` that names the wrong project (TS6E).
  - An export already waiting for its branch keeps the database it began with. If its project is no longer named, it fails; it does not ask another project.
- `servedDatabaseIds` looks at the state only, as the brief says, so an `active` row of kind `restore` is in the list. `tenantDatabaseIds` leaves that kind out.
- `docs/RUNBOOK.md` line 1819 and `docs/ARCHITECTURE.md` lines 6700 and 7163 still say "every database of `platform.databases`" for the isolation check and the look at the parts. I did not rewrite them, as other tracks wrote them. `docs/design/part-11.md` line 885 still describes the fallback (design files are not edited).

Rule 14: no search, as the brief says. No screen was left out.

Skipped: none. No live key was used, and every Neon call went to the local stand-in.
