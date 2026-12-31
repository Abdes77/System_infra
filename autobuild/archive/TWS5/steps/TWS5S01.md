# TWS5S01 · Today's answers of the knowledge base, recorded

> **Work already done, 23 December 2026.** An earlier builder's work is in `autobuild/failed/TWS5S01.patch`; read
> `autobuild/failed/TWS5S01.md`, apply it (`git apply autobuild/failed/TWS5S01.patch`), check it against this brief,
> finish what is missing, then run the checks and one full `pnpm verify`. Do not start again from nothing.

## Outcome

`coreFacts`, `retrieveKnowledge` and `knowledge.search` will soon get new bodies (TWS5S06). This step records what they answer today, so
that the new bodies can be proven to answer the same while every fact is public (Q45.506). You change no product code. From the next step
on your two files are frozen: a recording that misses a case cannot catch a change there.

1. `seedFacts(t, facts)` in `packages/server/test/knowledge/support.ts`: the function `seed` of `retrieve.test.ts` moved there unchanged
   (with its type), imported by `retrieve.test.ts` (its cases stay as they are) and by your test.
2. `packages/server/test/knowledge/old-names.test.ts` with the recording `packages/server/test/knowledge/old-names.recorded.json`. The test
   seeds its own tenants in one `beforeAll`, each made with `knowledgeTenant()` of `support.ts` (it grants `knowledge.core`: without it the later code
   rightly answers nothing and the recording would be of no use): one with `FACTS` of `retrieval-set.ts`; one with more core facts than 60 (as `capped` of
   `retrieve.test.ts`: website, manual and import facts, a pinned fact outside the core, an archived one); one with no fact. Every id
   comes from `newId()`, the ids sorted and given in the order of the facts, so ties fall the same way in every run.
3. Cases, each compared as `JSON.stringify` of the answer with every id replaced by `#<index of the fact>` (so order, key order and every
   byte count):
   - `coreFacts` of the three tenants;
   - `retrieveKnowledge` for every entry of `QUESTIONS` with no limit, and for six of them with limits 1, 3, 20, 100, 0, -5 and 2.7;
   - `retrieveKnowledge` for `''`, `'?!'`, `'ok thanks!'`, `'roof & | ! :* ((('` and a text of 5,000 characters;
   - `knowledge.search` through `testApp()` as an administrator and as a plain member: five questions, with and without `limit`, the
     answer's `data` (tenant with `knowledge.core`), and the status and code in a tenant without the feature.
4. `KNOWLEDGE_RECORD=1 pnpm test packages/server/test/knowledge/old-names.test.ts` writes the recording from the code as it is; without the
   variable the test only compares, and fails when the file is missing or holds a case the test does not run.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/server/src/knowledge/retrieve.ts`; `packages/server/test/knowledge/{support,retrieve.test,retrieval-set}.ts`
- `packages/server/test/procedures/knowledge.test.ts` lines 1 to 215 (how a workspace, a member and the calls are made) and the case of `knowledge.search` near line 570

## Owns

- `packages/server/test/knowledge/{old-names.test.ts,old-names.recorded.json,support.ts}`; the import in `retrieve.test.ts`

## Do not change

- `packages/server/src/**`: the recording is of today's code. The assertions of `retrieve.test.ts`.

## Interfaces

- Provides `seedFacts` to the later tests of this track, and the frozen recording to TWS5S06.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/knowledge/old-names.test.ts packages/server/test/knowledge/retrieve.test.ts` passes, twice in a row, without `KNOWLEDGE_RECORD`
- the recording holds at least 60 cases: `node -e 'const r=JSON.parse(require("node:fs").readFileSync("packages/server/test/knowledge/old-names.recorded.json","utf8"));if(Object.keys(r).length<60)process.exit(1)'`
- `git diff --name-only HEAD -- 'packages/*/src/*' apps tools` prints nothing
- the report names one line of `retrieve.ts` you changed for a moment (the order or the limit) to see the test fail, and that you put it back

## For the reviewer

Try two small changes of `retrieve.ts` yourself (drop `origin = 'website'` from an order, drop a returned key), see a case fail for each, and
restore the file. A change that no case notices is a missing case: add it and record again (from the untouched code).

## Out of scope

- Audiences, settings, any change of behaviour.
