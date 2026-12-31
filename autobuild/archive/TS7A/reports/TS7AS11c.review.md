# Review of TS7AS11c

Two small defects in the new rule found and fixed, each with a test. No stub, weakened test, secret, duplicate implementation or scope leak found. No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`: none in the step's diff, none in mine). No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

Verify: exit 0 in 1789 s

This is the second full `pnpm verify`, with both fixes in place: 1,546 test files and 59,619 tests passed, 48 tests skipped. The first run failed on one test outside this step (`TS7A-F1` below). Only this report was written after the second run.

## Problems found

1. **Low, fixed: a quoted name with a space or a hyphen was not read as one name.** `alter table "app"."my t" add column c timestamptz default now()` passed, and a column `"my col"` was reported as `my`.
   - Fix (`tools/checks/migrations.mjs`): such a name is kept as one word, with `_` for each other character. The message shows it that way (`my_col`).
   - Test: line 4 of `0002_forms.sql` in `migrations-defaults.test.ts`.
2. **Low, fixed: a named argument counted as the update of the column.** After `add column days … default now()`, the statement `update app.t set b = make_interval(hours => 1, days => 2)` made the check pass, although it gives `days` no value.
   - Fix (same file): `=>` is no assignment.
   - Test: `0005_named_argument.sql` in the same test file.

I ran the step's version of the script on trial files: it missed the quoted table name and the named argument and gave the wrong column name. The fixed version reports all three correctly.

## Left as it is

No migration in the repository has any of these forms.

- **Passes, although it should not:**
  - a comparison inside a function call of the update, after a comma: `set b = coalesce(a, c = now())` counts as an update of `c`. Closing this needs a parser, which the brief rules out;
  - a default with `not null` or another constraint word before the call: `default case when 1 is not null then now() end`;
  - `age(<time>)` with one argument, which reads the current date and is not in the list of functions;
  - a table that an earlier file made, when this file repeats `create table if not exists` for it before the `alter`. The brief's condition 2 looks at the same file only.
- **Fails, although it does no harm:** an `alter table` inside a nested block comment (`/* /* */ … */`).
- **`alter column … add generated … as identity`** stays reported, as the brief asks. The builder's note that PostgreSQL 16 keeps the values of the existing rows was not tried again.

## Test outside the track

- `TS7A-F1`: `packages/server/test/isolation/definer-temp-types.test.ts`, "definer functions ignore the caller's temporary types". `feed.expire` got `55P03 canceling statement due to lock timeout` in both shadow sessions of `erp_client`. It failed once in two full runs, and passed alone (6 tests) and in the second full run. The likely cause is another test file holding a lock on the feed tables at that moment; I did not trace which one. This step changes nothing the test uses.

## Checked

- The rule against each condition of the brief, the two exemptions (file and column) and the message.
- 17 trial migrations: named and quoted names, several actions in one statement, casts, comments, aliases, `with … update`, column lists and subqueries.
- `pnpm check:migrations`: exit 0, 148 migration files, none reported.
- `pnpm check` with its self-test (inside the full verify): `selftest ok: 209 fixtures of 37 checks`.
- `pnpm test tools/checks/test/migrations-defaults.test.ts packages/db/test/migrate/check.test.ts`: 7 tests passed. The rest of `tools/checks/test`, typecheck and lint ran inside the full verify.
- The four lines in `docs/DECISIONS.md` match what the script does. No migration file, existing fixture, `index.json` or `package.json` changed.
