# TWS11S05d · A file made internal makes all its facts internal

Finding TWS11-S05a-2, a must for part 45 (the chain session, 24 December 2026). No file source exists yet: `knowledge_sources.kind` allows `website` and `public_page`, and nothing sends an event of origin `file`. This step closes the extraction's side before TWS16 sends the first one.

## Outcome

1. **Narrowing.** An event of origin `file` and audience `internal` makes EVERY fact of the tenant with that `file_id` and audience `public` internal, whatever version, page or source row made it, archived and person-edited ones included, in one transaction with its audit and its `knowledge.item.changed` events. Only `audience`, `version` and `updated_at` change; the words of a person stay (F-34 is about words; who may know is a matter of safety).
   - It runs **before** anything that can end the run early: the gate of `extract-gate.ts` (at `off`, and at the default), our own `ai_off` check, billing stage, daily limit, the model call. It also runs when the page row's hash is no longer the event's, or the page is gone: narrowing is always safe.
   - Run twice it changes nothing and writes no audit row or event.
   - The narrowing is an exported function that also works inside another change's transaction, so that TWS16 can call it in the change that makes the file internal.
   - Lock order as every extraction has it: page row first where one is held, then `lockActiveItems`.
2. **A file event without `audience` is `internal`**, always. An event of origin `website` or `public`, or without origin, is read as before.
3. **Never widened.** A `public` event leaves internal facts of the file as they are, in every way (key found again, revived, moved to another page).
4. **The cleared hash.** `holdPage` takes `content_hash is null` for the page's own, since a mark of this job clears it. So a public run already at the model can store public facts after an internal run marked the page. Close it for files without breaking the last attempt's own mark (`EXTRACT_FAILED` before the call, success after it) and without changing websites or public pages.
5. **A tenant restore** (`restore.ts`, read only: TWS5's) keeps a fact internal by the last audit row of kind `knowledge_item` after the restore point whose `detail` has `audience`. A fact narrowed by outcome 1, or by an update of `storeWebsiteFacts`, must leave such a row, written in the same transaction through the means the repository already has. No text of a fact in any audit row. If it cannot be done without changing `restore.ts` or `packages/db`, stop at that item, build the rest, and say so in a line `For the chain session:`.
6. **The finding** TWS11-S05a-2 is rewritten to what is left for TWS16 and stays a must: it calls the narrowing and gives the page rows a different, non-null `content_hash` in the same change that makes a file internal; it always sends `audience`; its `contentHash` depends on the audience (an old `public` event in the queue looks exactly like a legitimate change to public). One line in `docs/DECISIONS.md` each for outcome 2 and for narrowing edited facts.

## Read

- `autobuild/steps/TWS11-common.md`, `autobuild/steps/TWS11S05a.md`
- `packages/server/src/knowledge/{extract,extract-gate,jobs,items,restore,may-leave}.ts`; the implementation of `commitChange` in `packages/db/src`
- `packages/server/test/knowledge/{extract-origin,extract-gate}.test.ts` and the tests of `restore.ts`

## Owns

- a new file `packages/server/src/knowledge/narrow.ts` and `packages/server/test/knowledge/narrow.test.ts`; the named changes in `extract.ts`; the handler line in `jobs.ts`; the case of `extract-origin.test.ts` for a file event without `audience`, which this step reverses on purpose; a row for `narrow.ts` under `inside` in `tools/checks/knowledge-door-allow.json`; the lines of outcome 6

## Do not change

- `extract-gate.ts`, `restore.ts`, `items.ts`, `may-leave.ts`, `model.ts`, `packages/db`, any migration; any other existing test case

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `pnpm test packages/server/test/knowledge packages/server/test/isolation` passes, with cases for: public to internal with facts of three earlier versions under other titles, at `off`, `public`, the default and `all`, with billing `restricted`, at the daily limit, with a failing model, and with a superseded page; an internal reading whose fact is `kept` (a better origin has its title, or another fact its content); an edited and an archived fact; another file's, another source's and another tenant's facts untouched; twice the same event; internal to public widens nothing; a file event without `audience`; the race of outcome 4 in both orders, by two runs with a model held in the middle; the last attempt still stores; a restore to a point before the narrowing
- each of outcomes 1, 2, 4 and 5 has at least one case that was seen red without its code (name them in the report)

## For the reviewer

Find an order of events, retries, settings and a restore after which a fact of an internal file is public. Is a website's or a public page's extraction exactly as before? Run the tests and try to break them, follow the narrowing and `holdPage` to all their callers, and list what you ran and read.

## Out of scope

- Sending file events, the table of files, the screen (TWS16).
