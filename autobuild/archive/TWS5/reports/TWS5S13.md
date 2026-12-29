STATUS: DONE

# TWS5S13: With TKNW2 merged: the look-up tool, the inbox and every other reader

## Built

- `packages/server/src/knowledge/look-up.ts`: `lookUpFactsTool` reads with `readKnowledge` by default, as `replyReader` or as the new option `reader`. While the tool is built, an object that is no registered reader throws `UnknownKnowledgeReaderError` and a registered reader without `toModel` throws a `TypeError`. Texts, limits, answers, `factsBlock` and `retrieve` are as they were.
- `packages/server/src/inbox/ai/reply/generate.ts`: the core facts come from `readKnowledge(db, replyReader, { core: true })`. Prompt, guard, fingerprint and `RENDER_VERSION` are unchanged.
- `docs/HOWTO.md`, "Use the knowledge base from a module": items 1 and 5 name `readKnowledge` and the option `reader`. "Read the knowledge base" needed no change; the two sections agree.
- `docs/DECISIONS.md`: two lines (playbook sections and `ai.sends`; the two errors of the tool).
- Tests: 29 new cases in all (KWS14 19, KWS15 3, look-up 4, inbox 3). New `packages/server/test/knowledge/reply-support.ts` runs one whole reply turn; `setAiSends` in `support.ts` replaces the two copies of that insert in `kws14.test.ts` and `kws15.test.ts`.

## Items of the brief

1. Tool: done, see above.
2. Inbox: done.
3. Other readers: none left to swap. The brief's `git grep` gives eight files. `packages/knowledge/src/extract.ts` and `procedures/knowledge.ts` are the two the brief excepts. The other six are in the inbox: `reply/generate.ts` was swapped; `contract.ts`, `guard.ts`, `build.ts`, `business-block.ts` and `sample.ts` only use a field or parameter called `coreFacts` and read nothing.
4. Cases: added in the four files; no existing case or expectation was changed.
   - `inbox/ai/knowledge.test.ts`: at each setting, no internal fact in the system text or a tool result; at `off`, no fact and "no fact matches".
   - `look-up.test.ts`: `assistantReader` finds an internal fact at `all` only; `searchReader`, hand-made, copied and derived readers throw when the tool is built, also with an own `retrieve`.
   - `kws14.test.ts`: the tool with each of the 6 readers that feed a model, at each setting (18 cases), and that none can be built for the others (1).
   - `kws15.test.ts`: a whole reply turn with the scripted model at each setting (3).
   - The new cases catch the fault they are for. I broke the code four times and restored it each time: inbox reading as `assistantReader` (2 cases failed), tool defaulting to `assistantReader` (3), no `toModel` check (2), no `assertKnowledgeReader` (1).
5. After the merge: 58 `restore` tables in `packages/db/test/tenant-tables.test.ts` (58 entries in `TENANT_TABLES`), with `knowledge_playbook_overrides`, `knowledge_profile` and `knowledge_images`. Tenant tables, row factories, grants (`client-role.extras.json`) and isolation inputs (`isolation-inputs/knowledge.ts`) hold both tracks' entries once. Nothing to repair.
6. The line is in `docs/DECISIONS.md`. The setting's help text speaks of facts and the website only, so it did not change, nor did `docs/SETTINGS.md`.
7. `read.ts` was not changed, so the speed was not measured again.

## Done when

Verify: exit 0 in 2564 s

- That was the second full run (78,225 passed, 52 skipped, 0 failed). The first ended with exit 1 after 2,599 s: one test outside the track, `tools/db/prune-test-tenants.test.ts` (cutoffs, d), hit its 120 s limit. It passed alone (41 of 41, 30 s) and is a known finding; row TWS5-TWS5S13-2. Before the second run I deleted 3,112 closed test tenants from the local test database with the repository's own `tools/db/prune-test-tenants.mjs --all`. No code changed between the two runs.
- `pnpm test packages/server/test/knowledge packages/server/test/inbox/ai packages/server/test/isolation packages/db/test/tenant-tables.test.ts packages/server/test/procedures/knowledge.test.ts`: 92 files, 4,009 tests, all passed. TKNW2's cases are unchanged (`git diff` removes no line of `inbox/ai/knowledge.test.ts`, and one import line of `look-up.test.ts`).
- `node tools/checks/knowledge-door.mjs`: `knowledge-door ok: 1702 files, 1 exceptions outside the folder, 7 files of the folder with SQL`. Before the step it failed on `generate.ts`. Its list was not touched.
- `KWS_STEP=TWS5S13 node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate`: exit 0. KWS14 0 (70 cases, 0 failed), KWS15 0 (27 cases, 0 failed).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Reused: `readKnowledge`, `assertKnowledgeReader`, the AI SDK's `tool` and `MockLanguageModelV4`, the inbox's test support. No search for outside code: the step is platform-specific.

Deviations:
- Small edits outside "Owns": a comment in `inbox/ai/contract.ts` that named `coreFacts`, the "changes made" cell of `generate.ts` in `THIRD_PARTY.md`, and two rows in `autobuild/FINDINGS.md`.

Skipped: none.

UI deferred: none.

For the chain session:
- TADA's `readBusiness` (`advertising/planner/knowledge.ts`) is not on this branch; nothing was built. Recipe: `docs/HOWTO.md`, "Read the knowledge base", item "Swapping the body of an existing reader", with `advertisingReader`.
- The finder of TLFP is not on this branch either; nothing was built. Same recipe, with `finderReader`.

Plan changes needed:
- TWS5S14: attack 5 can use `replyTenant` and `replyTurn` of `packages/server/test/knowledge/reply-support.ts` for its reply turn. For the tool, `searchReader` throws `TypeError`; a spread copy or a made-up reader throws `UnknownKnowledgeReaderError`. It may also correct the catalog message `ai_off` (finding TWS5-TWS5S13-1): it says the workspace "sends nothing to the AI", but `off` covers facts and the website only; customers' messages and playbook sections still go.
- TWS5S15: none.
- TWS5S16: TKNW2's section in `docs/ARCHITECTURE.md` still says that the inbox reads `coreFacts(tenantId)`, that the tool stands on `retrieveKnowledge`, and that a module without a model loop calls those two. As 0 lines may be deleted there, the new TWS5 section must say that `readKnowledge` replaced them and name the option `reader`. The `docs/HOWTO.md` comparison is done as of this step.

For the reviewer: the commit "TWS5: merge repair" is `b5ae70f8d`. It touches `packages/api-contract/openapi/v1.json`, `packages/server/test/inbox/ai/knowledge.test.ts`, `docs/DECISIONS.md`, `autobuild/FINDINGS.md` and `autobuild/failed/TWS5-midnight-sealed-path.patch`.
