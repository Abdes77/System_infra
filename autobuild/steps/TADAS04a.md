# TADAS04a · Reading the knowledge base, and the size of a picture

- Mark: free. Why `pnpm verify` is green without the missing tracks: Modules without a caller pass: no check looks for unused
  exports; `image-dimensions` is a dependency of `packages/server` already.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1404 Q41.1422`
- Independent of (contract file, section 7): TADAS02a, TADAS02d, TADAS03a, TADAS10a.

## Outcome

One function gives the planner the facts, the website and the pages of a tenant, and nothing else of the folder reads the
knowledge base, so that part 45 can swap its body. Another says whether a file is a clean one of this tenant and which aspect
ratio a picture's bytes have.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- packages/server/src/knowledge/items.ts lines 44 to 66 and 210 to 234; sources.ts lines 36 to 60 and 126 to 140
- packages/db/migrations/tenant/3702_knowledge_crawl_pages.sql; packages/server/src/middleware/tenant-state.ts, runtime.ts lines
  1 to 60
- packages/server/test/knowledge/support.ts; packages/server/test/knowledge/items.test.ts lines 1 to 60 (how a website fact is
  planted)
- packages/server/src/adapters/object-store.ts lines 44 to 112 (`readRange`); packages/server/src/procedures/builder.ts lines 70
  to 125 (`imageDimensionsFromData` in use); packages/server/test/files/support.ts, scan-job.test.ts lines 1 to 80 (a file row
  and its bytes in a test)

## Owns

- packages/server/src/advertising/planner/knowledge.ts, packages/server/src/advertising/planner/pictures.ts
- packages/server/test/advertising/planner/knowledge.test.ts, packages/server/test/advertising/planner/pictures.test.ts,
  packages/server/test/advertising/planner/imports.test.ts

## Do not change

- packages/server/src/adapters/**, packages/server/src/files/**.
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- The types and `readBusiness` of Q41.1404, word for word. **An id of a fact is any text**: nothing of ours parses it or asks
  for a UUID, because another track (TADQ, Google Business Profile) hands in `BusinessFact` with ids such as `gbp:service:…`
  beside ours, in the brief and not here: `readBusiness` stays the knowledge base alone. `knowledge.ts` imports
  `../../knowledge/items.ts` and `sources.ts`.
- `byPerson`: `origin` is not `website`, or `editedBy` is set (a fact of an import was brought by a person; one DECISIONS line).
- `listItems` takes one category: call it once without and keep the wanted ones, in the order it gives. An unknown category in
  `input` finds nothing. No facts and no website when `knowledge.core` is off or the tenant's state is unknown.
- Pages: of the tenant's one source, `state` `read` or `unchanged`, `https`, at most 200 (limit in SQL), shortest path first,
  equal lengths by address. `website`: that source; none: null and no pages. It writes nothing, and logs nothing of a fact.
- `pictures.ts`: `cleanFile(db, id): Promise<{ id; contentType; size } | null>`: a row of this tenant, `status` `clean`,
  `deleted_at` null; a malformed id: null. `pictureSize(db, file): Promise<{ width; height } | null>`: `image/png`, `jpeg`,
  `gif`, `webp` only; the first 65,536 bytes; when they do not show it, the whole file up to 6 MiB (6,291,456 bytes); larger,
  unreadable, or no store configured: null, never an exception for bad bytes.
  `ratioOf<T extends string>(size, ratios: readonly T[]): T | null`: a ratio is text such as `1.91:1`; the nearest within 2 %,
  else null; the list comes from the caller.
- **A turned phone photo.** `image-dimensions` gives the raw size and does not apply a JPEG's orientation (its readme says so).
  Settled: no parser and no new package for it; the comment of `pictureSize` says it, and TADAS05 shows staff the ratio found
  for each picture they name, so that a wrong one is seen (one DECISIONS line).
- `imports.test.ts` reads every `.ts` file of `packages/server/src/advertising/planner/` that is there, now and later: only
  `knowledge.ts` imports from packages/server/src/knowledge/ (the pure package `@erp/knowledge` is free to use); none imports
  what section 3 of the contract file names under "The AI gives words"; none reads the clock. It proves itself with planted
  texts, **each a string on one line that does not begin at the start of a line**: so the gate's `free`, which reads only the
  import lines of this one file, does not take them for imports.

## Done when

- `knowledge.test.ts`: facts by category and order; an archived fact is absent; `byPerson` for the four combinations; feature
  off; no source; page states, the limit of 200 and the order; tenant B's facts, source and pages never appear for tenant A
- `pictures.test.ts`: each of the four types; a JPEG whose size stands behind 65,536 bytes of metadata; over 6 MiB; cut-off and
  wrong bytes; ratios at 1.9 %, 2 % and 2.1 % off; scanning, infected, deleted files and a file of tenant B: null
- `imports.test.ts` passes and finds each planted breach
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS04a` passes, last of all your `save TADAS04a` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- What a fact says (TADAS04b, TADAS04c), the brief (TADAS04d). What staff named and the kinds that need pictures (TADAS05,
  TADAS09b).

## Review

By an agent that did not see the work, on Opus at high effort. Does anything but active facts and clean files of this tenant get
out? Is the page list stable? Would the import test see a dynamic import and a re-export? Can a broken picture stop a run?
