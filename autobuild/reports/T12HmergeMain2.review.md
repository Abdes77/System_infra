# Review of T12H's merge of main 5067f0a71

Approved

Merge commit 3f606898a7cc32155085019e99947404368138eb, parents b4efce431 (track) and 5067f0a71 (main), merge base
4cdcc8344. No finding of Medium or more. Read as text and with read-only queries on `erp_dev`, `erp_multi_a` and
`erp_multi_platform`. No test suite, migrate or setup was run, and no file but this one was changed. The whole
`pnpm verify` is not part of this review.

## Frozen contracts

| File | track | main | merged |
|---|---|---|---|
| `docs/contracts/tenancy.md` | a1dbd52a99a966257b5134893aedbdd9cf5c3c0628bc7faf8e587107000d31ee | 3c7bd47354d5fecbd0a1686aebb9c5d922d04e7055f4c0a6eadd195672dac9fe | ca5bd1b444f5ef7013f0997d870b0e60fa699e300a2d29d8c023570c7fa2bcb0 |
| `docs/contracts/configuration.md` | as the base | dcee9f62... | main's |
| `docs/contracts/permissions.md` | as the base | 5d1f92e1... | main's |
| `docs/contracts/records.md` | as the base | 51a0effa... | main's |
| `packages/config/test/contract/format.test.ts` | as the base | d2fe3521... | main's |
| `packages/server-admin/test/contract/templates.test.ts` | as the base | 36fe8df5... | main's |
| `packages/db/test/contract/platform-api.test.ts` | ccc76d5e... | as the base | the track's |

Only `docs/contracts/tenancy.md` was changed by both sides.

- **Text.** A three-way merge word by word, made anew from the merge base, has no conflict. It differs from the merged
  file in one place: §2.5, who may execute `tenant_fn.close_tenant_writes`, "the same two roles" where main says
  "`erp_admin`". Every clause of both sides is there.
- **That one change is right.** In both tenant databases asked, `close_tenant_writes` is executable by `erp_admin` and
  `erp_ops` and by no other application role. "No app role can undo it" holds: `hosting.set_state` is `erp_migrator`'s
  alone, and no app role holds a right on `hosting.tenants`.
- **§1.4 and §1.7 against the databases.** `erp_ops` holds what `erp_admin` holds: no difference on any table, and none on
  any function, of the tenant schemas. `period_locks`, `rt_invoice`, `rt_invoice_line` and `rt_invoice_tax` have no
  `DELETE`, `document_renders` no `UPDATE` or `DELETE`, for all three roles. On the platform side `erp_ops` may execute
  exactly the six functions of §1.7. In `erp_dev`, which holds both sides, it has no right on a table of `auth`, `staff`
  or `platform`. "Every database is in state A" holds for all local tenant databases.
- **Record lines.** `docs/DECISIONS.md:15804` names the right three hashes, and both parents have their own line
  (15244, 15623). Line 15805 names the clause (§2.5) and the reason. Line 15244 now lists §3, as finding 2 of the review
  before asked.
- **The check.** `node tools/checks/frozen.mjs`: exit 0, 54 files. With `--reviewed` it exits 1 here with 28 merge lines
  (4956 to 10936), all "no merge commit holds". This clone is shallow, which explains them; I did not fetch, so they are
  not proven here. It names none of 15244, 15623 and 15804, so this merge passes.

## Findings

1. **Low, for a later step (T12HS04a, T12HS04c).** `packages/server-admin/src/fleet/signin-rules.ts:72`, new on main:
   the rule `signin_rule_unmet` lists its databases with `tenantDatabaseIds({ role: 'admin' })`. Sequence: a database is
   in state B and this process has no `erp_admin` credential for it any more; `tenantDatabaseIds` leaves it out with one
   log line; the look ends with `todo` empty and `unread` false; `evaluate` answers `[]`, which means "none", and an open
   alert is resolved though nobody read that database. While the credential is still there the rule is honest: 42501 sets
   `unread` and the rule throws. It cannot happen today, as every database is in state A. Repair: list with
   `staffDatabaseIds()`, open by the reach, and count a `TenantReachOffError` as `unread`. The merger's report names the
   file for S04c, but not that the answer is empty rather than an error.
2. **Low, known, for T12HS05.** `packages/db/migrations/tenant/1511_period_locks.sql:20`,
   `1512_invoicing_tables.sql:110`, `:165`, `:213` and `1513_document_renders.sql:26` take rights from `erp_admin` by
   name. In a database already in state B when they run, `erp_ops` keeps `DELETE` (and `UPDATE` on `document_renders`)
   from the default privileges; the run tells it (`tellNamedAdmin`) and does not mend it. No local database is in that
   state, and the merger's report lists the files for S05. The other file it lists, `1136_deletion_mark.sql:50`, is a
   grant, and a run in state B moves it to `erp_ops`: nothing to take there.
3. **Nit.** `docs/design/part-11.md:178` still says "(`erp_admin` only)" of `close_tenant_writes`; the contract now says
   both roles.
4. **Nit.** `packages/db/src/tenant-db.ts:339`: "Internal to this package (purge.ts, for a transaction of its own)".
   `purge.ts` does not use `poolAfterAuthFailure` any more; only `tenant-db.ts` does, so the `export` can go too.
5. **Nit, as on main.** `packages/db/src/online.ts:107` calls `ensureMetaTables` without the holder it has. A cut between
   the lock and that call creates the bookkeeping tables beside another online run. The statements repeat harmlessly and
   the rights are written under `lockReach`. `ensureMetaTables(sql, schema, holder)` would close it.

## What was checked

**Nothing lost.** The merge was made again with `git merge-tree` and compared with `git show --remerge-diff`. 26 files
differ from the automatic merge, the merger's report among them, and each difference was read; every other file equals
the automatic merge. For the files both sides changed, every line a side added and the merge does not hold was looked at:
each was rewritten for a reason (`migrate.ts`, `purge.ts`, `index.ts`, `fence.mjs`, `run.ts`, comments of
`exports.test.ts`) or moved to `runner-lock.ts`. `docs/DECISIONS.md`: no line of main is missing; seven lines of the
track are, all from the merge base and rewritten by main; the section "T12HS03" moved whole. Of the names each side
stopped exporting (`tenantAdminPool`, `withAdvisoryLock`) no use in code is left, also not in the `.mjs` tools. No
conflict marker is left.

**The migration lock, with these sequences on paper.**

- Cut before `ensureMetaTables`, `readyInStateB`, a file, the pass: each compares the backend as the first statement of
  its own transaction, so nothing is written and `LockLostError` ends the attempt. `isBusy` and `isTransient` do not take
  its code, so no inner loop repeats it; `migrateDatabase` takes the lock again and reads anew what is applied.
- Cut while a file commits, with the answer lost: the retry meets another backend, the lock is taken again, and the file
  is found recorded. It is not applied twice.
- `applyFile` now looks at the lock before `lockReach`, so `followInFile` is on the same connection as the file.
- Cut between the last look and the flip: `flipToOps` takes `erp:migrate:meta` itself, on whatever connection it finds,
  and compares it inside its transaction. Within a run whose lock stands, the second taking is the same session's and is
  given back once.
- Generated phase and replay: `LockLostError` counts as a connection error there on main too, and is thrown, not noted as
  one tenant's failure. The replay compares the target's holder.
- `maintainParts` has one look before several statements, as on main.

**The deletion (`purge.ts`, `reachTransaction`).**

- A kept reach that is wrong (a flip meanwhile): 42501 undoes the transaction, the reach is asked anew, and it runs once
  more. A rotated password: 28P01 comes before any statement.
- `keep` runs once at most: `asked` is set before it is called, and both retries look at it. A 42501 of `keep` itself is
  the caller's.
- A lost answer of the commit is neither 42501 nor 28P01, so nothing runs again; `provedOpen` decides, by the reach too.
- `purge_tenant_batch` and `close_tenant_writes` are repeated only after a refusal that undid them, so neither the count
  nor "was it open until now" is wrong.
- `off`: `TenantReachOffError` out of all three functions, before anything is sent. `closeTenantUnless` passes it on and
  does not call the tenant proven open, which is right: an earlier try may have closed it. The mark stays then; the
  merger's note for S04a, to leave such a database out before `beginRemoval`, is the right place for it.

**Jobs.** `on: def.queue` in the wait of an account that does not pay is right; the automatic merge would have queued it
on `undefined`. `runFailedHook` gets `tenantRole` from both callers, and `drain.ts` and `lane.ts` pass it to both. The
hook runs inside `withTickReach`, so its own `getTenantDb(id)` opens the same way. `consumeDead` takes nothing while the
database is off. `rebuildPointers` has no caller left that names `admin` without `topics`.

**`fence.mjs`.** Main's form; `SWITCH_APPLICATION_ROLES` holds the same four roles as the track's, and the fence now goes
by `FENCE_ALLOWED`, so `erp_ops` is kept out either way.

**Main's new openings by name** (`lifecycle/documents.ts`, `lifecycle/delete.ts`, `restore/deleted.ts`,
`fleet/signin-rules.ts`, `tools/signin/rules.ts`): all work in state A. Finding 1 is the one I found that would answer as
empty instead of failing. The triggers of `1124` bind `erp_client` only, and those of `1510` and `1515` let
`erp_migrator` alone pass, so they bind `erp_ops`. Finding 1 of the review before is answered by `4534` and
`function-roles.test.ts`.

**Tests the merger adapted.** No case is dropped and no expectation loosened.

- `migrate.test.ts`: `env main: A` is what `targetName` answers, since main gives the file its database through `env`.
- `staff-topics.test.ts`: `topics: 'staff'` is what the two cases mean; without it the first would prove nothing.
- `rows-left.test.ts`: the same failure, raised one seam higher.
- `pools.test.ts`: the reach is kept before the rotation, so the transaction itself still meets the old password; the
  expectations are main's.
- `switch.test.ts`: the stand-in answers main's new query with the same rows.
- `exports.test.ts`: the pattern is wider by `reachTransaction`; both lists of exports are whole.
- `lock-lost.test.ts`, `tenant/reach.test.ts`, `jobs/test/reach.test.ts`: only cases and expectations added.

**Compared with the merger's report** (read last): it agrees with the code. Its account of the conflicts, of the
adaptations and of the changes the briefs need is right, but for the empty answer of finding 1 and the grant of `1136` in
finding 2. Its test runs were not repeated.
