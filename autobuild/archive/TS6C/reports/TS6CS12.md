STATUS: DONE

With `BACKUP_DATABASES=registry` the copy tools take the platform database and every `shared` or `dedicated` database in state `active` or `draining` from the registry; `pnpm backup:verify --registry` names each one without a copy younger than 26 hours.

## Done when

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS12`: `the step's new test files take 3.5 s (limit 15 s)`, `ts6c-checks cases TS6CS12: ok` (all of tools/backup, every tag).
- `node tools/backup/verify.mjs --nonsense`: `unknown option "--nonsense"`, `usage: pnpm backup:verify [--log] [--registry]`, exit 2.
- The full `pnpm verify` ended with exit 0: `Test Files 1537 passed | 26 skipped (1563)`, `Tests 58023 passed | 48 skipped (58071)`, `TS6C-EXIT 0`.

Verify: exit 0
Rule 14: nothing generic in this step
Decided: the four `TS6CS12` lines at the end of `docs/DECISIONS.md`: a restore with the platform unreadable exits 0 when the copy was restored; a registry id that gives no name of its own in the store is a named failure; `--registry --log` writes no KPI row and says so; `backupSources` has `addresses: false` for `--registry`.

Changed: `tools/backup/{databases,verify,restore}.mjs`, `tools/backup/run.mjs` (header comment only, the registry entries go through the existing loop), `tools/backup/aws/backup.yml`, `tools/backup/test/registry.test.ts` (new), `.env.example` (added lines).

In `tools/backup/test/aws-files.test.ts` the number of schedules went from 2 to 3 and one case `registry-template:` was added. That case reads the template as text (there is no YAML parser among the root dependencies); the template was not validated by AWS.

Deviations: none. The added lines of `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md` about the registry mode are left to TS6CS15, whose brief owns them.

Skipped: none (nothing is deployed; switching the hosted job over is an owner line of TS6CS15).
