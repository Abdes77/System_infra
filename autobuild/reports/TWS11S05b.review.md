# TWS11S05b · review

Two faults repaired in the code, tests that could not fail repaired, and the missing cases added. No frozen contract file changed. No file copied, no package added.

## Problems found

1. **Serious, repaired: a public page could replace a field the own website gave.** `saveFinds` read the profile, joined, and then called `saveProfile` without a version. `mergeProfile` protects the website's value only in the profile it was given, and `saveProfile` lets `public` replace `website`. Two readings of a tenant may end at once: when the website's reading wrote between the read and the write of the public page's, its value was replaced. Shown with a test that failed on the old code. `saveFinds` now passes `expectedVersion` and joins again on a conflict, three times at most; after that the error goes the brief's way (`finds: "failed"`, source `ready`). `packages/server/src/knowledge/brand.ts`.
2. **Serious, repaired: a text cut inside an emoji failed the whole reading.** A title cut at 200, a description at 500 or a text at 12,000 characters can end on half of a character pair. The database refuses that in the JSON of `knowledge.page.changed`, so the page's change threw and the run with it. The three cuts are older than this step; the step's new cut at 2,000 raw characters added one more way. The event now carries U+FFFD in its place; the content hash does not move. `packages/server/src/knowledge/crawl-job.ts`.
3. **Tests that could not fail, repaired** (`packages/server/test/knowledge/brand.test.ts`):
   - "finds over 64 KiB" made 28,541 bytes, so nothing was ever cut. It now exceeds the limit and checks what is cut.
   - The refused sheets (redirect, 5 MB, wrong type) used the selector of the good sheet, which hid their colour. Without the check of the type the test stayed green. They now colour another element, and a case shows that both colours appear when neither sheet is refused.
   - The 6 s for all extras: in the slow robots.txt case the test stayed green without that budget. A case with a fast robots.txt and three hanging sheets now proves it.
4. **Missing cases, added:** time and bytes taken from each call's own policy (item 3 of the brief, no test noticed its removal); an extra call that no longer fits the slice leaves the page recorded; a public page through the job (finds `public`, no sheet asked for, event `origin: public`); a page waiting to be read again is left out of the joining; the footer beyond 12,000 characters is read, lines after 20,000 are not; pictures of other sites are left out; 2,000 `mailto:`/`tel:` links are looked at.

`docs/DECISIONS.md` has two new lines, for 1 and 2.

## Questions of the brief

- **A style sheet's request.** `styleSheetsOf` names only addresses of the same site and port. In `crawl.ts`, `readSheet` then refuses: another host, `http:`, a private address, another port by `gate.check` (line 457); robots.txt (461); no time or bytes left (462); redirect, error status, wrong type (467). Too large or never ending: the gate itself, by the call's own limits. No room in the slice: the gate wrapper (358, 359).
- **Can a page make the slice run over 20 s?** I found no way. The gate has one timer for the whole call, name lookup and body included, and a call starts only when it fits the 14 s with 1 s to spare. After it come the readers and database writes. That last part is reasoning, not a measurement.
- **Can a public page change a field the own website gave?** It could, see 1. Not any more through `saveFinds`.

## What I ran

- The step's four test files before any change: 125 of 125.
- The new tests for 1 and 2 on the step's old code: red (6). On the repaired code: green.
- Trial changes, one at a time, 33 places in `brand.ts`, `crawl-job.ts`, `crawl.ts`, `html.ts`, each taken out again:
  - 14 went red with the tests as they were; 14 went red only after the tests above were added or repaired.
  - Without the limit of 512 open elements the tests did not end within about 20 minutes; I stopped that run and count it as noticed, though no test reported red.
  - Two were noticed by no test and got none: `maxRedirects: 0` in `extraPolicy` (the site policy already says 0) and forgetting a robots.txt whose request did not fit the slice (the next page would not fit either).
  - Two in `html.ts`, the cut of the raw title and `maxElements`, were run only against the final tests: red, in cases the builder had written.
- The page reader before the step against the one after it, 90,000 comparisons on random pages: 93 differences with the limits of the brief, none when the 512 open elements and the 2,000 raw characters are lifted in a copy. So only those two limits move a content hash.
- `pnpm test packages/knowledge packages/server/test/knowledge packages/server/test/isolation packages/server/test/procedures/knowledge.test.ts` on the final code: 93 files, 4,568 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `git grep` for a floating `fc.assert`: nothing.
- Not run: the full `pnpm verify` (not a reviewer's, `TWS11-common.md`). The builder's green full run was before these repairs.

## What I read

- Whole: the brief, `TWS11-common.md`, the builder's report; `packages/knowledge/src/{html,text}.ts`, `profile/{fields,found,merge}.ts`; `packages/server/src/knowledge/{brand,crawl,crawl-job,profile,site}.ts`; migrations 4545 to 4548; `brand.test.ts`; the step's diff of `html.test.ts`, `index.ts`, `brand-pictures.ts`, `site.ts`, the door list and the documents.
- In part: `profile/{brand,brand-pictures,social,details,details-jsonld}.ts`, `binding.test.ts`, `extract.ts`, `model.ts`, `index.ts` of the server's knowledge folder, `packages/egress/src/request.ts`, `packages/jobs/src/worker.ts`, `support.ts`, the brief of S05c.
- Callers: `extractPage` (`crawl.ts`, `brand.ts`), `crawlSlice`, `onPageRead` and `saveFinds` (`crawl-job.ts`), `runKnowledgeCrawl` and the event `knowledge.page.changed` (`jobs.ts`, taken by `extract.ts`). No other caller outside tests.
