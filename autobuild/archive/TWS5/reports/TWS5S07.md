STATUS: DONE

TWS5S07, turning a website into facts obeys the setting `ai.sends`.

The job `knowledge.extract` now runs `runKnowledgeExtractIfAllowed` (`packages/server/src/knowledge/extract-gate.ts`). A finished reading of a
website at `off` leaves the source `ready` with `ai_off`. `extract.ts` has the three changes of item 3 and the comments that describe them.

## Done when

1. `Verify: exit 0`: the line at the end of this report (1584 test files passed, 26 skipped; 62670 tests passed, 48 skipped).
2. `pnpm test packages/server/test/knowledge packages/server/test/isolation`: `Test Files 60 passed (60)`, `Tests 2883 passed (2883)`.
   The 15 new cases are in `packages/server/test/knowledge/extract-gate.test.ts`, through the registered handler of the job:
   - `off`: the scripted model is never asked, no usage row, both pages `ai_off` without a hash, the audit row holds the hash of the address and
     the code only. That no request is counted is shown with an allowance of one request a day, which is still there after two pages at `off`.
   - The whole way through the job runner: read at `off`, the source is `ready` with `ai_off`; back to `public` and read again, the facts are
     stored and the code is null. A reading that fails at `off` keeps `robots_unavailable`.
   - `public` and `all`: the request holds the title of the public fact, not the marked title or content of the internal one.
   - Another tenant's `off` changes nothing. A superseded page, a page or source that is gone and a bad payload end quietly. A run cut off
     writes nothing. A setting changed during a run counts from the next page on.
   - The quote of an internal fact (active or archived) under another title and category is not stored; the same quote of another source is; another
     fact of the same page is stored too.
   - An internal manual fact with the title of a proposed one does not stop it, a public one does. The content of an internal fact is not stored twice.
3. `git diff --numstat HEAD -- packages/server/src/knowledge/extract.ts packages/server/src/knowledge/model.ts`:
   `22  7  packages/server/src/knowledge/extract.ts`, alone. `grep -c "audience = 'public'" packages/server/src/knowledge/extract.ts`: `1`.
4. `docs/DECISIONS.md` has the line why `extract.ts` is touched, and one on the audit row of a finished reading.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: `verify: ok` each. `extract.test.ts` and `crawl.test.ts` are unchanged.

`origin/main` was fetched first: its `extract.ts` is the same as this branch's before this step, so TSI1 is not merged there.

For the chain session:
TSI1: the job's handler is runKnowledgeExtractIfAllowed; knownFacts reads public facts only; storeWebsiteFacts skips the quote of an internal fact and lets only public facts outrank; keep all three

Reused: `mayLeave`, `extractReader`, `changedPageOf`, `markPage`, `ExtractionSuperseded`, `comparable`, and the fixture website of the crawl tests.
No outside code was searched: the step is specific to this platform.

Deviations:
- The audit row of a finished reading also names the code when it is `ai_off` (`{ status, pagesFound, code }`), as the row of a failed one does.
- `extract.ts` also has three changed comments, because the old ones described the old rules.

Limits, as the brief sets them:
- The quote rule compares whole quotes. When the model quotes a longer or shorter piece of the same sentence, the fact is stored as public.
- A source read at `off` says `ai_off` even when no page had changed, so also when its earlier facts are still there.

Skipped: none.

Verify: exit 0 in 1883 s
