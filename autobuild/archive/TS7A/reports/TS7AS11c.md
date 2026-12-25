STATUS: DONE

`pnpm check:migrations` now fails on a column added to an existing table when each side of a standby pair would fill it by itself. The message gives file, line, table, column and the form that works. No migration in the repository is reported and none changed.

Verify: exit 0 in 1591 s

One full `pnpm verify` to its end, after `prune-test-tenants.mjs --all`: 1,546 test files and 59,619 tests passed. No test failed; 26 files and 48 tests are skipped, none of them from this step. Nothing but this report changed after it.

## Done when

- `pnpm check:migrations`: exit 0, `migrations ok: 148 migration files`.
- `pnpm check` with its self-test (`node tools/verify.mjs --only check`): exit 0, `selftest ok: 209 fixtures of 37 checks`. Both new fixtures "fail as expected". The self-test alone took 41.9 s of its 60 s.
- `pnpm test tools/checks/test packages/db/test/migrate/check.test.ts`: exit 0, 15 files, 329 tests passed. The second path is the older test of this check, unchanged.
- **Failing cases without the rule:** with the script of `HEAD` in place, the four tests that hold the failing cases fail, the test of the passing forms passes, and both fixtures exit 0 (so the self-test would fail). The script was then put back.
- **Exemptions:** a trial copy without them reported exactly `0104…:15 requested_at` and `1200…:12 updated_at`, as in the brief. The copy is deleted.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, 0, 0.
- `docs/DECISIONS.md`: four lines added, none removed (the rule, the two exemptions with the reason, what it cannot see, the identity case below).

## For the reviewer

- **`alter column … add generated … as identity` is reported because the brief says so, but it does no such harm.** I tried it on the local PostgreSQL 16: the rows kept their values. So an author who fills the column first and then adds the identity is refused too. The way through is a sequence and `set default nextval(…)`, which passes. Taking this case out means removing one alternative from `newColumn` and one line of the test.
- **The update must give the column a value.** An `update` that names it only in its `where` does not count; `0001_other_column.sql` in the test shows this.
- **Not seen, and said in the header or in `docs/DECISIONS.md`:**
  - whether the update reaches every row;
  - SQL in dollar-quoted bodies, including an `update` there;
  - a default that calls our own function;
  - `'now'` cast to a time;
  - a table named once with and once without its schema.

## Deviations

- **Size:** the rule is about 60 added lines with its header and exemptions, not about 30. My first version was about twice that and was cut down.
- **More functions than the brief lists:** also `txid_current()` and `pg_current_xact_id()` (used as defaults in `0600`, on tables that file creates), `timeofday()`, `random_normal()` and `gen_random_bytes()`.
- **Outside "Owns":** none.

Existing code: no search and no new dependency; the brief asks to extend this check and to write no parser.

Skipped: none.

UI deferred: none.

Plan changes needed: none. `TS7AS13` already says that `check:migrations` refuses this form. Its text can add that `alter column … add generated … as identity` is refused as well.

For the chain session: a track whose migration is not in main yet and adds a column with such a default to an existing table gets a red `pnpm check` when it merges main. It changes the form in its own file: add the column without a default, `update` every row, then set the default. It adds no exemption.
