No changes needed.

# Review of TS6BS09: owner commands, online steps and archive runs reach the registry's databases

I changed no code, test or document. The step changed no frozen contract file. I did not run the full `pnpm verify` again, because nothing changed since the builder's run
(`.tmp/ts6bs09-verify.log`: `verify: ok in 2246.3 s`).

## The brief's two questions

**Which list can now skip a database in silence?**

- The steps 0250 and 1150 and `pnpm db:logs switch`: a `disabled` database is named in `db.owner_step_skipped`; one in use without a URL stops the run before
  anything is written. A `preparing` or `retired` one is left out without a line, as the brief says. A tenant in a database that was left out still stops the engine with an error.
- `pnpm db:parts` and `finishArchiveRuns`: `preparing`, `disabled` and `retired` ones are left out without a line. **A `copied` run of a database that is `disabled` afterwards
  therefore stays `copied` and nothing says so.** The brief asks for no line there, and a database can be disabled only when no tenant is on it (migration 3002).
- The two status commands leave out one without a URL unless a tenant names it, as the brief says.

**Can a month be dropped on a database other than the one whose rows were copied?** Only on one that holds exactly the same rows per tenant in that month:
`dropArchivedPartOn` counts them first. The URL follows the run's own `database_id`, the environment's first, as for the copy.

## Seen, not changed (low; the brief leaves the drop's statements and saved state as they are)

- **A run can be recorded `done` without a drop, after two faults in a row.** The mark `dropping` is written before the connection is made and stays when it fails. If the
  credential is then replaced by one that opens a different database without that month, the next run takes the month for already dropped and ends `done`. The real month stays.
  `pnpm db:databases set-credential` does not compare the database's own id (`hosting.settings`) for a database that is already `active`; only `--state active` and
  `--accepts-new true` do. This comes from reading the code; I did not reproduce it. Comparing the id before the drop would close it, and would suit a later step.
- **The changed assertion in `parts-cli.test.ts` is right.** Exit 0 over the shared `erp_test` cannot hold beside the brief's rule that each registry row without a credential is
  an error line. The new form still fails on any other error line, on any for `main` or the file's own database, and on an exit code that does not match the lines.
- **`preparing` databases that the environment names are still visited.** This differs from the brief's wording, but the brief also wants nothing to change for the
  environment's databases. It is in docs/DECISIONS.md.
- **For TS6BS16:** the RUNBOOK's daily `pnpm db:parts` command has no `DATABASE_SECRET_KEYS` yet. The builder's report names this too.

## Checked, nothing to change

- `migrate-targets.ts`: order, states, one row per id, fixed sentences without a cause; the shared problem sentences in `migrate.ts` are the same text as before.
- Both step files, `runOnline` and the four commands take their variables from `registryEnv`, so the key survives `--target` and a plain local run.
- A state saved by a stopped step: databases it does not know start from nothing in both engines.
- Driver messages of registry databases do not reach the output of `pnpm db:parts`; the other commands open them through `openTenantPool`, which scrubs the URL and password.
- The table of `tenantUrls` hits in the step report agrees with `git grep`.
- Tests: real databases, exact expectations, nothing mocked but the console. No copied file, no new screen, no secret in the diff.

## Commands run

| Command | Result |
| --- | --- |
| `node autobuild/steps/ts6b-checks.mjs tests` with the nine files of "Done when" | ok, 86 tests of 9 files passed, none skipped |
| `pnpm db:online --target multi` | exit line `online: ok`, 0 steps run, 10 already done |
| `node autobuild/steps/ts6b-checks.mjs static` | ok: typecheck, lint and check |
| `owner-lists.slow.test.ts` with the registry's databases taken out of `ownerTargets` for the run | 6 of 16 failed, the drop of the registry database's month among them; the file was then restored, and `git status` shows it unchanged |
