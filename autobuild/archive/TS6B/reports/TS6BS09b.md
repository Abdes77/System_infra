STATUS: DONE

The generated-migrations phase now visits the databases that only the registry knows, and a move it cannot reach is a failed item, so `pnpm db:migrate --generated` and the hourly job exit 1 until the table is made.
Please review first: the comparison of the database's own id before anything is made there (first point under "Deviations"); the brief does not ask for it.

## Done when

**1. `pnpm verify` exits 0.**
Verify: exit 0 in 2289.1 s
(`.tmp/ts6bs09b-verify.log`: `Test Files 1808 passed | 27 skipped`, `Tests 72586 passed | 50 skipped`; one run, on the final code.)

**2. `node autobuild/steps/ts6b-checks.mjs tests packages/db/test/generated/registry.slow.test.ts:10 …` (all seven files)**
`ts6b tests: ok, 92 test(s) of 7 file(s) passed, none skipped`, run again after verify. `registry.slow.test.ts` has 12 cases.
With the registry's databases taken out of the list for a moment, 11 of its 12 cases failed, the first one among them. The change was put back before the runs above.

**3. `node autobuild/steps/ts6b-checks.mjs hourly`**: `ts6b hourly: ok, the hourly job opens sealed databases, and the check has its two fixtures`.
`pnpm test tools/checks/test/ci-workflow`: 83 tests passed. Every `generated-*` fixture still fails with exactly one line.

**4. docs/DECISIONS.md** has five lines `- TS6BS09b: …`: the list, the failed item in place of a logged skip, the comparison of the own id, the second secret, and the lists that stay.

## Deviations

- **The phase compares a registry database's own id (`hosting.settings`) before it makes anything there.** With a credential that names the wrong database it would find no placement, clear the platform row, and the move would be lost in silence.
  Another id, or none, is `database_not_reached`. The databases of the environment are treated as before.
- **A registry database without the placements table** fails the moves of its tenants. Without such a move it is passed over without a line: no generated table can stand there, and the existing case "a plain run leaves the registry's databases alone" expects exactly that.
- The list is `ownerTargets` (TS6BS09), which is the tenant targets of `migrationTargets` without the registry's `preparing` ones. A `preparing` database the environment names is still visited, as TS6BS09 decided.
- The URLs of the registry are checked for a pooler after the platform database is read (they stand there) and before any tenant database is opened. The refusal is a fixed sentence without the host.
- `apply.test.ts`, the `constructor` case: its log line changed with the result (`failed: database_not_reached: …` in place of `skipped: …`), and it now also asserts that the row stays pending.
- Outside "Owns": `tools/checks/test/ci-workflow/ci-workflow.test.ts` lists the two new fixtures (the list is exact) and has seven added cases for the keys (gate step, a second migrating step, a second use in the same step, the command, the job's env, empty, the other secret).
- `migrate()` with a target is not tested for the caller's keys, because no test of this step may call it on `multi`. The phase itself and `db:typemoves status` are tested with `--target multi`; the table that case makes stands in the file's own database.

## For the reviewer

- **Can a pending move or a missing column still go unnoticed?** Three cases remain:
  - A `preparing` or `disabled` registry database gets no item for its tables. A trigger refuses `disabled` and `retired` while a tenant lives there, and a pending move of a tenant in a `preparing` one is a failed item.
  - A database of the environment without the placements table is still only a log line, as before.
  - After a refused connection the registry databases later in the list are not visited in that run. The command fails, as docs/contracts/tenancy.md §8.4 says.
- **Can the phase make a table in another database than its tenant's?** Not in one of the registry (the own id is compared). For the environment the variables decide, as before.
- **Does the check refuse everything it refused before?** Yes; only the texts that name the allowed secrets changed. The key is refused outside its one line in the step that runs `pnpm db:migrate --generated`.

## For later steps

- TS6BS16 (documents): `docs/RUNBOOK.md`, "Run the generated migrations" and "See where they stand", names two variables. `DATABASE_SECRET_KEYS` is the third once the registry holds a sealed database, and `database_not_reached` with its reasons is new there.
- `pnpm db:migrate --target test` now prints one `database_not_reached` line per leftover registry row of other tests (26 here, TS6A-F6). It still exits 0.

For the trunk: with a standby, `pnpm standby:migrate` leaves this phase out, but the hourly job does not know `STANDBY_URLS` and runs it on the primary (track TS7C).

Left behind on this machine: an empty file `/x`, made by a mistyped shell command of mine. The permission system refused its removal; it can be deleted.

Rule 14: no search, as the brief says. Rule 16: no screen left out.

Skipped: none. Nothing was created at a real host and no live key was used.
