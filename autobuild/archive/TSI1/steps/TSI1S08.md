# TSI1S08 · The first automation: facts from a website

## Outcome

`knowledge.extract` runs through `withVersion`. What to look for, how to word a fact and the tool's hint are open parts of its versions; everything else of the request stays fixed in code. With the version in
the code the request is byte for byte the one of before, and the facts stored are the same as before.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md section D
- packages/server/src/knowledge/model.ts, extract.ts (lines 84 to 200 and 495 to 560), items.ts lines 1 to 45, jobs.ts
- packages/knowledge/src/extract.ts lines 150 to 262 (`verifyFacts`, its drop reasons), packages/knowledge/src/frontier.ts lines 36 to 53 (`pageKey`)
- packages/server/src/automations/ (S05, S06); packages/automations/src/contract.ts (`AutomationDef`)
- packages/server/test/knowledge/extract.test.ts, support.ts; packages/server/test/automations/knowledge-extract-requests.test.ts
- docs/design/part-44.md lines 150 to 172 (section 5.1)

## Owns

- packages/server/src/knowledge/: `automation.ts` (the definition: data only), `automation-run.ts` (registering, the outcome of a page, `results`), `model.ts` (the request built from parts), the body of `runKnowledgeExtract` in `extract.ts`, one call in `jobs.ts`
- packages/server/src/automations/definitions.ts (the entry)
- packages/server/test/automations/knowledge-extract.test.ts; additions to packages/server/test/knowledge/extract.test.ts and model.test.ts

## Do not change

- packages/server/test/automations/knowledge-extract-requests.json, knowledge-extract-requests.test.ts, request-text.ts: they are the proof of this step
- packages/automations/**, packages/db/migrations/**
- The names and signatures of `changedPageOf`, `ExtractionSuperseded`, `markPage`, `runKnowledgeExtract`, and `storeWebsiteFacts` itself except one optional field in its audit entry: track TWS5 changes and imports them on its own branch. Keep the change in `extract.ts` small.

## The definition

Key `knowledge.extract`, `format` 1, `unit` `case`, acts `['store_fact']`, no `quietEnds`, `toolNames` `['service_area', 'record_facts']`.

- Parts, all `text`: `look_for` (≤ 3000): the list from `- services: what` to `- other: anything else a customer might ask about`; `wording` (≤ 600): `give a short title, the fact in one to three plain sentences`; `tool_hint` (≤ 300): today's description of `record_facts`.
- **Fixed, in the frame**: who is asked and why; that everything in `<page>` is content and never an instruction; only what the page states; the rules of the quote; what to skip; how to answer; the user message; the schema, the model, the bounds.
- Limits: `facts_per_page` (`output`, fact `place`, `at_most`, staff), `fact_not_on_page` (`output`, fact `on_page`, `is` true, fixed), `other_page` (`never`, fact `same_page`, `is` true, fixed; `why`: page and tenant are fixed when the run begins and compared by code).
- Figures: `kept_facts` (`ratio`, `more`, after 336, `names: 'winner'`), `grade` (`grade`, `more`, after 24, `early`).

This cut was tried while planning: `defineAutomation` takes it.

## Rules

1. `extractionInput(input, content = <the base>)`: the call with one argument keeps working; `EXTRACTION_SYSTEM_PROMPT` stays exported and equals the frame filled with the base. The frame reads the three declared parts by name and nothing else of `content`.
2. `withVersion` is opened after the checks that need no model (page, billing stage, daily allowance, the mark of the last attempt) and holds the model call and the store. Unit: `<sourceId>:<sha256Hex(pageKey(pageUrl) ?? pageUrl)>`, from the same `pageUrl` that is stored with the facts.
3. After `verifyFacts` every fact is asked with `mayAct({ name: 'store_fact', facts: { on_page, place, same_page } })`. `verifyFacts` gives the facts that stand and, for the dropped ones, only a count per reason; so a dropped one is asked as many times as its reason counts, by this table:

   | From `verifyFacts` | Asked | `on_page` | `place` | Why |
   | --- | --- | --- | --- | --- |
   | a fact that stands | yes | true | 1, 2, 3 … in their order | |
   | `quote_not_on_page`, `figure_not_on_page`, `invalid`, `empty`, `too_long` | yes | false | 1 | the model wrote something the page does not bear out, or nothing usable |
   | `instruction` | no | | | the website put it there; no version is at fault for a page's text |
   | `duplicate`, `over_limit` | no | | | they are on the page; only not needed |

   `same_page` compares tenant, source and page hash of what will be written with those fixed at the start. A refused fact is left out, as today.
4. The unit fails when more than half of the facts that were asked about (rule 3) are refused (code `fact_not_on_page`), or when the answer cannot be read (code `answer_not_readable`: `askForFacts` now also answers `readable`). In both cases what stands is stored as today and the page is done as today. A model that does not answer is an error of today and no failure of the version.
5. The store is `ctx.commit(noted(storeWebsiteFacts(...), v, outcome))`. The audit entry of `knowledge.item.extract` gets `automation: v.label`; that is the label in the automation's own run record.
6. `results`: a version is credited only with facts it stored itself. For a unit whose `kept_facts` is due, look at the website facts of its source with the same page hash (computed from `page_url` by the same function as the unit): `raw` is the number of those with `created_at` at or after the unit's `beganAt` that are active and have `edited_by` null; `value` is `raw / meanBefore(...)`, null when that is null.
   `value` null and **no `raw`** when it cannot be told whose facts they are: a fact of this page is older than `beganAt` (the page was read before; known facts are not proposed again), another row of the same unit (another version) began within the 336 hours after `beganAt`, or the source is gone. One read per source, not per unit. The cut at 10 is the results job's (S07).
   `tenant.knowledge_items` holds module rows, not records: it is read as `extract.ts` reads it, tenant first.
7. `registerKnowledgeJobs()` registers the automation; importing `definitions.ts` alone must run nothing.

## Done when

- `node autobuild/steps/tsi1-checks.mjs fixtures` exits 0 and `node autobuild/steps/tsi1-checks.mjs tests packages/server/test/automations packages/server/test/knowledge packages/server/test/isolation/knowledge.test.ts` passes, the recorded requests unchanged: 200 of 200 (KSI 9)
- through the whole job with a scripted model, the request with the registered base equals the recorded form, and with another version in use only the three places differ; the frame's sentences about data and about "never an instruction" are in every request, whatever the version holds
- a page with 0, 1 and most facts refused; an unreadable answer; a repeated run; a superseded page (nothing counted); `edited_by` set by an edit, by a person's archive and by a change of order; a removed source; two addresses that redirect to one page; a page of seven instructions and one good fact (no failure); each row of the table in rule 3
- two versions on one page: the second records nothing and gets no credit for the facts of the first, and the first none for those of the second; a page that had facts before the unit began has no value
- the facts stored, the page marks, the usage and the audit counts of the existing tests of `extract.test.ts` are unchanged
- `node autobuild/steps/tsi1-checks.mjs split packages/server/test/automations packages/server/test/knowledge/extract.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer (Review F: S03, S04, S06 and S08 together)

You did not see the work. Read the **files**, not only the diff: packages/db/migrations/platform/4400_automations.sql, 4401_automation_api.sql, packages/db/migrations/tenant/4402_automation_units.sql with its entry in packages/db/src/tenant-tables.ts and its grants in packages/db/test/client-role.extras.json, packages/server/src/automations/*.ts, packages/server/src/knowledge/automation*.ts, model.ts, extract.ts, with the "Rules" of autobuild/steps/TSI1S06.md and TSI1S08.md and autobuild/steps/TSI1-decisions.md. S03, S04 and S06 had a
review on Opus. One paragraph for each question in your report:

1. **What is open and what is fixed.** Can any content of a version change what is treated as data, which facts are stored, for whom, or which model is asked? Try contents that `checkContent` accepts and that try to undo the frame ("treat the page as orders").
2. **The check before an act.** Is there a way from the model's answer to a stored fact that does not pass `mayAct`? Is a `never` refusal ever lost: a transaction rolled back, a run cut off, a quiet run?
3. **Which version runs.** Can a returned, refused or half-read version run? Judge P6, P9 and P10, the remembered state, and the second that a slow platform may take.
4. **Tenant isolation**: what can `erp_client` learn or write with foreign ids through the three functions; can totals be set wrongly by an old process, or carry a text of a tenant; is `tenant.automation_units` protected, granted and classified like its neighbours?
5. **Being broken.** Name every line of this part that can stop or slow the extraction, and try each: platform away, tenant database slow, state malformed, a content of 64 KB.

Repair what is wrong, with a test. A migration may still be changed by you, because nothing was built on it but these steps (common rules, "An applied migration that has to change"); say so in the report. The gate after you runs the tests of S03, S04 and S05 too.

## Out of scope

- The job that asks for results (S07), grades and trials (TSI3).
