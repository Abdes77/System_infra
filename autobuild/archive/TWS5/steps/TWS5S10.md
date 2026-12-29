# TWS5S10 · The check `knowledge-door`, and how to read the knowledge base

## Outcome

`pnpm check` fails when code outside `packages/server/src/knowledge/` reaches the facts by another way than `readKnowledge` (Q45.507), and `docs/HOWTO.md` says how it is done
right, so that the readers of other tracks (TADA, TLFP, TKNW2, TWS4) swap their bodies by a recipe (Q45.506).

1. **`tools/checks/knowledge-door.mjs`** (an optional root as first argument, `finish(...)` of `lib.mjs`), named in `tools/checks/index.json` after `"log-tables"`. It reads the code files of
   `apps/**` and `packages/**` but tests (`isTestPath`, and any `test/` folder), `packages/db/**` and `packages/server/src/knowledge/**`. Comments are no code (`tokens` of `lib.mjs`). It fails on:
   - an import, `export … from`, `import()` or `require` of a file of `server/src/knowledge/` or its `index.ts` that names `listItems`, `readItem`, `coreFacts`, `retrieveKnowledge`,
     `readProfile`, `readImages`, `listSources` or `readSource`, also renamed with `as`; `import *` or `export *` from there (nobody can see what is used);
   - SQL naming `tenant.knowledge_items`, `_sources`, `_crawl_pages`, `_profile` or `_images`, with quotes, other spacing or capitals too (not
     `knowledge_playbook_overrides`: no facts);
   - the Drizzle definitions `knowledgeItems`, `knowledgeSources`, `knowledgeCrawlPages`, `knowledgeProfile`, `knowledgeImages` imported from `@erp/db`;
   - `searchReader` anywhere but in `packages/server/src/procedures/knowledge.ts` (its answer is for a screen, never for a prompt), and `assistantReader` in a file that is not listed
     with a reason (today none): the two readers that may give internal facts;
   - inside the knowledge folder: SQL naming one of the five tables in a file that is not on the fixed list of `inside` below, so that a new file cannot read facts past `read.ts` unseen;
   - inside the knowledge folder too: a call of `defineKnowledgeReader` in any file but `readers.ts`, and an export of it, of `assertKnowledgeReader` or of
     `readHooks` from `index.ts`.
   Each message names file and line and ends with: `read facts with readKnowledge (docs/HOWTO.md, "Read the knowledge base")`.
2. **Exceptions** in `tools/checks/knowledge-door-allow.json`: `{ "outside": [{ "file", "names": [...], "reason" }], "inside": [{ "file", "reason" }] }`. An entry without a reason, for a file that is gone or for a name the file no longer uses fails
   (as `egress-allow.json`). `outside` has
   one entry: `packages/server/src/procedures/knowledge.ts` with `listItems`, `listSources`, `readSource`, `readProfile` (an administrator edits them, grant `customize`) and `searchReader`. `inside` names
   the files of the folder that hold such SQL now (expected: `read.ts`, `items.ts`, `sources.ts`, `profile.ts`, `crawl-job.ts`, `extract.ts`, `restore.ts`), each with what it does with the tables. Any
   other file the check finds is repaired or reported, not excused.
3. **Self-test**: one folder with `expect.txt` per kind of failure under `tools/checks/fixtures/knowledge-door/`: a named import, a renamed import, a namespace import, a dynamic
   import, SQL with quotes, a Drizzle table, a second `defineKnowledgeReader`, `searchReader` in another file, `assistantReader` in a file not listed, SQL in a new file of the folder, `readProfile` outside, a stale exception. Files that must pass (a comment with the table's name, a test file, the
   playbook table) are cases of a new `tools/checks/test/knowledge-door.test.ts`, in the form of the tests that folder has.
4. **`docs/HOWTO.md`**, new section `## Read the knowledge base` directly before `## Use the knowledge base from a module`, at most 45 lines:
   the call with a reader, what each kind of reader gets (the two tables of the common design: who, and `off`/`public`/`all`); choosing one of the seven;
   **adding a reader**: one line in `readers.ts`; `speaksTo` is who hears the text in the end, not who asked for it; a module that reads facts for its own code
   and shows none to a model gets a second reader with `toModel: false`; every new reader is measured by KWS14 without further work and its track's isolation review reads the line;
   facts go into a prompt as data in a block; **`knowledge.search` and `searchReader` answer a person's screen and never enter a prompt** (they give internal facts whatever
   `ai.sends` says): an assistant's action uses `assistantReader`; `revision` instead of a timer, `withheld` never into a text for the public; **swapping the body of an existing reader**
   (TADA's `readBusiness`, the finder of TLFP): call `readKnowledge(db, advertisingReader, { categories, website: true })`, map the fields (`facts`, `website`, `pages` have the
   same names), delete the imports of `listItems` and `listSources`, run the check. In `## Use the knowledge base from a module`, item 1 gets the sentence that both functions read as
   the reader `reply`, and that other modules use `readKnowledge`; the rest of that section stays (TKNW2 adds an item at its end).

## Read

- `autobuild/steps/TWS5-common.md`; `docs/HOWTO.md` "Add a check", "Use the knowledge base from a module"
- `tools/checks/{lib,egress-only,log-tables}.mjs`; `ls -R tools/checks/fixtures/log-tables` and one of its files; one short file of `tools/checks/test/`
- `packages/server/src/knowledge/{index,readers,may-leave}.ts` (names)

## Owns

- the check, its list, fixtures and test, one line in `index.json`, the HOWTO text

## Do not change

- Other checks and their lists; product code. When the check finds a real way round in product code on this branch, stop and report it: it is a leak.

## Done when

- `Verify: exit 0` (common file) is in the report
- `node tools/checks/knowledge-door.mjs`, `pnpm check:selftest` and `pnpm test tools/checks/test/knowledge-door.test.ts` pass
- `test $(ls tools/checks/fixtures/knowledge-door | wc -l) -ge 12`
- `grep -q '^## Read the knowledge base' docs/HOWTO.md`
- the report shows the check failing for `import { coreFacts as c } from '../../knowledge/index.ts'` written into a file of `packages/server/src/inbox/` for a moment

## For the reviewer

Look for a way in that the check misses: a re-export through another file, a string put together, a path with `/src/`, `packages/server/src/index.ts`, `apps/*/server`. What a text check
cannot see is named in its header.

## Out of scope

- Swapping readers of other tracks (TWS5S13 for those in `main` by then).
