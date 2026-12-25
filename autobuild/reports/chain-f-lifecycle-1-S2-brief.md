# S2, the line: build brief (plan: autobuild/reports/chain-f-lifecycle-1.md, "The line")

Written while S1 was being built: read S1's final `delete.ts`, `operations.ts`, `tick.ts`, `auto.ts` first. No migration. Nothing here was run.
Paths are under `packages/server-admin/`. Files: `src/lifecycle/{delete,operations,tick,auto}.ts`, tests, no procedure. "db now" = `ctx.databaseNow()`.

## 1. Signatures and places
**operations.ts**
- Move here from `auto.ts`: `EXTENDED`, `NOT_CLOSED`, `SWITCHED_OFF`, `NOT_DUE`, `DEFAULT_CLOSED_KEEP_DAYS`, `DELETE_AT_SQL`; `auto.ts` re-exports them (alert-rules and procedures/lifecycle import them there). Reason: `auto.ts` already imports `delete.ts`; `delete.ts` importing back is a cycle. `NO_HOLD` stays in `auto.ts` and already has all four codes (S1).
- `SliceContext` gets, beside the unchanged `checkpoint`:
```ts
/** `checkpoint` as a write of the caller's transaction. Call what it answers once that transaction
 *  has committed, and only then: it takes over the renewed lease. */
checkpointOn(tx: SqlRunner, cursor: Record<string, unknown>, progress: Record<string, unknown>): Promise<() => void>;
```

**tick.ts**: `fenced(run, held, set, params, db = run.db)`, `stopReason(run, id, db = run.db)`. In `runSlice` one `write(db, cursor, progress)` does today's fenced update and throws `LifecycleError(await stopReason(run, held.id, db))` on no row; it answers `() => { held.lease = lease; run.kept.checkpoints += 1; }`. `checkpoint` = `(await write(run.db, c, p))()`; `checkpointOn` = `write`.
- Rolled back after the fenced update succeeded: the row has the old lease again, `held.lease` never moved, `run.kept` did not count. So the catch can still write `error_code` (`retry`), and a slice that kept nothing does not make `runOperationInline` go round again.
- Commit whose answer was lost: `held.lease` is the old one, the row may have the new one. The catch gets no row, answers `lease_lost`, writes nothing. The next claim after the lease reads the cursor: mark there → goes on; not there → look 2 again. Both right.
- Forgetting to call the answer makes the next write `lease_lost`: loud, never unsafe.

**delete.ts**
```ts
export type DeletionLook =
  | { ok: true; tenant: TenantRow }
  | { ok: false; code: 'tenant_gone' | 'not_closed' | 'switched_off' | 'extended' | 'not_due' | 'restore_open';
      tenant: TenantRow | null; until: Date | null };   // until: when to look again (look 1 only)
export async function mayDelete(tx: SqlRunner, operation: Operation, closing: { at: string | null } | null, now: Date): Promise<DeletionLook>
async function beginRemoval(operation: ClaimedOperation, c: DeleteCursor, ctx: SliceContext): Promise<SliceAnswer | null>  // null: past the line
export async function removalBegun(tenantId: string, conn: SqlRunner): Promise<boolean>   // no default for conn: the caller holds lockTenant on it
```
- `mayDelete` replaces `reopened`, `noticeState`, `reclosed`, `readTenant`. One select: `tenants t`, `left join tenant_retention r`, `join tenant_operations o on o.id = $2`: name, subdomain, status, database_id, closed_at, `autoDeleteOnSql('t.id')`, `o.progress ? 'paused'`, `DELETE_AT_SQL`, `o.not_before`, `o.notice_sent_at` (from the row, never from the claimed object). Then `hasOpenRestoreRun(tenantId, tx)`: **pass `tx`**, its default is the pool. Compare as `!(time <= now)`, so NaN refuses. Order of the checks = order of the table in 2.
- `beginRemoval`: `now = await ctx.databaseNow()` **before** the transaction (it uses the pool; an earlier time only refuses more). Then `authDb('admin').transaction`: `lockTenant(tx, tenantId)` (default strength `update`: it must also hold off the foreign key of a new restore run) → `mayDelete(tx, …)` → refusal: return it → else `marked = { ...c, removalStartedAt: now.toISOString() }`, `kept = await ctx.checkpointOn(tx, marked, progressOf(marked))`. After the commit: `kept(); c.removalStartedAt = marked.removalStartedAt`. Leave the comment "TUI08: `tenants.removal_started_at` is set here, on `tx`" where chain D adds its line. Lock order tenant → operation is that of `tenant-lock.ts`.
- `DeleteCursor` gets `removalStartedAt: string | null` and `closing: { at: string | null; by: string | null } | null`; both must be in `cursorOf`, or the next save loses them.
- `pastLine(c)` = `removalStartedAt !== null || phase is purge/platform || filesRemoved !== null`. `removalBegun`: `kind = 'delete' and state <> 'cancelled' and (cursor->>'removalStartedAt' is not null or cursor->>'phase' in ('purge','platform') or cursor->>'filesRemoved' is not null)`. Use `->>`, not `?`: every cursor has the keys with JSON null.
- Seam `DeleteRunnerOptions.afterLine?: (operationId) => void | Promise<void>`: called right after the mark is committed; a throw stops (as `afterPhase`). The tests of 5 and 6 need a stop there.

**The operation's own closing** (`c.closing`)
- Set in `check` as soon as look 1 found the tenant closed under the same closing: `{ at: tenant.closed_at, by: operation.requestedBy }`. **Save before every `wait` and before Stripe**, also when unchanged: the save sets `checkpoint_at`, so a waiting operation goes to the back of the claim order (trap 7.5).
- Same closing: nothing saved, or saved `at` null (dated later is no new closing; look 1 then saves the date), or equal.
- Takeover: at the start of `check`, `if (c.closing && c.closing.by !== operation.requestedBy) c.closing = null`. Staff asked about the closing they saw; without this a taken-over deletion that had waited under an earlier closing would answer `not_closed` to a correct request. Only `queued` ones are taken over, and none is queued after `check`, so later phases never compare `by`.
- After `check`, and for an operation of the old release: `c.closing ?? (c.tenant ? { at: c.tenant.closedAt } : null)`.

## 2. What each look answers
"Later looks" = each slice of `retain` (unlocked, `mayDelete(authDb('admin'), …)`, stops early) and look 2 (locked). They answer alike and never `wait`. Automatic = `isAutomatic(operation)`; staff = everything else (a taken-over one, one without `reason`).

| Found, in this order | Automatic, look 1 | Automatic, later looks | Staff, look 1 | Staff, later looks |
| --- | --- | --- | --- | --- |
| tenant row gone | certificate: `done`, else failed `tenant_gone` | failed `tenant_gone` | as automatic | failed `tenant_gone` |
| status not `closed` | cancelled `not_closed` | cancelled `not_closed` | cancelled `not_closed` | cancelled `not_closed` |
| another closing than its own | cancelled `not_closed` | cancelled `not_closed` | cancelled `not_closed` | cancelled `not_closed` |
| `closed_at` null, or after `created_at` | cancelled `not_closed` (as the hourly part) | cancelled `not_closed` | not asked | not asked |
| marked paused, or key off | `c.paused = SWITCHED_OFF`, save, wait until the row's own `not_before` (unchanged) | cancelled `switched_off` | not asked | not asked |
| `closed_at` + days > db now + 7 days | cancelled `extended` (rule of `setRetention`: new notice) | cancelled `extended` | not asked | not asked |
| `closed_at` + days > db now | save, wait | cancelled `extended` | not asked | not asked |
| no notice sent; sent < 7 days ago; `not_before` > db now | save, wait | cancelled `not_due` | not asked | not asked |
| restore run open | failed `restore_open` | failed `restore_open` | failed `restore_open` | failed `restore_open` |
| no ops store | failed `no_store` | failed `no_store` (before the lock) | as automatic | as automatic |
| export running | save, wait 60 s on `ctx.now`, as today | not asked | save, wait 60 s | not asked |
| Stripe refuses | failed `stripe_cancel_failed` | | as automatic | |
| posted document (4) | not asked | cancelled `posted_documents`, only right before look 2 | not asked | not asked |

`until` of the two waits = the latest of day, `not_before`, notice + 7 days (none sent: db now + `NOTICE_WAIT_MS`).

## 3. The phase flow
1. `check`: drop a closing of another requester → db now → look 1 → closing, save → store → export → Stripe → bound and years → `enter('retain')`.
2. `retain`: `mayDelete` unlocked at the start of each slice, then as today.
3. `objects`: `cursor_lost` and `no_store` as today; `if (!pastLine(c)) { posted question; beginRemoval; afterLine }`; then the block `filesRemoved === null` → count → save, **unchanged and after the line**; then remove. If the count is saved before the line, `filesRemoved` alone makes `pastLine` and `removalBegun` true and look 2 is skipped after a crash.
4. `purge`, `platform`: unchanged, no look, whatever status, key or restore say.

- **Throw before the mark**: `retry`, the next claim asks again. After 5 attempts `failed`; `removalBegun` false.
- **Throw after the mark**: `retry`, goes on in `objects` without a look; removing twice is harmless. After 5 attempts `failed`; `removalBegun` stays true. The next operation starts with cursor `{}` and asks in full: `pastLine` reads its **own** cursor only, never `removalBegun`.
- **Lease lost at the lock**: `checkpointOn` finds no row, throws, the transaction rolls back, nothing removed; the new holder asks itself.
- **Running at the release**: `check`: as new. `retain`, and `objects` with `filesRemoved` null (the old code saved the count before it removed anything): asked in full, closing from `c.tenant.closedAt`; every automatic one ends `switched_off`, since the key is off everywhere (its subscriptions are already cancelled). `objects` with a count, `purge`, `platform`: to the end without a mark; `removalBegun` knows them by the same predicate, a column would not.

Update the header of `delete.ts` ("Each slice in retain, and objects right before…") and of `SliceContext`.

## 4. The question about posted financial documents
```ts
/** Whether the tenant holds a posted financial document. Main has none and no status to ask, so: no. T15D puts `countPostedDocuments` here. */
async function hasPostedDocuments(_tenantId: string): Promise<boolean> { return false; }
```
Seam `DeleteRunnerOptions.postedDocuments?`, default this function. One call: in `case 'objects'`, inside `if (!pastLine(c))`, before `beginRemoval`, only when `isAutomatic(operation)`, no transaction open. Not at the end of `retain`: an operation that resumes in `objects`, or stands there at the release, would never be asked. True → `{ cancelled: 'posted_documents' }`, not in `NO_HOLD`, so the job does not announce the account again each week. Today always false, so no behaviour changes.

## 5. The column of TUI08
In `line.test.ts`: a staff deletion with `afterLine` reading, before any removal, `select to_jsonb(t) ? 'removal_started_at' as has, to_jsonb(t) ->> 'removal_started_at' as at from platform.tenants t where t.id = $1`. A missing column gives `has` false, no SQL error.
- `const forgotten = (r) => r.has && r.at === null`; `expect(forgotten(row)).toBe(false)`. Today green because `has` is false.
- So it cannot pass on nothing: the row was found, `cursor.removalStartedAt` of the operation is a time, `afterLine` ran once; and `forgotten({ has: true, at: null })` is true.
- Prove it once by hand on the local database: `alter table platform.tenants add column removal_started_at timestamptz`, run this test, see red, drop the column. Say so in the report; never in a test (files run in parallel).

## 6. Tests
New `test/lifecycle/line.test.ts`; the `checkpointOn` cases in `tick.test.ts`. Red on S1's commit first, then plant each fault named "Red" and take it out.

**Worlds.** Staff deletions: real time, `newTenant`. Automatic ones: T0 = now + 400 days as in `auto.test.ts`, `databaseNow` seam, row planted: closed T0-40d, `created_at` T0-10d, notice T0-8d, `not_before` T0-1d, `setAutoDelete`, `giveBillingUser`. Always `tenantIds`, `cancelSubscriptions: false`, `onlyTables: ['file_objects']`, a stored file (`storeFile`: move it to `delete-support.ts`). `runToEnd` gets optional `base` and `databaseNow`. "Untouched" = object on disk, `file_objects` row there, no `removalStartedAt`.

**Holding at the lock, no sleep.** Copy `waiterFor(pid)` of `test/trials/lock-order.test.ts` to `delete-support.ts`: `vi.waitFor` until exactly one backend has `pid` in `pg_blocking_pids`, answers its pid.
- *Other side first:* bring the operation to `objects` (stop by a throw in `afterPhase('objects')`). Connection c: `begin`, lock the tenant, change, not committed. Start the deletion 61 s later on the tick's time. `await waiterFor(pid of c)`; assert untouched; `commit`; await the deletion.
- *Deletion first:* c has `begin` open; `afterPhase('objects')` runs `select 1 from platform.tenant_operations where id = $1 for update` on c. (Not earlier: the claim skips locked rows.) The deletion locks the tenant and stops at its fenced update: `p = await waiterFor(pid of c)`. Connection d: `begin`, `lockTenant`: `await waiterFor(p)`. Commit c. d gets the lock and asks `removalBegun(…, d)`, then rolls back; await the deletion.

| # | Test: setup | Asserts | Red: this line removed or changed |
| --- | --- | --- | --- |
| 1 | Reopen first (staff deletion) | waiting while untouched; then `cancelled`/`not_closed`, untouched, status `active` | `lockTenant` in `beginRemoval` |
| 2 | Deletion first, d reopens as TUI08 does | d waited for `p`; `removalBegun` true, d refuses; deletion `done` | `removalStartedAt` in `marked`; `tx` → pool in `checkpointOn` |
| 3 | Other side first, with the real procedures: `interleaved` of lock-order (hold `tenant_overrides`) for `overrides.setFeature` off; `lifecycle.setRetention` 60 days (hold a planted `tenant_retention` row) | `switched_off`; `extended`; untouched | the key check; the day check of `mayDelete` |
| 4 | Other side first: c inserts a `tenant_restore_runs` row, uncommitted | waits; `failed`/`restore_open`; untouched. Then set the run `cancelled` | `lockTenant` with `'no key update'` |
| 5 | Closed again first (c: active, then closed with a new time), staff and automatic | `not_closed` for both | the closing comparison (seen on staff; `created_at` also stops the automatic one) |
| 6 | Stale holder: as 1, but before committing, c sets the operation's `lease_until` later, as a claim does | outcome `lease_lost`, untouched, operation still `running` | the throw on no row in `write` |
| 7 | `mayDelete` by table: one case per row of 2, automatic and staff, plus two at once for the order | code and `until` | each check, one at a time |
| 8 | Off → hourly part marks → on → claim before the next hourly part; and a `running` one with the mark and the key on, in `check` | not claimed; `queued`, paused, same `not_before`; then the hourly part replaces it | `paused` in the key check |
| 9 | Key off, unmarked, `running` in `check` (retry) | `queued`, `progress.paused`, same `not_before`, nothing sent to Stripe | `c.paused = SWITCHED_OFF` |
| 10 | Key off, and retention 60 days, set in `afterPhase('retain')` that throws; the same at `objects` | next slice `switched_off` / `extended`, untouched | the look in `retain` (plant an audit row, assert no file registered); look 2 |
| 11 | Key off, reopened, restore open, set in `afterPhase('purge')` that throws, and in `afterLine` that throws | `done` | `if (!pastLine(c))` made always true; for `purge` plant a look there |
| 12 | Paused, then `tenants.delete`; paused, then `setRetention` (60 days, and one within 7 days); paused, then `lifecycle.cancel` | deleted with the key off; `extended`; moved and still paused; `staff` and held | early return for staff in `mayDelete`; the other two hold since S1 (plant in `procedures/lifecycle.ts`), say so |
| 13 | Automatic waited in `check` (export running), reopened, closed again, then `tenants.delete` | the takeover deletes | the `closing.by` line |
| 14 | Staff deletion waits for an export, reopened and closed again, export ends | `not_closed`, untouched | the save before the export's `wait` |
| 15 | `closed_at` null, staff deletion waits for an export, dated, export ends | `done`, certificate has the date | `at === null` in the closing comparison |
| 16 | Closed a year ago, notice sent at T0, db now T0, process clock T0+8d: from `check`; and a planted cursor in `objects` | `queued` until T0+7d; `cancelled`/`not_due`; tenant there | `databaseNow` → `ctx.now` in `check`; in `beginRemoval` |
| 17 | Mark, throw in `afterLine`, operation set `failed`; restore run opened; next deletion; run closed; next | `removalBegun` true throughout; `failed`/`restore_open`; `done` | `hasOpenRestoreRun` in `mayDelete` |
| 18 | Running at the release: old cursors (no `closing`, no mark) in `retain`, `objects`, `objects` with `filesRemoved: 0`, `purge`, `platform`; tenant reopened, and closed again | first two `not_closed`, untouched; last three `done` | each part of `pastLine`; the fallback to `c.tenant.closedAt` |
| 19 | `removalBegun` on planted rows: each part, JSON nulls, `failed`, `cancelled`, an export, another tenant | true only for its own not cancelled past-the-line deletions | each part; `state <> 'cancelled'`; `tenant_id` |
| 20 | `postedDocuments` true: automatic, staff, automatic past the line. In the seam another connection takes the tenant `for update nowait` | `posted_documents` and untouched; staff and past the line `done`; the lock was free | the call; its `isAutomatic` |
| 21 | Section 5 | | |
| 22 | tick: checkpoint, clock on, `checkpointOn` in a transaction that throws, clock on, `checkpoint` | goes on, last cursor kept, outcome `done` | `held.lease = lease` moved out of the answered function |
| 23 | tick: `checkpointOn` committed, answer called, then `checkpoint` | no `lease_lost` | `held.lease = lease` |
| 24 | tick inline: a rolled back `checkpointOn`, then `more` | the runner ran once | the count moved out of the answered function |

## 7. Traps
1. **`delete.test.ts`, "waits a minute while an export…"** expects `cursor` `{}`: now `check` saves. Adapt to what it protects: phase `check`, `tenant` null, `retained` `[]`, `closing.at` = the tenant's `closed_at`. Keep the rest.
2. **`delete.test.ts`, "stops an automatic deletion whose tenant was reopened and closed again"**: the tenant is closed *now*, so look 1 ends it `extended` and `afterPhase('objects')` never runs. Plant `closed_at` 40 days ago; the assertions stay.
3. **`object-order.test.ts`** builds a `SliceContext` by hand: add a `checkpointOn` that throws. By reading, the others stand: `auto.test.ts`, `auto-switch.test.ts` (its `progress: {}` is `toMatchObject`), `stack.slow.test.ts` (has `databaseNow`), `isolation/lifecycle.test.ts`, `tools/perf/lifecycle-run.ts` (its `reason` is not `automatic`). Run the slow ones too.
4. **A still clock hides lease faults**: with `clock: () => 0` the renewed lease equals the old one. Tests 6 and 22 to 24 must move the clock between two writes.
5. **Starvation**: with a process clock ahead, a waiting automatic deletion is due at every tick; it has no `checkpoint_at`, so its old `created_at` puts it first each time, before every staff deletion and export. Saving before each `wait` ends that.
6. **Pool**: `authDb` has 4 connections per process. Inside `beginRemoval` everything goes over `tx`: no `ctx.databaseNow`, `readOperationRow`, `opsStore` call, count, or `correctExpiry` (it takes the same tenant row `for share` on another connection: blocks itself for ever).
7. **No ring found**: nothing in server-admin locks an operation row and then the tenant's. TUI08's reopen locks overrides, then the tenant; we never wait for overrides. It still departs from the order in `tenant-lock.ts`: tell chain D.
8. **Not under the lock**: a change of the plan's features (`plans.setFeature`). Harmless while the key goes to single accounts only.
9. `lockTenant` waits without a limit, also in the 8 s of `tenants.delete`, as `deleteTenant` does today. Leave it.
10. `deleteTenant` called directly (`tools/db/prune-test-tenants.mjs`, tests) has no operation and no mark: unchanged.
11. **`removalBegun` stays true for ever after a half-way failure**, also when staff restored the account since: a reopening then refuses it. The plan accepts it; RUNBOOK (S3) and chain D need the sentence.

Done when: the new and the adapted tests are green, each plant was seen red, `pnpm verify` exits 0, `pnpm vitest run packages/server-admin/test packages/server/test/isolation/lifecycle.test.ts` and, with `ERP_SLOW_TESTS=1`, the slow lifecycle files pass. Then an independent review before the commit goes to the chain session.

## Additions after S1's review (25 December, these hold beside the brief)
1. **A deletion past the first removal that ended `failed` must stay visible.** With the key off (or nobody
   to tell) no new one is made for it, and `lifecycle_failed` drops it after `LIFECYCLE_FAILED_DAYS`. The
   alert stays open as long as `removalBegun` holds for the account and no later deletion is `done`, whoever
   asked for it. Nothing starts by itself: staff finish it by hand. Tests: older than 7 days still open;
   closed by a later `done`; one that failed before the first removal goes away as today.
2. **`switchedOffSql` has a third reason since S1** (the key was switched off after the operation was made,
   read from `staff_audit`). `mayDelete` asks the same helper for an automatic operation, at both looks; a
   test with off and on again between look 1 and look 2.
3. The claim judges `not_before` by the process clock only; look 2 judges by the database's (as in the brief).
   The review confirmed that this is the place where a clock running ahead must be stopped.
