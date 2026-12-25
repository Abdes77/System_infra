STATUS: DONE

Reviewed on: fable

Independent review of TADIS21 (commit 9aabb4563), by an agent that did not see the work. The two source files were judged before
the builder's report was read. `pnpm verify` was not run, as the brief says.

## What tenants share, and what one can do to another

Tenants share one thing: the 64-bit hash of `platform.page_fields:<Page id>` in the lock table of the platform database, while a
lock on that Page is held or waited for. No tenant id is an argument, no table is read or written, nothing is logged, and the
error of the lock carries the driver's code only (no Page id, URL or password). Through it a tenant can learn only that somebody
(itself included) works on a Page at this moment, and only for a Page id it can already hand to the function; `busy` is the same
whoever holds the lock, and a process with too much to do answers the same. What it can do is delay: one hold ends after 45 s at
most (the database ends the transaction of a hung process about 2 s later, a killed process frees it at once), and the other
tenant gets `busy` after its own wait (10 s, at most 30 s) and tries again. Who can make it do so: any caller that can start a
write of the fields of that Page, so the callers (TADIS09b, TPO9, TADF2) must let a tenant reach only a Page it has proved, and
must bound repeats, because PostgreSQL's queue gives no order beyond first come and a tenant that takes the lock again and again
delays for longer than one hold. In one process a tenant also takes one of the 4 places (one Page takes one place at most), so
four slow Pages delay the writers of every other Page in that process for the length of their holds; since this review no longer
than the hold. It cannot read, change or remove anything of another tenant through the lock.

## Findings

1. **A silent outage was `busy` for ever (serious, repaired).** The mark that told an outage from a busy Page was set when the
   connection opened. A pooler in transaction mode lets a client in and keeps its first statement waiting when the database behind
   it is gone or every server connection is taken; then the wait ended in `busy`, every time, and the callers would have tried
   again quietly for ever. Now the database counts as reached when it answered the first statement (`begin; set local ...`); from
   then on the only thing waited for is the lock, and only that is `busy`. Test, red before: `platform-lock.test.ts`, "throws, not
   busy, when it lets the connection in and answers no statement" (a stand-in that answers the start-up and no statement).
2. **A place of the process stayed behind (medium, repaired).** The place was given back only when `run` returned. After the hold
   the lock and the connection were gone, but a `run` that never returned kept its place; four of them made the process `busy` for
   every Page for ever, which nothing told from a busy Page. Now the place goes back with the connection (at the end of `run`, or
   at the end of the hold), once per call, because after the hold another caller may hold the place of the same name. The bound of
   4 connections holds: the connection has ended before the place is free. Test, red before: "the places after the hold: are free
   again although no run has returned" (it also proves that a place given back twice is not counted twice).
3. **A write after the lock was lost (low, not repairable here, known).** `confirm()` proves the lock at the moment of its answer.
   A connection that breaks between `confirm()` and the end of the write (the backend ended, the pooler restarted), or a process
   that is frozen for more than 22 s between `confirm()` and sending the write, lets the next writer in. Meta's list has no
   version to compare, so this rest stays; a caller whose write limit is not under 20 s widens it. The builder says the same.
4. **A very short wait on a healthy database throws (low, left).** With a `waitMs` shorter than the time to connect and answer one
   statement (some hundred milliseconds through TLS and a pooler), the answer is `PlatformLockError` (`CONNECT_TIMEOUT`), not
   `busy`: the database could not be asked in that time, which is what the text of the error says. The default of 10 s is far from it.
   Callers should not choose waits under about 2 s.
5. **Connections of the platform database (note for the callers).** Each process has at most 4 lock connections beside the 4 of its
   pool, so 4 times the number of live processes at worst; each one pins a server connection of the pooler while it waits (up to
   30 s) or holds (up to 47 s). Callers of one Page in one process share one connection. When the pooler has none left, the lock now
   throws (finding 1) instead of saying `busy`. The lock cannot block itself: it never uses the pool of `platform-api.ts`.

## Checked and found right

- **Every way out of `withPlatformLock`**, read against the installed driver (`postgres` 4.2.0, `src/pool.js`): `end({ timeout: 0 })`
  destroys leased and opening connections and rejects a waiting `reserve`, so an abandoned `take` ends (its rejection is caught in
  `within`) and a lock granted just after the wait goes back with the connection; a `commit` that hangs is cut after 1 s and the
  connection destroyed; `release` of a lease cannot throw and does nothing on a closed connection; a closed leased connection is not
  replaced, its statements reject; a throw in `run`, synchronous or not, comes out unchanged after the lock is given back; the timer
  of the hold and `giveBack` cannot reject, so there is no unhandled rejection.
- **`confirm()`**: same backend and same transaction start (`now()` is fixed for a transaction) from a statement that succeeded means
  that very transaction is open, and a transaction-level advisory lock ends only with it. An answer from another session or an
  aborted transaction never counts. Arithmetic: the database's limit is set to the hold plus 2 s at the lock statement and moved by
  each `confirm()` to what is left plus 2 s, counted from the end of that statement, so after a `confirm()` that passed the database
  never ends the transaction before the process's own end; the process gives back at 45 s; a write under 20 s that starts after a
  `confirm()` with 20 s left ends inside. `lock_timeout` covers advisory locks; `statement_timeout = 0` keeps a role's limit from
  turning a wait into an error.
- **Pooler in transaction mode**: `begin; set local ...` is one simple query; the lock statement is `unsafe` with a parameter, which
  the driver sends as an unnamed statement (`prepare: false`), all inside the open transaction, so on one server connection; no
  named statement, no session state, `fetch_types: false`. As elsewhere in the repository. Not tested against a real pooler: none is
  installed here.
- **Busy against thrown**: refused, wrong password, missing database, too many connections and a silent server throw; a lock not free
  within the wait and a process with no place are `busy`.
- **The queue of places**: oldest first among those whose name has no place; a waiter let in just as its wait ends keeps the place and
  gives it back (no leak); a removed waiter is always still in the queue when it is removed.
- **Red without the lock**: with the call of `withPlatformLock` taken out of `page-fields-lock.ts`, "with the lock no field is lost"
  failed in the first round (`[ 'leadgen', 'messages' ]`); put back, green.
- **`exports.test.ts`**: one entry in each of two lists made for new exports and new files that open a transaction, each with its
  reason; nothing removed or loosened.
- Rule 7: no file was copied; nothing for `THIRD_PARTY.md`. No frozen contract file changed.

## Commands

- `pnpm vitest run packages/db/test/platform-lock.test.ts packages/server/test/page-fields-lock.test.ts
  packages/db/test/write-path/exports.test.ts`: 38 passed, three runs, 16 s each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node autobuild/steps/tadi-checks.mjs scope`: ok.

Changed after the full run:

- `packages/db/src/platform-lock.ts` (findings 1 and 2; exported names and signatures unchanged)
- `packages/db/test/platform-lock.test.ts` (two tests)
- `docs/ARCHITECTURE.md` (two sentences in this track's section), `docs/DECISIONS.md` (two lines at the end)
