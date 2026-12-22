# Spec of track T06A: live updates (the change feed)

Work group S3 of `docs/plan/ROADMAP.md`, first track of part 6 of `docs/plan/BUILD_ORDER.md`. The
design is `docs/design/part-06.md` (sections 2.2 to 2.7, 3.1, 4.1, 5.1, 6, 10; the parts headed
T06A). Where this spec names a table, a function or a file without its full shape, the shape is
in that design. Requirement ids are `Q6.1` to `Q6.14`; step ids `T06AS01` and so on; migrations
`0600` to `0619` (one is used: tenant `0600_change_feed.sql`). No online step.

## Where the track starts

- The track needs T01A and T02A, both merged. From T01A it uses `effect` in `ProcedureMeta`
  (`packages/api-contract/src/meta.ts`). From T02A it uses nothing new at run time, but its
  wording of `docs/contracts/tenancy.md` §5.1 and its `jobs.due` insert are in `commitChange`
  already; this track adds after them. Track T00's tools (`pnpm contract:record`, `pnpm
  accept:run --only … --strict`, `pnpm kpi:k<n> --gate`) are there.
- Every write goes through `commitChange` (`packages/db/src/write-path.ts`). The record store
  (`packages/records/src/store/write.ts`) emits the events `record.created`, `record.updated` and
  `record.deleted` with the payload `{ typeId, id, version }`.
- The browser re-reads every query every 30 seconds: `POLL_MS` in
  `packages/runtime/src/data/cache.ts`; `MeGate` in `RuntimeDataProvider.tsx` and `ME_POLL_MS` in
  `apps/client/src/views/shell.tsx` poll `me.get`, which carries `permissionsVersion` and
  `configVersion`.
- Row-level security is forced and binds every role; no role reads a tenant table across
  tenants. `tenantPool(databaseId, role)` in `packages/db/src/tenant-db.ts` gives a pool of one
  tenant database.
- Every request writes `usage_add` once when it ends (`packages/server/src/middleware/usage.ts`)
  and checks the session with two queries on the platform database.
- `store.totals` (`packages/records/src/store/totals.ts`) computes on every call.
- Work across tenants runs in the `jobs` list of `packages/server/src/cron.ts`, every minute.
- If a name of T01A or T02A differs on the branch, the code on the branch is right.
- The steps start only after track TVSP is merged into `main` and `main` is merged into this
  branch: until then `pnpm verify` takes more than its 1,000 s limit. The orchestrator holds the
  build before the first gate until then, and every step report states the wall time of `pnpm verify`.

## Requirements

- **Q6.1 The tables.** Tenant migration `0600_change_feed.sql` creates the schemas `feed` and
  `feed_part`, `tenant.change_log` with its 16 parts, `feed.ticks` with its 4 parts,
  `tenant.change_feed_epoch` and `feed.expire()`, with exactly the columns, keys, indexes, checks
  and grants of design 3.1. Parent and parts of `change_log` are protected with
  `tenant_fn.protect`. As `erp_client`: `select` on any table of `feed_part` is refused; `update`
  and `delete` on `tenant.change_log` and `feed.ticks` are refused; `insert`, `update` and
  `delete` on `tenant.change_feed_epoch` are refused. The extras file, the row factories and the
  purge test know the new tables.
- **Q6.2 The write path.** One `commitChange` writes, in its transaction, one `change_log` row
  for each event that names a record (topic `record.created`, `record.updated`,
  `record.deleted` or `record.restored`, strings `typeId` and `id` in the payload) and for each
  event with `feed: { subject, userId? }`, and exactly one `feed.ticks` row. A row holds no field
  value. A change that throws leaves neither. A change with no such event writes the tick only.
- **Q6.3 The reader never skips.** `readChanges(tx, fromTxid)` returns the tenant's epoch, the
  horizon, and the rows with `fromTxid <= txid < horizon`, at most 2,000 (`overflow` beyond).
  With writers that commit in any order and transactions held open up to 20 seconds, pollers
  that always continue from the returned horizon receive every row exactly once.
- **Q6.4 Keeping 14 days.** `feed.expire()` empties only the parts of design 3.1 and only when
  they hold rows; rows of today and of the 13 days before stay. `feedExpireJob()` in the `jobs`
  list calls it for every tenant database at most every 10 minutes. A reader's result does not
  depend on the job having run.
- **Q6.5 Epoch and reset.** `bumpFeedEpoch(tenantId)` and `pnpm feed:reset -- --all | --tenant
  <id>` raise the epoch; `tools/rehearse/restore.mjs` calls it after a restore. A poll answers
  `reset: true` with a new cursor for each case of design 2.2 (unreadable, other database id,
  other epoch, older than 13 days, transaction number above the horizon).
- **Q6.6 The procedure.** `changes.since` exists with the meta, input and output of design 4.1.
  The feature key `changes.feed` is in `packages/config/src/features.ts`, off, and in no plan.
  With no cursor the answer is a cursor at the present horizon and nothing else.
- **Q6.7 Only what the caller may see.** A type is named only when the caller's policy allows
  `read` on it. `ids` are the changed ids that `getMany` of the caller's store returned, at most
  200. `partial` is true when there were more than 200 or when a changed id was not returned.
  More than 2,000 rows give `all: true` and no types. A subject is listed when its row has no
  `user_id` or the caller's. Every answer carries `permissionsVersion`, `configVersion` and
  `pollSeconds` (`max(15, FEED_POLL_SECONDS)`).
- **Q6.8 Nothing changed, from memory.** One `FeedHeads` per database id reads `feed.ticks` at
  most once a second, one read at a time, and only when a poll arrives. A poll whose cursor is at
  most 300 seconds old, at or above the memory's `base` and above the tenant's head is answered
  with the same cursor, with no statement on the tenant database. A horizon that went back, and
  more than 50,000 heads, reset the memory. No `usage_add` is written for `changes.since`.
- **Q6.9 Totals in memory.** For a tenant with `changes.feed`, `store.totals` uses a memory of
  the process: an entry lives at most 60 seconds; it is dropped when the tenant's head moved and
  the entry is 5 seconds old or more; `fresh: true` computes; equal requests in flight share one
  computation. The key is the tenant, the type and a hash of the query, the compiled read
  condition with its parameters, and the sorted hidden fields. Callers with different keys never
  share. `records.totals` accepts `fresh`.
- **Q6.10 The poller.** With `changes.feed` in `me.features` the runtime polls `changes.since`:
  every 15 seconds after input in the last 2 minutes, else every 60; never while the tab is
  hidden; at once when the tab becomes visible or the network returns; after an error 30, 60,
  then 120 seconds, ±10 %; not faster than `pollSeconds`. The 30-second `refetchInterval` is off
  for such a tenant; without the key everything is as today.
- **Q6.11 One poller for all tabs.** The tab holding the Web Lock `erp.feed.<tenant id>` polls
  and sends every answer over the `BroadcastChannel` of that name; a tab holds the lock only
  while visible; without either browser feature a tab polls alone. Two visible tabs of one
  profile make one poll per period.
- **Q6.12 What an answer does.** Per named type: lists and totals on screen are re-read; a
  record on screen is re-read when its id is in `ids` or `partial` is true. A total is re-read
  at most once per 60 seconds per query; its own write is seen at once (`fresh` for 5 seconds
  after `useRecordChanges` settles). `all` or `reset`: everything on screen. A hidden tab marks
  its queries old and re-reads on return. `me.get` is re-read when a version in the answer
  differs from the one held, and every 300 seconds. `useFeedSubject(subject, onChange)` and
  `onFeed(listener)` are exported from `@erp/runtime`. `packages/blocks/src/hooks.ts` is unchanged.
- **Q6.13 Isolation and permissions hold.** Every K1 case of design 5.1 exists and passes; the
  K2 matrix has `changes.since`.
- **Q6.14 Documents.** As listed in step T06AS12.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; `change_log`, `change_feed_epoch` and `changes.since` covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, `changes.since` included | `pnpm kpi:k2 --gate` |
| K4 upgrade under load | 0 failed requests | `pnpm kpi:k4 --gate` |
| KF1 freshness | a committed change is in the answer of the next poll that starts 1.5 s later, p99 | `pnpm kpi:feed --gate` |
| KF2 nothing skipped | 20,000 changes, 8 writers, 40 changes in transactions held 1 to 20 s, 50 pollers: 0 missed, 0 twice | `pnpm kpi:feed --gate` |
| KF3 idle poll | 1,000 polls with nothing new: 0 statements on the tenant database, 0 writes | `pnpm kpi:feed --gate` |
| KF4 large import | a poll over 50,000 new rows answers in at most 150 ms at p95 | `pnpm kpi:feed --gate` |
| KF5 shared totals | 500 equal requests in 10 s by 50 users with one rule: at most 3 computations; a user with another rule shares 0 | `pnpm kpi:feed --gate` |
| K3, K5 to K7 | not worse than `autobuild/kpi.json` at the start (K3: a write has two more inserts) | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| Browser suite | 100 % pass, none skipped; in `e2e/feed/live.spec.ts` a change shows within 20 s | `pnpm test:e2e` |

`pnpm kpi:feed` is `tools/kpi/feed.mjs`; it writes KF1 to KF5 into `autobuild/kpi.json` and
`docs/KPI_LOG.md` and is suite `kpi:feed` of `tools/accept/suites.json`.

## What changes for people using the app

Nothing until the key `changes.feed` is given to a plan or a tenant. Then a colleague's change
shows within about 15 seconds without a reload, dashboard figures within about a minute, and
lists re-read only when something of their type changed.

## Frozen clauses changed

Design section 6, rows T06A: `docs/contracts/tenancy.md` §1 (step T06AS01) and §5.1 with its
contract test under `packages/db/test/contract/` (T06AS02); `docs/contracts/permissions.md` §5.2
(T06AS04, both sentences; T06AS06 builds under the same wording). Each with `pnpm
contract:record`, its record line and its review.

## Out of scope

Server push; offline data (part 13); the bell of part 7 (the `subject` hook is delivered, not
wired); caching the session check; a signed cursor; request limits (T06C).

## Decisions taken by default

- The cursor is not signed (design 2.2).
- A memory answer does not renew the cursor; the database is asked at least every 300 seconds.
- `pollSeconds` can only lengthen the period.
- The poll is not counted as an API call.

## Step outline

Tier and effort are suggestions. Steps are in the order of what they depend on. Fable is used
only for the independent reviews of changes to isolation and permissions. No step is a design
step: the forks are decided in the design.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T06AS01 | The tables of the feed | build | `packages/db/migrations/tenant/0600_change_feed.sql`, extras, row factories, purge test, `packages/db/test/feed-roles.test.ts`, `tenancy.md` §1 with its record line. Proven by `pnpm db:migrate`, the test, `pnpm test:contract` | opus, high | fable, high (isolation: a table without row-level security, a `security definer` function) | Q6.1 |
| T06AS02 | The write path writes the log and the tick | build | `writeFeed` in `packages/db/src/write-path.ts`, `feed` on the event type, `packages/db/test/change-feed.test.ts` (rows per change, rollback), `tenancy.md` §5.1 and its contract test with their record lines. Proven by `pnpm test packages/db`, `pnpm test:contract` | opus, high | fable, high (isolation: the write path) | Q6.2 |
| T06AS03 | Reader, expiry, epoch | build | `packages/db/src/change-feed.ts` (`readChanges`, `readFeedHeads`, `expireFeed`, `tenantDatabaseIds`, `bumpFeedEpoch`), `packages/server/src/feed/expire-job.ts` in the `jobs` list, `tools/db/feed-reset.mjs` (`pnpm feed:reset`), the call in `tools/rehearse/restore.mjs`; tests: writers in any order with held transactions, expiry keeps 14 days, epoch. Proven by `pnpm test packages/db/test/change-feed.test.ts`, `pnpm test packages/server/test/feed` | opus, high | opus, high | Q6.3, Q6.4, Q6.5 |
| T06AS04 | `changes.since` from the database | build | `packages/api-contract/src/contract/changes.ts`, feature key, `packages/server/src/feed/cursor.ts` and `since.ts` (reset rules, filter through `getMany`, subjects, versions), `isolation-inputs/changes.ts`, matrix row, `permissions.md` §5.2 with its record line. Proven by `pnpm test packages/server/test/feed`, `pnpm test:contract`, `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions: what the feed tells a caller) | Q6.6, Q6.7 |
| T06AS05 | Answers from memory | build | `packages/server/src/feed/heads.ts`, the memory path in `since.ts`, the usage exemption, `FEED_POLL_SECONDS` in `.env.example`; tests: no tenant statement on an idle poll, restart, horizon going back, the 300-second rule. Proven by `pnpm test packages/server/test/feed`, `pnpm check` | opus, high | opus, high | Q6.8 |
| T06AS06 | Totals in memory | build | `packages/records/src/store/totals-memory.ts`, the key in `store/totals.ts`, the option of `createRecordStore`, the wiring in `packages/server/src/context.ts`, `fresh` on `records.totals`, `packages/records/test/totals-memory.test.ts`. Proven by `pnpm test packages/records`, `pnpm test packages/server/test/feed` | opus, high | fable, high (permissions: totals shared between callers) | Q6.9 |
| T06AS07 | The poller in the runtime | build | `packages/runtime/src/data/feed.ts` (timing, back-off, answer rules, `useFeedSubject`, `onFeed`), `cache.ts`, `RuntimeDataProvider.tsx`, `packages/runtime/test/feed.test.ts` with fake timers. Proven by `pnpm test packages/runtime` | opus, high | opus, medium | Q6.10, Q6.12 |
| T06AS08 | One poller for all tabs, and the shell | build | Lock and channel in `feed.ts`, `apps/client/src/views/shell.tsx`, `e2e/feed/live.spec.ts` (two users, two tabs). Proven by `pnpm test packages/runtime`, `pnpm test:e2e` | opus, medium | none | Q6.11, Q6.12 |
| T06AS09 | Isolation hardening | harden | Every case of design 5.1 in `packages/server/test/isolation/`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k1:selftest` | opus, high | opus, high | Q6.13 |
| T06AS10 | Measurements | build | `tools/kpi/feed.mjs` (`pnpm kpi:feed`, suite `kpi:feed`): a synthetic tenant with pollers, writers, a 50,000-row burst and held transactions. Proven by `pnpm kpi:feed --gate`, `pnpm kpi:k4 --gate` | opus, medium | none | KF1 to KF5 |
| T06AS11 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:feed --strict`, then `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | all |
| T06AS12 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (the feed), `docs/RUNBOOK.md` (`pnpm feed:reset` after a restore or failover; `FEED_POLL_SECONDS`), `docs/HOWTO.md` (how to send a subject), `docs/HUMAN_TODO.md` (design section 8, row T06A), `docs/BUILD_REPORT.md`, the sentence for the copy rule in `CLAUDE.md` (design section 6) | sonnet, high | none | Q6.14 |

Order and dependencies: T06AS02 needs T06AS01; T06AS03 needs T06AS02; T06AS04 needs T06AS03;
T06AS05 needs T06AS04; T06AS06 needs T06AS05 (the tenant's head). T06AS07 needs T06AS04 and may
run beside T06AS05 and T06AS06; T06AS08 needs T06AS07. T06AS09 and T06AS10 come after every
build step.

Later tracks: T13A and TS6 need this track (design 10.2, 10.4). Files where another track of
part 6 also adds lines: design 10.7.
