STATUS: DONE

VERIFY-LINE: the session's

Second version, after the ruling of the track session on TWS11-S09d-1. "At no moment is there neither, whichever of the two ends first" now holds, with the one exception the ruling means (the extraction ends without storing) and the edges listed under "Where a moment with neither, or with both, is left".

## What was built

- **The list** (`knownFacts`, `extract.ts`): leaves out the facts taken from the page and those its `says` names. The rest keeps its order, and the limit of 150 is applied after the filter. Category and title only, as before.
- **A fact given again** (`finderOfRetold`, `retells`, `extract.ts`): the storing knew a fact by category and title only, so the same fact under another title became a second one. Now the title, then the overlap of the quotes, finds the fact the source has. Table of outcomes: `docs/ARCHITECTURE.md`, "Extraction".
- **Item 4** (`addPublicPage`): calls `dropPublicReading` before the row is deleted.
- **The ruling** (new file `packages/server/src/knowledge/archive-gone.ts`, one set of rules for both places):
  - The end of a reading spares a fact that is gone while a page of it waits for its extraction, and notes it on that page's row (`found.unsaid`: ids and a time, no text).
  - The extraction archives it in the change that stores (`storeWebsiteFacts`), or in the one that marks the page (`markPage`).
  - When the last attempt fails, the job's `failed` hook does it (`settleFailed`, `jobs.ts`).
  - A fact is spared at one end only.
- `model.ts` and its version are unchanged. No migration.

**What was asked about "no fact stays spared for ever"**, each with a case in `archive-gone.test.ts`:

| Case | What happens |
| --- | --- |
| the event is lost, given up, or closed without a mark | the end of the next reading archives |
| the extraction ends before the reading | nothing was spared; the end archives |
| two pages of one fact both wait | it goes with the last one; both at once archive it once |
| a new reading begins meanwhile | the note is carried on, and the extraction of the present text settles it |

**Locks:** source row, waiting pages' rows by `url_hash`, knowledge lock. An extraction takes its page's row, then the knowledge lock. **Cost of the end:** a fact's address is still hashed once per fact; the additions are a fixed number of statements, none per fact. By reading, not measured on a big site.

## Done when

**1. A changed price.** `archive-gone.test.ts` looks at the active prices before every change that is committed, and at the end.
- End first: `[90]`, then `[120]`, under the same title and under another, also through the real worker. Red on the code before the ruling.
- Extraction first: `extract-again.test.ts`; red on the code before the step. Under another title both prices stand until the end of the reading.
- AI off, allowance used up, account restricted: `[90]`, then none, in the change that marks the page. Failed for good: the same, with the last attempt.
- Also: a new text that says nothing of the fact; the same words on another page; a fact edited, made internal or archived while the page waits; public pages; a job run twice; every place taken; too few pages readable.

**2. Every fact of the page again.** All columns and `xmin` of the rows equal, no event, no audit row that names a fact.

**3. A fact a person saw to.** Edited, internal, archived and answered facts stay as they are.

**4. The list.** A fact of another page stays in it; with more facts than the limit it is full; another tenant's fact is never in it; a page read for the first time gets all.

**5. Item 4.** `public-pages.test.ts`, "a page that waits again and gives its place away takes what it gave with it".

**Commands:**

| Command | Result |
| --- | --- |
| `pnpm test` on `packages/server/test/` `knowledge`, `ai-eval`, `isolation`, `isolation-jobs`, `jobs` and `automations/knowledge-extract.test.ts`, test database rebuilt before | exit 0; 146 files, 7,011 tests passed, 410 s |
| `node tools/verify.mjs --only typecheck`, `lint`, `check`, on the final tree | exit 0 each |

After the wide run only two cases were added to `archive-gone.test.ts` (no product code changed). That file was run again: 41 passed.

**Seen red.** First round: 13 of 153 tests on the code before the step. This round, `extract.ts`, `crawl-job.ts` and `jobs.ts` as before the ruling: 31 of 102 tests of three files. Then 19 single changes to the new rules: 14 turned a test red at once. Four turned none red (an event done but still open, the lock on the pages, the room in the workspace, the same content from another passage); each got a case and was then seen red. The last one, dropping the guard for a page without finds, stays green because the SQL beneath it gives the same result.

## Tests that changed

- `gone.test.ts`, "a new price is one active fact ...", order `end`: it expected the old price archived when the reading ends, and now expects it active until the new one is stored. Stricter: the old line asserted the gap itself. The assertion after both have run is unchanged.
- Eleven other cases of `gone.test.ts` and one of `public-pages.test.ts` changed a page and never ran its extraction. They now run it (`extractWaiting` in `reading-support.ts`, with a model that finds nothing) and then assert the same facts archived. The helper `last` of `gone.test.ts` adds the count in the extraction's audit row to that of the finish.

## Where a moment with neither, or with both, is left

- **Neither, meant:** the extraction ends without storing. In `docs/DECISIONS.md`.
- **Neither, rare:** a page whose finds failed, or whose `found` is at its 65,536 bytes, can take no note; its fact goes at the end of the reading, as before. In `docs/DECISIONS.md`, with cases.
- **Neither, by the rule "at the latest the next reading":** when the extraction still waits at the end of a second reading, that end archives.
- **Both:** the extraction is done first under another title, or a new reading has found pages it has not read yet. The end of that reading settles it. A page not read yet may still say the old price.

## Deviations:

- Changed outside "Owns": `crawl-job.ts` and `gone.test.ts` (the ruling); `jobs.ts` (the `failed` hook, needed for "failed for good"); `archive-gone.ts` (new); its row in `tools/checks/knowledge-door-allow.json`; `reading-support.ts`. `gone.ts` is unchanged.
- A new audit action, `knowledge.extract.settle`; `archived` and `spared` are new counts in existing audit rows.
- A second statement about a passage that already gave a fact, without a figure of its own, is not stored when it was not stored before: the price of "one fact", in `docs/DECISIONS.md`.

For the reviewer: the comparison of words is a rule of thumb. A fact told in wholly other words that also names something new is stored as a second fact, because writing over the first could lose it.

Findings: TWS11-S09d-1, TWS11-S09-1 (b) and TWS11-S09c-4 are marked repaired. Open: S09-1 (a), S09d-2 (a fact that moved to a page read for the first time; low), S09d-3 (lock order when two read pages give way at once; low).

## Reused

`gone.ts`, `pageHash`, `pageKey`, `comparable`, `overlaps`, `dropPublicReading`, `lockActiveItems`, the job runner's `failed` hook. Nothing generic was built, so no package was searched for.

## Skipped:

None. No full verify was run, as `TWS11-common.md` says.

Screens owed: none
