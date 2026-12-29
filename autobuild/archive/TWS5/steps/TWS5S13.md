# TWS5S13 · With TKNW2 merged: the look-up tool, the inbox and every other reader

## Before you start

This step needs TKNW2's code on this branch; the session merged it before it started you. `packages/server/src/knowledge/look-up.ts` missing → write
`STATUS: BLOCKED`, "TKNW2 is not merged", and stop. Do not copy the file from another branch.

## Outcome

Every reader that exists reads through `readKnowledge` (Q45.506). The names and answers of TKNW2 stay.

1. **`lookUpFactsTool(tenantId, seen, options)`** in `look-up.ts`: its retriever by default is `readKnowledge(getTenantDb(tenantId), options.reader ?? replyReader, { query, limit })`, mapped to the three fields of
   `PromptFact`. New is one option, `reader?: KnowledgeReader`: a module that is not a reply names its own (`advertisingReader`; the assistant, whose people may see internal
   facts, `assistantReader`). It is safe as an option because `readKnowledge` accepts only an object of the list. **A tool's result always goes to a model**, so the tool is refused with a `TypeError` when it is
   **built** with a reader whose `toModel` is not `true`: `searchReader` would hand over internal facts at `off`. An object that is no registered reader is refused there too (`assertKnowledgeReader`), not in the
   middle of a run, where the tool would hide it behind "the look-up failed". The tenant stays the closure's; `retrieve` stays for tests; `factsBlock`, texts, limits and answers stay as they are.
2. **The inbox.** `packages/server/src/inbox/ai/reply/generate.ts` reads its core facts with `readKnowledge(db, replyReader, { core: true })` in place of `coreFacts` (the check forbids the old name there).
   Prompt, guard and fingerprint do not change: `RENDER_VERSION` stays.
3. **Other readers.** `git grep -lE "listItems|coreFacts|retrieveKnowledge|tenant\.knowledge_(items|sources|crawl_pages)" -- packages apps ':!packages/server/src/knowledge' ':!**/test/**' ':!packages/db'`
   shows what this branch now holds (two hits are no readers to swap: `packages/knowledge/src/extract.ts`, a function of its own with a matching name, and `packages/server/src/procedures/knowledge.ts`, the listed exception). Swap the body of each by the recipe of `docs/HOWTO.md`, "Read the knowledge base"; TADA's `readBusiness` (`advertising/planner/knowledge.ts`) and the finder's only when they are here. For
   those that are not (when this was planned: both), nothing is built; name them in the report under `For the chain session:` with the recipe's title.
4. **Cases.** In `packages/server/test/inbox/ai/knowledge.test.ts` and `packages/server/test/knowledge/look-up.test.ts` (added, none changed): an internal fact reaches neither the system text nor a tool result of a reply, at any setting; `off`: no fact in
   the prompt and "no fact matches" from the tool; the tool built with `assistantReader` finds an internal fact at `all` only; a hand-made reader and `searchReader` throw when the tool is built. `kws14.test.ts` gets the tool with each
   registered reader that has `toModel`, and for the others that no tool can be built, `kws15.test.ts` a whole reply turn with the scripted model at each setting.
5. **What both tracks changed.** Check after the merge: the number of `restore` tables in `packages/db/test/tenant-tables.test.ts` equals the entries of `TENANT_TABLES` and holds TKNW2's one and the two here (56 when this was planned; `main` has added others since); the lists of tenant tables, row factories, grants and isolation inputs hold both
   tracks' entries once; `docs/HOWTO.md` "Use the knowledge base from a module" and "Read the knowledge base" do not contradict each other. In the former, item 1 (import and call `coreFacts` and `retrieveKnowledge`)
   becomes: call `readKnowledge` with your reader; and in TKNW2's item on `lookUpFactsTool` the sentence "Without a model loop, call `retrieveKnowledge` or `coreFacts`." becomes the same, and the option `reader` is named. The check forbids
   what the old sentences tell a module to do.
6. The sections of a playbook a workspace wrote itself (`knowledge_playbook_overrides`) are instructions for its replies, not facts; `ai.sends` does not cover them, their own key `knowledge.playbooks` does. Write that as a line of
   `docs/DECISIONS.md` and into the setting's help text only if the text would otherwise promise more.
7. If this step changes `read.ts`, measure the speed again (about 2 minutes, nothing beside it): `KWS_STEP=TWS5S13 node tools/kpi/knowledge.mjs --only TWS5-SPEED`; the last reading was 17.2 ms of 20 ms.
8. The report has `Plan changes needed:` (briefs TWS5S14 to TWS5S16) or `none`.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/server/src/knowledge/{look-up,read,readers,index}.ts`; `packages/server/src/inbox/ai/reply/generate.ts` (`readContext`, `decideTurn`); `packages/server/src/inbox/ai/tools/knowledge.ts`
- `packages/server/test/knowledge/{look-up.test,kws14.test,kws15.test,support}.ts`; `packages/server/test/inbox/ai/knowledge.test.ts` lines 1 to 200 and 360 to 480
- `tools/checks/knowledge-door-allow.json`; `docs/HOWTO.md`, the two sections

## Owns

- `look-up.ts` (the retriever and one option), the one read in `generate.ts`, other readers by item 3, added cases, HOWTO lines, `docs/SETTINGS.md` if a text changed

## Do not change

- TKNW2's existing cases, `prompt/render.test.ts`, `playbooks.ts`, its migrations and answers; the recorded answers; every frozen file. No exception is added to the check for a file that reads facts.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/knowledge packages/server/test/inbox/ai packages/server/test/isolation packages/db/test/tenant-tables.test.ts packages/server/test/procedures/knowledge.test.ts` passes, TKNW2's cases unchanged
- `node tools/checks/knowledge-door.mjs` passes and `outside` of its list still holds one entry
- `node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate` exits 0
- the report has the sections of items 3 and 8

## For the reviewer

The merge of TKNW2 may have needed repairs, made before this step in a commit of its own, "TWS5: merge repair". Nobody has reviewed it: `git log --oneline --grep 'TWS5: merge repair'`, then review that commit too, whichever files it
touches (none: say so).

## Out of scope

- New automations; playbooks; the attack cases (TWS5S14).
