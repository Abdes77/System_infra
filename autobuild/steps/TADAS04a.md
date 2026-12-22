# TADAS04a · Reading the knowledge base

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: A module without a caller passes: no check looks for unused exports, and
  `packages/server/src/knowledge/` is not changed.
- Requirements: Q41.1404. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1404`
- Independent of (may be built beside; contract file, section 7): TADAS02a, TADAS02d, TADAS03a, TADAS09a, TADAS10a.

## Outcome

One function gives the planner the facts, the website and the pages of a tenant, and nothing else of the folder reads the
knowledge base, so that part 45 can swap its body.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/server/src/knowledge/items.ts lines 44 to 66 and 238 to 262; sources.ts lines 36 to 60 and 126 to 140
- packages/db/migrations/tenant/3702_knowledge_crawl_pages.sql; packages/server/src/middleware/tenant-state.ts, runtime.ts lines
  1 to 60
- packages/server/test/knowledge/support.ts; packages/server/test/knowledge/items.test.ts lines 1 to 60 (how a website fact is
  planted)

## Owns

- packages/server/src/advertising/planner/knowledge.ts
- packages/server/test/advertising/planner/knowledge.test.ts, packages/server/test/advertising/planner/imports.test.ts

## Do not change

- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- The types and `readBusiness` of Q41.1404, word for word. `knowledge.ts` imports `../../knowledge/items.ts` and `sources.ts`.
- `byPerson`: `origin` is not `website`, or `editedBy` is set (a fact of an import was brought by a person; one DECISIONS line).
- `listItems` takes one category: call it once without and keep the wanted ones, in the order it gives. An unknown category in
  `input` finds nothing. No facts and no website when `knowledge.core` is off or the tenant's state is unknown.
- Pages: of the tenant's one source, `state` `read` or `unchanged`, `https`, at most 200 (limit in SQL), shortest path first,
  equal lengths by address. `website`: that source; none: null and no pages.
- It writes nothing, and logs nothing of a fact.
- `imports.test.ts` reads every `.ts` file of `packages/server/src/advertising/planner/` that is there, now and later: only
  `knowledge.ts` imports from packages/server/src/knowledge/ (the pure package `@erp/knowledge` is free to use); none imports
  what section 3 of the contract file names under "The AI gives words"; none reads the clock. It proves itself with planted
  texts.

## Done when

- `knowledge.test.ts`: facts by category and order; an archived fact is absent; `byPerson` for the four combinations; feature
  off; no source; page states, the limit of 200 and the order; tenant B's facts, source and pages never appear for tenant A
- `imports.test.ts` passes and finds each planted breach
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/knowledge.test.ts packages/server/test/advertising/planner/imports.test.ts`,
  `node autobuild/steps/tada-checks.mjs free`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS04a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- What a fact says (TADAS04b), the brief (TADAS04d).

## Review

By an agent that did not see the work, on Opus at high effort. Does anything but active facts of this tenant get out? Is the
page list stable? Would the import test see a dynamic import and a re-export? A reviewer does not run the full `pnpm verify`.
