# TS7AS11c · check:migrations refuses a new column that fills itself differently on each side

## Outcome

`pnpm check:migrations` fails on a migration that adds a column whose default is made on the spot
(`now()`, `gen_random_uuid()`, a sequence, an identity) to a table that exists already. PostgreSQL fills
the rows of such a table on the primary and on the standby each by itself, logical replication sends
nothing of it, and the two sides keep different values while `standby:status` reads `streaming`
(`autobuild/reports/TS7AS04b.review.md`, finding 2; tried there). Nothing warns an author today. No
migration in the repository is reported and no migration file changes.

## Read

- `autobuild/reports/TS7AS04b.review.md` finding 2; `docs/DECISIONS.md` lines "TS7AS04b (review): limit,
  silent" and "TS7A merge of main: the 52 new migrations"
- `tools/checks/migrations.mjs` (all of it), `tools/checks/lib.mjs`, `tools/checks/selftest.mjs`,
  `tools/checks/fixtures/migrations/not-null-no-default/` (the shape of a fixture)
- `tools/checks/test/log-tables.test.ts` (the shape of a test of a check: runs the script on a temporary root)
- `packages/db/migrations/platform/`: `0104_launch_domain_safety.sql`, `0125_launch_subdomain_look_alikes.sql`,
  `0641_billing_state.sql`, `1200_staff_roles_data.sql`; `docs/HOWTO.md` "Add a check"

## Owns

- `tools/checks/migrations.mjs`: one more rule, in a few lines (about 30), and its header comment
- `tools/checks/fixtures/migrations/default-per-side/**` and `identity-per-side/**` (new), no third fixture:
  `check:selftest` has a limit of 60 s and took up to 49 s
- `tools/checks/test/migrations-defaults.test.ts` (new); `docs/DECISIONS.md`: new lines at its end

## Do not change

- `packages/db/migrations/**` (an applied file is never edited), the squawk rules and their list, the
  existing fixtures, `tools/checks/index.json`, `package.json`, `tools/standby/**`, every other document
  (the how-to and the runbook text are TS7AS13's).

## The rule

Read the SQL without comments, dollar-quoted bodies and string contents. Report `file:line` for an
`alter table <t> add [column] <c> …` when all of these hold:
1. its default calls something each side answers for itself: `now()`, `current_timestamp`, `current_date`
   and their kind, `clock_timestamp()`, `statement_timestamp()`, `random()`, `gen_random_uuid()` and other
   uuid makers, `nextval()`; or the column is an identity or a `serial`; `alter column … add generated … as
   identity` counts too;
2. `<t>` is not created earlier in the same file (its rows are then only seeds, which TS7AS04b purges);
3. no later statement of the same file is an `update <t> … set …` that names `<c>` (`0641` does this: the
   primary's update is copied and carries the primary's values). The check cannot see whether that update
   reaches every row; say so in the header.

Not reported: a constant default, `generated always as (<expression>) stored` (0125), and `alter column …
set default now()` (it touches no row). The message names the table and the column and gives the form that
works, tried in TS7AS04b: add the column without a default, `update` every row, then set the default.

A trial of this rule over all 148 files (22 December 2026) found two: `0104` (`tenant_domains.requested_at`)
and `1200` (`staff.roles.updated_at`). Both were in main before any standby existed: a pair is
migrated first and then filled by the copy, so they do no harm. Name them in the check by file and
column with that reason. An exemption is for a file that was in main before this check, never for a new one.
squawk's own `adding-field-with-default` is no substitute: it does not see `now()` and does report 0125.

## Tests

- Two fixtures that fail for this reason (`expect.txt`): `now()` and an identity, each on a table that an
  earlier file creates.
- `migrations-defaults.test.ts`: passes for a constant default, a table of the same file, the form that
  works, the form of `0641`, `now()` inside a function body or a comment, a stored generated column and
  `set default now()`; fails for `gen_random_uuid()`, a `serial`, several columns in one statement (the right
  one named), an update of another column or of another table, and for the two exempt names in another file.

## Done when

- `pnpm check:migrations` exits 0 on the repository and `pnpm check` with its self-test exits 0.
- `pnpm test tools/checks/test` passes; each failing case above fails without the new rule.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0.
- The report has the line `Verify: exit 0 in <n> s` of one full `pnpm verify` run to its end (no limit of
  its own; it takes about 1,250 s here and on main) and says that no test failed.
- `docs/DECISIONS.md` has the lines of TS7AS11c: the rule, its two exemptions with the reason, what it cannot see.
- The report has `Plan changes needed:` and `For the chain session:` (a track whose migration is not in main
  yet and has this form gets a red `pnpm check` when it merges main; it changes the form in its own file).

## Track rules

- Reuse before port: extend this check, write no second one and no SQL parser; no new dependency.
- Never skip or loosen a test, never raise a limit. A red test outside the track is run once more, alone,
  and written down as `TS7A-F<n>` with file, test and how often.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` before the full verify; `pg_ctlcluster 16 main start` first.
- Local only: no deploy, no hosted database.

## Out of scope

Rows a migration inserts (TS7AS04b purges them), migrations that delete rows or change a key, online steps.
