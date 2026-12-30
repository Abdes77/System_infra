# TS10B.merge3: review of the merge of origin/main (f4948a84c)

Independent review of `1dd183f66` and `6bfd4f8a8`; the reviewer did not see the work. **Verdict: accepted. No fault
found, nothing repaired, no product code changed.**

| Question | How | Result |
|---|---|---|
| Merged content against git's own merge | `git show --remerge-diff 1dd183f66` | only `tools/contract-frozen.json` differs |
| Is that file right | script: each of the 54 entries is the one of the side that changed it since `b069e2035`, and the SHA-256 of the file in the tree | 0 deviations; `frozen.mjs --reviewed` 0 |
| Files both sides changed | `comm` of the two name lists | 6: the frozen list, four documents, `packages/api-contract/test/contract.test.ts` (both additions are there). Of `FINDINGS`, `DECISIONS` and `KPI_LOG` no line of either parent is missing; of `ARCHITECTURE` four, each changed by the other side |
| Migrations 3302, 3811 to 3814 | `git diff` against the first parent | byte for byte; `main` brings no `.sql` file, so no new tenant table without a restore class |
| Tests, checks, limits | everything else is one parent's file or git's merge; diff of `tools`, workspace and Vitest files | `layout.mjs` and `pins.mjs` only gain entries of main's advertising packages; no KPI limit changed |

## The record store

`main` changed `list`, `cursor`, `get`, `index-plan` and `formula/values`; this branch `computed`, `links`, `numbering`,
`owner`, `write`, `row-values`. No file in common, no caller of a changed signature (`PageRows`, `afterSql`) on our side.
The outer lookup by id takes its ids from the page of the same statement, where the read condition stands, so it shows
nothing the page did not allow. It needs the primary key to be the only index over all rows: `checkRenderedSql` asks for
`where deleted_at is null` on every index of a generated table (read in the parser, not only in the templates).
No new writer of record rows in product code. `packages/jobs/src/run.ts` is this branch's alone.

## The two files named `tenant-lock.ts`

They are two locks and never meet in one transaction the wrong way round.

| | `packages/db` | `packages/server-admin` |
|---|---|---|
| Lock | advisory `erp.records:<tenant>` | row of `platform.tenants` |
| Where | tenant database | platform database |

- No platform transaction that holds the tenant's row opens the tenant database: every caller of `lockTenant` read. The
  deletion purges the tenant's rows before that transaction.
- `reportPlacements` holds the mirror lock (`erp.typemove`) and then asks for the tenant's row (`for key share`), then
  the row of `record_type_moves`: main's order. It can wait for a deletion, a deletion never for it; afterwards it finds
  no tenant and writes nothing.
- `writeMirror` updates one row, touches no key column (so no lock on the tenant's row) and waits for nothing after it.
- `no key update`, the weaker form main uses in four places, does not hold off `for key share`: reports go on.

## The briefs

Every title of the gates of TS10BS14 (15) and TS10BS15 (17) in `plan.json` stands word for word in its brief, and the
other way round. The new sections agree with the merged code (`utcText(sql, 'US')`, `exactTime`, `afterSql`,
`rows(candidates, extra)`); every function the briefs name exists, but `placedType`, which TS10BS14 makes. What was
dropped held only until the repair was merged: the test that pinned the wrong result, the ban on claiming exact pages,
the line about the state built on. The measurement before `analyze` stayed. `ab.mjs validate` 0.

## Commands

| Command | Exit |
|---|---|
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, at the same time | 0, 0, 0 |
| `vitest run`: `list-one-read`, `store/list-time-paging`, `index-plan-statements`, `move`, `rollup/store-answer` of records; `generated` of db; `trials/lock-order`, `restore/rule` of server-admin | 0; 21 files, 438 tests |

Not run: the merger's 14,076 tests again, and the full `pnpm verify` (no product code changed; TS10BS14 runs one).
