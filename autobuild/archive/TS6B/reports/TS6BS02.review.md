# TS6BS02: review

One problem found, in a test. The code of the step is unchanged.

## Found and changed

1. **Minor, honest tests.** `packages/db/test/hosts/local.slow.test.ts` had a test titled "turns an SQL error into "failed"
   with its SQLSTATE and nothing else", but it only tried a port where no server listens: no SQL error and no SQLSTATE. For the
   host `local` that rule of the brief had no proof (`postgres.slow.test.ts` proves it for the host `postgres`).
   Changed: a new test makes the server refuse `drop database` (the database is marked as a template) and checks `failed`, SQLSTATE
   `42809`, no `cause`, no database name in the error, and that the database is still there. The old test keeps its assertions
   and is now titled for what it proves, a connection that fails.

## Seen and left as it is

- `remove` of the host `local` drops `erp_db_<id>` whoever owns it, while `create` refuses one with another owner (`mismatch`).
  The brief describes `remove` this way. TS6BS10 should not call `remove` to clean up after a `mismatch`.

## Checked

- The owner URL rules against the installed driver (postgres 4.2.0). Each accepted form of `sslmode` was tried on the local
  server, with the URL that `create` returns: none, empty, `disable`, `require`, `prefer`, `allow`, `verify-full` and an unknown word.
  All of them connected. Also read or tried: IPv6, a missing port, a missing password, a trailing `#`, a trailing dot, white space around the URL.
- No URL, password or `cause` in an error; ids checked and names quoted before SQL; two `create` runs at once; the
  emptiness query with extensions; the stored reference at a later run; the import cycle between `index.ts` and the adapters.
- Scope: no file of track TS6A, no export from `packages/db/src/index.ts`, only added lines in `exports.test.ts` and
  `docs/DECISIONS.md`, no copied file, no stub. No frozen contract file changed.
- Not checked: a server outside this machine, and a server older than PostgreSQL 16 (only 16 is installed).

## Commands, after the change, `NEON_API_KEY` unset

Verify: exit 0 in 1660 s

- `pnpm verify`, one full run (log `.tmp/ts6bs02-review-verify.log`): `Test Files 1500 passed | 26 skipped (1526)`,
  `Tests 57615 passed | 48 skipped (57663)`. The slow test files are not part of it; the skipped files were not looked into.
- `node autobuild/steps/ts6b-checks.mjs early`: `ts6b early: ok, 38 changed file(s), none of them a file of track TS6A`
- `node autobuild/steps/ts6b-checks.mjs tests …` with the four files and minimums of the brief:
  `ts6b tests: ok, 42 test(s) of 4 file(s) passed, none skipped`. No database with `ts6b` in its name was left.
