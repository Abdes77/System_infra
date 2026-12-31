# Review of TS6BS12 (A created database is like `main`)

Verify: exit 0 in 1715 s

## Problems found

1. **Should fix, security (KDB10): `pnpm db:migrate` still repeated a typed password.** The builder's repair took `postgres://…` texts out of the last line only. Run by hand before the fix, these still printed the password:
   - `--all --extra tenant=postgres://<user>:<password>@<host>` (the "file name" in the message is the user, password and host)
   - the same URL ending in `/0001_x.sql` (the path in `ENOENT` has one slash less, so the scrubbing did not see it)
   - `--target` with a quote in the password, with another scheme (`mysql://`), and without a scheme (`<user>:<password>@<host>`)

   Changed in `packages/db/src/migrate.ts`: the command refuses any argument that holds a URL or a `…:…@`, with a fixed sentence, before it reads the others. `extraFilesFromArgs` refuses it too. That also closes the two `--extra` cases for `pnpm standby:migrate`, which reads its `--extra` with that function and printed the password in both. The builder's scrubbing stays as a second line. `--target prod` is answered as before.

2. **Minor, same kind: `pnpm db:create --target`** repeated a value its URL check does not recognise (no scheme, or another scheme with a `/` in the password). Found by reading, not run before the fix. Changed in `tools/db/create.mjs`: a `--target` with a `:` or an `@` is refused like a URL.

Tests for both are in `packages/db/test/registry/no-leak-commands.slow.test.ts`: five more command lines of `db:migrate` (all of them, old and new, must now give the fixed sentence), two of `extraFilesFromArgs`, two of `db:create`. One line was added to `docs/DECISIONS.md`.

## Checked, no change needed

- `like-main.slow.test.ts` against the brief: privileges by role with the contract's own query, grants on the database, default privileges, owners, structure, tenancy 1.1 and 1.6, `standby` and `meta` with their contents, today's layouts, `hosting.enter`, and routing through `tenantDbFor`. Both hosts run the same cases, and an empty answer from `main` fails.
- What the comparison leaves out (dates in the names of dated parts, `meta_t_…`, `rt_m_…`, the flag `logs`) is justified, and each has a check of its own where it could hide a fault. This server has no settings per database or role (`pg_db_role_setting` is empty), so nothing is missed there.
- `no-leak-commands.slow.test.ts`: capture, markers and encodings cover those of `no-leak.test.ts`; the commands and failures the brief names are there.
- No `erp_*` role is made or changed, no real host is reached, `erp_multi_a` is only read, no stub, no copied file (no `THIRD_PARTY.md` row needed), no frozen contract file changed.

## Seen, not changed (outside this step)

- `commandEnv` (`packages/db/src/env.ts`) repeats an unknown `--target`, so older commands that use it can still print a URL typed there. `pnpm standby:migrate` takes out a `postgres://` URL, but its `--target` has no refusal of its own for other forms.
- `erp_backup` and `erp_replicator` do not exist on this server, so their part of the comparison did not run, as the builder's report says.

## Commands run after the changes

- `pnpm verify`: exit 0, 1812 files and 72636 tests passed (28 files and 51 tests skipped, the slow ones among them)
- `node autobuild/steps/ts6b-checks.mjs tests …` with the five files of the brief, and `tools/db/create.test.ts`, `tools/db/create.slow.test.ts`, `packages/db/test/migrate/all.slow.test.ts` and `packages/db/test/migrate/extra.test.ts`: ok, 1127 tests of 9 files passed, none skipped
- `node autobuild/steps/ts6b-checks.mjs static`: ok
- `node autobuild/steps/ts6b-checks.mjs frozen`: ok
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 2809 cases
