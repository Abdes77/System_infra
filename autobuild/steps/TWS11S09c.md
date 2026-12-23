# TWS11S09c · A tenant restore never confirms again what was withdrawn

## Before you start

**TWS5** S09 must be done (`packages/server/src/knowledge/restore.ts`, `packages/server-admin/src/restore/knowledge-replay.ts`, its import in `restore/engine.ts`): this step adds a second hook in the same way. Missing: `STATUS: BLOCKED`.

## Outcome

`knowledge_sources` is of kind `restore`: a restore to a point before the tenant said "this is not us" brings back a public page with its `confirmed_at`, and the 30 days read it again. `docs/HOWTO.md` ("Add a tenant table"): a restore must never weaken such a choice.

1. **The repair** `keepWithdrawnAfterRestore(tx: TenantWriteTx, at: Date): Promise<number>` in new `packages/server/src/knowledge/public-pages-restore.ts`, exported from `packages/server/src/index.ts`. From the audit log after `at` (as TWS5's repair reads it), `object_kind = 'knowledge_source'`:
   - the last entry of a public page is its removal or declining: the restored row gets `declined_at`, `confirmed_at` and `confirmed_by` null, status `idle`; the facts of that source no person edited are archived;
   - a website was removed after the point: the restored row stays, as a restore is meant to put it back, but `confirmed_at` and `confirmed_by` become null, so nothing is read before the tenant confirms again. Its facts stay.
   - A source queued or crawling in the snapshot becomes `idle`: no job of it exists.
   Rows that do not exist are left out; a second run changes nothing; no address or text is read or logged.
2. **The hook** `knowledge.ways`, new `packages/server-admin/src/restore/knowledge-ways-replay.ts`, which only registers with `registerRestoreReplay` and calls 1; loaded by one import in `restore/engine.ts` beside TWS5's. The assertions that name the registered hooks (`imports.test.ts` twice, `swap.test.ts` once) get this name too, nothing else in them changes.
3. S09's `says` with ids of facts that are not there does nothing: one case here.

## Read

- `autobuild/steps/TWS11-common.md`; TWS5's two files named above and their test; `packages/server-admin/src/restore/replay.ts` lines 1 to 160; the imports of `restore/engine.ts`; `packages/server/src/knowledge/public-pages.ts` and `sources.ts` (the names of their audit entries)

## Owns

- the two new files, one import in `engine.ts`, one export, the three assertions, a row in `knowledge-door-allow.json`; new test `packages/server-admin/test/restore/knowledge-ways-replay.test.ts`

## Do not change

- TWS5's `restore.ts`, `knowledge-replay.ts` and their test; the swap's order; `REPLAY_REQUIRED`; the kinds in `TENANT_TABLES`

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server-admin/test/restore tools/tenant-restore/test` passes with cases: a page declined, removed, confirmed again after the point; a website removed; no entry (as in the snapshot); another tenant's rows untouched; a snapshot without the columns of 4545; the hook found once in the process of the staff jobs and in that of the command line

## For the reviewer

The change writes tenant rows inside another feature's transaction as the admin role: every statement is bound to the swap's tenant, and a throw rolls the swap back and nothing worse.

## Out of scope

- Questions and pictures: a restore puts them back as they were (say in `docs/DECISIONS.md` that an answer given after the point is asked again).
