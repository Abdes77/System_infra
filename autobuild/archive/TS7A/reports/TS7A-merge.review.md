# TS7A: review of the merge of main (b1de598a)

Independent review; I did not see the merge being made. Three problems found and fixed, none in `sendMoved`. Everything else asked for was checked and found right, with the limits listed under "Left as it is".

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) differs from main's, and I changed none. Nothing was copied from elsewhere; `THIRD_PARTY.md` needs no row.

## Problems found and fixed

### 1. A spent hand-off token was answered "try again in a minute" (medium; sign-in)

`GET /api/handoff/redeem` spends its token with `handoff_redeem` and then reads the proof, the membership and the policy and makes the session, each on its own connection. A database connection lost in one of those was answered `503 SERVICE_UNAVAILABLE` with `Retry-After: 60`. The token was already spent, so the same address answers 404 for good. That breaks the rule "a used-up one-time secret stays 500".

Tried with the relay of `fencing-relay.ts`: the answer was 503 for a connection lost at `signin_handoff_proof`.

- **Changed:** `packages/server/src/routes/handoff.ts` runs everything after `handoff_redeem` through the new `afterSpent` of `packages/server/src/auth/unavailable.ts`. It rethrows a connection failure as an error `isDbUnavailable` does not know, with the driver's error as its `cause`. The answer is the plain 500, reported once. Both kinds of hand-off (self and support) pass through it. Before the token is spent the answer stays 503.
- **Test:** `service-unavailable-signin.test.ts`, "the hand-off to a workspace": 503 while unspent and the same address then signs in; 500 without `Retry-After` and without a cookie when the connection is lost at the proof, the membership or the session insert, and the token then answers 404.

### 2. The same for the code of a card-less signup (medium; main's `signup.verify`)

`signup.verify` deletes the code's row, then marks the trial. A connection lost at `signup_mark_trial` was answered 503; the next call with the same code answers `{ ok: false }`, and the person has to start a new signup.

- **Changed:** `packages/server/src/procedures/signup.ts` runs what follows the accepted code through `afterSpent`.
- **Test:** `trial-cardless.test.ts`, first case: 500, no `Retry-After`, no driver text in the body, and the code is refused afterwards. With the change taken out it fails with the 503 body.

### 3. An old primary kept its change feed for as long as it was a standby (low; retention)

The merge stopped copying `feed.ticks` and `tenant.change_log`. `standby:init --rebuild` emptied only the copied tables, so the rows an old primary wrote into its feed stayed. A tenant deleted on the new primary kept its rows there (ids of records and users, kinds, times), because no delete of a table that is not copied arrives. They would have gone only after the server became a primary again.

- **Changed:** `tools/standby/tables.mjs` names the two tables in `STANDBY_EMPTIED`; `fenceAndEmpty` of `tools/standby/setup.mjs` truncates them in the transaction that empties the copied tables. A table that does not exist is ignored.
- **Tests:** `setup.slow.test.ts`, "copies every row again with --rebuild" (a row in each table before, none after; fails without the change); `tables.test.ts` (each emptied table is a skipped one).

Two lines at the end of `docs/DECISIONS.md` record these ("TS7A merge of main, review").

## Checked and found right

### `sendMoved` (`packages/db/src/dated-parts.ts`)

- **The finding is real.** With the call taken out, two cases of `sync.slow.test.ts` fail (the standby never gets the moved rows). I ran that.
- **No row lost, doubled or exposed.** The part was made in the same savepoint, so it holds exactly the moved rows. They are deleted and inserted in one statement with `select *`, so tenant ids and every value stay. The standby gets, in one transaction: delete (from the default part), delete (finds nothing), insert. Both cases are tested: the standby without the part and with it.
- **Atomic.** Everything is in the part's savepoint; no new lock is asked for, since the run already holds the part exclusively. Any error but a lock refusal rolls the whole run back.
- **Row security, grants, audit.** Forced security of the new part is off only inside the transaction, under its exclusive lock, and on again before the savepoint ends; the policy stays. No grant changes. The v2 tables have no trigger and no foreign key points at them, so nothing fires twice. The audit rows are rewritten by the owner with the same values, as the move before it already did.
- **No standby:** one catalog read per part that moved rows, nothing else. `packages/db/test/dated*` passes in the full verify.
- **A stopped copy:** the slot keeps the extra write-ahead data; the same three changes arrive on resume.
- **Two runs at once:** main's advisory lock serialises them.
- **Cost:** not measured. Each moved row is written twice more (delete and insert, with its index entries), so the move takes about twice as long, makes about three times the write-ahead data, and leaves the new part with as many dead rows as live ones until vacuum. The default part and the new part are locked exclusively until the run commits, as before. Normally the default part holds few rows; the logs switch makes the parts before it copies, so it does not move the old audit log this way.

### 503 and 429

- The mapping is in all three APIs and in every place that catches its own errors: member (`app.ts`, `rpc.ts`), portal (`portal/app.ts`, `portal/rpc.ts`), staff (`server-admin/src/app.ts`), the vendor callback (`routes/oauth-callback.ts`).
- Sign-in library: every route of `AUTH_ALLOWED` has a case, and the list is compared with the allow-list. The Google and Microsoft callback deletes its state row before it redeems the vendor's code, so the vendor's code is never spent while the answer can still be 503 (read in the library, `state.mjs`).
- Never "signed out": a session that cannot be read is 503 (`get-session`, `signin/options`, the session stage, `memberOf`); a sign-out that could not delete is 503, with no cookie change.
- The tenant cap stays 429: `TenantBusyError` is checked before the 503 in every handler, and `afterSpent` passes it on.
- Inside a started transaction stays 500 (`markInTransaction`; portal and member cases).
- No host, address or driver text in a body: the answers are the fixed contract bodies; the tests look for it.
- `retryAfterOf` goes by the code in the body, so `AI_UNAVAILABLE` (also 503) gets no header (tested).

### Conflict resolutions

Read every hunk of `git show --remerge-diff b1de598a`. Both sides are kept in each list. Against main, the test and check files only gain lines but for five changed lines in the CI workflow and its fixtures, which are the track's. No assertion was weakened: the two changed ones (`tables.test.ts` skip list, the list of writes) became longer.

### Standby tools

- **Parts kept:** `primaryMayHold` asks the primary as `erp_replicator`, keeps the part when it cannot ask. Tested both ways (dropped when the primary dropped it, kept when the primary holds the rows).
- **`besideDefault`:** one transaction; the default part is locked exclusively first, so the copy cannot slip a row in between the move and the attach.
- **The change feed, not copied:** safe. Only the feed reads these tables. A cursor from the old primary is refused when its number is above the new horizon; otherwise it reads the new primary's own log, which may miss the changes made just before the switch, until `feed:reset` raises the epoch a moment later. Then every cursor is refused and the page reads again. Rows of another tenant are never returned: the read is the caller's own tenant transaction.
- **`feed:reset`:** reaches the new primary (rehearsal: epoch 2 on B, 3 on A after the switch back).
- **Main's tables, roles, migrations:** no new role; the only new partitioned tables are the four named; the only truncate is `feed.expire()`.

## Left as it is

- **`sendMoved` looks only at publications that list the table** (`pg_publication_rel`). One made `for all tables` or for a schema is not seen. The tools make only `erp_standby`, which lists tables.
- **A hand-off whose token is spent and then refused by the tenant's cap answers 429.** That is main's cap, not this track's 503.
- **`STANDBY_AFTER_SWITCH` set without `feed:reset`:** browsers would keep cursors of the old primary. The default list has it; `.env.example` says so.
- **A sync and `standby:migrate` at the same moment** can both try to make the same part; one fails and is run again. Nothing is lost.
- **A row written on the primary between the check and the drop of a surplus part** could be dropped on the standby. It needs a primary that lacks its current part; `sendMoved` sends the row again when the primary makes the part.
- **The job queue tables of a rebuilt old primary** (`pgboss.*`, `jobs.due`, `jobs.workers`) are not emptied either. That is the track's earlier decision 016, outside this merge.
- **The plan files** (`autobuild/plan.json`, `autobuild/steps/**`) show changes in the working tree; they are another agent's.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| targeted fast tests (the two changed server files, `service-unavailable.test.ts`, the hand-off and staff-access files, `tables.test.ts`) | 0 | 7 files, 90 tests |
| `ERP_SLOW_TESTS=1 pnpm test tools/standby/test` | 0 | 23 files, 360 tests, 64 s |
| the same two slow files with `sendMoved` and the new truncate taken out | 1 | 3 cases fail, as they should; both restored |
| `pnpm rehearse:standby --gate` | 0 | 65 s; KSB1 0 s, KSB2 1.2 s, KSB3 0.2 s; 0 acknowledged writes lost |
| `node tools/verify.mjs --only typecheck` | 0 | 23 s |
| `node tools/verify.mjs --only lint` | 0 | 4 s (first run 1: my own formatting, corrected) |
| `node tools/verify.mjs --only check` | 0 | 71 s |
| `pnpm verify` (`.tmp/verify.log`) | 0 | 1,331 s; 1,545 files and 59,614 tests passed, none failed |

`autobuild/kpi.json` changed by the rehearsal only (the time in the KSB2 detail). No private cluster is running and `.tmp/standby` is empty.
