STATUS: DONE

# T11F closing repairs (A to G), on HEAD `fd9b8a0c5`

Nothing committed. The tests were written first and run against the old code: 31 cases failed
(named below), and pass now. No frozen file, contract, grant, migration, limit or timeout changed.

## A. No ops store: the deletion ends before anything irreversible

`lifecycle/delete.ts`: `check` asks for the store before Stripe (and before the restore and export
checks), after the wait for the notice. `objects` and `purge` ask again before they remove
anything, for a store that goes away between two slices. `auto.ts` and `notice.ts` are unchanged.

- Fails without it: `export-delete/delete-cancels.test.ts` "cancels nothing and removes nothing
  without an ops store, and a second run deletes" (the subscription at the Stripe stand-in was
  `canceled`); `lifecycle/delete.test.ts` "removes no object and no row when the ops store is gone
  at phase objects" and "... at phase purge" (rows were gone).
- Proof that the automatic deletion goes on, three cases in `lifecycle/auto.test.ts`: "goes on by
  itself once a store exists" (notice day and deletion day pass without a store; then one mail, day
  7 days ahead; still there 1 ms before, deleted on it); "deletes no tenant without its notice when
  the store went away before the notice was sent"; "ends no_store on its day when the store went
  away after the notice, then is announced anew". These three **passed on the old code too**: the
  behaviour came with the last review, they are its proof, not a red test of a new change.
- In the third case the customer gets a second notice, with a new day (the first day was missed).

## B. Staff read that the storage is missing

- Overview tab: the existing error lines show `admin.export.refused.no_store` and
  `admin.delete.refused.no_store` (`en.json`, and `ar-XB.json` by `pnpm i18n:test-language`). For an
  export the code comes in `fields` of `export_failed`, or as the `reason` of the link. No layout,
  procedure or contract change.
- An operation the tick runs reaches staff as the alert `lifecycle_failed` (Operations and the
  mail): its text now explains `no_store`, as `rollout_paused` explains its reasons. That catalog
  has English only.
- Fails without it: `apps/admin/test/overview-refusals.test.tsx` (new, both languages; 6 of its 10
  cases, the other 4 prove the general text stays) and `lifecycle/alert-rules.test.ts`
  "lifecycle_failed: ...".

## C. The tenant's status is read again

`reopened()` runs at the start of each slice of `retain`, and in `objects` before it removes
anything: not closed ends `cancelled` `not_closed`. Beyond the brief: an automatic deletion also
ends when the tenant was closed again since, as its `check` already does.

- Fails without it: `lifecycle/delete.test.ts` "stops as not_closed when the tenant is reopened
  before phase retain" and "... objects", and "stops an automatic deletion whose tenant was reopened
  and closed again meanwhile".

**What a reopened tenant has lost:** its Stripe subscriptions (cancelled in `check`; it needs a new
one). Stopped in `retain` or before `objects` began: nothing else. Only when a slice stopped in the
middle of `objects`: some or all uploaded files and its export files; the `file_objects` rows stay
and then name missing files. No row is lost. Audit files already written stay registered until they
expire. From `purge` on the deletion goes to its end (also in `docs/RUNBOOK.md`).

## D. `staffTenantDb` refuses a tenant whose deletion runs

`CONFLICT` `deletion_running`, before the log row, on every call. `deletionRunning` moved from
`lifecycle/export.ts` to `lifecycle/operations.ts`, so one query serves the export and this. Every
staff contract has `CONFLICT` with a free `reason`. `upgrades.plan`, `upgrades.apply` and
`rollouts.rollback` answer their generic code for that tenant and go on with the others.

- Fails without it: `tenant-access/logged.test.ts` "while the deletion of the tenant runs": 16 of
  the 17 procedures (`tenants.export` already refused). Also there: a `queued` deletion refuses
  nothing, and the query can use the index of the open operations.
- The runners use `getTenantDb` and are untouched (every deletion and export test). The link to a
  file of a deleted tenant: the existing case "links a retained file of a deleted tenant ...".

## E. `expires_at` follows the years staff set meanwhile

`correctExpiry` (`lifecycle/retained.ts`) runs after each registration of the deletion, also in its
cleanup; `archive.ts` uses it in place of its own lines. Without a retention row it changes nothing,
so a file registered after its tenant is gone keeps its years.

- Fails without it: `lifecycle/delete.test.ts` "keeps each file for the years staff set while the
  deletion ran" and "cleans up after a stop ..." (one added expectation).

## F and G

`docs/RUNBOOK.md` release section item 8, with the link; its deletion section and
`docs/ARCHITECTURE.md` follow A, C, D and E. `autobuild/FABLE_OWED.md`: the five rows.
`autobuild/FINDINGS.md`: T11F-close-4 (the DELETE right was confirmed on the database: it comes
from the default privileges of migration 0001). `docs/DECISIONS.md`: five lines at the end.

## Commands, after the last code change

| Command | Result |
| --- | --- |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 each |
| `ERP_SLOW_TESTS=1 pnpm test packages/server-admin/test/lifecycle packages/db/test/lifecycle packages/server-admin/test/tenant-access packages/server-admin/test/export-delete` | exit 0: 26 files, 271 tests |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 3,043 cases, tables 106 of 106, procedures 250 of 250, jobs 54 of 54 |
| `pnpm verify`, first run | **exit 1** after 2,535 s: 3 failed, 76,295 passed |
| the two files of those failures, alone | exit 0: 52 tests |
| `pnpm verify`, second run, same tree | exit 0 after 2,120 s: 76,298 passed, 50 skipped |

The three failures of the first run are in packages this work does not touch:

- `packages/db/test/registry/sealed-path.test.ts` 5b expects that the owner run makes no new dated
  part; the run crossed midnight UTC, and it made the part of the new last day (2027-02-07). It
  will fail in any run that crosses midnight between the migrations and this file.
- `packages/blocks/test/chat/markup.test.ts`, two cases of "answer text: linear time": 13.87 ms
  against 13.75 and 16.61 ms against 16.22, a time ratio on a loaded machine.

`pnpm test:e2e` was not run, as asked. No test process is left.

Deviations: the second condition in C; the extra store checks in `objects` and `purge` in A; the
alert text in B; `archive.ts` uses the shared `correctExpiry`.

## What a reviewer should look at

1. The order in `check`, and that `objects` looks at the tenant and the store before `removeTenant`.
   A reopening in the moment between that look and the removal is not seen (no lock is held).
2. D is a look before the write, across two databases: a staff row begun just before the deletion
   is claimed can still commit after it. The tail keeps it unless the deletion got through to the
   end of its tail in that time.
3. E, as in the archive before: a `setRetention` whose transaction is open exactly while a file is
   registered and read again can be missed. Not closed here; a lock on the tenant's row would.
4. Seen, not changed: the text `admin.delete.description` still says that nothing is cancelled at
   Stripe; the deletion has cancelled the subscriptions since T06BS10.
