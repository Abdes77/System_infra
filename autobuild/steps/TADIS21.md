# TADIS21 · One lock per Facebook Page

- Mark: free (it needs `main` alone). Asked for by the chain session of chain E on 25 December 2026, for this track, the inbox
  (TPO9) and the Meta binding (TADF2). It is built before everything else that is left.

## Outcome

Two writers of one Page's list of webhook fields, in two processes and for two tenants, never lose one another's fields: the
second reads only after the first has written.

Meta keeps **one** list of fields per Page and app (`subscribed_apps`). A write replaces the list, so every writer reads it and
writes the union. Lead forms add `leadgen`, the inbox `messages`, comments `feed`. The list belongs to the Page and our one app,
**not to a tenant** (docs/design/part-58.md, "The Page's list of webhook fields").

## Read

- `packages/db/src/platform-api.ts` (the pool of the platform database, `staffChangeWaitMs`, `pingDb`, the use of `55P03`)
- `packages/db/src/{env,db-role,connection-failure,url-scrub,index}.ts`; `packages/db/test/contract/platform-api.test.ts` (style)
- docs/RUNBOOK.md, the lines on the pooled address: the APIs reach the database through a pooler in transaction mode

## Owns

- `packages/db/src/platform-lock.ts`
- `packages/db/src/index.ts`
- `packages/db/test/platform-lock.test.ts`
- `packages/server/src/page-fields-lock.ts`
- `packages/server/test/page-fields-lock.test.ts`
- `packages/server/test/page-fields-lock.child.ts`
- `docs/ARCHITECTURE.md` (this track's section only)
- `docs/DECISIONS.md` (lines at the end of this track's section only)

## Do not change

- `packages/server/src/advertising/`, `packages/server/src/inbox/`, `packages/ads*`: the callers come later, in their own tracks.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`. No migration: this step needs none.

## Interfaces: what it gives and what is settled

`packages/db/src/platform-lock.ts`: the only new place that opens a connection; it knows nothing of Pages.
`packages/server/src/page-fields-lock.ts`: what callers use.

```ts
export type PageFieldsLock<T> = { got: true; value: T } | { got: false; why: 'busy' };
export interface HeldPage {
  /** Call directly before the write. Throws PageLockLostError when the lock is gone or too little of its time is left. */
  confirm(): Promise<void>;
  /** Ends when the time of the lock is over: hand it to the requests. */
  signal: AbortSignal;
}
export function withPageFieldsLock<T>(pageId: string, run: (held: HeldPage) => Promise<T>, opts?: { waitMs?: number }): Promise<PageFieldsLock<T>>;
```

- **Which lock.** A transaction-level advisory lock (`pg_advisory_xact_lock(hashtextextended($1, 0))`) of the **platform**
  database, the one database all tenants and both apps share: tenants of one Page may live in different tenant databases. A
  session-level lock is wrong, because the pooler gives the session to somebody else. The key is a fixed prefix and the Page id.
  Nothing is stored, no tenant id is an argument, no table is read: **what is shared between tenants is the Page id's hash alone**.
- **A connection of its own.** The lock is held during requests to Meta, in an open transaction. It must not use the pool of
  `platform-api.ts` (4 connections that serve every request; code under the lock calls it too and would wait for itself).
  Bound how many locks one process holds or waits for at once; one over that waits within the same `waitMs` and is then `busy`.
- **A bounded wait.** `waitMs` 10 s by default, at most 30 s, the same limit for the place, the connection and the lock
  (`set local lock_timeout`). Over: `{ got: false, why: 'busy' }` and `run` was never called. A database that cannot be reached
  throws, and `run` was never called either.
- **A bounded hold.** 45 s. `confirm()` asks the database on the lock's own connection that the transaction still stands, and refuses when
  less than 20 s are left, so a write that starts after it (request limit under 20 s) ends inside the lock. At the end `signal` aborts.
  Set `idle_in_transaction_session_timeout` of the transaction a little over the hold, so a hung process frees the Page; a
  process that is killed frees it with its connection.
- The lock is given back on every way out: `run` returned, threw, the connection broke. What `run` threw comes out unchanged. A
  connection that broke **after** `run` returned does not turn a write that happened into an error.
- The Page id must match `^[0-9]{1,30}$`, else a TypeError before any connection, without the id in its text. No Page id, URL or
  password in an error or log line.
- A call inside a call for the same Page is refused (`busy`) after the wait; say so in the comment, build no re-entry.
- Two Pages never wait for each other but for the bound per process (a hash collision only makes one wait).
- Works for the roles `client` and `admin`; `dispatch` has no platform database and gets the existing error.
- The comment at the head of `page-fields-lock.ts` says in a few lines how a caller works: lock, read the fields with the Page's
  token, decide, `confirm()`, write what was read plus its own field; a `busy` is tried again later, never written without the lock.

## Added by the chain session (25 December 2026)

- The key space is one no other advisory lock of the repository uses: search for `pg_advisory` in `packages/`, `tools/` and the
  migrations; the report line `Key space:` names those taken on the platform database.
- The text of `withPageFieldsLock` says how long the lock may be held, that no tenant transaction is open across the calls to Meta, and that
  two tenants of one Page wait for one another and learn nothing about each other from the wait or the refusal.

## Done when

- **Two writers at once**: a stand-in for the Page (one list, a write replaces it; the read and the write take time) and two
  writers in **two processes** (`page-fields-lock.child.ts`), one adding `leadgen`, one adding `feed`, on a Page that already has
  `messages`: all three stand at the end, in at least 10 rounds. **The same test without the lock is red**: show it in the test
  itself (the unlocked variant loses a field when both read before either writes, forced by a barrier, not by luck).
- tests of each rule above: busy after the wait and `run` not called; different Pages side by side; `confirm()` after the lock's
  connection was ended (`pg_terminate_backend`) throws; `confirm()` with too little time left throws; the lock is free after a throw,
  after a kill of the child process, and after the hold; code under the lock can call `platformApi()` with every place taken; the bound
  per process; a bad id; no id or URL in an error. Times are options for tests only; no test waits for 45 s; the files together take under a minute.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `node autobuild/steps/tadi-checks.mjs scope` passes
- the full verify, last and alone: `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"'
  > .tmp/verify-TADIS21.log 2>&1 &`. It takes 20 to 32 minutes; wait in calls of under ten minutes and do not end your turn. The
  report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run it again. A red
  test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS21.md`) has `Rule 14:` (which existing piece was used or looked for), `Provides:` (exported
  names with signatures), `Shared between tenants:` (exactly what), `Deviations:`, each at the start of a line

## Out of scope

- The reading and writing of a Page's fields (the Meta binding), the callers, a table of who wants which field.

## Review

**It crosses tenants by design.** Say exactly what one tenant can learn or do to another through it: the Page id alone is shared; a
tenant that holds a Page's lock for long can only delay, for how long at most, and who can make it do so. Then: can `run` write
after the lock was lost; is there any way out that keeps the lock or the connection; does a pooler in transaction mode break it;
can it use up connections of the platform database (count them for all processes) or block itself; is the test really red without the lock (take the lock out and run it).

**Files of this review** (`since-review` compares them with what this review saw):

- `packages/db/src/platform-lock.ts`
- `packages/server/src/page-fields-lock.ts`

This step is on the Fable list of autobuild/PLAN_NOTES.md. The review report has the line `Reviewed on: <fable or opus>`, the
model you really run on. Not Fable: you also add one line at the end of autobuild/FABLE_OWED.md, `| TADI | TADIS21 | second look
at the lock per Page, which crosses tenants (independent review done on Opus at high) | git log --oneline --grep '^TADIS21'; the
files named in its brief |`.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
