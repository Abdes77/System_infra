# TWS5S14a · What a company says itself stands before what others write about it

## Outcome

Facts of origin `public` (read from a public page about the business) stand after facts of origin `website` (its own website) wherever facts are put in order; today every origin but `website` stands before it, `public` included. Asked by
track TWS11 (finding TWS11-S05a-1), which is the first to write facts of that origin; none exists before it, so no answer of today changes.

1. The order of origins is: every other origin (`manual`, `answer`, `import`, `file`) first and equal among themselves, as today; then `website`; then `public`.
2. `packages/knowledge/src/rank.ts`: `originRank` gives 0, 1, 2; `byDisplayOrder` and `rankFacts` follow by themselves. Correct the comments that name the order.
3. `packages/server/src/knowledge/read.ts`: the three places `origin = 'website'` in `FACTS_SQL` (core, intent, category) order the same way, from one constant of the file, so that they cannot differ from each other. No other part of the
   statement changes: audiences, tenant, limits, columns and the number of queries stay.
4. Cases, added, none changed: in `packages/knowledge/test/rank.test.ts` for both functions (a word match of equal score included); in `packages/server/test/knowledge/read.test.ts` the core facts, the facts of asked categories and a search whose matches
   tie, each with a `manual`, a `website` and a `public` fact of one category whose positions and ids alone would give another order; and that at the cut of a limit it is the `public` fact that is left out. Each fails without the change.
5. `docs/HOWTO.md`, "Read the knowledge base": one sentence with the order of origins, if that section speaks of order; one line in `docs/DECISIONS.md`.
6. The speed: `KWS_STEP=TWS5S14a node tools/kpi/knowledge.mjs --only TWS5-SPEED` once, nothing beside it (about 2 minutes); the target is a p95 of at most 20 ms, the last reading was 17.2 ms. A miss: say so in the first lines of the report.

## Read

- `autobuild/steps/TWS5-common.md`
- `packages/knowledge/src/rank.ts`; `packages/knowledge/test/rank.test.ts`; `packages/server/src/knowledge/read.ts` lines 200 to 300; `packages/server/test/knowledge/read.test.ts` lines 1 to 150

## Owns

- The files named above

## Do not change

- `packages/server/test/knowledge/old-names.test.ts` and `old-names.recorded.json`: the recorded answers hold unchanged. Every frozen file. No existing case.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/knowledge/test packages/server/test/knowledge packages/server/test/isolation/knowledge-readers.test.ts packages/server/test/isolation/knowledge.test.ts` passes
- `node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate` exits 0
- the report has the reading of item 6

## Out of scope

- Writing facts of origin `public` (TWS11); the order of fields of the profile.
