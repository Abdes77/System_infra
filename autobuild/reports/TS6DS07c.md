STATUS: DONE

# TS6DS07c · The purge of the copy a move leaves behind

Verify: exit 0
Verify time: 1738 s

(One full run, after the last change: `Test Files 1825 passed | 27 skipped (1852)`, `Tests 73078 passed | 50 skipped (73128)`.)

## Done when

- **Written first, seen red.** Against a version that calls `purgeOrder` and, per table, `purgeTenantBatch` of `@erp/db`
  (not in the tree any more): `Tests 62 failed | 1 passed (63)`. The one that shows the danger is "empties every table
  of the tenant in the named database and answers the rows of each": the purge of `main` emptied the live copy in `b`
  (`tenant.activity` expected `rows: 1`, received `rows: 0`, and so on for every table). Others:
  - "rolled back between the switch and the cleaning: nothing live is deleted", "A to B to A: …", "the state between two
    batches: …", "the route between two batches: …": `expected Error: it did not refuse to be an instance of MoveSafetyError`.
  - all 22 cases "nothing is deleted: state …, expect …"; the 16 cases of a lost connection; the source scan.
  - Many of the 62 fail only because that version has no `MoveSafetyError` or does not use the wrapped connections.
  - Not in that run: the two cases "the route / the state is about to change: the purge waits, and sees it" were added
    afterwards, and "a write of the tenant that is still open is waited for" was made stricter afterwards.
- **`pnpm test packages/db/test/copy/purge.test.ts`** on `scratchMulti()`: 65 of 65; slowest case 2.8 s in the verify,
  1.8 s alone. Every case that runs a purge compares `tenantSums` of the neighbour in both databases and of the copy that
  must stay, before and after, and expects rows in them. By item:
  - *Lives here*: six hosting states (`active`, `read_only`, `incoming`, `moved`, `restored`, none) with both values of
    `expect`: `lives_here`. *Elsewhere*: the 10 pairs whose state is not `expect`: `state_differs`. Also `tenant_unknown`,
    and `own_id_differs` for a second id of the same database and for a database without an own id.
  - *Rolled back*, *put back on one side only*, *A to B to A*: as the brief says. They set route and states by hand; no
    case runs a whole `runMove` first (TS6DS12 does the real moves).
  - *Between two batches*: 4 of 5 rows gone with a limit of 2, not one more. *During a batch*, held between check and
    delete: `pg_blocking_pids` shows `setHosting` and the route's update waiting for the purge; the state had not changed
    when the database committed, nor the route when the platform did.
  - *A lost connection*: the backend is ended before each of the 14 statements of a batch, and after each of the two
    commits; the batch is whole or not there, no new connection is opened, and a second call finishes.
  - *Stopped and started again* by the signal and by `beforeTable`; *a generated table* is emptied and stays, with its ledger.
  - *The normal case*: a row in each table of `purge_order()`, the three a move does not copy included; all empty after
    it, the answer equals the rows counted before, and `jobs.due`, `jobs.failures` and the hosting row are unchanged.
- **Guards**: `pnpm test packages/db/test/write-path packages/server-admin/test/tenant-access` passes (35 and 32 cases).
  `purge.ts` is not on the list of files that open a transaction, because the scan does not name it.
- **typecheck, lint, check** pass, by themselves and in the verify.
- `ps -ef | grep -c "[v]itest"` prints 0; no scratch database is left.

**Each condition taken away on purpose**, one at a time, to see a case fail:

| Taken away | Failed | Among them |
|---|---|---|
| the share lock on the platform row | 3 | the route is about to change; during a batch |
| the route check | 20 | every `lives_here` case |
| the check that the tenant exists | 1 | a tenant the registry does not have |
| the tenant's lock taken shared, not alone | 2 | a write that is still open is waited for |
| the own id check | 2 | a second id of the database |
| the state check | 15 | the `state_differs` cases |
| the proof that the platform transaction is open | 2 | the list of statements |
| platform commits before the database | 4 | between two batches; during a batch |
| one pass only | 2 | goes over the tables again |

The shared lock was first caught only by the list of statements, so I made the case of the open write stricter and ran
that one again. The other eight ran before this change of the test; `purge.ts` was the same.

## What was built

`packages/db/src/copy/purge.ts` (`emptyTenant`, `MoveSafetyError`), exported from `@erp/db/copy`; the three sentences in
`docs/design/part-11.md` and `docs/ARCHITECTURE.md`; two lines in `docs/DECISIONS.md`. Rule 14: nothing generic was
written, so no package search was made.

## Deviations:

- `emptyTenant` has one more option, `lockMs` (default 5 s), so that a test sees a lock run out in less than 5 s.
- A batch that never gets its locks is tried for ever, 250 ms apart with no lock held, until the `signal` stops it. The
  brief names no end. TS6DS07d should pass its signal.
- A batch runs in `writeTenant`, so in replica mode: no trigger or foreign key fires while the copy is emptied (`docs/DECISIONS.md`).
- `expect` and `limit` are checked before anything is opened; a wrong one is a `TypeError`.
- `tools/db/move.mjs` does not exist yet (a later step). The scan reads it as soon as it does.
- `kit.ts` was not changed; what this file needs is in `purge.test.ts`.

## Skipped:

None.
