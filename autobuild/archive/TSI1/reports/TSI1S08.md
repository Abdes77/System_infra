STATUS: DONE

# TSI1S08: The first automation: facts from a website

`knowledge.extract` runs through `withVersion`. The version in the code gives the recorded requests, 200 of 200, and the existing tests of the stored facts, page marks and usage pass unchanged.

New: `packages/server/src/knowledge/automation.ts` (the definition) and `automation-run.ts` (registering, the question before each fact, the outcome of a page, `results`). Changed: `model.ts`, `extract.ts`, `jobs.ts`, `automations/definitions.ts`. Tests: `packages/server/test/automations/knowledge-extract.test.ts` (35), additions to `knowledge/model.test.ts` and `knowledge/extract.test.ts`.

## Done when

1. **Recorded requests and tests.** `node autobuild/steps/tsi1-checks.mjs fixtures`: `tsi1 fixtures ok`, exit 0. `tsi1-checks.mjs tests packages/server/test/automations packages/server/test/knowledge packages/server/test/isolation/knowledge.test.ts`: `265 tests passed in 16 files`, `tsi1 tests ok`. The three recorded files are untouched.
2. **Through the whole job.** `knowledge-extract.test.ts`, "the request":
   - The job sends the recorded request for the seven recorded inputs a tenant without facts can have (route `default`, no known facts), compared by hash.
   - With another version in use, only the look-for list, the wording and the tool description differ.
   - The fixed text around the parts is the same for a content that tries to undo it and for made-up contents that `checkContent` accepts (`fast-check`). This one builds the request with `extractionInput`, not through the job.
3. **The cases**, each through the job:
   - 0, 1, 2, 3 and 4 of 4 facts refused (half is no failure); an unreadable answer (no tool call, no list); an empty list.
   - A repeated run; a page superseded during the call (no unit, no record, no totals); a model that throws (nothing counted).
   - `edited_by` set by an edit, an archive and a change of position; a removed source; two addresses that lead to one page; seven instructions and one good fact.
   - Each of the eight drop reasons. What exactly is asked for each reason is checked on `askLimits` directly.
4. **Two versions on one page**: neither gets a value within 336 hours. A page with an older fact, even an archived one, has no value.
5. **Unchanged behaviour**: every existing case of `extract.test.ts` passes with its expectations as they were. One assertion was added, for the label in the audit entry.
6. **Split.** `tsi1-checks.mjs split packages/server/test/automations packages/server/test/knowledge/extract.test.ts`: `165 tests passed in 8 files`, `tsi1 split ok`.
7. **Static checks**: `node tools/verify.mjs --only typecheck` exit 0 in 51 s, `--only lint` exit 0 in 10 s, `--only check` exit 0 in 135 s. One test file was edited after that; the full run below, on the final code, ran all three again, green.

Verify: exit 0 in 2262 s

The full run was made once: 78,700 passed, 0 failed, 52 skipped. Its stamp is in `TSI1S08.runs.json`, its log is `/tmp/tsi1-full.log`.

I also put seven faults into `automation-run.ts` and `extract.ts`, one at a time (half refused counts as failed, no check for a second version, no check for older facts, no cut at the next version, edited facts counted, instructions counted, `same_page` always true). The tests found all seven.

Deviations:
- **`runKnowledgeExtract` registers the automation too**, not only `registerKnowledgeJobs()`. `withVersion` throws for an automation that is not registered, and `isolation/knowledge.test.ts` and `extract.test.ts` call the handler directly. Registering again changes nothing.
- **`raw` leaves out facts created since another version first read the page**, also when that was after the 336 hours. Rule 6 names no such bound, but results asked for late would otherwise credit the first version with facts of the second.
- "Another row of the same unit (another version)" is read as another `number`. A row of the same version in another trial does not count as another version.
- Three expectations in `model.test.ts` got `readable`, because `askForFacts` now answers it as rule 4 asks.

Skipped: none.

Existing code used: `defineAutomation`, `withVersion`, `noted`, `meanBefore`, `pageKey`, `sha256Hex`. No registry search: nothing generic to implement.

Frozen files changed: none.

For the reviewer:
- `same_page` is compared once per run, after the model answered: tenant of `ctx.db`, source and page hash against those taken from the run at its start. The test gives a run the database of another tenant: nothing is stored in either tenant and the touch is recorded.
- A fact `verifyFacts` let through and `mayAct` refuses is not in the audit's `dropped` count. In this track only `other_page` can do that; once staff set `facts_per_page`, it can happen there too.
- Runs on the process's own base (number 0) leave no row. If one stores facts on a page within the 336 hours of a version's unit, that version is credited with them, and `results` cannot see it. The audit entry says `knowledge.extract@0`.
- A fact with the same category and title on two pages of a site is one row, and its `page_url` follows the page read last. The first page then loses it from `raw`, and the second has no value because the fact is older than its unit.
- Time in a run: picking the version may add up to 1 s before the call and the record up to 4 s after the store (S06). With the call limit of 14 s that leaves about 1 s for the reads and the store in the worst case. I did not measure a run with all of these at their limit.

For S07:
- `results` reads each source once and calls `meanBefore` once per unit that has a `raw`. The mean sees only stored numbers, so units of one crawl handed in together do not count for each other: a tenant's first batch gets `raw` and no value.

For the documents:
- The unit is `<source id>:<sha256 of pageKey(final address)>`; codes of a failed unit are `fact_not_on_page` and `answer_not_readable`.
- The audit entry of `knowledge.item.extract` has `automation: 'knowledge.extract@<number>'`.
