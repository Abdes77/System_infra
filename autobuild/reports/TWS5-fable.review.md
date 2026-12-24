# TWS5: independent review of the whole track (Fable, high)

Two defects found and repaired, both low. No way found by which a stored internal fact reaches a text for the public or a model. Three notes left open, all low.

Read: `git diff origin/main...HEAD` (the product code of the track in full, the attack cases, the check and its self-test; the KPI tools and the earlier tests in part), the commit "TWS5: merge repair" (b5ae70f8d), `git diff HEAD` (the last reviewer's repairs), the design's section 6. My findings were formed before I opened anything under `autobuild/reports/`; I read `TWS5S14.review.md` only after my repairs were made and tested.

## Found and repaired

1. **Low, F-4542: the check `knowledge-door` did not see an import of the knowledge folder through a name of package.json.**
   - The check knew a path into `packages/server/src/knowledge/` by its text only: a relative path, or `@erp/server/knowledge/…`.
   - With `"./facts": "./src/knowledge/items.ts"` among the `exports` of `@erp/server`, `import { listItems } from '@erp/server/facts'` passed in any app or package. So did `import *`, a name with `*` or a folder, and an `imports` name (`#facts`). A file that does not say "knowledge" was not even parsed.
   - This track itself added such a name (`./knowledge/restore` in `packages/server/package.json`), so the form is a likely one.
   - Repair in `tools/checks/knowledge-door.mjs`: `readAliases` (line 182) reads `exports` and `imports` of every package of the workspace, `leadsTo` (line 220) follows a module path to the file it names, and `ALIAS_WORDS` (line 259) has such a file parsed.
   - Test: `tools/checks/test/knowledge-door.test.ts`, "fails a way in by a name that package.json gives to a file of the folder (F-4542)". It fails without the repair (seen with the list of names emptied) and passes with it.
   - No code used such a name: nothing was exposed. The check passes on the repository (1,895 files).

2. **Low, F-4543: a tenant restore to a point between the start and the commit of the write that marked a fact internal made the fact public again.**
   - `keepStricterAfterRestore` read what was in force from the audit entries dated after the restore point.
   - An entry is dated when its transaction begins (`at … default now()`); the snapshot holds what was committed by the point. A mark `internal`, or `ai.sends` set to `off`, written across the point is dated before it and missing in the snapshot: the fact came back public, or the looser setting came back, and the hook saw nothing.
   - Repair in `packages/server/src/knowledge/restore.ts`: the hook also counts the entries of the 60 s before the point (`STRADDLE_MS`, line 25; used at line 94). A tenant's write lasts 32 s at most, and a restore point is at least 60 s old. An older entry does no harm: the last one that names an audience or sets the setting is what was in force, and only the stricter of it and the snapshot is kept.
   - Test: `packages/server/test/isolation/knowledge-readers.test.ts`, "TWS5 attack 13". It fails without the repair (`['public', 'public', 'public']` in place of `['internal', 'public', 'public']`) and passes with it. A fact marked and made public again before the point stays public.
   - The window was the length of one write, so the chance was small.

Both are in `docs/security/findings.json` and its lock (`"step": "TWS5S14"`), `docs/BUILD_REPORT.md` was rewritten by `findings.mjs --report --write`, and two lines are at the end of `docs/DECISIONS.md`.

## Open, low (not repaired)

- **The setting `off` and a page under way.** `runKnowledgeExtractIfAllowed` reads the setting once at the start of a run (`extract-gate.ts:23`). A run that passed it still sends its one page if `off` is set in the few reads before the model call. The file says so ("counts from the next page on"), and attack 11 tests exactly that. A second look just before the call would narrow the gap, not close it.
- **A file of a test folder that product code loads** is not read by `knowledge-door` (test folders are skipped). No product file loads a test file today. It is now named in the check's list of what a review has to see, with a bundler's alias.
- **Time as a source.** The search reads the word index before the audience (`given` is not materialized, `read.ts:218-222`), so how long a search takes can depend on internal facts that match. The answer, the order, `withheld` and `revision` do not (attack 8). Not measured; I see no practical use of it.

I agree with the two rows the track already holds: TWS5-TWS5S14-3 (a restore to before a website fact existed loses its mark; only the website's own words can come back) and TWS5-TWS5S14-4 (`knowledge_images.hidden` is not kept by the hook; nothing writes the table yet, TWS11 has to extend the hook). I found both on my own before reading them.

## The questions of the brief

Files are in `packages/server/src/knowledge/` unless named.

**Can an internal fact reach a text for the public?** No way found for a stored internal fact.
- Reader: the audience is a condition of the one sub-query every part reads, `read.ts:222`; an internal fact is never selected, so it takes no place in a limit or a rank.
- Setting: `may-leave.ts:22-28`; a stored value that is not one of the three words is `off`, `may-leave.ts:48`. The preset layer is not read, and the registry refuses a preset for a key whose scopes are `tenant` only.
- Search: `knowledge.search` reads as `searchReader` for a signed-in member, `procedures/knowledge.ts:328`; it is not a public API procedure, and the portal has its own API.
- Tool: an unregistered reader and one that may not feed a model are refused when the tool is built, `look-up.ts:146-147`; the input has one field, `look-up.ts:62`, and the tenant is closed over.
- Old names: both read as `replyReader`, `retrieve.ts:44` and `:61`.
- Revision: a public reader's is made of the public rows only, `read.ts:411-418`.
- Count: `withheld` is a number that does not depend on the question, `read.ts:409`. No product code puts it into a text.
- Error: a made-up reader throws before any query, `read.ts:367`; a failed look-up gives the model a fixed text, `look-up.ts:165`.
- Event: the payload is `{ id }`, `items.ts:323`, `:396`, `:450`, `:485`; the profile's is `{ version }`.
- Extraction: the titles sent are public ones only, `extract.ts:181`; the quote of an internal fact of the same site is not stored again, `:359` and `:368`; an internal fact is not changed, `:379` and `:409`.
- Restore: the stricter audience and setting stay, `restore.ts:37`, `:57`, `:94`, with the repair above.
- Residual, as the threat model says: another sentence of the public website that says the same in other words becomes a new public fact.

**Can a reader be registered from data, changed or imitated?** No. The list closes when the module has loaded (`readers.ts:33`, `:90`), each reader is a frozen copy (`:41`) known by identity (`:97`), and no function finds a reader by a key.

**Does `knowledge-door` miss a way in?** It did: F-4542 above. The folder's exports that give facts are all in the check's list of doors. The app's database role has no search path into `tenant`, so SQL without the schema does not run. `@erp/db` does not export the table definitions. `templates/` holds JSON only.

**Is the table of `mayLeaveAt` the one of the design?** Yes, `may-leave.ts:22-28`: `off` nothing, `public` the public facts and the profile, `all` also internal facts for readers that speak to members. A reader without `toModel` does not depend on the setting.

**Is every statement bound to the handle's tenant?** Yes. Every statement in `read`, `may-leave`, `items`, `profile`, `extract`, `crawl-job` and `restore` names `tenant_id = $1` from `tx.tenantId`, the sub-selects and the audit source included (`restore.ts:37`, `:40`, `:57`). The tool and the old names take the tenant from the run, never from the model's input.

**Guards removed one at a time**, each file restored from a copy afterwards:

| Removed | Case that failed |
| --- | --- |
| 1: `audience = any($2)` of `read.ts:222` | attack 1 |
| 2: `assertKnowledgeReader` of `read.ts:367` | attack 2 |
| 5: the two refusals of `look-up.ts:146-149` | attack 5 |
| 7: the comparison of quotes, `extract.ts:368` | attack 7 |
| 7: `audience = 'public'` of the titles sent, `extract.ts:181` | attack 7 |

**The commit "TWS5: merge repair" (b5ae70f8d):** correct. The isolation case of `packages/server/test/inbox/ai/knowledge.test.ts` became stricter: the other business now has `knowledge.core`, without which it answered nothing and a leak would not have shown. `packages/api-contract/openapi/v1.json` gains `legalEntity`, as `main` has it. No TKNW2 code was changed.

**The last reviewer's repairs (`git diff HEAD`):** correct. `overlaps` now also refuses a quote moved along the sentence; the loop's bound is right (a full overlap is caught by the containment before it). The check's two additions fail the forms they name.

**Earlier tests:** none loosened. The changed expectations of `imports.test.ts`, `swap.test.ts`, `tenant-tables.test.ts` and `registry.test.ts` add the new hook, tables and module.

**Double code (rule 15):** none. The search exists once, in `read.ts`; `coreFacts`, `retrieveKnowledge` and the tool are thin callers.

**Copied files (rule 7):** the rows of `THIRD_PARTY.md` for `read.ts` and `retrieve.ts` are there (owner's own code). My repairs copy nothing.

Not reviewed: screens. The track builds none, and no screen for the facts exists yet (`autobuild/UI_DEFERRED.md`, track TKNW).

## Checks after my changes

- `pnpm test packages/server/test/isolation packages/server/test/knowledge packages/server/test/inbox/ai`: exit 0, 97 files, 4,240 tests passed.
- `pnpm test tools/checks/test/knowledge-door.test.ts`: 11 passed. `pnpm test packages/server-admin/test/restore/knowledge-replay.test.ts`: 20 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (`check` again after the last edit).
- `node tools/checks/findings.mjs --closed TWS5S14`, `--schema`, `--report`: ok. `TWS5 attack <n>:` titles: at least 12.
- Not run: the full `pnpm verify` (a reviewer runs the step's tests and the three parts, `autobuild/steps/TWS5-common.md`), `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` (the gate's).

Files I changed: `tools/checks/knowledge-door.mjs`, `tools/checks/test/knowledge-door.test.ts`, `packages/server/src/knowledge/restore.ts`, `packages/server/test/isolation/knowledge-readers.test.ts`, `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/BUILD_REPORT.md`, `docs/DECISIONS.md`. Nothing under `autobuild/` but this report.

Frozen contract files changed by the track or by this review: none.
