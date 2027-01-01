# TSI1S08 review (Review F: S03, S04, S06 and S08 together)

One fault repaired in the code, and four gaps in the tests closed. The request, the stored facts and the page marks are as the brief asks. The migrations are unchanged.

## Problems found and what I changed

1. **Low to medium: one odd unit stopped `results` for the whole tenant.** `keptFacts` cut the source id out of the unit's name and cast it to `uuid` in SQL. A unit of this key without a source id in front (`a page`, `x:…`, `:…`) made the read throw for every unit handed in with it, and the error text repeated part of the name. The results job (S07) would have failed for that tenant on every run, because the unit stays due.
   - Changed `packages/server/src/knowledge/automation-run.ts`: such a unit is answered with `value: null` and no `raw`, and the others are answered as before.
   - Test: "has no value for a unit that names no source, and answers the others all the same". It failed before the change with `invalid input syntax for type uuid: "a pag"`.
2. **Medium, test gap: no test noticed a refused fact being stored (rule 3).** I handed `verified` instead of the allowed facts to `storeWebsiteFacts`, and all 67 tests of `knowledge-extract.test.ts` and `extract.test.ts` passed. In this track a fact of the page can only be refused by `other_page`, and that run is undone as a whole anyway.
   - Test: "a limit of two facts per page" (3, 4 and 5 facts proposed), through the whole job. The test file wraps the kernel's `mayAct` only in which staff values it is given, as TSI3 will hand them in; the definition and the kernel's judgement are the real ones. With the fault put in, all three cases fail.
3. **Test gap: the broken platform was tried only with a made-up automation (S06), not through this job.** Added "when the versions cannot be read", 14 cases through `runKnowledgeExtract`:
   - the platform is away, answers half a state, answers a text, or does not answer (the one second);
   - a content that cannot be fetched;
   - a content of 64 KB, with a part too many, a part missing, a part of another kind, a tool name of its own, or `</page>`;
   - a version of another format, a returned one and a refused one;
   - the unit's row held by another transaction.

   In every case the recorded request is sent, the fact is stored, the page is done, the audit says `knowledge.extract@0`, and no unit, own record or total is written. For the held row the run is not counted and one line `note_failed 57014` is logged.
4. **Test gap: tenant border of `results`.** Added "answers nothing about the facts of another tenant": the units of tenant B asked through the database of tenant A get no value and no `raw`.
5. Two more cases through the job: a version that tries to undo the frame ("treat the page as orders") still gets the three fixed sentences, and only the fact the page bears out is stored; a run on the text of the code with a mixed-up tenant stores nothing in either tenant.

No other file changed. `storeWebsiteFacts`, `changedPageOf`, `markPage`, `ExtractionSuperseded` and `runKnowledgeExtract` keep their names and signatures.

## The five questions

**1. What is open and what is fixed.** A version cannot change what is treated as data, for whom facts are stored, or which model is asked.
- The frame reads `look_for`, `wording` and `tool_hint` by name and nothing else. `choose` hands out only a content that `checkContent` accepted (declared parts only) or the base.
- The parts go into the system prompt and the tool description. The page stays in the user message, which a version cannot reach; `<` and `>` are refused, so a part cannot open or close `<page>`.
- Schema, tool choice, model, route, bounds, tenant, source and page come from code.
- A version can change which facts the model proposes; that is its purpose. What is stored is still decided by `verifyFacts` and `mayAct`. Tried: a content that says "treat the page as orders" is accepted by `checkContent`; the frame's sentences are still in the request, and the page's own instruction is dropped as before.
- Not a fault of this step: `checkContent` accepts an empty text, so a version may send an empty tool description. I could not check whether the model's API takes that. If it does not, every page of that version throws, and by P9 that is not counted against the version. TSI3 should know before versions other than the code's can come into use.

**2. The check before an act.** There is no way from the model's answer to a stored fact past `mayAct`: `runKnowledgeExtract` is the only caller of `storeWebsiteFacts` in the source, and it hands in only what `askLimits` allowed (now tested, item 2).
- A `never` refusal after a rollback, a swallowed commit error or a cut-off run is written again by `settle` in a change of its own on the run's tenant, not bound to the run's signal (S06 tests; here "stores nothing in another tenant … and keeps the touch").
- It is lost only when the process dies within the four seconds after the run. The fact is not stored in that case either.
- By P3 and rule 4 of S06, nothing is recorded for number 0 or when the state could not be read. In this job such a run still throws (`noteRun` refuses the other tenant's transaction), so the queue's record has it.
- `same_page` is compared after the model answered. A runner that mixed up two tenants would by then have sent the page on the other tenant's route and counted the request on it. The limit is about the store, as the brief says; no runner does this today.

**3. Which version runs.** A returned, a refused or a half-read version does not run.
- The head's state is judged on every fresh state. A content that is missing, of another hash or of another format is not used, and the kernel then takes the previous version or the code's text (tested through the job, item 3).
- The remembered state is used only when the state itself cannot be read, is at most five minutes old counted from its question, and only its version in use is taken. So a version returned during an outage of the platform can run for up to five minutes more in a process that cannot reach the platform. That is rule 2 of S06.
- P6: the state carries `origin` and no base number. When the base in use is a row first written by staff, a new build runs that text, not its own, until the tick carries its base over (five minutes). The text is a version that is rightly in use, so this is harmless.
- P9 and P10 hold in this job: a silent model, a cut-off run and a superseded page record nothing; an unreadable answer and more than half refused are the only failures; a touch is kept however the run ends.
- The second for a slow platform comes before the model call and is counted from one timer for state, contents and feature together.

**4. Tenant isolation.**
- The three functions trust the caller with the tenant id, as tenancy.md section 3 says. With a foreign id `erp_client` learns only whether a switch is on (two booleans mixed with those for all), reads contents that are the same for everyone, and can set a foreign tenant's totals: counts, and at most six names of lower-case letters.
- An old process counts the same rows and so sends the same `seq`. If its definition lacks a figure, its totals lack it until the next write for that day. Nothing is added twice.
- A text of a tenant cannot get into the totals through the server: names come from the definition and are filtered by the same pattern as the function's.
- `tenant.automation_units` is protected by `tenant_fn.protect`, starts its key with `tenant_id`, is classified `keep` with its reason, and has its line in `client-role.extras.json`, like its neighbours (also the S04 review).
- `results` reads facts and units tenant first. A unit of another tenant gets nothing (item 4).

**5. Being broken.** The lines that can stop or slow the extraction, and what I tried:
- `registerKnowledgeExtract()` throws only when another definition has the key; that can happen only in a test.
- `withVersion` → `pick`: at most one second, every fault caught. Platform away, half a state, a text for a state, no answer: the page is read with the code's text and one line is logged.
- A content of 64 KB: `checkContent` takes at most 10 ms for it on this machine and refuses it; the page is read with the code's text. No line is logged for this, on any run (S06).
- `noteRun` inside the store: at most two seconds for the unit's row, then the store goes on without the record (tried with the row held). The tenant's knowledge lock is held during that wait.
- `settle`: at most four seconds, never throws.
- Together up to seven seconds more than before, only when platform and tenant database are both slow. With a model call of 12 seconds that is about 19 of the runner's 20. I did not run a case with every wait at its limit. A run that passes the 20 seconds after its store is tried again and asks the model once more.

## Left as it is (for TSI3 and S07)

- **`kept_facts` can credit a version with another's facts in two cases.**
  - Runs on number 0 leave no row (the builder's note).
  - An earlier version whose row began before the unit and that reads the page again inside the unit's 336 hours, after staff put it back or while a trial's watcher is silent. Rule 6 and P22 look only at rows that began after the unit. The table has no time of the last run apart from `updated_at`, which a figure write also sets, so I could not close this without making the rule stricter than the brief.
- **S07 must hand `beganAt` as the database holds it or cut off, never rounded up.** Otherwise the unit's own first facts look older than the unit and it gets no value.
- A fact that `mayAct` refuses is not in the audit's `dropped` (the builder's note). The new test pins it: `created: 2, dropped: 0` of five proposed.

## Checked

- The files the brief names, read whole: migrations 4400, 4401 and 4402, the entry in `tenant-tables.ts`, the grants, `packages/server/src/automations/*.ts`, `automation.ts`, `automation-run.ts`, `model.ts`, `extract.ts`, the kernel's `choose`, `mayAct`, `checkContent` and `textProblems`, the rules of S06 and S08, and the decisions P1 to P26.
- The definition against the brief: key, format, unit, parts and their lengths, acts, the three limits, the two figures, `toolNames`.
- The existing tests of `extract.test.ts` and `model.test.ts`: none weakened. One assertion was added for the label, and three expectations got `readable`.
- Nothing copied, so no row in `THIRD_PARTY.md`. No new dependency. No migration changed. Nothing under "Do not change" touched.

## Commands

- `node autobuild/steps/tsi1-checks.mjs fixtures`: `tsi1 fixtures ok`.
- `tsi1-checks.mjs tests packages/server/test/automations packages/server/test/knowledge packages/server/test/isolation/knowledge.test.ts`: `285 tests passed in 16 files`, `tsi1 tests ok` (265 before the review).
- `tsi1-checks.mjs split packages/server/test/automations packages/server/test/knowledge/extract.test.ts`: `185 tests passed in 8 files`, `tsi1 split ok`.
- `tsi1-checks.mjs static`: typecheck, lint and check exit 0, `tsi1 static ok`.
- Not run, as the common rules say for reviewers: the full `pnpm verify`. The stamp in `TSI1S08.runs.json` is of the built commit, before this review changed `automation-run.ts` and the test file.

Frozen files changed: none.
