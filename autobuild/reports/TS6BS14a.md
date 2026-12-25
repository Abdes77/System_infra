STATUS: DONE

# TS6BS14a · Repairs of the security review: migrations, the release gate, archive runs, the workflows, messages of the commands

`git merge-base --is-ancestor 25691b4a5 HEAD` exits 0.

## Findings of this step

F7: repaired | packages/db/src/env.ts | packages/db/test/migrate/env.test.ts | never repeats a target that can be a URL, with or without its scheme, and names the known ones
F10: repaired | packages/db/src/generated/apply.ts | packages/db/test/generated/registry.slow.test.ts | fails the moves of one that refuses the connection, and makes those of main and of the databases after it (F10)
F11: repaired | .github/workflows/ci.yml | tools/checks/test/ci-workflow/ci-workflow.test.ts | job migrate gives each step its own secrets, and no other place of the job names one
F13: repaired | packages/db/src/archive-drop.ts | packages/db/test/migrate/owner-lists.slow.test.ts | an archive run does not end `done` in another database than its own, whose credential was replaced (F13)
F15: repaired | packages/db/src/migrate.ts | packages/db/test/migrate/all.slow.test.ts | is refused before its first file, so a credential of an empty database is not taken for it (F15)
F28: repaired | packages/db/src/migrate.ts | packages/db/test/migrate/all.slow.test.ts | --all gives up one database after its limit and names it, and does the others

A1: repaired | tools/db/databases.mjs | tools/db/databases.test.ts | refuses a --note that holds a user and a password without a scheme, and takes a mail address
A4: repaired | packages/db/src/archive-drop.ts | packages/db/test/migrate/owner-lists.slow.test.ts | an archive run does not end `done` in another database than its own, whose credential was replaced (F13)
C1: repaired | packages/db/src/versions.ts | packages/db/test/migrate/versions.slow.test.ts | unreachable: a database of the registry that was migrated before and holds no id of its own now (C1)
C20: repaired | .github/workflows/ci.yml | tools/checks/test/ci-workflow/ci-workflow.test.ts | a release ends by itself: migrate after 90 minutes, deploy after 60

Other cases of the same repairs: F7 `db:typemoves` (typemoves.test.ts, "never repeats a command, an argument or an option that can be a URL"), `db:create --note` (create.test.ts), `db:storage` (no-leak-commands.slow.test.ts); F10 the pooled or missing URL (registry.slow.test.ts); F15 a credential of another registered database (versions.slow.test.ts); F28 the lock of the platform database (all.slow.test.ts).

## The failing lines on the unrepaired code

`.tmp/ts6bs14a/red.txt`: 44 failed, 323 passed over ten test files. Some cases of F10, F15 and C1 were edited after that run, so the four slow files were run again at the end with the seven source files of packages/db/src put back to HEAD (`.tmp/ts6bs14a/red2.log`); the repairs were then restored, and `git diff` has the same checksum as before.

- F15: `active: expected [] to deeply equal [ { databaseId: 'x', …(1) } ]`
- C1: `expected { id: 'x', kind: 'shared', …(4) } to match object { status: 'unreachable', …(2) }`; the credential of another registered database: `expected { …(4) } to match object { right: { status: 'ok' }, …(1) }`
- F10: `DatabasesError: the generated migrations stopped at database lost_0 (28P01)`; pooled or none: `DatabasesError: the migrator URL of odd is not a direct database URL`
- F13, A4: `expected [ { databaseId: 'second', …(3) } ] to deeply equal [ { databaseId: 'second', …(3) } ]`; the run answered `dropped` in place of `error`
- F28: `Test timed out in 60000ms` (one database, and the platform); the limit: `expected undefined to be 1200000`
- C20: `deploy: … timeout-minutes: 60: expected [ true, false ] to deeply equal [ true, true ]`, and the same for `migrate` and 90
- F11: "meet every rule" `expected [ 'not the reviewed ci.yml', …(2) ] to deeply equal []`; the two more are the new rules of F11 and F28 on the old workflow
- F7: `user:pw@host/db: expected 'unknown target "user:pw@host/db"; use…' to be '--target is not the name of a target …'`; `db:storage` and `db:typemoves` as commands: `expected [ 'forbidden text #1', …(2) ] to deeply equal []`
- A1: `Error: expected a refusal`, in databases.test.ts and in create.test.ts

red2.log has one more red case, "a database that serves tenants is not set to preparing, …". It comes from that mix only: the tools import a function the old url-scrub.ts does not have.

"still ends when the connection is lost after the lock was taken, with the id and a code" passed before the repair too: it guards what the contract asks (docs/contracts/tenancy.md 8.4).

## What was built

- **F15, C1.** `mustHoldOwnId` (migrate-targets.ts) names the databases a sealed credential reaches, that are in use and have a row in `platform.database_versions`. Without an own id such a database is refused before its lock is asked for and before anything is written; the gate calls it `unreachable`, and so one that holds another id. `--database <id>` refuses it too. Still open: a wrong credential stored before the first run that records a version, and a copy that already holds the right id.
- **F10.** Before the lock is held, a refused connection and a URL that is pooled or none are failed items `database_not_reached` with a fixed sentence and a code at most. After it, a lost connection ends the phase as before. A database of the environment behaves as before.
- **F13.** The own id is compared on the connection that drops, for a sealed credential only. Another id, or none, is an `error` and the run stays `copied`. "dropped, then stopped" of archive.slow.test.ts still ends `done`.
- **F28.** `--all` waits 20 minutes for the lock of one database; `migrate` has 90 minutes and `deploy` 60. The generated phase after `--all` takes the same lock again without a limit, and so does the run on the standbys (`standby:migrate`): the job's 90 minutes bound both. A database that connects and never answers stays P5.
- **F11.** Job `migrate` has no `env`. "Check the secret" has one variable, `standby:migrate --all` six, `db:versions --gate` three. Of ci.yml only `env`, `timeout-minutes` and comments changed.
- **F7, A1.** As in the brief. `mailto:anna@example.com` typed without a space is refused in a note too; a mail address alone passes.

## Done when

1. `node autobuild/steps/ts6b-checks.mjs findings TS6BS14a`
   -> `ts6b findings: ok, 29 finding(s), each answered; 32 open points judged, 24 to repair`
2. `node autobuild/steps/ts6b-checks.mjs ci`, `hourly`, `frozen`
   -> `ts6b ci: ok, the release waits for every database, and the check has its three fixtures`
   -> `ts6b hourly: ok, the hourly job opens sealed databases, and the check has its two fixtures`
   -> `ts6b frozen: ok, every frozen contract file is reviewed`
3. The two test lists, one after the other, on the final code
   -> list 1: `ts6b tests: ok, 587 test(s) of 22 file(s) passed, none skipped`
   -> list 2: `ts6b tests: ok, 19 test(s) of 3 file(s) passed, none skipped`
   export-full.slow: 17 s by itself before the first change (1 passed, exit 0). Its seconds after the repairs were not measured apart: the whole of list 2 took 20 s in its first run. Nothing in the three lifecycle files had to be repaired for the merges. archive.slow and archive-drop.slow were not run before my changes, only after them.
4. `pnpm verify`, one full run to its end in the background, `NEON_API_KEY` unset (`.tmp/ts6bs14a/verify.log`)
   -> 2730 files and 116434 tests passed, 35 files and 64 tests skipped by the suite.

Verify: exit 0 in 3413 s

   This was the second full run. The first, on the same code, ended with exit 1 after 3336 s: one case of 116498, "TUI02-F1: the role variables and links of a member role stay with its id, …" (packages/server/test/procedures/builder-portal-roles.test.ts), timed out at its 5 s limit. The file is main's and this step changes nothing under packages/server. By itself it passed four times out of four; the case took 2.0 s in the run that was timed. Nothing was changed for it, so it can go red again on a busy machine.
   No code, test or document changed after the second run, but for the look at the old code described above, which was undone.

stack.slow before: 2026-12-25 | 12 passed, 2 failed | drops the old month with finishArchiveRuns once C is gone || drops the old month with finishArchiveRuns once C is gone
stack.slow after: 2026-12-25 | 12 passed, 2 failed | drops the old month with finishArchiveRuns once C is gone || drops the old month with finishArchiveRuns once C is gone

It is one case in two settings, without a worker and with one (TS6B-F9). Main's repair of it is not in this tree.

Also run:
- packages/db, tools/db, tools/regions, tools/standby, tools/checks, packages/server-admin/test, and regions and isolation of packages/server/test, with the slow tests on: 12724 passed, 2 failed, 9 skipped. The two are the case above.
- `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target multi --all` and `--target regions` pass. The last one, without DATABASE_SECRET_KEYS, prints `database_not_reached` for `na1`, whose credential it cannot open, and exits 0. This step did not touch that path (TARGET_PROBLEMS).
- TS6B-F10: with the newest dated part taken out of the scratch template, all.slow.test.ts passes (21), and without the new line of its setup "a plain run leaves the registry's databases alone and records no versions" fails with the line of the created part.

Deviations:
- **F15 is narrower than the brief in one point.** A `draining` database is refused only while a tenant lives on it. With `draining` alone, tools/db/test/regions-target.slow.test.ts failed: it drops `na1`, makes it anew and expects the next run to make it good. The brief says the condition is wrong then, not the setup. A `draining` database without a tenant serves nobody, and it is the way back for one that was lost.
- no-leak-commands.slow.test.ts: the expected status of `b_other_id` is `unreachable` in place of `ok`. The case had pinned the finding: a database that holds another id was called ok. It is stricter.
- F13 looks at sealed credentials only, because a database the environment names keeps its behaviour. The next `pnpm db:migrate` refuses such a database when it holds another id.
- all.slow.test.ts runs `migrate` once in its setup (TS6B-F10). versions.slow.test.ts also empties `platform.database_versions` before each case, and owner-lists.slow.test.ts gives `second` its own id, as every migrated database has. No assertion changed for these.

To know:
- Chain F's repair (`claude/chain-f-repairs-18`, read at eca8c2cec) changes lines beside these: the `withTryLock` call of `migrateDatabase` in migrate.ts, the steps and secrets of job `migrate` in ci.yml, and the literal in ci-workflow.test.ts. They have to be joined by hand.
- tools/dev/lib.mjs, `dbEnv`, also repeats an unknown target. It is a tool of the local machine and not this step's; it was left.

Skipped: nothing; no live check belongs to this step.

For HUMAN_TODO:
- none.

For THREAT_MODEL:
- In the release, the migrator's addresses and `DATABASE_SECRET_KEYS` are visible to the steps that read them only, not to `pnpm install` nor to the third-party actions of job `migrate`.
- A release and its gate refuse a database in use whose stored credential reaches one with another id, or an empty one after it was migrated before. They do not notice a wrong credential stored before the first recorded run, nor a copy that holds the right id.
- An archive run drops a month only in the database that holds the run's own id, when the credential comes from the registry. For an address the environment names this is not looked at.
- The commands of tools/db do not repeat a target, a note or an argument that can hold a password.

For FINDINGS:
C12 | low | chain F, `claude/chain-f-repairs-18` | packages/db/src/archive-drop.ts, `write`, `release` and `end` (T11F's ef6349238): `write` does not look at its row count, so a run that lost its lease answers `dropped` although its `done` matched no row, and `release` of another run erases its mark `dropping`; the archive run can then be closed by SQL only. No data is lost. The repair has to look at the row count and leave a mark that is not its own (P1). TS6BS14a compares the own id in the same file and leaves these three functions as they were. Not in main yet (1a94b9df1).
C17 | high | chain F, `claude/chain-f-repairs-18` | .github/workflows/ci.yml, `migrate` and `deploy` share the group `release-<ref>` (main's d728a74d5; read, not run on GitHub). Three sequences: (a) `deploy` of an older push that runs late, or is repeated, puts older code over a newer release, because it never asks whether a newer commit is live; (b) GitHub keeps one waiting job per group, so a waiting `migrate` is cancelled by the `deploy` of an older push and the newer commit never goes live; (c) nothing looks at the databases again between the gate and the first deploy command, so one opened meanwhile from an older checkout is served without the new files. The open half of F16 (C3, sequence B) hangs on (c). The repair has to answer all three: refuse when a newer commit is deployed, groups in which no waiting `migrate` is cancelled, `pnpm db:versions --gate` again right before the first deploy command, a test for each; "only the head of main deploys" is not the repair (P2). TS6BS14a changed `env` and `timeout-minutes` only. Not in main yet (1a94b9df1).
C18 | medium | track TS7C | `standbyRefusal` in packages/db/src/migrate.ts and tools/standby/switch.mjs (TS7A's 424a7d001): after a disaster switch the old primary says `role = primary` until `standby:cleanup`. With the `STANDBY_*` secrets removed and `MIGRATOR_PLATFORM_DATABASE_URL` not changed, the release migrates and checks the fenced old primary and is green, and the database that serves was never looked at. The repair and its limits are P3; the own id does not help, because both databases hold the same one.
C19 | medium | chain F, `claude/chain-f-repairs-18` | packages/db/src/migrate.ts, `migrateDatabase` (main's ad16127c7 and 211785d3b): it gives `withTryLock` a callback that takes no holder, so after a lost connection the run goes on over a new one without the lock, and a second run can start the same file; one of the two ends with "already exists" and a healthy release is red. Nothing recorded but not applied was found. The repair has to take the lock again on the new connection and read again what is applied (P4), and keep the limit of the wait and the look at the own id before the lock that TS6BS14a added at the same call. Not in main yet (1a94b9df1).
C21 | low | chain F, `claude/chain-f-repairs-18` | packages/db/src/online.ts (main's ad16127c7): two runs of `pnpm db:online` can work on one step when the connection of the first, and the lock with it, was lost. The steps are repeatable, and no lost tenant was found. The repair has to compare the lock's holder before each `job_cursor_set` and each `saveState`, with one case for each (P6). Not in main yet (1a94b9df1).
C22 | low | whoever gives `main` a database of its own | .github/workflows/ci.yml sets `MIGRATOR_TENANT_DATABASE_URL` from the secret `MIGRATOR_PLATFORM_DATABASE_URL` (main's 328089868), since TS6BS14a in the two steps of job `migrate` that read it. From the day `main` has a database of its own, `--all` and the gate would look at the platform database and be green, so that change has to bring a secret of its own for both steps (P7).
- TS6B-F10 is closed by TS6BS14a: all.slow.test.ts runs `migrate` once in its setup, so the part of the day exists before the first case; shown with a template without its newest part.
- TS6B-F5 (a) is closed by TS6BS14a (F13): an archive run compares the own id of the database before the drop. (c), (d) and (e) stay.
- P5 (low, for the keeper; main's runner): a database that takes the connection and never answers holds `pnpm db:migrate` as long as the connection stands. Since TS6BS14a `timeout-minutes` ends the release; which database it was is not said.
- New (low, main's): "TUI02-F1: the role variables and links of a member role stay with its id, …" (packages/server/test/procedures/builder-portal-roles.test.ts) timed out at its 5 s limit once in a full `pnpm verify` on 25 December 2026, and takes about 2 s by itself.

Rule 14: no search; the step is platform-specific (registry, migrations, release gate). Nothing was copied and no dependency was added.
