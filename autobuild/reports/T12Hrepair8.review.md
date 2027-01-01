VERDICT: APPROVED

Independent review of repair 8 of track T12H, commit `55f20eaebf` alone. The reviewer did not see the
work, read `CLAUDE.md` and the diff first, then the findings it answers, the author's report last, and
changed nothing but this file. No MUST. One SHOULD and three LATER follow; none of them stops the next
step. Frozen contract files this commit changed: none. No fault of main was found.

## MUST

None.

## SHOULD

**S1. A run in state A that finds `erp_admin` without usage on `tenant` or `tenant_fn` applies its files
all the same, and a table one of them narrows stays wider for `erp_ops`.**
`packages/db/src/ops-reach.ts:627` (the follow of a file returns), `:667` to `:668` (the pass throws, but
only after the files, `packages/db/src/migrate.ts:651` to `:686`). `packages/db/test/ops-role/not-safe.test.ts:232`
to `:249` holds this with a file that makes nothing (`select 1;`), so it does not show the gap.
Tried: a database in which `erp_ops` was safe, then `alter role erp_ops set work_mem`, then
`revoke usage on schema tenant_fn from erp_admin`, then a run with one file that makes `tenant.ledger` and
takes `UPDATE, DELETE` from `erp_client, erp_admin`. The file is applied and recorded, the run ends with
"erp_admin has no usage on schema tenant_fn ...: nothing was given to erp_ops", and `erp_ops` holds
`SELECT, INSERT, UPDATE, DELETE` on the table where `erp_admin` holds `SELECT, INSERT`. The same with a
safe `erp_ops`, and the same before this commit: it is the one part of the owed review's SHOULD 1 ("the
same at :578") that the author left as it was, and says so. Once the usage is back the next run takes it
("0 right(s) given, 3 taken"). The product does not open a database as `erp_ops` while the two differ
(`packages/db/src/reach.ts:229`), and row security still binds the role, so the harm needs somebody who
signs in as it. The author is right that nothing may be taken by measure there (the usage itself would
go). Repair wanted: stop such a run before its first file, beside `readyInStateB`
(`packages/db/src/migrate.ts:646`): in state A with work pending, `ReachBrokenError` when `lostByAdmin`
names a schema. Then no file makes a table while there is no measure. A case in `not-safe.test.ts` whose
file makes and narrows a table. The words "nothing was given" are not true of a new table either.

## LATER

**L1. Four wrong files pass the new rule of the check** (`tools/checks/migrations.mjs:171` to `:174`,
`:264` to `:278`). Tried against folders of the reviewer's own:
- a function with its body in single quotes, followed by another function whose dollar body asks
  `staff_reach.staff_role()`: `dollarQuoted.exec(code.slice(index))` takes the next dollar text, whoever's;
- a function that calls `staff_role()` and does not use the answer, or holds the words in a string;
- a function made under another name and renamed to `rule_of_restore`;
- two files behind 4581 of which the one added later stands first by name (4590 added after 4700). The
  author names this one.
Refused as they should be: a five-digit number that sorts before 4581, a function made by `execute` in a
`do` block, other case and a comment between the words, and (stricter than needed) a right copy that
writes `staff_role()` without its schema. Repair wanted: read the body of the statement that was matched,
not the next one; and a closed list of every file that makes the function but the last by name, so that
a new file must be the last. The second and third stay with `packages/db/test/restore/rule.test.ts`.

**L2. A take of a table right that `erp_ops` holds through a membership takes its own column rights of
that verb with it** (`packages/db/src/ops-reach.ts:394` to `:424`, `:542` to `:553`; PostgreSQL's revoke on
a table takes the columns' too). Tried: a table with `UPDATE (a)` for both roles, `grant pg_write_all_data
to erp_ops`, a run, the membership taken back: `erp_ops` lacks `UPDATE (a)` until the next run gives it
("1 right(s) given, 0 taken"). Before this commit it would have been whole at once. Nothing is hit today:
in a new database no column outside the platform side has a list of rights. While the cause lasts, every
file and every run also writes the same revokes again (a superuser: 3,066 rights named, 246 ms a run, its
own rights unchanged). Repair wanted when the first such column comes: take only what the role holds by a
grant of its own, or say in `docs/RUNBOOK.md` that a migrate run follows the repair of the role.

**L3. `docs/contracts/tenancy.md` §1.7 says an unsafe `erp_ops` "is given nothing"**, and the default
privileges it got while it was safe still give it each new table, as far as `erp_admin` has them. The run
says so in a line of its own, and the author has passed it to T12HS16b. It should not be lost there.

## What was judged

**1. Does a run that may give nothing still take everything beyond?** Yes, but for S1.
- In the transaction of each file: state A, the role safe once and then not, a first file that makes and
  narrows two tables by name, a second file that fails. After the broken run `erp_ops` holds `SELECT,
  INSERT` on the ledger, nothing beyond `erp_admin`, and lacks the column right the file gave (not given,
  as meant). So a new insert-only table gives it no more when the run breaks off between files.
- At the end of a run without a file: what was planted is taken on both sides (the author's case, green).
- What no revoke takes is named and left: a membership (2 lines), a superuser (20 lines and "3046 more").
- By reading only: a follow that is undone because something is in use (`attempt`) leaves the take to the
  pass, and a later file that fails means no pass in that run. As before this commit, and for a safe role
  too.

**2. Can it take too much?** Not found.
- Every statement of the new path is a revoke from `erp_ops` or a change of a policy's roles that keeps
  every other role; `erp_admin` is never written (`statementsOf` with its default, `changePolicies`).
- A restrictive policy is never a way out: `erp_ops` stays in one of its own and is put into one that
  names `erp_admin` (read, and the author's case).
- State B, the role unsafe by a setting, two files (one through `staff_role()`, one by name): the run does
  its work and fails with `ReachUnsafeError` as before; `erp_ops` lost nothing, `erp_admin` gained nothing,
  `stateBProblems` and `lostRights` empty, a second run changes nothing. The take there reads the platform
  side only.
- Two runs at once with an unsafe role: one applies the file, the other finds it recorded, the rights
  are those of one run.
- A member of a role, then a superuser, then safe again: no right of its own gone, no difference left.
- L2 is the one place where more goes than the row names; the next safe run gives it back.

**3. The default privileges that stay.** Safe in the sense asked: a new table comes to `erp_ops` with what
`erp_admin` gets, the file's narrowing is followed before its transaction ends, and a default that the
file narrows is taken in the same transaction (the author's `9601_by_default`, green). It never gives more
than `erp_admin` holds but in S1. It does give to a role the run calls unsafe (L3).

**4. Migration 4582.** Right and additive: three revokes, nothing made or dropped.
- New database: both roles hold `SELECT, INSERT` on `experiment_events`, `SELECT, INSERT, UPDATE` on
  `experiments`, nothing on `restore_stage`; the file changes nothing.
- The three files arriving in state B: `erp_ops` holds all twelve rights before 4582 and the five after.
- Not in the author's cases: flipped before the three files, given back before 4582. Both roles then hold
  all twelve in state A; 4582 takes the seven from `erp_admin` and the follow the same seven from
  `erp_ops`. With every file applied neither role differs from a new database.
- Its block again by hand in state A and in state B: no right changes, the list of state B stays whole.

**5. The check.** See L1. It does what the author claims, and the checkout passes it.

**6. The audit role.** `current_user` inside the change's own transaction is the role that wrote: by
reading, in every way `rebuild` opens a tenant (`client`, `admin`, the reach), also behind a pooler and
under the tests' `set local session authorization`. Nothing reads the field but tests. Green in both
layouts, with `ops` in a whole restore in state B.

**7. Red without the repair, and weaker tests.** See the table. No test or check is weaker:
`flip.test.ts` asks one field more, `narrowed.test.ts` moved its helper to `support.ts` with the same
options, the check only gained a rule, and no list of exceptions grew.

**8. The rest.** S1 of merge 8: the record line is at the end of `docs/DECISIONS.md`, and
`frozen.mjs --reviewed` is green inside `pnpm check`. S2: `state-b.test.ts` runs the engine itself in
state B (`advanceRun` to `done`), only the two requests in state A, as the author says. L4:
`takesFromAdmin` errs to "takes" whenever a revoke's roles are not plain words; of the 49 files that name
`erp_admin`, the 13 it calls "takes nothing" were looked at, and each revokes from PUBLIC alone or not at
all. Nothing was copied from elsewhere.

## What ran

| Command | Result |
|---|---|
| `pnpm verify`, whole, in one run | exit 0: typecheck 17 s, lint 45 s, check 222 s, tests 5,442 s: 3,908 files passed, 42 skipped by their own conditions; 176,242 tests passed, 92 skipped |
| `vitest run` of `not-safe`, `narrowed`, `named-files`, `flip`, `migrations-roles`, jobs `reach` and `rebuild`, `state-b` | 8 files, 71 tests passed |
| `ERP_TEST_ENV=split vitest run packages/db/test/ops-role`, `state-b`, jobs `reach` and `rebuild` | 16 files, 283 tests passed |
| `not-safe.test.ts` with `ops-reach.ts` of the parent commit | 5 of 6 failed: the three reasons at the line about the default privileges, 4105 at the rights (4 for 2), the planted rights not taken |
| jobs `reach.test.ts` and `migrations-roles.test.ts` with `rebuild.ts` and `migrations.mjs` of the parent | 3 failed (`admin` for `ops`; both cases that must fail passed the check), 12 passed |
| three probes with `tsx`, each in a private cluster of `tools/standby/pg-local.mjs`, databases `rev9_*` | points 1 to 4, S1, L2 |
| `node tools/checks/migrations.mjs` against nine folders of the reviewer's own, and the checkout | L1; the checkout exit 0 |

The three files put back to the parent's text were restored byte for byte (sha256 compared,
`git status` empty). The private clusters are stopped and removed; no database of the shared cluster was
made or dropped by hand.

## Not verified

- The red of the 4582 cases of `narrowed.test.ts` and of `state-b.test.ts` with the rule of 3815: both need
  a migration taken out of the folder. Point 4 shows the gap before 4582 by trial; the second is the
  author's word and the earlier reviewer's table.
- A follow undone by a busy catalog row, then a failing file: by reading only (point 1).
- A role made in a host's console (its memberships there): only a local `pg_write_all_data`.
- The request of a restore in state B (T12HS09a), a standby pair, any hosted database.
- The whole split run, the slow and the browser suites, the KPIs.
