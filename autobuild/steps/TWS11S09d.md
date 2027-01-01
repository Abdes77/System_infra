# TWS11S09d · A changed page never costs the fact it changes

Ordered by the chain session on 31 December 2026 (finding TWS11-S09-1, part b): `extract.ts` and `model.ts` of TWS5 may change for this step.

## Outcome

The model gets a list of facts "already known (do not repeat them)" (`knownFacts` in `packages/server/src/knowledge/extract.ts`). On a page that changed, the list still holds the titles of the facts of that very page. A model that obeys may leave out the new price as known; S09 then archives the old one, because its words are gone, and the tenant has neither.

1. The facts that came from the page being read, or that it says (`says` of its row, S09), are left out of the list; every other fact stays in it, in the same order and under the same limit (`MAX_KNOWN_SENT`), so that the freed places are used.
2. The model may now give an unchanged fact of the page again. Follow what the storing does with it: it must stay ONE fact, with its id, and never overwrite, double or bring back what a person edited, answered, made internal or archived. Look at a fact given again in other words, too. Repair in `extract.ts` what does not hold.
3. A page that is read for the first time gets the same list as before, and no more is sent to the model than before: the list carries category and title only.
4. **A page that gives its place away (TWS11-S09c-4).** After a restore a public page can wait for its confirmation with facts, page rows and profile values. When every place is taken, `addPublicPage` (`packages/server/src/knowledge/public-pages.ts`) deletes such a page's row alone: its facts and values stay and no page is left to decline. Take back what it gave (`dropPublicReading`) before its row is deleted; a proposal that was never read gives its place as before.

## Read

- `autobuild/steps/TWS11-common.md`; the row TWS11-S09-1 of `autobuild/FINDINGS.md`; `extract.ts`, `model.ts`, `gone.ts` and `refresh.ts` in `packages/server/src/knowledge/`; how the tests give the model's answer (`extractHooks.ask`)

## Owns

- for item 4 `public-pages.ts` (`addPublicPage` only) and a case in `packages/server/test/knowledge/public-pages.test.ts`
- `extract.ts`; `model.ts` only where the sentence about the known facts needs it (then its version, as the file says); their tests; `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`; the state of part (b) of TWS11-S09-1 and of TWS11-S09c-4 in `autobuild/FINDINGS.md`

## Do not change

- what may leave (`may-leave.ts`, `extract-gate.ts`), `gone.ts`, the readers, the profile

## Done when

- the line `VERIFY-LINE: the session's` stands alone at the start of a line of the report
- `pnpm test packages/server/test/knowledge packages/server/test/ai-eval packages/server/test/isolation` passes, with these cases, the first seen red on the code before this step:
  - a page whose price changes, with a mock model that leaves out whatever the list names: after the extraction and the end of the reading the new price is stored and the old one archived, and at no moment is there neither, whichever of the two ends first
  - the mock gives every fact of the page again: no second fact, no changed id, no audit row for a fact that did not change
  - a fact of the page that a person edited, answered, made internal or archived stays as it is
  - a fact of another page stays in the list; more facts than the limit: the list is full
  - another tenant's facts are never in the list
  - item 4: the facts, values and page rows of a page that was read go with it, those of other pages and of a person stay; a mere proposal as before
- typecheck, lint and check exit 0

## For the reviewer

The first case is the point: undo the change and see it fail. Then try to get two facts for one, and to lose one that a person touched.

## Out of scope

- Part (a) of the finding: a second page that says the same in other words. It stays open, with its row saying so.
