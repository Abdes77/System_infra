# Review of TWS11S05d · A file made internal makes all its facts internal

The step does what its brief asks. No code path was wrong; one comment claimed too much, four cases were missing, and one open point stood in no finding. No frozen contract file changed, no file was copied, no migration.

## Found and changed

1. **Comment, medium** (`packages/server/src/knowledge/extract.ts`, header). It said that after a write for an internal file no public fact "can follow from a run that began before it". That holds for runs of the same page only. Seen by running it: a public run is at the model for page 2, the internal event of page 1 ends, the run of page 2 then stores a public fact. It stays public until page 2's own internal event, and for good when the new version has no page 2. This cannot be closed in this step: a page row does not name its file, and a file without facts leaves no trace that it was narrowed. The brief gives it to TWS16 (a new hash on every page row). The comment is corrected and finding TWS11-S05a-2 says it.
2. **Missing cases, medium** (`packages/server/test/knowledge/narrow.test.ts`, 38 to 42):
   - "waits for a store under way and makes what it wrote internal": without `lockActiveItems` in `narrow.ts` all 38 earlier cases were green;
   - "stores nothing when it had to wait for the write of the page row": without `for update` in `holdPage` they were green too;
   - "does not record the event as done before the page is read": with `ctx.commit` in `narrowForPage`, a model that failed once would have meant that the page is never read; all were green;
   - "ends the public runs of every page when it gives the page rows another hash": the change finding (a) asks of TWS16, with a run at the model and an old event in the queue.
3. **Open point without a finding, medium**: now `TWS11-S05d-1` in `autobuild/FINDINGS.md`, for TWS5, to close before the first internal file. See the next section.

No behaviour of the product code was changed.

## The points that "stay open"

| Point | Judgement |
|---|---|
| A `public` event that begins after the internal run, same `contentHash` | Outside: the brief gives it to TWS16. The next attempt of a public run that failed before looks the same; added to (c). |
| Tenant without `knowledge.crawl` | Outside: `packages/jobs/src/run.ts` records the event as done and never calls the handler. In (a). |
| Restore of facts deleted before, and of old page hashes | Outside: no audit row names their audience, and there is no table of files yet. In (d). |
| Restore point between start and commit | Outside: `at` is the database's `now()` and `writeAuditEntry` takes no time; the repair is in `restore.ts`, which this step may not change. Seen by running it. New finding, for TWS5. |
| New, same cause | A person says `public` in a change that begins after the narrowing began and commits before it. The fact is internal, but the person's audit row has the later `at`, so a restore brings the fact back public. Seen by running it. In the same finding. |

## What was run

- Before any change: `narrow`, `extract-origin`, `extract-gate`, `extract` tests: 119 of 119.
- A probe of my own, removed afterwards: the lock wait, the page 2 order, both restore orders, and 120 random interleavings of three public and two internal runs with a model that is slow or fails, first or last attempt. 60 at the default without any help from TWS16, 60 at `all` with the change (a) and (c) ask for. No public fact was left in any of the 120.
- 14 changes put into the code one at a time and taken out:
  - 12 turned `narrow.test.ts` red, with the two new lock cases already in it: no lock in the narrowing (1 red), no narrowing before the run (9), `xmin` not compared (6), page row not locked (1), mark does not narrow (1), store does not narrow (1), store without audit (1), file default `public` (2), marked page not taken (2), only the first event written (8), not limited to the file (5), version not raised (9).
  - The narrowing recorded as done was green; it is red with the new case.
  - A superseded hash accepted is green in `narrow.test.ts` and red in `extract.test.ts` ("stores nothing when a newer crawl changes the page during the call").
- After the last change: `pnpm test packages/server/test/knowledge packages/server/test/isolation packages/server-admin/test/restore/knowledge-replay.test.ts`: exit 0, 75 files, 3,615 tests, 357 s.
- `node tools/verify.mjs --only typecheck` and `--only check`: exit 0. `--only lint`: red once for the layout of my new cases, exit 0 after `biome check --write` on the two changed files. Typecheck and check ran before that layout change and were not repeated.
- Not run: the full `pnpm verify` (not a reviewer's to run).

## Callers followed

- `narrowForPage`: `jobs.ts` only, before the gate. `narrowFileFacts`: `markPage` and `storeWebsiteFacts` for an internal file; no other product code yet.
- `markPage`: `extract-gate.ts` (without `seen`: it stores no fact, so a public file marked at `off` can only cause another reading) and four places in `runKnowledgeExtract`. `storeWebsiteFacts`: `runKnowledgeExtract` only. `holdPage`: those two changes. `readPage`: `runKnowledgeExtract` only.
- `changedPageOf`: `jobs.ts`, `extract-gate.ts`, `extract.ts`.
- Other writers of the two tables: `items.ts` (a narrowing raises the version, so an older edit is refused), `sources.ts` (`removeSource` archives origin `website` only, `requestCrawl` re-queues pages: in (e)), `crawl-job.ts` (websites and public pages only).
- Websites and public pages: the `xmin` comparison and the narrowing apply to origin `file` only; the hash rule, the marks and the store are as before.

## Files read

The brief, the common file and the builder's report; in `packages/server/src/knowledge/`: `narrow.ts`, `extract.ts`, `extract-gate.ts`, `jobs.ts`, `items.ts`, `restore.ts`, `may-leave.ts`, and parts of `sources.ts`, `crawl-job.ts`, `read.ts`; `packages/db/src/write-path.ts`, `id.ts`, part of `tenant-db.ts`; part of `packages/jobs/src/run.ts`; migrations 4540 to 4548; `narrow.test.ts`, part of `extract-origin.test.ts` and of `isolation-jobs/knowledge.ts`; the step's changes to `docs/DECISIONS.md`, `autobuild/FINDINGS.md` and `tools/checks/knowledge-door-allow.json`.

`autobuild/state.json` was already changed when the review began; it is the orchestrator's and I did not touch it.
