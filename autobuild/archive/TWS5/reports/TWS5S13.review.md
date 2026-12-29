# TWS5S13: review

No changes needed.

## Read

- The step's whole diff, `look-up.ts`, `read.ts`, `readers.ts`, `retrieve.ts`, `index.ts`, the inbox's `readContext`, the start of `decideTurn` (to the model call) and `tools/knowledge.ts`, the two HOWTO sections, the check's list.
- **The tool.** The reader is checked by identity and `toModel` while the tool is built, before the retriever matters. `null` is refused too; only an absent reader becomes `replyReader`. The tenant is the closure's. Only category, title and content reach the model and `seen`.
- **The inbox.** The one read uses the turn's handle and `replyReader`; the mapping is the old one, `RENDER_VERSION` is unchanged.
- **Other readers.** I ran the brief's `git grep` again: the same eight files. Apart from the two excepted, the inbox files left only use a field or parameter called `coreFacts`. TADA's `readBusiness` and the finder are not on this branch.
- **Tests.** The new cases seed marked internal facts and assert on what the scripted model received. No existing expectation was changed; the two removed copies of the `ai.sends` insert are the same SQL in `setAiSends`.
- **After the merge.** 58 `restore` tables in the list and in the test; the table list and the isolation inputs hold both tracks' entries once.

## The commit "TWS5: merge repair" (`b5ae70f8d`), reviewed

- `packages/api-contract/openapi/v1.json`: generated again with `tools/api/openapi.mjs`, no difference.
- `packages/server/test/inbox/ai/knowledge.test.ts`: the isolation case now uses a second business with `knowledge.core` on, so a leak would show. I let the tool read the tenant the model names: the case failed (1 of 18). Code restored.
- `docs/DECISIONS.md` and `autobuild/FINDINGS.md`: one line each, in agreement with the change. The patch under `autobuild/failed/` is a record and is not applied.

No frozen contract file is changed by the step or by that commit.

## Run

- The step's `pnpm test` command: exit 0, 92 files, 4,009 tests passed.
- `node tools/checks/knowledge-door.mjs`: ok, 1 exception outside the folder.
- `KWS_STEP=TWS5S13 node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate`: exit 0, KWS15 0 (27 cases). I put `autobuild/kpi.json` and `docs/KPI_LOG.md` back afterwards, so that my run adds no rows.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, since no code changed (`TWS5-common.md`). The builder's log ends with `exit 0 in 2564 s`.

## Notes, nothing to repair here

- Minor: `docs/KPI_LOG.md` has two rows of 2026-12-24 under `TWS5S11` with this step's numbers (70 and 27 cases). They fit a run without `KWS_STEP`, which writes under the default step `TWS5S11`. The readings are right, only the step's name is not.
- `docs/ARCHITECTURE.md` still says that the inbox reads `coreFacts(tenantId)` and that the tool stands on `retrieveKnowledge`; the builder's report hands this to TWS5S16.
