# TSEC1S01 · Test helper withTempObjects

## Outcome

Tests can act as an app role in a session that may create temporary objects, whether or not
the database grants `TEMP`, and that leaves nothing behind. The attack case of TSEC1S02 plants
temporary types as `erp_client`; TSEC1S05 may revoke `TEMP` from `PUBLIC`, after which a plain
`withConn('client', …)` session can no longer create them. This helper works in both states, so
the case never has to change. Other tracks' tests (T14R) will use it too.

One new export in `packages/db/src/testing.ts`, with its types:

```ts
export interface TempConn extends SqlRunner {
  /** One statement inside a savepoint: its rows, or the error, without ending the transaction. */
  attempt<R extends Row = Row>(text: string, params?: readonly unknown[]):
    Promise<{ ok: true; rows: R[] } | { ok: false; code: string; message: string }>;
}
export function withTempObjects<T>(
  role: 'client' | 'admin' | 'dispatch', target: DbTarget, fn: (conn: TempConn) => Promise<T>,
): Promise<T>;
```

What it does, in this order, on one dedicated connection (`max: 1`, the same `types` as
`withConn`, `onnotice` ignored):

1. Connects as `LOCAL_SUPERUSER` to the database of `target`: the migrator's URL of that target
   (`urlOf('migrator', target)`, read from the environment at call time) with user and password
   replaced, as `unsafeDbEnv` does.
2. `begin`; `set local lock_timeout = '30s'`;
   `grant temporary on database <current_database(), quoted> to erp_<role>`;
   `set local session authorization erp_<role>`.
3. `fn(conn)`. `conn.query` sends a statement as it is. `conn.attempt` wraps one statement in
   `savepoint` / `release` or `rollback to savepoint`.
4. Always `rollback`, also when `fn` throws, then closes the connection.

The grant is never committed: no other session ever sees it, and the role's privileges after
the call are what they were before. From step 2 to step 4 the session is the role for every
privilege check (`current_user` and `session_user` are `erp_<role>`).

**The cost, written in the function's comment.** The uncommitted grant locks the database's
row in `pg_database` until the rollback: a second `withTempObjects` session on the same
database waits for the first (the `lock_timeout` turns a wait of more than 30 seconds into
SQLSTATE `55P03` instead of a hang). So a session must be short: plant, call, read, end; a test
opens several short sessions rather than one long one, and every test that uses the helper
sets an explicit Vitest timeout.

Its test, `packages/db/test/security/with-temp-objects.test.ts` (each case with an explicit
timeout of 30 seconds; the whole file runs in a few seconds):

- for `client`, `admin` and `dispatch` on `'tenant'`, and `client` and `admin` on `'platform'`:
  `current_user` and `session_user` are `erp_<role>`;
- the role creates a temporary table, a temporary type and a temporary function and uses them;
- `client` is refused on a table of `platform` with `42501` (it is not a superuser session);
- `attempt` answers `{ ok: false, code: '22012', … }` for a division by zero and the next
  statement of the same session still works; what ran inside a failed `attempt` is undone;
- when `fn` throws, the error reaches the caller and nothing remains;
- afterwards, read as the migrator: `has_database_privilege('erp_<role>', current_database(),
  'TEMP')` is what it was before the call, the database's privileges (`datacl`) are unchanged,
  and no temporary object of the session exists;
- two calls started together on the same database both finish (the second waits);
- it runs for every `tenantDatabases()` target, so `pnpm test:split` covers separate databases.

## Read

- `packages/db/src/testing.ts` lines 1 to 75 (`urlOf`, `withConn`) and 155 to 190
  (`LOCAL_SUPERUSER`, `unsafeDbEnv`)
- `packages/db/src/contract.ts` lines 13 to 18 (`DbRole`, `SqlRunner`) and `DbTarget`
- `packages/db/test/security/F-10-statement-timeout.test.ts` lines 1 to 20 (the form of a test
  in this folder)
- `autobuild/SPEC.md`, "The finding" (why the track needs temporary objects in a test)

Rule 14 of `autobuild/RULES.md`: this is the `postgres` package the repository already uses and
the pattern of `withConn`; add no package.

## Owns

- `packages/db/src/testing.ts` (the new export and its types only)
- `packages/db/test/security/with-temp-objects.test.ts`

## Do not change

- `withConn`, `unsafeDbEnv` and every other export of `testing.ts`; anything under
  `packages/server/`; `packages/db/migrations/**`; `docs/contracts/**` (the helper is added to
  `docs/contracts/tenancy.md` §9 by TSEC1S04, with its record line).

## Interfaces

- Consumes: `LOCAL_SUPERUSER` (the login superuser `pnpm db:setup` creates; local and CI only).
- Provides: `withTempObjects` and `TempConn`, exactly as declared above. TSEC1S02's case and
  TSEC1S05's test are written against this signature and may not change the helper.

## Done when

- `pg_ctlcluster 16 main start`, then `pnpm verify` exits 0
- `pnpm test packages/db/test/security/with-temp-objects.test.ts` passes in well under a
  minute, and so does `pnpm test:split packages/db/test/security/with-temp-objects.test.ts`
- After the test, `erp_test` holds no database privilege for a role other than its owner and
  `PUBLIC`: as the local superuser,
  `select count(*) from pg_database d, aclexplode(d.datacl) a where d.datname = current_database() and a.grantee <> d.datdba and a.grantee <> 0`
  answers `0`
- `git status --short` shows only the two paths under "Owns" and your report

## For the reviewer

Look for a path on which the grant could be committed or the transaction left open (an early
return, an error in step 2, a `fn` that sends `commit` itself: the helper should refuse or
survive it), and for a way the session could keep superuser rights (`reset session
authorization` inside `fn` gives them back: say so in the comment, tests do not send it).

## Out of scope

- The attack case and its registry (TSEC1S02); any use of the helper outside its own test.
- Testing the helper on a database where `TEMP` is revoked: TSEC1S02's gate runs the case
  against such a copy, and TSEC1S05 runs it for real.
