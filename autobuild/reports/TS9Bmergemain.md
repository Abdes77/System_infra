STATUS: DONE

# TS9Bmergemain: merge of main 70fff32fe into track TS9B

Nothing is committed or pushed. All 33 conflicted files are resolved and staged; `git diff --diff-filter=U` is empty.

## What the reviewer should look at first

The merge itself was mechanical. Five places needed a repair, and none of them had a conflict marker:

1. A store on main's **reporting copy** would have answered from stored totals (2c). Repaired in the store.
2. Main's **standby** does not copy the change log but would have copied the stored totals. After a switch they would have counted as complete without the last changes (2b, 2d). Repaired: they are not copied, and they are emptied when a database becomes a standby.
3. The four **staff procedures** opened a tenant without main's `staff_access.*` log row (2e). Repaired.
4. The workspace's own **audit log**, which main made readable, showed counts of records from the upkeep to readers who may not read all records (2e). Repaired.
5. Three tests met new behaviour of main: `hosting.tenants`, the staff log row, and a skipped job.

## Conflicted files

Union, main's lines first and then the track's: `autobuild/FABLE_OWED.md`, `autobuild/FINDINGS.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md`, `docs/KPI_LOG.md`, `docs/RUNBOOK.md`, `docs/THREAT_MODEL.md`. One exception: in `docs/HOWTO.md` the track's sentence about the kind `transient` stays directly under that kind, before main's paragraph on `lockBeforeSwap`.

| File | Resolution |
| --- | --- |
| `autobuild/kpi.json` | main's, plus TS9B-KT1 to KT4 |
| `docs/acceptance/suites.json` | main's, plus `test:rollups` |
| `docs/acceptance/k3-vs-base.json` | main's |
| `tools/accept/suites.json` | main's, plus `test:rollups`; see "Acceptance limits" |
| `docs/contracts/tenancy.md` | §1.4 and §1.7: main's text plus the track's sentence on the four functions; §1.5: main's |
| `tools/contract-frozen.json` | rebuilt with `pnpm contract:record`; three merge lines (permissions, records, tenancy) in `docs/DECISIONS.md`. No new clause, so no review line is needed |
| `packages/api-contract/test/contract.test.ts` | both key lists; the title names both |
| `packages/config/src/features.ts` | both |
| `packages/db/src/change-feed.ts` | the track's exported expressions, main's corrected `order by l.txid` |
| `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts` | both |
| `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-rows.ts` | both |
| `packages/db/test/tenant-tables.test.ts` | recomputed: 56 restore, 60 keep (58 without the feed's two), 2 counters, 5 transient, 3 guard |
| `packages/db/test/write-path/exports.test.ts` | both lists |
| `packages/records/src/store/index.ts` | main's `allows`, the track's live reader for `computed` |
| `packages/runtime/src/data/RuntimeDataProvider.tsx` | main's `shown`/`withheld` form, with `computedAt` and `advice` in it |
| `packages/server-admin/test/export-delete/export-delete.test.ts` | both lists of left-out tables |
| `packages/server/src/context.ts` | `rollups`/`explainTotals` go into main's `storeDeps` |
| `packages/server/src/jobs/index.ts` | both |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both; `totals.rollups` stays off in a test plan |
| `packages/server/test/inbox/kpi.test.ts` | grants both keys |

## 2a. Main's lines lost

Checked with `git diff MERGE_HEAD` over the 59 files both sides changed; every removed line was read. No line of main is lost. What shows as removed is:

- `packages/records/src/store/totals.ts`: the statement moved to `totals-sql.ts` by the track. Main did not change that text since the base; its three edits in `totals.ts` (`accessIn`, `readsCopy`) are there.
- `packages/server/src/context.ts`: `sharedTotals`, renamed `fromRequest` by the track. No caller of the old name is left.
- `packages/server-admin/src/restore/swap.ts`: the condition of the set-aside events, moved into the constant `TO_SET_ASIDE`, same text.
- `packages/db/src/change-feed.ts`: `EPOCH` and `HORIZON`, now built from the exported expressions.
- Counts, lists, comments and titles that were extended.

## 2b. Totals that main can now ask

| New on main | Answer |
| --- | --- |
| Members of `TotalsQuery` or `records.totals` | none added |
| Field type `legalEntity` | an id like `orgUnit`; the matcher and the SQL work from `FIELD_TYPES`. Tests: `store-answer.test.ts` (`legal-entity:`: group, filter, read rule, hidden field), `answer.test.ts` (`answer-keys:` for `entity`); the generated comparison takes every field type, so it covers this one too |
| Year 0000 is no date any more (`expr/check.ts`) | the reduction uses the same `checkExpr`: same refusal in a filter, nobody admitted by a rule. Test `year-zero:` |
| Named actions in a policy, tags of fields | tags become hidden fields before the store sees the policy; `totals` has no action; tags do not change `defHash`. Test `tags-and-actions:` |
| Reporting handle (`copy: 'reporting'`) | was wrong, repaired (2c). Test `reporting-handle-live:`; it fails without the repair |
| Money packs, fiscal numbering, entity locks | no rule about totals |
| Conversion (`convert-totals.ts`) | unchanged; passes `computedAt` on |

## 2c. New callers with a request

- Only `withAccess` sets `fromRequest` (`packages/server/src/context.ts:332`). Its only caller is the member path (`middleware/rpc.ts:305`).
- Live, because they build their store without the option: API keys (`api-keys/access.ts` through `roleAccess`; it also clears `storeDeps`), webhooks, inbox and booking stores, print, `access-explain.ts`, `usage-sweep.ts`, and the callers of `accessFor` for notifications, workflows and the OAuth callback.
- The assistant uses the store of the signed-in person. `groundedTotals` asks with `fresh: true`, so stored totals answer only when no change is waiting. The other `totals` tool call may be up to 120 s old, as the design allows for a request, and carries `computedAt`.
- The policy reduced is the one the live query uses: `ReadAccess.read` of the same `readAccess` call.
- **Repaired:** the CSV export builds a second store from `storeDeps` on the reporting copy, and `storeDeps` holds `rollups`. The export asks for no totals today, but such a store would have called an old copy complete up to now. `packages/records/src/store/index.ts:57` refuses it.

## 2d. New writers of record rows

- No new SQL of main writes to the record tables. I compared every insert, update, delete and truncate on them between the base and main; the check `record-tables` passes.
- Migrations 0900 to 4630 touch no record row. `3301_record_type_placements` makes empty tables; nothing copies records yet. **For TS10B:** when a type moves to its own table, the versions must stay equal, or the move must call `rebuildRollups`.
- Counters (`money/numbering.ts`) write counter tables only. Number fills, entity fills and scheduled imports go through the store or write a version and an event.
- No online step was added.
- **Repaired, the standby** (`tools/standby/tables.mjs`): the change log is not copied, but the three totals tables would have been. After a switch a rollup would have seen nothing pending until `feed:reset` had raised the epoch. They are now in `STANDBY_SKIP` and `STANDBY_EMPTIED`. The price: after a switch the definitions are gone. The daily plan makes planned ones again; staff's own must be stored again by hand (`docs/RUNBOOK.md`).

## 2e. Lists and guards

- Lint (floating promises), cruiser rules and all of `tools/checks`: pass.
- K1's self-test lists: `part-32.test.ts` and `staff.test.ts` stay green with `K1_FAULT` set to `membership`, `handoff` and `workspace-host`, so neither needs a list entry. The `policy` fault was not run.
- `client-functions.test.ts` and `definer-temp-types.test.ts`: pass with the four functions.
- `calendarBusy`: the track calls no schedule procedure. `exportTenant` has a new third argument; the track's call passes it.
- **Repaired, staff log:** `totalsRollups.*` opens the tenant through `staffTenantDb` before it reads anything, with the new accesses `totals_read` and `totals_write`. A write leaves two rows in the workspace's log: the access and the change. `logged.test.ts` covers all four.
- **Repaired, audit log:** `applied`, `built` and `deleted` in rows of kind `totals` reach only a reader of all records of every type (`packages/server/src/procedures/audit.ts:79`, new test in `audit.test.ts`).

## 2f. Migration order

- New databases with main's migrations only (184 files; 294 on the split target), then `pnpm db:migrate`: only `tenant/3200_totals_rollups.sql` is applied, on both targets.
- `erp_dev`, which had the track's migrations: main's 38 files are applied after it.
- Dropped databases, `pnpm db:setup`, `pnpm db:migrate`: 185 files (296 split), exit 0.

## 2g. The key of the totals memory without `thenBy`

Not repaired here. A stored answer cannot meet it: a query with `thenBy` never gets a stored answer (`unknownMembers`), and a stored answer never goes into the memory. The live path of a store with `rollups` can meet it exactly as main does.

## Acceptance limits

The brief's plan (lower `S093:check` to `S099:check`) gives no room. Main's core sum stands at exactly its cap of 12,600 s, `test:rollups` is a core suite, and those seven are extras. They keep main's 180 s. By `autobuild/CHAIN.md` ("Room in the acceptance time budget") I lowered four of track T05 instead, each measured alone and kept above 1.5 times its longest time (T05S15 recorded 14 to 20 s):

| Suite | Limit before | Limit now | Measured |
| --- | --- | --- | --- |
| `signin:takeover` | 75 s | 35 s | 15.2 s |
| `signin:routes` | 75 s | 30 s | 7.7 s |
| `signin:existing-sessions` | 75 s | 30 s | 8.0 s |
| `signin:library-facts` | 75 s | 30 s | 8.4 s |

`test:rollups` gets 175 s instead of 245 s (87.0 s today, at most 107 s on record). Sums: core 12,600 s, all 16,120 s. No cap raised, no `minPassed` changed.

## Other changes beyond resolving

- `maintain.test.ts`, "the lock is one per tenant": the first write of a tenant now adds its row to `hosting.tenants`, and a second write inside it waits for that. The test writes once first.
- `part-32.test.ts`, `staff-ids:`: expects exactly one `staff_access.*` row per staff request in A, and still that nothing else changes.
- `packages/server/test/inbox/meta/kpi.test.ts`: grants `totals.rollups`, as its sibling does; else `totals.plan` ends `skipped`.
- `tools/standby/test/*`: the new skipped and emptied tables.
- Text of other tracks extended where the behaviour changed: in `docs/ARCHITECTURE.md` the access table of T12G (two rows) and the standby paragraph of TS7A (one sentence).
- `docs/BUILD_REPORT.md`: the track's `test:legacy` row stands after main's, because `suites.json` keeps main's reading.
- Seven decision lines in `docs/DECISIONS.md`, one finding (`TS9Bmergemain-1`) in `autobuild/FINDINGS.md`.

## Commands and results

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| `pnpm test:rollups` | exit 0, 645 tests in each layout, 87.0 s |
| `packages/server/test/isolation` | first run 1 of 3,404 failed (`staff-ids:`, repaired); run again with tenant-access, audit, totals and `tools/accept`: 3,568 passed |
| `packages/permissions/test` | exit 0 |
| records, jobs, runtime, blocks, config, api-contract, db, i18n | 11,028 passed, 1 failed (`maintain.test.ts`, repaired; passes in `test:rollups`) |
| `packages/server` and `packages/server-admin` | 15,557 passed, 2 failed: the Meta inbox test (repaired, passes) and `sso/entry.test.ts` (below) |
| `tools` | 2,347 passed |
| `tools/standby/test`: setup, sync and switch (slow), tables | 32 passed |
| `node tools/checks/frozen.mjs --reviewed` | in the working tree exit 1, with only "no merge commit holds", because the merge is not committed. In a throwaway clone with the merge committed: exit 0, no review file missing |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0 |
| `node tools/checks/report.mjs` | exit 1 with **two** lines, `kpi:k1` and `kpi:k1:selftest`. The brief expects one; main's own files give the same two |

`sso/entry.test.ts` ("the code is mailed only once the answer has been sent") failed once in the large run and passed 3 of 3 alone. The merge changes nothing in the sign-in code. The cause was not looked for; it is recorded as finding `TS9Bmergemain-1`.

## Not checked

- The full `pnpm verify`, the browser and accessibility suites, `test:split`, `test:legacy`, `rehearse:standby` and the KPIs (K1 with its coverage count, K2 to K7, TS9B-KT1 to KT4). They come after the review.
- The readings of TS9B-KT1 to KT4 and `test:rollups` in the acceptance files are from before the merge.
- `kpi:k1` is close to its 240 s limit on main and gets more cases here; its time was not measured.
- `pnpm kpi:fleet` was run once to measure a candidate for a lower limit and was not used; its readings were put back.

Deviations: the acceptance limits (above), and the order of one paragraph in `docs/HOWTO.md`.
Skipped: none.
No server is left running.
