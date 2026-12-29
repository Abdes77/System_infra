# TWS5S14: review (the step and the whole track)

Three problems found and repaired, two low ones left open. Read: `git diff origin/main...HEAD` (the product code in full, the tests of this step in full, the earlier tests and the KPI tools in part), the merge repair, the design's section 6.

The brief asks for findings before any report is read. I opened `autobuild/reports/TWS5S14.md` first, by mistake, so my view of this step was not formed blind. No other report was opened. The second review by another model matters the more for it.

## Found and repaired

1. **Medium: F-4540 was not closed.** A quote moved along the sentence came back as a public fact. The repair only saw a quote that holds, or is held by, the internal one. "cover for the first owner of the home. Free parking stands" begins later and ends later, holds neither, and was stored as `public`.
   - `overlaps` in `packages/server/src/knowledge/extract.ts` now also refuses two quotes when one ends with at least three words (`MIN_QUOTE_WORDS`) the other begins with.
   - Attack 7 has both directions. It failed before the repair and passes now. It also asserts that every variant passes `verifyFacts`, so a variant dropped earlier cannot make the case pass for nothing.
   - The texts of F-4540 in the findings file and its lock are corrected, and one line is in `docs/DECISIONS.md`.
2. **Low: `knowledge-door` missed a door function under a new name.** In the knowledge folder `const all = listItems; export { all }` and `export const all = listItems as X` passed, though the check says it refuses an export under another name. Constants, casts and brackets are now followed.
3. **Low: `knowledge-door` missed the list of readers inside the folder.** `KNOWLEDGE_READERS.find((r) => !r.toModel)` gives `searchReader` without its name. The list may now be named in `readers.ts` only.

The new cases for 2 and 3 are in `tools/checks/test/knowledge-door.test.ts`; they fail with the old check. No product code used either form.

## Open, low

- TWS5-TWS5S14-4 (new): `tenant.knowledge_images.hidden` is a privacy choice that a restore would undo. Nothing writes the table yet; TWS11, which adds the writer, has to extend the replay hook.
- TWS5-TWS5S14-3 (the builder's): a restore to before a website fact existed loses its mark. I agree with the reasoning and with "low": only words of the tenant's own public website can come back.

## The questions of the brief

Files are in `packages/server/src/knowledge/` unless named.

**Can an internal fact reach a text for the public?** I found no way left for a stored internal fact. The words of its website quote have the residual named below.
- Reader, setting, search: the audience is a condition of the one sub-query, `read.ts:222`; what a reader may have is `may-leave.ts:25-27`.
- Old names: both read as `replyReader`, `retrieve.ts:44` and `:61`.
- Tool: a reader that may not feed a model is refused, `look-up.ts:147`.
- Revision: a public reader's is made of public rows only, `read.ts:177` and `:413`.
- Count: `withheld` is a number that does not depend on the question, `read.ts:409`.
- Error: a made-up reader is refused before any query, `read.ts:367`; the tool logs a failure and gives the model a fixed text.
- Event: the payload is `{ id }`, `items.ts:323`, `:396`, `:450`, `:485`.
- Extraction: titles sent are public ones only, `extract.ts:181`; an internal quote is not stored again, `:368`; an internal fact is not changed, `:379` and `:409`.
- Restore: the stricter audience stays, `restore.ts:23-30`.
- Residual: another sentence of the public website that says the same in other words is a new public fact. The threat model names it.

**Can a reader be registered from data, changed or imitated?** No. The list is closed when the module has loaded (`readers.ts:33`), each reader is frozen (`:41`) and known by identity (`:97`).

**Does `knowledge-door` miss a way in?** It did, twice (2 and 3 above). What a text check cannot see stands in its header: a name or path put together, a function that hands on what it read, and, added now, a call of the handler of `knowledge.search` through the router. I searched for such a call in the server and the apps and found none.

**Is the table of `mayLeaveAt` the one of the design?** Yes, `may-leave.ts:23-28`: `off` nothing, `public` the public facts and the profile, `all` also internal ones for readers that speak to members. A reader without `toModel` does not depend on the setting.

**Is every statement bound to the handle's tenant?** Yes. Every statement on the knowledge tables in `read`, `may-leave`, `extract`, `items`, `profile`, `sources` and `restore` has `tenant_id = $1` (or inserts it) from `tx.tenantId`; row security holds beneath it.

**Guards removed one at a time**, each restored afterwards (compared byte for byte):

| Removed | Cases that failed |
| --- | --- |
| 1: public readers get every audience | 1, 3, 4, 5, 7, 8, 12 |
| 2: the identity check | 2, 3, 5 |
| 5: the `toModel` check of the tool | 5 |
| 5: `coreFacts` reads as `searchReader` | 5 |
| 7: the comparison of quotes | 7 |
| 7: public titles only in the request | 7 |
| 7: internal facts of the same site | 7 |

**The commit "TWS5: merge repair" (b5ae70f8d):** correct. The changed case of `packages/server/test/inbox/ai/knowledge.test.ts` is stricter: without `knowledge.core` the other business answered nothing, so a leak would not have shown. `packages/api-contract/openapi/v1.json` gains `legalEntity`, which `main` has too. The patch kept under `autobuild/failed/` is not applied.

**Double code (rule 15):** none found. `coreFacts`, `retrieveKnowledge` and the tool are thin callers of `readKnowledge`.

**This step's other work:** `ai_off` names the setting by its label, and the row in `docs/THREAT_MODEL.md` matches the code. No copied file, no secret, no stub.

## Checks after my changes

- `pnpm test packages/server/test/isolation packages/server/test/knowledge packages/server/test/inbox/ai tools/checks/test/knowledge-door.test.ts`: exit 0, 98 files, 4,249 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/findings.mjs --closed TWS5S14`, `--schema`, `--report`: ok. The count of `TWS5 attack <n>:` titles is at least 12.
- The full `pnpm verify` was not run again after my changes, as `autobuild/steps/TWS5-common.md` says for a reviewer. `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` are left to the gate.

Frozen contract files changed by this step or this review: none.
