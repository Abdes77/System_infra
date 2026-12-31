STATUS: DONE

The online steps, `pnpm db:logs`, `pnpm db:storage status`, `pnpm db:parts` and the archive runs it finishes now reach the databases that only the registry knows.
One existing assertion was changed, in `parts-cli.test.ts` (first point under "Deviations"): please review it first.

## Done when

**1. `pnpm verify` exits 0.**
Verify: exit 0 in 2246.6 s
(`.tmp/ts6bs09-verify.log`: `Test Files 1807 passed | 27 skipped`, `Tests 72571 passed | 50 skipped`; one run, on the final code.)

**2. `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/migrate/owner-lists.slow.test.ts:11 …` (all nine files)**
`ts6b tests: ok, 86 test(s) of 9 file(s) passed, none skipped`, run after verify. `owner-lists.slow.test.ts` has 16 cases.

With the registry's databases taken out of `ownerTargets` for a moment, six of those cases failed, among them "drops the copied month of the registry database there"
(the gap this step closes). The change was put back before the runs above.

Also run, with the slow tests on: the slow files of `packages/db/test/migrate`, `packages/db/test/registry`, `packages/db/test/dated`, and `archive.slow` and `stack.slow` of
`packages/server-admin/test/lifecycle`: 21 files, 207 tests passed.

**3. `pnpm db:online --target multi`** exits 0. The first run did all 10 steps, 1150 on `b` and `main`; the run after verify: `online: ok on erp_multi_platform, 0 step(s) run, 10 already done`.

**4. Every hit of `git grep -n "tenantUrls" packages/db/src tools`**

| Hit | Class |
| --- | --- |
| `archive-drop.ts` 189, 220 | changed: the list comes from `ownerTargets`; the variable only tells whether a URL is the environment's |
| `tools/db/parts.mjs` 152 | changed: as above, and the list to fall back to when the registry cannot be read |
| `logs-switch.ts` 657, `records-split.ts` 877 | environment on purpose: the synchronous options existing tests call; the step files and `db:logs switch` put `migratorDatabaseIds` in their place. The two status functions changed and no longer have a hit |
| `migrate-targets.ts` 83, 102, 120 | registry: the list itself |
| `registry.ts` 249, `registry-write.ts` 100, 101 | registry: the environment first, then the registry |
| `migrate.ts` 673 to 698, 847 to 889 | environment on purpose: plain `pnpm db:migrate`; `--all` and `--database` use the registry |
| `dated-parts.ts` 499, `change-feed.ts` 149 | environment on purpose: what the registry's list falls back to when it cannot be read |
| `env.ts` (all) | environment on purpose: it reads the variables |
| `role-safety.ts` 102, 103 | environment on purpose: the start-up check; roles of sealed credentials are checked by `requireSafeRoles` before a database is opened |
| `queue.ts` 646, 1041 | environment on purpose: `erp_dispatch` has no platform connection; the queue is track TS6C |
| `snapshot.ts` 128 to 266, `snapshot-fake.ts` 137, 140 | environment on purpose for now: snapshot reads through a sealed credential are track TS6E (brief of TS6BS09a) |
| `generated/apply.ts` (all), `tools/db/typemoves.mjs` 151, 154 | TS6BS09b |
| `generated/replay.ts` 177, 185 | environment on purpose: track TS6D gives it the URLs of a move |
| `testing.ts` (all), `tools/db/local-env.test.ts` | environment on purpose: test helpers and tests of the local targets |
| `tools/standby/**` | environment on purpose: track TS7C; `migrate.mjs` 43 and 45 look for the registry databases it must refuse |

**5. docs/DECISIONS.md** has five lines `- TS6BS09: …`, for `migratorDatabaseIds` beside `tenantDatabaseIds` and for the archive runs of registry databases among them.

## Deviations

- **`packages/db/test/dated/parts-cli.test.ts` did not stay unchanged.** It expected exit 0 of `pnpm db:parts` over the whole shared `erp_test`. That registry holds rows of
  other tests without a credential (22 here, TS6A-F6), and the brief makes each an error line and exit 1, so both cannot hold. The one line `expect(second.code).toBe(0)` became: no
  error line but those two fixed sentences, none of them for `main` or the file's own database, and exit 1 only when there is such a line. When the other tests delete their rows, it is exit 0 again.
- **A `preparing` database that the environment names is still visited.** The brief leaves every `preparing` one out, and also wants everything as before with the environment's
  databases only. A `preparing` one that only the registry knows is left out.
- The list is `ownerTargets(env)` in `migrate-targets.ts`, on the same reader as `migrationTargets`, not a filter of its answer: the answer does not say which databases the environment names.
- When the registry cannot be read, `pnpm db:parts` says so, still does the environment's databases and exits 1. Before this step a lost platform database did not stop the parts either.
- For a database of the registry, `pnpm db:parts` prints `the owner run failed (28P01)` or `the run could not be finished (28P01)`, not the driver's message.
- Outside "Owns": `migrate.ts` takes the two problem sentences from `migrate-targets.ts` (one copy), and `.env.example` names the further commands that need `DATABASE_SECRET_KEYS`.
- The `--target multi` case of step 1150 runs the real file through `runOnline`, but points `main` and `b` at a database of the test and walks no tenant: the shared ones say `legacy`, and flipping them would break other files and wait 75 seconds.

## For the reviewer

- **Which list can skip a database in silence?** Steps and `db:logs switch`: `disabled` ones are named in `db.owner_step_skipped`; `preparing` and `retired` ones of the registry are left out without a line.
  `pnpm db:parts` and the archive runs leave out `preparing`, `disabled` and `retired` ones without a line; a run already copied there stays `copied` until the database is in use again. The two status commands leave out one without a URL unless a tenant names it.
- **Can a month be dropped on another database than the one copied?** The run's `database_id` picks the URL, the environment's first and else that id's own credential, as for the tick. If a URL is wrong, the drop refuses unless the part there holds
  exactly the counted rows per tenant. The database's own id (`hosting.settings`) is not compared, so a wrong URL to an exact copy of the database would pass. The brief leaves the statements of the drop as they are.

## For later steps

- TS6BS16 (RUNBOOK): the daily `pnpm db:parts` and `pnpm db:online` need `DATABASE_SECRET_KEYS` once the registry holds a database the environment does not name; without it the first exits 1 and steps 0250 and 1150 and `db:logs switch` do not start. Also what to run for a database that was `disabled` during a step.
- `pnpm db:parts --target test` (docs/HOWTO.md, "Add a dated table") prints an error line per leftover row of TS6A-F6 and exits 1 on a used local database.

Rule 14: no search, as the brief says. Rule 16: no screen left out.

Skipped: none. Nothing was created at a real host and no live key was used.
