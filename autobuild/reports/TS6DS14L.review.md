STATUS: APPROVED

No changes needed.

Independent isolation review of step TS6DS14L on `claude/final-build-ts6d-f` at 74001feaed, by a
reader who did not see the work. Read from git objects only (`git show`, `git diff`, `git grep`,
`git merge-file -p` and `sha256sum` on blobs); no test, no database, no command of the repository
was run and no file of a checkout was changed. The approval is conditional on the five points of
"What stays conditional" below. No MUST. One SHOULD (a record's wording), two NIT.

The code of the step was read before, commit by commit, and those readings stand:
`TS6D-merge-main-10.review` (main 20ffb91152, repairs 1f05fa8f7e) and `TS6DS14L.review`
(f3ac2768c4, d128878430, c4c002993c). This file covers what came after c4c002993c, and says whether
the conditions of those approvals are met.

## 1. What came after c4c002993c

| Commit | What | Verdict |
| --- | --- | --- |
| b519d3c1bd | runbook, TS6D-F6 widened, TS6D-F7 (text) | right; N9 and N10 closed |
| fe7b5a9f46 | merge of main 07ecfa14fa | right |
| 458bb2ad80 | an `email` step asks `assertTenantWritable` before it waits for a mail | right |
| 806e6cd45c | merge of the run's branch (plan, briefs, one test formatted) | nothing of the product |
| 127ce7441a | two merge lines of the contract log made change records; three files formatted | records: section 3; the three files are the same tokens before and after |
| 01b5fe98d6 | **product code**: `mayJoin`, `pg_read_all_stats` for `erp_migrator` | right: section 2 |
| 61d875396c, a973a7ef4e, 74001feaed | test set-ups, three new red cases, the list of who opens a tenant as the migrator | nothing made weaker: section 4 |

**b519d3c1bd.** The runbook now says "nothing has to be done" for `switching` only, names
`error=not_hosted` as the sign that no run ends it, and gives the way out in its right order (abort;
if that answers `not_hosted` too and no other workspace lives there, `disabled` and `end-lost` with
`--although-it-answers`; else a developer). For a restore of the platform database it tells the
operator to stop every run and to hold `pnpm db:move list` against both hosting rows by hand.
TS6D-F6 names the three pairs; TS6D-F7 is written by area and place only, as the rule for a public
repository asks.

**fe7b5a9f46, the joined places.** 25 files were changed on both sides. For each I made the plain
three-way join of the three blobs again and compared it with the committed file: 20 are that join
letter for letter, the code among them (`auth/instance.ts`, `auth/signin-hooks.ts`,
`inbox/ai/reply/generate.ts` and `job.ts`, `inbox/leads/job.ts`, `server-admin/procedures/index.ts`,
`api-contract-admin/src/contract.ts`). The 5 that differ are the five named conflicts:
`autobuild/FINDINGS.md`, `docs/DECISIONS.md` and `docs/KPI_LOG.md` (no line of either side is
missing and no line is from neither), the count of fleet rules (31: main's one, the track's two) and
the count of writers in `cannot-answer.test.ts` (61). No file outside the 25 differs from both
parents. Main's own changes (63 source files) hold no new job, no tenant migration (platform `1290`
only), no use of the migrator's role and no new opening of a tenant database; its sign-in change
writes the sign-in store only.

**458bb2ad80.** `unconfirmedAddresses` (`packages/server/src/workflows/unconfirmed.ts`) asks only
while a proving mail is being taken in, on the last attempt too, and before it throws
`SenderPendingError`. The question is a `commitChange` that ends itself in `validate`, so nothing is
written. The case asserts two `TenantMovingError` and one mail sent after the window; it follows its
own run only since 61d875396c, which is a repair of the case, not a weakening. What stays open (a
step already at its last attempt runs right after the window, before the mail is in) leaves the
address out, which is the safe side and the same without a move.

## 2. 01b5fe98d6: the migrator may read the statistics

`packages/db/src/hosts/database-roles.ts` gives the line of `erp_migrator` `mayJoin:
['pg_read_all_stats']`; `packages/db/src/hosts/roles.ts` asks `mayBeIn(line, group)` in
`checkExisting` and in `loginProblem`.

- **Every other membership is still refused, for every role.** Both places compare each group of
  the role with the role's own line, `memberOf` or `mayJoin`; only the migrator's line has a
  `mayJoin`, and `roles.test.ts` pins that list to that one role and that one group. The line the
  registry gate falls back on for an unknown role (`registry-write.ts:435`) has neither. The app
  roles pass `assertSafeDbRoleAt` as before.
- **Every attribute is still refused.** The attribute part of `checkExisting` (one SQL expression)
  and of `loginProblem` (superuser, `CREATEROLE`, `CREATEDB`, `REPLICATION`, `BYPASSRLS` against the
  line) is unchanged, and is asked before the groups.
- **It is not granted.** `createRole` grants `memberOf` only. The new case makes a migrator with
  `pg_read_all_stats` and `pg_monitor` (refused, `role_member`), then a client with
  `pg_read_all_stats` (refused), then proves that after a run the client has no group and the
  migrator only what the superuser gave.
- **The isolation check** (`isolation-probe.ts`) takes `name`, `bypassRls` and `memberOf` of a line
  and looks at `erp_backup` only; it never judged the migrator's groups, and does not now.
- **What the right opens.** No right to any row, table or function. It shows its holder, for every
  session of that server, the statement text, the client address and the state, and the sizes of
  the server's databases. `docs/contracts/tenancy.md` section 1, first paragraph, asks of
  `erp_migrator` that it is neither superuser nor `BYPASSRLS`, which holds; section 1.1 ("a member
  of no role") speaks of the app roles, for which it is still refused. The holder of that login
  owns every table of the database and is the one who runs its migrations; a statement text shows
  it nothing it cannot read itself, and a server holds the roles of one database only
  (`server_in_use`). So nothing of a tenant is opened to anybody who could not reach it before.
- **Neither granted nor missed is right.** Not granted: `db:create` runs as the host's owner role,
  which may lack the right to grant it, and a database that is only ever a target never needs it.
  Not missed: a move whose source lacks it is refused in the preflight (`stats_refused`,
  `copy/preflight.ts`) with the statement to run. That statement is the stronger reason for the
  change: before it, an operator who followed it brought the server into a state the gate of the
  registry refused from then on.

## 3. 127ce7441a: the two change records of `docs/contracts/tenancy.md`

Both records describe a joined text of `docs/contracts/tenancy.md`. I made each join again from its
two sides and their base and compared the hash:

| Record | Joined at | Sides | Plain three-way join gives |
| --- | --- | --- | --- |
| f5ad1ef3… | 56774c821d (main 18e051dd6) | 3a0356db… (track), 14235770… (main) | f5ad1ef3…, the recorded hash |
| e603ba2d… | 04d7400f1d (main 2efc83bb8f) | ecf97a15… (track), 057e429e… (main) | e603ba2d…, the recorded hash |

So in both nothing was added, dropped or reworded by the join. Against main's side the first holds
exactly the three rows of section 3 and the one sentence of section 8 (`pnpm db:online` refuses to
start while a move is between `copying` and `switched`); the second holds those and the row
`tenant_moves_due_notices_region`. The sentence of section 8 still says what the code does
(`refuseDuringMove`, `packages/db/src/online.ts`).

- f5ad1ef3…: its review, `autobuild/reports/TS6DS01b.review.md`, names the file and reviewed
  exactly these clauses; the join was read in `autobuild/reports/TS6D-merge-main-6.review.md`
  (which the check cannot name: its pattern takes letters and digits only). Covered.
- e603ba2d…: its review, `autobuild/reports/TS6DS14.review.md`, names the file and says of the join
  that it holds every line of both sides. Covered, with one gap in the record itself: S1.
- The merge line of the head's text, 583c4dbc… of e603ba2d… and 15fb0c21…, is a real git merge of
  two parents that hold those two hashes, and `tools/contract-frozen.json` holds 583c4dbc…. Against
  main 07ecfa14fa the head's file differs by the four rows and the one sentence, nothing else.

## 4. The tests changed in 61d875396c, a973a7ef4e, 74001feaed (and 01b5fe98d6)

No case proves less. Each change:

| File | Change | Why it is not weaker |
| --- | --- | --- |
| `packages/db/test/hosts/roles.slow.test.ts`, `like-main.slow.test.ts` | the groups of a role are `memberOf` and `mayJoin` | still an exact list; any other group is red |
| `packages/db/test/hosts/registry-write.slow.test.ts`, `roles.test.ts` | one line each, added | more |
| `packages/db/test/copy/lost.test.ts` | `connect_timeout` in the address of the test's own server | the answer asserted is the same (`not_asked`); only the wait is shorter |
| the same | the sentence of the route look; "the move is given up and ended" in the last moment | new red cases for two guards that had none |
| `packages/db/test/copy/target-in-service.test.ts` | the target is in service again after two beats | the case I asked for (S2): only a beat can have seen it |
| the same | `waiting` gives up after 2.5 s | it throws earlier, never later |
| `packages/db/test/copy/moves-table.test.ts`, `tools-lock.test.ts` | the planted databases get an address | set-up; the counts and codes asserted are exact and unchanged |
| `packages/server-admin/test/databases/alert-rules.test.ts` | rows planted as the migrator | the rule is still read as the staff role; no grant widened |
| `packages/server-admin/test/fleet/registry-rows.slow.test.ts` | the export's source holds `databaseId` | stricter |
| `packages/server/test/workflows/email-unconfirmed.test.ts` | the case follows its own run | the two refusals asserted are its own |

**`tools/db/test/migrator-writers.test.ts`.** I read each counted place of every entry that is new
or changed. The reasons are true: `create.ts` (two: the servers of all addresses are compared; the
platform's address), `generated/apply.ts` (the second place tells a registry row from a named one),
`migrate-targets.ts` (three: addresses and ids are read and handed on; who takes them,
`migrate.ts`, `archive-drop.ts`, `logs-switch.ts`, `records-split.ts`, `tools/db/parts.mjs` and the
two online steps, is listed itself or is an online step), `migrate.ts` (the second place reads the
platform's address), `registry-write.ts` (the address whose database is asked for its id and
roles), `tools/checks/ci-workflow.mjs` (a text), `tools/standby/migrate.mjs` (names only).
`records-split.ts` and `regions-target.mjs` lost one place each and `databases.mjs` and
`typemoves.mjs` have none left: the counts follow main's code. None of these places writes a row of
a tenant. The limit the file states of itself stays: it does not see an address that another file
hands over.

## 5. The conditions of the earlier approvals

| Condition | State |
| --- | --- |
| S1, N1 to N4 of the merge of main 20ffb91152 | closed in 1f05fa8f7e (read then) |
| S2, the case for the beat | there since a973a7ef4e |
| N5 to N9 of 1f05fa8f7e; R1 (`end-lost`), R2 (the mark) | closed in f3ac2768c4 |
| R3, N1 to N5 | closed in d128878430 |
| R4, N6 to N8, the case for SQLSTATE classes 53 and 57 | closed in c4c002993c |
| N9, N10 | closed in b519d3c1bd (TS6D-F6, TS6D-F7, runbook) |
| the guards are back | `packages/db/src/copy/**`, migrations `3032` and `3033` and `tools/db/*.mjs` at 74001feaed are what I read at c4c002993c, but for one statement of `move.ts` put on one line |
| the green lists, and each guard seen red | the builder's state says so (344 files and 7,620 cases of `packages/db` with `tools/db`; 46 contract files; every named guard red; three guards got their case). A statement, not seen by me: it counts once it stands in the two reports |

## Findings

**S1 (SHOULD, text only).** `docs/DECISIONS.md`, the record of `docs/contracts/tenancy.md` with
sha256 e603ba2d…: its clause names three rows of section 3 and the sentence of section 8, but the
text it records holds a fourth row of this track, `tenant_moves_due_notices_region` (its own record
is the one of ecf97a15…, review `autobuild/reports/TS6DS12.review.md`). Nothing is unreviewed: the
row was reviewed there and the join here. Name the row in the clause, so that the record says what
the file holds.

**N1 (NIT).** `database-roles.ts`, the comment at `mayJoin`: "It gives no right to a row" is true.
Add what it does give (the statement text of every session of the server), so that nobody takes it
for harmless on a role that does not own the database.

**N2 (NIT).** `lost.test.ts`: with the default of the driver a server that is full keeps
`end-lost` waiting for the whole connection time before it answers `not_asked`. Right, and slow;
one sentence in the runbook at `end-lost` would spare an operator the doubt.

## What stays conditional

1. `pnpm kpi:k1 --gate` exits 0 on 74001feaed.
2. `pnpm kpi:move --gate --records 20000` exits 0, and `autobuild/kpi.json` is put back.
3. The one red run still owed: the look at the route in `endLost` taken out, the case "the
   workspace is sent to b, not to main" red, the guard back.
4. Both reports, `autobuild/reports/TS6DS14L.md` and `autobuild/reports/TS6D-merge-main-10.md`,
   begin with `STATUS: DONE` (both say `BLOCKED` at 74001feaed) and hold the real results: the green
   counts, each red run by its guard, and the product change of 01b5fe98d6 by name.
5. The coordinator's one full verify on the final tree, with `node tools/checks/frozen.mjs
   --reviewed`. A commit after 74001feaed that changes anything but the two reports, the KPI log and
   this review is not covered by this approval; one under `packages/db/src`, `packages/db/migrations`
   or a test needs to be read.

## Frozen contract files changed by the step

Against the commit the step was issued on (b9ad502224):

- `docs/contracts/tenancy.md`: main's text of 07ecfa14fa and this track's four rows of section 3 and
  one sentence of section 8, nothing else (section 3 above); merge line 583c4dbc… in
  `docs/DECISIONS.md`.
- `docs/contracts/configuration.md`: main's text, letter for letter.

No file under `packages/*/test/contract/` differs from main 07ecfa14fa. No commit after c4c002993c
changed a frozen file. This review changed none.

## Not checked

- Anything a run shows: K1, the move's figures, the red runs.
- The driver's own source (why it tries a full server again); I took the case's answer as what the
  product sees, since the address of the test differs from a real one in its waiting time only.
- Whether main's other grant to the migrator, on a primary that has a standby
  (`tools/standby/roles.mjs`), meets the same check of the registry's gate. Not this step's, and no
  matter of isolation: a refusal, if any.
- Main's 63 source files beyond the joined places and the search named in section 1.
- TS6D-F6 and TS6D-F7, which are TS6E's.
