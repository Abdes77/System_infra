# TS6D merge of main: independent review

Merges d4f866e5f (main 60cd040ec) and 409fdc142 (main b069e2035) into `claude/final-build-ts6d-e`, read without
the builder's reports first. Those were read afterwards and their claims checked where this report says so.

## Verdict

Both merges are right. No meaning of either side is lost, no assertion, limit, exemption or frozen clause is
weakened, and no row of a tenant can be lost, shown or deleted through what the merges changed. One test was
added (finding 1). Nothing else in the tree was changed. Nothing is committed.

Verify: exit 0

`pnpm verify`, one full run after the last change: started 00:05:01 UTC, ended 00:47:18 UTC on 25 December 2026,
2,537.3 s. `Test Files 2389 passed | 34 skipped (2423)`, `Tests 97429 passed | 63 skipped (97492)`, no failed
test; typecheck 23.1 s, lint 19.3 s, check 70.4 s, all ok inside it. After it:
`node tools/checks/frozen.mjs --reviewed` printed `frozen ok: 54 frozen files match the manifest and are reviewed`,
and `ps -ef | grep -c "[v]itest"` printed 0. No timing test was red, so none was run alone.

## How it was read

- `git show --remerge-diff` of both merges, in full for `packages`, `tools`, `docs/contracts`.
- Both merge bases of the first merge are b97228fce and b230194b2 (the older T11F this branch had merged), so the
  files of T11F were merged three ways against T11F's older form.
- For each file both sides changed: the lines this track added or removed before the merge against the lines the
  merged tree adds to or removes from main. They are the same set for every file but the ones the builder
  resolved by hand, which were read line by line (`lifecycle/{delete,export,branch,operations}.ts`,
  `procedures/export.ts`, `copy/policies.ts`, the tests below).
- The other way round: every line this track had written that the merged tree no longer holds. All of them are
  the resolutions named below; the second merge dropped none.
- Files the merge left equal to main (everything outside the 110 files of `git diff 60cd040ec d4f866e5f`) were
  read where main's new code meets a move: `purge.ts`, `dated-parts.ts`, `archive-drop.ts`, `change-feed.ts`,
  `queue.ts`, `command-log.ts`, `tenant-access.ts`, `lifecycle/{auto,archive,retained,tick}.ts`,
  `procedures/{delete,lifecycle}.ts`, the 17 new tenant migrations, the stored totals of `packages/records`.

## Per point

**1. Meaning lost, weakened tests.** None.

- `packages/db/src`: `contract.ts` and `platform-api.ts` hold both sides' functions. `snapshot.ts`: main's
  `JSON_TYPES` and this track's `snapshotTenantDb(tenantId, databaseId, override)`; `databaseIdOf` is rightly
  not imported. `tenant-db.ts`, `online.ts` (refusal during a move and main's `saveState`), `generated/apply.ts`
  (`movedAway`, `movingTenants`, both call sites), `logs-switch.ts`, `tenant-tables.ts`: this track's lines
  unchanged on main's text. `copy/` is unchanged but `policies.ts`. `migrate.ts`, `purge.ts` are main's.
- `lifecycle/delete.ts`: main's `no_store`, `reopened` (in `retain` and `objects`) and `correctExpiry` stand
  beside the wait for a move, `tablesToPurge` and the further tails. In `check` the order is notice, `no_store`,
  `restore_open`, move, export, Stripe; main's order with the move put in. At a later slice the look for a move
  (line 659) comes before `reopened`, so a tenant with an open move is never worked on.
- `lifecycle/export.ts`, `branch.ts`: main's `sourceOf` decides branch or live; the database id in the state,
  the wait after a switch, no reuse of a dead holder's branch and the look after the branch is ready all stand.
- `lifecycle/operations.ts`: one `deletionRunning`, with this track's meaning (point 4).
- `procedures/export.ts` is main's final form; it writes the tenant's log row before the operation exists, which
  is what this track's dropped comment and entries said.
- `packages/server`: `cron.ts`, `emails/` hold both sides. `packages/jobs` is main's; this track changed nothing
  there.
- Tests: no assertion was removed or loosened. What changed in tests of either side: `snapshotTenantDb` calls
  with a database id; `branch.test.ts` expects the database id in a live state; `beside-move.test.ts` names
  `NEON_PROJECT_ID_B` (main's rule: `NEON_PROJECT_ID` is `main`'s alone); `bulk` and `purge` take the tables
  that are not copied from the policies (two more tables are covered, not fewer); `policies.test.ts` leaves out
  the schemas of `PER_TEST_SCHEMAS`, each a name pattern no migration may make; `logged.test.ts` is main's
  file with `emptyTenant` in `DIRECT` and `OPENER`. `generated.test.ts`: `horizonPassed` moved from a case to the
  file's hook, whose 60 s limit was there before; the case keeps its 5 s and every assertion, and a horizon
  read earlier makes the round read more, not less. `tenant-rows.ts`: `experiment_units.seen_at` is the time of
  now, as the writer gives it.
- Isolation inputs (`isolation-inputs/platform-api.ts`, `client-functions.test.ts`, `client-role.extras.json`):
  both sides' entries, none dropped.
- No conflict marker is left in the tree.

**2. Move policies of the 25 tables.** Right. Counted: 10 `append`, 13 `whole`, 2 `skip`.

- What makes a move right is the verification of the window, not a policy: `verifyAndRepair` compares every
  row of every copied table by bucket sums, copies again what differs, and `window.ts` goes to `switching` only
  when it answers `ok` (line 209 to 220). A repair deletes and writes in `writeTenant`, in replica mode: no
  trigger, no foreign key and no cascade fires, so the guards of `tenant.experiments` and
  `tenant.experiment_events` and the cascade of `ai_proposals` cannot refuse a copy or remove rows of a table
  that was already compared. No trigger of the migrations is `enable always`.
- So a wrong `since` or `open` can only make the window longer. They were read against the writers all the
  same: `directory_users`, `directory_groups` (every write sets `updated_at`), `sso_identities`, `schedule_offers`
  (a renewal sets `expires_at`, which lies ahead), `experiment_events` (insert only), `ai_proposals` (stays
  `proposed` with `decided_at` set until the last decision: `open` catches it), `webhook_deliveries` (every end
  sets `finished_at`; a delivery tried again is `queued`, so `open`), `assistant_files`, `schedule_holds` (the
  calendar sync sets no time: the new `open` is right, with six cases).
- What a round misses, as the builder says, and it is so: the emptied `lines` of an assistant's file, members of
  a directory group left by a deleted user, deleted rows of `append` tables. One more of the same kind:
  `experiment_units` is read by `seen_at`, which the caller gives (`tenant-units.ts`); a unit noted later than it
  was seen is missed by a round. All are found and repaired by the verification before the switch.
- The skips are true. `totals_rollup_rows` and `totals_rollup_members` are derived from the records. The
  definitions (`totals_rollups`, `whole`) arrive with the epoch of before, the switch writes the source's epoch
  plus one, and `rollupsOf` (`packages/records/src/store/rollup/directory.ts`) trusts a rollup only at the
  tenant's present epoch; `rebuildReasonOf` answers `epoch` and the upkeep builds it anew. Until then a total is
  computed over the records. The case in `switch.test.ts` holds `live|1|0|0`.
- Nothing is left behind: `emptyTenant` goes by `tenant_fn.purge_order()` of the emptied database, so the new
  tables are in it, the two skipped ones too (`purge.test.ts` seeds them).
- All 17 new tenant migrations: no sequence, no identity; generated columns only in the two skipped tables.
- The second merge brings no migration.

**3. Main's new code past `getTenantDb` or `hosting.enter`.** None that writes a tenant's rows.

- In `packages/*/src` and `apps/` main adds no raw connection to a tenant database. The direct users of a tenant
  pool are the ones this branch already had (`purge.ts`, `restore.ts`, `change-feed.ts`, `storage.ts`,
  `dated-parts.ts`, `logs-switch.ts`). Main's new jobs, SCIM, SSO, API keys, webhooks, the experiments part of the
  fleet tick and `staffTenantDb` open a tenant through `getTenantDb`, so `hosting.enter` refuses them in
  `read_only` (writes), `moved`, `incoming` and `restored`.
- No new online step, no new owner tool that writes tenant rows; nothing new calls `getTenantDb(…, 'migrator')`
  outside `tools/perf`.
- The purge of TS6DS07c: `copy/purge.ts` is byte for byte this track's. Each batch still holds the share lock on
  the tenant's platform row, the tenant's lock in the emptied database, and reads the route, the database's own
  id and the hosting state under them. Main changed none of what it rests on: no migration touches schema
  `hosting`, `platform.tenants.database_id` or `tenant_fn.purge_tenant_batch` (`1135_purge_batch.sql` is the same
  on both sides). It can still not touch the database the tenant lives in.
- The deletion's `purgeTenantBatch` goes by the route a process keeps for a minute; the deletion waits for an
  open move and two minutes after a switch, as before.

**4. `deletionRunning`, exports and archives beside a move.** Right.

- `DELETION_RUNNING_SQL` (`operations.ts:224`) counts a deletion that is `running`, or `queued` past `check`. Its
  three askers all get that: `staffTenantDb` (`tenant-access.ts:137` and `:160`), `tenants.export`, the export
  runner. Without the builder's correction main's copy (`running` only) would have let staff open a tenant
  whose deletion waits in `purge`. The planner still proves the partial index (main's plan test passes).
- `cancelOperation` and `lifecycle.setRetention` keep `not DELETION_BEGUN_SQL`.
- An export: unchanged in meaning; waits after a switch, begins again when the tenant moved, fails
  `deletion_running` for a deletion that has begun.
- Archives beside a move are not built yet (TS6DS11d). Until then it fails closed: `dropArchivedPartOn` counts
  the rows of every tenant in the part against `expected` and refuses `unexpected_rows`; main's final form did not
  change that count.

**5. K1.** `platform.tenant_moves` has an entry in `readFingerprint` (`world.ts:2421`) and no line in
`NOT_COMPARED`. That is the true and the stricter choice: `erp_client` can write the table through
`platform_api.tenant_move_notice_sent`. `whole.ts` is main's file, unchanged.

**6. JSON (order 432).** Nothing is encoded twice, nothing arrives as a JSON string.

- A move sends JSON only as `$n::text::json` or `$n::text::jsonb` and reads every copied column as `::text`;
  both forms store the same with the driver's own types and with `JSON_TYPES`. Its connections come from
  `connect` (`migrate.ts`, now with the types) and the reporting pool.
- Searched for a JSON parameter without the cast through `text` in `copy/`, `move-guard.ts`, `logs-switch.ts`,
  `server/src/hosting`, `tools/db`, `server-admin/src/{lifecycle,restore}` and the three procedures: the only
  ones are `online.ts` (a text, main's repair), `generated/apply.ts` (objects), `restore/swap.ts:138` (tenant pool,
  which always took a text as JSON) and `tools/db/databases.mjs` (an object). None passes a bare text that is
  meant as a JSON string.
- `DELETION_BEGUN_SQL` reads `cursor->>'phase'`: the tick writes the cursor as `$3::text::jsonb`, an object.
- `json-values.test.ts` is honest: a whole `runMove` on the runner's own connections, nine kinds of value by
  bulk copy, round and repair, and the types of `cursor` and `stats` after every turn.

**7. Record lines.** Right. `docs/contracts/tenancy.md` is main's text plus this track's three rows in §3 and
the sentence in §8, nothing else (the same lines as before the merge). Its hash 5f42a7a9… is in
`tools/contract-frozen.json` and has the merge line `5e60f544…, 3c8c2417…`. The line of 9a3f15bc… is a change
line with T11F's clauses and `T11FS01.review.md`, because main's 3551e7cf… names 6ace32de… as a parent too. Of
this branch's line for 8d39085f… main's wording stands (one hash, one line). The other three contract documents
are main's, with main's hashes. No file under `packages/*/test/contract` differs from either parent. The second
merge changes no frozen file. No line of `docs/DECISIONS.md` of either side is missing but those two.

## Findings

1. **Low, repaired.** The merge gave `staffTenantDb` this track's wider rule (a deletion that has begun and
   waits for a move), and no test held it there: `beside-move.test.ts` asks `deletionRunning` itself, and
   `logged.test.ts` only knew `running` and a bare `queued`. Added to
   `packages/server-admin/test/tenant-access/logged.test.ts` (lines 1255 to 1281): a staff request is refused
   `deletion_running`, unlogged and unopened, while a deletion waits `queued` in `retain`, `objects`, `purge` or
   `platform`, and goes on while it waits in `check`. Seen red first with main's rule in
   `DELETION_RUNNING_SQL` (4 failed, 200 instead of 409), then green; `operations.ts` was put back unchanged.
   No frozen file.
2. **Low, not repaired, for TS6DS11b.** `autoDeletions` step 2 (`packages/server-admin/src/lifecycle/auto.ts`
   lines 82 to 92) cancels a `queued` automatic deletion whose tenant is no longer closed, without
   `DELETION_BEGUN_SQL`. One that waits for a move in `purge` would end `cancelled` half-way, and without its
   cleanup, since its lease is null. It needs a tenant reopened by hand during the wait: no code sets
   `platform.tenants.status` back to `active`. It was the same on this branch before the merge, and what should
   happen then is a decision (main lets a deletion in `purge` run to its end), so it is not changed here.
3. **Note.** `tenant.experiment_units` (`policies.ts:215`): see point 2. Speed of the window only.

## Not verified

- No `*.slow.test.ts`, no browser suite, no `pnpm test:replica`, no KPI, no acceptance suite. Nothing ran
  against a hosted database.
- The builder's list "Briefs that no longer match" was not checked line by line. Checked and true: 11b
  (`reopened`, `no_store`, the shared `deletionRunning`), 11d (`unreachedArchiveRuns`), 12 (no tenant of
  `world.ts` has a row in `platform.tenant_moves`), 16 and 08b (stored totals after a move).
- That `totals.sync` builds a copied definition anew on the target is read from main's code and tests; no test
  runs a move and the upkeep together (the builder says the same; TS6DS10d).

## For the later briefs

- TS6DS11b: finding 2. And `tenants.delete` takes over any `queued` deletion, also one that has begun and
  waits; it then runs a slice at once, which waits again.
- TS6DS07e: `webhooks.deliver`, the calendar sync and `totals.sync` (a loop without an end) are the new jobs a
  refusal in the window must neither end nor double.
- TS6DS10d: the place for one case "move, then `totals.sync`, then the same totals".
- A new tenant table needs its entry in `MOVE_POLICIES`; a `skip` table of schema `tenant` is seeded in `bulk`
  and `purge` by itself now (`SKIPPED_TENANT_TABLES`).
