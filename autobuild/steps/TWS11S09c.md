# TWS11S09c · A tenant restore never confirms again what was withdrawn

## Outcome

TWS5S09 made the first hook of the knowledge base: `packages/server/src/knowledge/restore.ts` (the repair), `packages/server-admin/src/restore/knowledge-replay.ts` (registers `knowledge.audience`), one import in `restore/engine.ts`. This step adds a second one in the same way.

`knowledge_sources` is of kind `restore`: a restore to a point before the tenant said "this is not us" brings back a public page with its `confirmed_at`, and the 30 days read it again. `docs/HOWTO.md` ("Add a tenant table"): a restore must never weaken such a choice.

1. **The repair** `keepWithdrawnAfterRestore(tx: TenantWriteTx, at: Date): Promise<number>` in new `packages/server/src/knowledge/public-pages-restore.ts`, with a path of its own in `exports` of `packages/server/package.json` (`"./knowledge/public-pages-restore"`, beside `./knowledge/restore`): the command line must not load the whole server, so it is not exported from `index.ts`, and the file imports only what `restore.ts` imports plus names of topics. From the audit log after `at` (`AUDIT_LOG_SOURCE` of `@erp/db`, last entry of an object first, as TWS5's repair reads it), `object_kind = 'knowledge_source'`:
   - the last entry of a public page is its removal or declining: the restored row gets `declined_at`, `confirmed_at` and `confirmed_by` null, status `idle`; the facts of that source no person edited are archived;
   - a website was removed after the point: the restored row stays, as a restore is meant to put it back, but `confirmed_at` and `confirmed_by` become null, so nothing is read before the tenant confirms again. Its facts stay.
   - A source queued or crawling in the snapshot becomes `idle`: no job of it exists.
   Rows that do not exist are left out; a second run changes nothing; no address or text is read or logged.
2. **The hook** `knowledge.ways`, new `packages/server-admin/src/restore/knowledge-ways-replay.ts`, which only registers with `registerRestoreReplay` and calls 1; loaded by one import in `restore/engine.ts` beside TWS5's. The lists that name the registered hooks stand in **five** places and get this name behind `knowledge.audience`, nothing else in them changes: `packages/server-admin/test/restore/imports.test.ts` (two), `swap.test.ts` (one), `knowledge-replay.test.ts` (the last case, a printed list), `tools/tenant-restore/test/cli.test.ts` ("the command loads the replay hook …", a printed list).
   The hooks have a step `before` since main 9d38f8b31 (KR3-9, KR3-11), and `knowledge.audience` uses it: read what is in force there, from the LIVE rows, and act on it in `run`. So item 1's repair takes the live state (declined, removed, unconfirmed), not the audit log by its times: a row that is gone live but in the snapshot was removed. `docs/HOWTO.md` says how; `packages/server-admin/test/restore/knowledge-order.test.ts` is the example of its test.
3. **Pictures** (S06b), in the same repair: one that a person hid or removed after the point stays so. The live row in `before` decides; a removed one gets back no `alt`, no `page_url` and no file that the store no longer has (the change writes S06b's event for its file). A picture shown again after the point stays hidden, as in the snapshot. Read S06b's report for the names of its entries.
4. S09's `says` with ids of facts that are not there does nothing: one case here.
5. **Pictures whose file is gone (TWS11-S06b-1, ruling of the chain session, 30 December 2026).** A restore to a time before a picture was removed or cleared brings its row back as shown, while `knowledge.pictures.clear` deleted its bytes at once: visitors would see a broken picture, and no reading brings the bytes back, because the row still holds their hash. After a restore the clearing job asks the store once for each picture row that is shown or hidden and marks one whose file is not there as cleared (the state and the hash of its own as S06b writes them, so that the next reading can store the bytes anew), through `ctx.commit` with one audit row of ids and states. Bounded: in slices, each row once per restore; a store that fails or is away marks nothing, and the job fails and waits as S06b's repair does, never `again` without an end. "Not there" is only the store's clear answer, never an error or a time limit. The logo: a cleared picture is no logo a reader gives out.
6. **A fact hidden behind a public page's (TWS11-S07-4).** `storeWebsiteFacts` does not store a fact of the own website when a public page's fact says the same, and the page keeps its hash: after "this is not us" the website's fact is missing until its text changes. In the change that removes a public page whose facts are archived, clear the hash of the website's read pages (or only those that need it, if that can be told simply), so that the next reading takes the facts anew; no reading is started by it. Look first which column decides that a page is unchanged, and at the limits of a day. Case: the website's fact comes back after the next reading. TWS11-S07-3 (a restore brings a declined page back as confirmed) is item 1's: a case names it.
   Cases: restored to a time before the removal, the file is gone: cleared, not shown, and the next reading stores it again; restored where the file still exists: it stays shown, its row unchanged; the store answers with errors: nothing is marked and the attempts end; the same id in another tenant is untouched; a second run changes nothing.

## Read

- `autobuild/steps/TWS11-common.md`; TWS5's two files and their test; `packages/server-admin/src/restore/replay.ts` lines 1 to 160; the imports of `restore/engine.ts`; `packages/server/src/knowledge/public-pages.ts` and `sources.ts` (the names of their audit entries)

## Owns

- for item 6 `sources.ts` (S09 is closed by then; the removal of a public page only) and a case in `packages/server/test/knowledge/public-pages.test.ts`
- the two new files, one import in `engine.ts`, one line of `exports`, the five lists, a row in `knowledge-door-allow.json`; for item 5 `pictures.ts`, the clearing job in `jobs.ts` and `packages/server/test/knowledge/pictures.test.ts`; new test `packages/server-admin/test/restore/knowledge-ways-replay.test.ts`

## Do not change

- TWS5's `restore.ts`, `knowledge-replay.ts` and, but for the one list, their test; files of S09 (`own-site.ts`, `crawl-job.ts`, `public-pages.ts`, `packages/egress`; `sources.ts` but for item 6); the swap's order; `REPLAY_REQUIRED`; the kinds in `TENANT_TABLES`

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `pnpm test packages/server-admin/test/restore tools/tenant-restore/test packages/server/test/knowledge` passes with cases: a page declined, removed, confirmed again after the point; a website removed; no entry (as in the snapshot); another tenant's rows untouched; a picture hidden, removed, shown again after the point; a snapshot without the columns of 4545; the hook found once in the process of the staff jobs and in that of the command line

## For the reviewer

The change writes tenant rows inside another feature's transaction as the admin role: every statement is bound to the swap's tenant, and a throw rolls the swap back and nothing worse.

## Out of scope

- Questions: a restore puts them back as they were (say in `docs/DECISIONS.md` that an answer given after the point is asked again).
