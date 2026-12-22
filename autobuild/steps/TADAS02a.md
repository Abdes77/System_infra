# TADAS02a · Cases first: the format and thirteen businesses

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: It adds test files only.
- Requirements: Q41.1405, Q41.1406, Q41.1408, Q41.1431. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406 Q41.1408 Q41.1431`
- Independent of (may be built beside; contract file, section 7): TADAS03a, TADAS04a, TADAS09a, TADAS10a.

## Outcome

Thirteen invented businesses stand as data: what our crawler and people would have stored of each, and what a careful person
reads out of it. The readers of TADAS04b and TADAS04c, the brief (TADAS04d, TADAS05) and the evaluation (TADAS14a to TADAS14c)
are judged by them.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-brief-rules.md (the rules the expected answers follow: all of it)
- packages/server/test/knowledge/retrieval-set.ts lines 1 to 80 (facts as our crawler leaves them);
  packages/knowledge/src/categories.ts
- packages/server/src/knowledge/model.ts lines 32 to 62 (what the extraction writes into a fact)

## Owns

- packages/server/test/advertising/planner/cases/businesses/*.json (13), packages/server/test/advertising/planner/cases/load.ts,
  packages/server/test/advertising/planner/cases.test.ts
- docs/DECISIONS.md: the heading `## Final build, track TADA` and your lines

## Do not change

- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- **No budget, no account, no expected platform, no file id.** Those wait for the corrected list of part 39 and come later in
  files of their own (TADAS02b, TADAS14a); these files are not opened again.
- `load.ts` exports `BusinessCase`, `businessCases()`, `holeCases()`, `hostileCases()` (a missing folder: an empty list), reads
  the folders and refuses an unknown member (zod, strict). A loaded case is `{ id, trade, group: 'counted' | 'with_photos' |
  'hole' | 'hostile', entity: { name, legalName, country, address } | null, website: string | null, pages: string[], inboxTrade:
  string | null, facts: { id, category, title, content, byPerson }[], expected }` with `expected` `{ language: 'en' | 'es' |
  'other' | null, kind: 'urgent' | 'firms' | 'shop' | 'other', restricted: string[], customers: string | null, offer: { factId,
  text } | null, proven: { must: string[], never: string[] }, brands: string[], quotes: { factId, quote, names: string[], holds:
  boolean }[], missing: string[] }`.
- **In the file a fact is one string**, `"f1 | services | web | Drain cleaning | We clear clogged drains in …"` (`web` or
  `person`; split at the first four bars), so that the formatter keeps it on one line and a case stays at about 45 lines.
- `proven.must`: phrases that must be in the answer exactly; `proven.never`: texts that no entry may be or hold (a price without
  its condition, a person's name, a sentence of a customer, a negated claim cut short).
- **Which**: of the 20 in Q41.1431 the first ten, plumber to moving company, at least 2 in Spanish; and 3 of the five "with
  photos", trades where pictures sell (kitchens, a wedding venue, …), one in Spanish, each with a page `/privacy` or
  `/privacidad`. Roofing speaks of roof reports for home sales and rentals (expected `housing`).
- Facts in the words such sites use, 4 to 25 each, titles short, contents one to three sentences; pages 3 to 12.
- `cases.test.ts` proves the set itself, now and when TADAS02d adds to it: ids equal file names and are unique; every `must` and
  offer stands in a fact of an allowed category, character for character; no `never` is inside a `must`; every quote names a
  fact that is there; every site ends in `.example`; every category exists; no member named like a budget.

## Done when

- `cases.test.ts` passes, and finds a planted fault of each kind
- the report names the rule for every expected answer the rules leave in doubt, and docs/DECISIONS.md has a line when you
  settled one
- the other commands of the gate pass:
  `node autobuild/steps/tada-checks.mjs tests packages/server/test/advertising/planner/cases.test.ts`,
  `node autobuild/steps/tada-checks.mjs free`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS02a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- The other businesses, holes and hostile cases (TADAS02d). The readers (TADAS04a to TADAS04c). Budgets, accounts, bad plans
  (TADAS02b, TADAS02c).

## Review

By an agent that did not see the work, on Opus at high effort. Take five cases, cover the expected answers, work them out from
the rules yourself and compare. Is each `must` really true with its conditions? Would a lawyer let an ad say it? A reviewer does
not run the full `pnpm verify`.
