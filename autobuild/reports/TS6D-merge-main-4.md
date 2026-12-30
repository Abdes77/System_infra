STATUS: BLOCKED

Verify: exit 0
Verify time: 2448 s

`Test Files 2725 passed | 34 skipped (2759)`, `Tests 116965 passed | 63 skipped (117028)`; the first and only full run, no known red
came up. **The one thing open is `pnpm kpi:k1 --gate`**: it was not started because the account parks at 15:05 UTC. The status is
BLOCKED for that alone; after a green K1 it is DONE. After the verify only this report was written.

Merge of `origin/main` fd342940e (last merge b069e2035) into `claude/final-build-ts6d-e`. Nothing is committed: the tree is
staged and `.git/MERGE_HEAD` stands. All 22 conflicts are resolved; `pnpm typecheck`, `pnpm lint` and `pnpm check` exit 0.

## Conflicts

| File | Resolved |
| --- | --- |
| `autobuild/FABLE_OWED.md` | both sides, main's first; the two TS6D lines stand at the end of the file |
| `autobuild/kpi.json` | main's readings; no KPI measured |
| `docs/ARCHITECTURE.md` | both sections: "Nothing half done while a workspace moves", then main's on TS6C. Added: a paragraph on a move and a database that sleeps, two sentences on a waiting automatic deletion |
| `docs/DECISIONS.md` | main's sections, then this track's section last |
| `docs/THREAT_MODEL.md` | the row CF-TS6D-1 and main's six CF-TS6C rows |
| `docs/contracts/tenancy.md` | section 3: main's `database_touch` and `dispatch_endpoint`, then the three functions of moves |
| `packages/db/src/contract.ts`, `platform-api.ts` | both sides' functions |
| `packages/i18n/locales/en.json`, `ar-XB.json` | main's keys and our `hosting`; the pseudo locale by `pnpm i18n:test-language` |
| `packages/i18n/src/init.ts`, `test/i18n.test.ts` | main's four namespaces, then `hosting` |
| `lifecycle/delete.ts` | main's `mayDelete`, `beginRemoval` and the line decide; our wait for a move stands in `check` after `no_store`, and at the start of each later slice. `deleteTenant` deletes `tenant_moves` under main's `lockTenant` |
| `procedures/members.ts` | main's `room`, asked where the invitation is written; our `assertTenantWritable` right before `inviteMember` |
| `sso/membership.ts` | `assertTenantWritable` first, then main's `seats` |
| `billing-stage/matrix.test.ts`, `isolation-inputs/platform-api.ts`, `client-functions.test.ts`, `isolation/platform-api.test.ts` | both sides' entries and cases |
| `tools/contract-frozen.json` | main's, then `pnpm contract:record` |
| `tools/db/ensure.mjs` | main's throw-away settings and our look for the two rights of `erp_migrator` |
| `tools/db/prune-test-tenants.mjs` | main's early end when no tenant is past the cutoffs, and our `loadDelete` |

`pnpm-lock.yaml`: `pnpm install` left main's. `findings.mjs --report --write` changed nothing.

## Silent merges corrected

- **An automatic deletion that waits for a move.** Main holds a waiting automatic deletion when its key is switched off, and
  relies on one past the line being `running`. Ours waits `queued`, so a half removed tenant would have been held for ever.
  `keyLostSql` leaves out a deletion that has begun. `DELETION_BEGUN_SQL` is now the function `deletionBegunSql(alias)`.
- **The hourly part** cancelled such a deletion of a reopened tenant without its cleanup. It now leaves a lease, so the
  tick runs the cleanup, and never cancels past the line. Three new cases in `lifecycle/line.test.ts`.
- **`openOperations`** counted a paused automatic deletion as open. Main decided for a restore that it refuses nothing; so here.
- **`tools/db/prune-load.test.ts`** (ours) expected the lock to be asked for with nothing to delete, which main's early
  end no longer does. It plants a tenant past the cutoffs; its assertions stay, and `left` is looked at too.

Read without a finding: `tenant-db.ts`, `tenant-tables.ts`, `registry.ts`, `queue.ts`, `archive-drop.ts`, `index.ts`,
`jobs/src/{run,drain,sleep,schedules}.ts`, `cron.ts`, `auth/{instance,signin-hooks}.ts`, `restore/{engine,outside}.ts`,
`procedures/{delete,lifecycle,jobs}.ts`, `tools/db/{setup,databases}.mjs`. Read in part only: `jobs/src/{lane,dispatch}.ts`,
`restore/{swap,replay,count,roles,point}.ts`. Not read: `jobs/src/worker.ts`, `restore/versions.ts`.

## The points

- **(a) Sleep and activity.** Two faults, both repaired.
  - A sleeping dedicated target has no heartbeat, so it would have been refused `target_not_served`. `isServed` now also asks
    `databaseAsleep` of `@erp/jobs`, handed in by `pnpm db:move` (`MoveDeps.databaseAsleep`). Case in `runner.test.ts`.
  - Nothing woke the target after a switch when the tenant had no open event, because `rebuildPointers` then writes nothing, and
    the size measured before the copy stayed. The switch sets `touched_at` of a dedicated target in the transaction of the
    route. Case in `switch.test.ts`. `pnpm db:move` also waits for its last touches before it exits.
  - By reading: the engine opens its own connections and sends no touch, so a copy is no activity. The notice sweep writes to the
    tenant and wakes its database, which it needs for the mail. The watch reads the platform only, until it works on a move.
- **(b) Capacity.** One rule, unchanged: `target_full` reads `accepts_new`, which main's hourly look sets at 90 %, and
  `max_tenants`. Main's look does not count tenants on their way; `target_full` does.
- **(c) Lanes and drain.** No change needed, by reading and by the tests of `packages/jobs`: `runJob` compares the queue's database
  with the route, which holds for lanes and drain; main's schedules leave out a tenant that has moved; a staff retry writes its
  pointer in the tenant's present database.
- **(d) Lock order.** The switch already updates the tenant's row before `tenant_moves`. `scheduleTenantMove` now locks that row
  in its insert (`for no key update`), so a closing under way is waited for and seen. Case in `schedule.test.ts`. `tenant-lock.ts`
  names `tenant_moves`. The four advisory locks are taken by the runner and the owner tools before that row.
- **(e) `account`.** `defineJob` has no such field at fd342940e, and this track defines no job in product code.

## New tables

| Table | Policy | Why |
| --- | --- | --- |
| `tenant.tax_entity_settings` | `whole` | one row per legal entity |
| `tenant.tax_registrations` | `whole` | one row per legal entity and place; can be deleted. No limit in the code was found |
| `tenant.tax_vat_checks` | `append` by `id` | evidence; no app role may change or remove a row |

Main brings no new online step.

## Record lines

- Merge line df6e8183… for `docs/contracts/tenancy.md`, of 5f42a7a9… (ours) and 164b3f1a… (main).
- The line of 5f42a7a9… is a change line now, with `TS6DS01b.review.md`: main's merge line 8582b69c… names the same parent
  3c8c2417…, and a hash can be a merge parent once.
- Nine lines `TS6D merge of fd342940e: …`, the first of them for the contract.
- `node tools/checks/frozen.mjs`: ok. With `--reviewed` it names three merge lines (12434, 13003, 13396) without a merge commit,
  because this merge is not committed. Run it again after the commit.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | ok |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | 0, 0, and 1 for `frozen` only; after the record line all three 0 inside the full verify |
| tests of what was touched (`copy`, `generated`, `registry`, `write-path`, `jobs`, `tools/db`, `hosting`, `lifecycle`, `export-delete`, two isolation files, i18n, billing matrix) | exit 0, 115 files passed and 1 skipped, 2,706 tests passed and 7 skipped |
| `pnpm kpi:k1 --gate` | **not run** (the account parks) |

## Briefs that no longer match

No brief was changed.

- **11a**: `STAFF_PERMISSIONS` has 29 names, not 27; `databases.read` is still missing. `tenant-lock.ts` is there. `scheduleTenantMove`
  locks the tenant's row itself, in its insert: the lock on the target's row in `platform.databases` comes after `lockTenant`, never before it.
- **11b**: `reopened` no longer exists: `mayDelete` and `beginRemoval` decide, and `restore_open` is asked in `mayDelete`, before
  `no_store`. `DELETION_BEGUN_SQL` is `deletionBegunSql(alias)`. The point on `auto.ts` is done, with another answer than the brief's: before
  the line it is cancelled with its cleanup, past it never. The lock in the insert exists; the one before `moveProblems` does not.
  `checkRestoreGuards` is at line 308 of `replay.ts` and called at 568 of `engine.ts`; a run is inserted at 456; `lockBeforeSwap` is
  at 407 and called at 491 of `swap.ts`.
- **11c**: the rule count is at line 375 of `alert-rules.test.ts` and is 14, so two more make 16. Main has `database_last_open`
  beside the planned `database_capacity`, and `src/databases/` exists.
- **11d**: `deletionsOf` in `archive-drop.ts` leaves out paused deletions; `WAITS` still lacks `move`.
- **12, 13a, 13b, 14**: the repair of T20B-F17 is in the code (`utcText`, `afterSql`), though `autobuild/FINDINGS.md` still calls it
  open; the notes "until the keeper has repaired it" can go. The rows of `world.ts` from line 1060 on are now from about 1071 on.
- **13a**: names and paths match. **13c**: matches.
- **14**: a pool that ends now gives a transaction its own limit, at least 5 s (`endPool`), so look at TS6A-F3 again. New to look at:
  a target or source that sleeps, `MoveDeps.databaseAsleep`.
- **15**: matches.
- **16**: "Add a tenant table" is at line 1190 of `docs/HOWTO.md`, the case of `swap.test.ts` at 807. A registry database is served by its
  sealed `dispatch` credential too, so `DISPATCH_TENANT_DATABASE_URL_<ID>` is no longer the only way. The runbook has "A dedicated
  database is asleep"; "Move a tenant" should point to it.

## Findings

- After a cleaning the size of a dedicated source stays the old one until something writes there: main measures only what was touched.
  Nothing is decided by it.
- Five places of main use `URL.canParse` (`webhooks.ts`, `sso/connections.ts`, `sso/fetch.ts` twice, `pacing.ts`); none is this track's.

## Not verified

- `pnpm kpi:k1 --gate`, and `frozen.mjs --reviewed` on the commit.
- No browser suite, no slow or replica test, no acceptance suite, no hosted database.
- No test runs a real worker that sleeps on the target through a switch: the wake is proven by `touched_at` and main's own tests.
- The default `databaseAsleep` of `pnpm db:move` runs in no test of this merge; the cases hand in their own.
- The independent review of this merge is still to come.
