STATUS: DONE

# TS7AS03: Roles check, standby:init and standbySync on two private clusters

New files: `tools/standby/roles.mjs` (`checkRoles`, `missingItems`, `runCheck`, `pnpm standby:check`),
`tools/standby/setup.mjs` (`standbyInit`, guard, fence, `runInit`, `pnpm standby:init`),
`tools/standby/sync.mjs` (`standbySync` with `syncTables`, `syncParts`, `syncSequences`, the publication
helpers). Tests: `tools/standby/test/roles.test.ts` (fast), `setup.slow.test.ts`, `sync.slow.test.ts`, and
new cases in `no-leak.test.ts`.

## Done when

- `pnpm verify` exits 0: run once at the end in the background (`pnpm verify > .tmp/verify.log`), waiting
  with sleeps of at most 9 minutes. Tail: `Test Files 931 passed | 17 skipped (948)`, `verify: pnpm test ok
  in 977.2 s`, `verify: ok in 977.3 s`, exit 0. 977 s is near the 1,000 s limit, but this step adds almost
  nothing to it (see below). Afterwards I ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`:
  `deleted 25, failed 0`.
- `pnpm test tools/standby/test` passes: `Test Files 5 passed (5)`, `Tests 70 passed (70)`. The TS7AS01 and
  TS7AS02 tests were not changed; `no-leak.test.ts` only gained cases at its end and one header line.
  Durations from `.tmp/verify/vitest.json`: no-leak.test.ts 0.03 s, roles.test.ts 0.01 s, so the fast
  tests add well under 1 s to verify.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/setup.slow.test.ts tools/standby/test/sync.slow.test.ts`
  passes: `Test Files 2 passed (2)`, `Tests 11 passed (11)`. This was before I added the swapped-URL guard
  case. I then ran each file alone: setup `Tests 8 passed (8)`, wall 11.6 s; sync `Tests 4 passed (4)`,
  wall 7.0 s. After the runs, `pgrep -fa '[.]tmp/standby/'` printed nothing and `.tmp/standby` was empty.
- `pnpm standby:check` and `pnpm standby:init` are in `package.json` as `tsx tools/standby/roles.mjs` and
  `tsx tools/standby/setup.mjs`. Run with no standby configured, `pnpm standby:check` printed
  `standby:check: no standby is configured (STANDBY_URLS is empty)` and exited 1.
- `docs/DECISIONS.md` has the reuse lines and the PostgreSQL 16 findings: new `TS7AS03` lines at its end.
  - Reuse: `checkOptions`, the cleaner in `secrets.mjs`, `tableDigests`/`tableCounts`, `standbyTables`,
    `checkPublishable`, `waitFor`, `loadStandbyConfig`.
  - Findings: the rules for a non-superuser subscription owner, `password_required=false` refused with
    42501, applying needs BYPASSRLS, `disable_on_error`, the copy under forced row security, routing into
    the standby's parts, who can read `subconninfo`, and TRUNCATE (from the documentation, not tested).

What the tests prove:
- **`roles.test.ts`:**
  - From given rows, the message lists every missing attribute by pair, side and role.
  - A role that does not exist is reported once.
  - It also covers the guard's decision, the command line and pair selection.
- **`setup.slow.test.ts`**, on a pair seeded on the primary with a tenant, a member (`tenant.user_roles`),
  25 `tenant.records` rows and 20 `tenant.records_v2` rows across 4 tenants:
  - `standby:check` names `REPLICATION`, `member of pg_signal_backend` and `member of pg_monitor` after they
    are removed with `query()`, and says `standby:check ok main` when they are back.
  - `init` refuses when `CREATE on the database` is missing.
  - A standby holding a `platform.tenants` row is refused and both sides are unchanged (state, database
    ACL, subscriptions, publications, slots, digests of every table). A standby holding a `tenant.user_roles`
    row is refused the same way.
  - A primary whose role is `standby` (swapped URLs) is refused.
  - After `init`, `tableDigests` are equal on both sides for every listed table, and the v2 rows sit in
    several parts on the standby.
  - The state rows, the `beat()` grant, the publication's owner and `pubviaroot`, and the subscription's
    owner and options are as specified. A new row streams to the standby.
  - erp_client, erp_admin and erp_dispatch get `42501` when connecting to the standby; they still reach the
    primary. erp_migrator, erp_replicator and erp_backup connect.
  - A second `init` changes nothing: same snapshot, same `changed_at`, and a row written on the standby
    stays.
  - The PostgreSQL 16 rules case passes.
  - `--rebuild` makes a new subscription, the row written on the standby is gone, digests are equal, and
    there is one slot.
- **`sync.slow.test.ts`:**
  - A range-partitioned parent made on both sides as erp_migrator is published by a sync and its 30 rows
    are copied.
  - A part made on the primary, with its row security and policy, appears on the standby, and a row
    streams into it. A dropped part disappears there. The 32 hash parts of `records_v2` are untouched.
  - A sequence the primary set to 5000 is at least 5000 on the standby. A standby sequence that is further
    ahead is left alone.
  - A keyless table stops the sync before the publication changes.
  - A sync with nothing to do returns four empty lists.
- **`no-leak.test.ts`:** `standby:check` and `standby:init` (several argument sets) run against
  unreachable URLs carrying the marker password. They print why they stopped and nothing of the marker or
  any `postgres://` text. Bad options exit 2.

## Deviations

- **Order of `standbySync`:** tables, then parts, then the refresh, then sequences, instead of design 2.5's
  parts, tables, sequences. A newly published partitioned parent then gets its parts in the same pass, and
  the refresh's copy finds them. The refresh runs only when tables were added. In a DECISIONS line.
- **Order of `standby:init`:** the standby's changes run in one transaction first: it re-reads its role
  with `for update`, then sets role `standby`, the fence and the truncate. The primary's changes come after:
  role `primary` and `EXECUTE` on `beat()`. This way a refusal or failure leaves the primary unmarked.
  Everything else follows design 2.9's order.
- **Additions beyond the brief:**
  - `init` also refuses a primary whose role is `standby`, a standby that belongs to another pair, and a
    leftover slot that is in use or cannot be dropped.
  - `init` checks `checkPublishable` (design 2.2) before any pair changes.
  - The fence revokes `CONNECT` from every non-allowed holder, not only `public`, and checks that no
    application role can still connect.
  - Mirrored parts copy the primary part's row security and policies.
  - `standbySync` refuses a pair without its publication or subscription (`NOT_SET_UP`).
- **Names:** the subscription and slot are `erp_standby_<name>` with `-` written as `_`, because slot names
  allow only `[a-z0-9_]`.
- **Messages:** a role that does not exist is one item, `does not exist`. A side that cannot be reached is
  one item naming the side, with the cleaned reason.
- **Second `init` on a streaming pair:** it changes nothing, then waits read-only until every table is
  copied. So running `init` again resumes the wait of an `init` that timed out (default 6 h).
- **For the reviewer:** members of `pg_read_all_data` can read `pg_subscription.subconninfo` on the
  standby. That includes erp_backup, so erp_backup could read the stored source URL. The application roles
  cannot. The test pins this, and DECISIONS records it.
- No frozen file was touched. `pg-local.mjs`, `tables.mjs`, `config.mjs` and `secrets.mjs` are unchanged.

## Skipped

- None. Every check ran on the installed PostgreSQL 16 through private clusters. A check against hosted
  databases is TS7AS's rehearsal and the owner work of design section 8. This step adds no
  `docs/HUMAN_TODO.md` entry.

## UI deferred

- None. The step builds commands only.

## Rule 14 search

- None. The step is platform glue around PostgreSQL's own statements; it reuses the repository's helpers
  listed in DECISIONS.
