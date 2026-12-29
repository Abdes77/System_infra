# TWS5S07 · Turning a website into facts obeys the setting

## Outcome

At `ai.sends` `off` a tenant's website is still read, but no page goes to a model, and the source says so (Q45.505). At `public` and `all`
the request holds no internal fact: today it lists the titles of up to 150 known facts, whatever their audience.

Track TSI1 (another chain, not started when this was planned) will rewrite `extract.ts` and `model.ts`. So the decision stands beside them,
and `extract.ts` gets only the three small changes of item 3.

1. **The gate**, new `packages/server/src/knowledge/extract-gate.ts`: `runKnowledgeExtractIfAllowed(ctx)`, the handler of `knowledge.extract` in
   `jobs.ts`. It reads the page of the event with `changedPageOf`; when there is one and `mayLeave(ctx.db, extractReader)` is `nothing`, it commits
   `markPage(ctx, page, AI_OFF)` and ends: no model call, no request counted, no usage row. In every other case it returns
   `runKnowledgeExtract(ctx)`. A page or source that is gone or was read again meanwhile (`KnowledgeNotFoundError`, `ExtractionSuperseded`) ends
   the run quietly, as in `extract.ts`; a run cut off (`ctx.signal`) writes nothing.
   `AI_OFF = 'ai_off'`. `markPage` clears the page's `content_hash`, so after the setting is changed the next reading of the website turns the
   page into facts.
2. **The source says it.** `crawl-job.ts`: when a run ends with the source `ready` and `mayLeave(ctx.db, extractReader)` is `nothing`, its `last_error_code` is
   `ai_off` instead of null (`knowledge.sources.list` already gives `lastErrorCode`; the status stays `ready`). A failed run keeps its own code. The
   next finished reading with the setting back clears it. Text `knowledge.error.ai_off` in the catalog: "The website was read. Its text was not
   turned into facts, because this workspace sends nothing to the AI." Correct the comment of `lastErrorCode` in the contract file.
3. **Three changes in `extract.ts`**, nothing else there:
   - `knownFacts` gets the condition `and audience = 'public'`.
   - `storeWebsiteFacts`: a proposed fact whose quote is the quote of an **internal** fact of the same source (compared with `comparable`, archived ones too) is
     skipped and counted as `kept`. Otherwise an administrator who marks a website fact internal gets its text back as a new public fact as soon as the model
     gives it another title or category, and so another key. One small query for those quotes, inside the change.
   - In `better` only public facts count (the query of `active` also reads `audience`): an internal note with the same title must not hide what the
     business says publicly. A fact with the same content as any other active fact is still not stored twice.
   Look at `origin/main` first: when TSI1 is merged there and its code is on this branch, put the same things where its code reads known facts,
   stores facts and where its run begins, and say so in the report.
4. A setting changed while a run is under way counts from the next page on. Say so in the header of the gate.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/server/src/knowledge/{jobs,may-leave,readers}.ts`; `extract.ts` lines 1 to 40, 118 to 225 and 485 to 553; `crawl-job.ts` lines 255 to 336
- `packages/server/test/knowledge/extract.test.ts` lines 60 to 335 (site, page, job context, scripted model); `packages/server/test/knowledge/crawl.test.ts` lines 425 to 510
- `packages/server/test/isolation-jobs/knowledge.ts`

## Owns

- `extract-gate.ts` (new), `jobs.ts`, the finishing change in `crawl-job.ts`, item 3 in `extract.ts`, one catalog text, one comment in `packages/api-contract/src/contract/knowledge.ts`
- new test `packages/server/test/knowledge/extract-gate.test.ts`

## Do not change

- `model.ts`; every other line of `extract.ts`; the existing cases of `extract.test.ts` and `crawl.test.ts` (they pass as they are); the recorded answers.

## Interfaces

- Consumes `mayLeave`, `extractReader`. Provides the job TWS5S11 measures (KWS15), and to TSI1 the rule in one line for your report under
  `For the chain session:` "TSI1: the job's handler is runKnowledgeExtractIfAllowed; knownFacts reads public facts only; storeWebsiteFacts skips the quote of an internal fact and lets only public facts outrank; keep all three".

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/server/test/knowledge packages/server/test/isolation` passes with cases, through the job's handler: `off` → the scripted model is never asked, the page has `ai_off` and no hash, the source `ready` with `ai_off`, no `ai_requests` counted; back to `public` and read again → facts, the code cleared; `public` and `all` → the request holds the title of a public fact and not the marked title of an internal one; another tenant's `off` changes nothing; a superseded page ends quietly; the quote of an internal fact proposed again under another title and category is not stored, the same quote of another source is; an internal manual fact with the title of a proposed one does not stop it, a public one does
- `git diff --numstat HEAD -- packages/server/src/knowledge/extract.ts packages/server/src/knowledge/model.ts` shows `extract.ts` alone, at most 30 lines added and 10 removed, and `grep -c "audience = 'public'"` finds the condition in it (the gate asks for all three)
- `docs/DECISIONS.md` has the line why `extract.ts` is touched although the spec leaves it to TSI1: without it titles of internal facts go to the model (KWS15) and their text comes back as public facts, and TSI1 has not started

## Out of scope

- Origins and audience of new website facts (TWS11, Q45.1112); files (TWS16).
