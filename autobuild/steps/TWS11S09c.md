# TWS11S09c · A tenant restore never confirms again what was withdrawn

## Outcome

TWS5S09 made the first hook of the knowledge base: `packages/server/src/knowledge/restore.ts` (the repair), `packages/server-admin/src/restore/knowledge-replay.ts` (registers `knowledge.audience`), one import in `restore/engine.ts`. This step adds a second one in the same way.

`knowledge_sources` is of kind `restore`: a restore to a point before the tenant said "this is not us" brings back a public page with its `confirmed_at`, and the 30 days read it again. `docs/HOWTO.md` ("Add a tenant table"): a restore must never weaken such a choice.

1. **The repair**, two functions as in TWS5's `restore.ts`: `waysInForce(tx: TenantReadTx | TenantWriteTx): Promise<WaysInForce>`, called before the rows are replaced (from the live rows: of each source its id, kind, confirmed or not, declined or not; of each picture its id, hidden or not, and whether its `object_key` says removed or cleared), and `keepWithdrawnAfterRestore(tx: TenantWriteTx, before: WaysInForce): Promise<number>`, called after, in new `packages/server/src/knowledge/public-pages-restore.ts`, with a path of its own in `exports` of `packages/server/package.json` (`"./knowledge/public-pages-restore"`, beside `./knowledge/restore`): the command line must not load the whole server, so it is not exported from `index.ts`, and the file imports only what `restore.ts` imports. No time and no id of an audit row is asked:
   - a public page that is declined in the live rows: the restored row gets `declined_at`, `confirmed_at` and `confirmed_by` null, status `idle`; the facts of that source no person edited are archived;
   - a public page that is there live and not confirmed, or has no live row at all: the restored row is not confirmed (`confirmed_at` and `confirmed_by` null);
   - a website without a live row (it was removed; its row is deleted), or with one that is not confirmed: the restored row stays, as a restore is meant to put it back, but `confirmed_at` and `confirmed_by` become null, so nothing is read before the tenant confirms again. Its facts stay.
   - A source queued or crawling in the snapshot becomes `idle`: no job of it exists.
   Rows that do not exist are left out; a second run changes nothing; no address or text is read or logged. The audit entries, by name: `knowledge.public_page.remove` declines a page, its row stays; `knowledge.source.remove` deletes a row: of a website, or of a proposal that gave its place (`replaced: true`).
2. **The hook** `knowledge.ways`, new `packages/server-admin/src/restore/knowledge-ways-replay.ts`, which only registers with `registerRestoreReplay`: `before` calls `waysInForce`, `run` calls `keepWithdrawnAfterRestore`; loaded by one import in `restore/engine.ts` beside TWS5's. The lists that name the registered hooks stand in **seven** places and get this name directly behind `knowledge.audience` (before `voice.keep_recordings.off` where that stands), nothing else in them changes: `packages/server-admin/test/restore/imports.test.ts` (two), `swap.test.ts` (one), `voice.test.ts` (one), `knowledge-replay.test.ts` (the last case, a printed list), `packages/server-admin/test/totals-lifecycle.test.ts` (one), `tools/tenant-restore/test/cli.test.ts` ("the command loads the replay hook …", a printed list).
   The hooks have a step `before` since main 9d38f8b31 (KR3-9, KR3-11), and `knowledge.audience` uses it: read what is in force there, from the LIVE rows, and act on it in `run`. `docs/HOWTO.md` says how; `packages/server-admin/test/restore/knowledge-order.test.ts` is the example of its test.
3. **Pictures** (S06b), in the same repair: one that a person hid or removed after the point stays so. The live row in `before` decides; a removed one gets back no `alt`, no `page_url` and no file that the store no longer has (no event: the daily run of `knowledge.pictures.clear` finds and deletes a file that no picture names). A picture shown again after the point stays hidden, as in the snapshot. Read S06b's report for the names of its entries.
4. S09's `says` with ids of facts that are not there does nothing: one case here.
5. **Pictures whose file is gone (TWS11-S06b-1, ruling of the chain session, 30 December 2026).** A restore to a time before a picture was removed or cleared brings its row back as shown, while `knowledge.pictures.clear` deleted its bytes at once: visitors would see a broken picture, and no reading brings the bytes back, because the row still holds their hash. After a restore the clearing job asks the store once for each picture row that is shown or hidden and marks one whose file is not there as cleared (the state and the hash of its own as S06b writes them, so that the next reading can store the bytes anew), through `ctx.commit` with one audit row of ids and states. Bounded: in slices, each row once per restore; a store that fails or is away marks nothing, and the job fails and waits as S06b's repair does, never `again` without an end. "Not there" is only the store's clear answer, never an error or a time limit. The names: the states are `object_key` `'removed'` and `'cleared'` (constants in `pictures.ts`); the clear answer is `ObjectStore.stat(ref)` = null, an error is thrown as `store_failed`. The logo: a cleared picture is no logo a reader gives out.
6. **A fact hidden behind a public page's (TWS11-S07-4).** `storeWebsiteFacts` does not store a fact of the own website when a public page's fact says the same, and the page keeps its hash: after "this is not us" the website's fact is missing until its text changes. In the change that removes a public page whose facts are archived, clear the hash of the website's read pages (or only those that need it, if that can be told simply), so that the next reading takes the facts anew; no reading is started by it. `knowledge_crawl_pages.content_hash` decides that a page is unchanged; the change is `dropPublicReading` in `sources.ts:364`. Look at the limits of a day. Case: the website's fact comes back after the next reading. TWS11-S07-3 (a restore brings a declined page back as confirmed) is item 1's: a case names it.
   Cases: restored to a time before the removal, the file is gone: cleared, not shown, and the next reading stores it again; restored where the file still exists: it stays shown, its row unchanged; the store answers with errors: nothing is marked and the attempts end; the same id in another tenant is untouched; a second run changes nothing.

## Read

- `autobuild/steps/TWS11-common.md`; TWS5's two files and their test; `packages/server-admin/src/restore/replay.ts` lines 1 to 160; the imports of `restore/engine.ts`; `packages/server/src/knowledge/public-pages.ts` and `sources.ts` (the names of their audit entries)

## Owns

- for item 6 `sources.ts` (S09 is closed by then; the removal of a public page only) and a case in `packages/server/test/knowledge/public-pages.test.ts`
- the two new files, one import in `engine.ts`, one line of `exports`, the seven lists, a row in `knowledge-door-allow.json`; for item 5 `pictures.ts`, the clearing job in `jobs.ts` and `packages/server/test/knowledge/pictures.test.ts`; new test `packages/server-admin/test/restore/knowledge-ways-replay.test.ts`

## Do not change

- TWS5's `restore.ts`, `knowledge-replay.ts` and, but for the one list, their test; files of S09 (`own-site.ts`, `crawl-job.ts`, `public-pages.ts`, `packages/egress`; `sources.ts` but for item 6); the swap's order; `REPLAY_REQUIRED`; the kinds in `TENANT_TABLES`

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `pnpm test packages/server-admin/test/restore packages/server-admin/test/totals-lifecycle.test.ts tools/tenant-restore/test packages/server/test/knowledge` passes with cases: a page declined, removed, confirmed again after the point; a website removed; unchanged since the point (as in the snapshot); another tenant's rows untouched; a picture hidden, removed, shown again after the point; a snapshot without the columns of 4545; the hook found once in the process of the staff jobs and in that of the command line

## For the reviewer

The change writes tenant rows inside another feature's transaction as the admin role: every statement is bound to the swap's tenant, and a throw rolls the swap back and nothing worse.

## Out of scope

- Questions: a restore puts them back as they were (say in `docs/DECISIONS.md` that an answer given after the point is asked again).
