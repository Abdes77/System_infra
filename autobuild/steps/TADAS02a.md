# TADAS02a · Cases first: the format and thirteen businesses

- Mark: free. Why `pnpm verify` is green without the missing tracks: It adds test files only.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1405 Q41.1406 Q41.1408 Q41.1431`
- Independent of (contract file, section 7): TADAS03a, TADAS04a, TADAS10a.

## Outcome

Thirteen invented businesses stand as data: what our crawler and people would have stored of each, and what a careful person
reads out of it. The readers of TADAS04b and TADAS04c, the brief (TADAS04d, TADAS05) and the evaluation are judged by them.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- autobuild/steps/TADA-brief-rules.md (the rules the expected answers follow: all of it)
- packages/server/test/knowledge/retrieval-set.ts lines 1 to 80 (facts as our crawler leaves them);
  packages/knowledge/src/categories.ts
- packages/server/src/knowledge/model.ts lines 32 to 62 (what the extraction writes into a fact)

## Owns

- packages/server/test/advertising/planner/cases/businesses/*.json (13), packages/server/test/advertising/planner/cases/load.ts,
  packages/server/test/advertising/planner/cases.test.ts
- docs/DECISIONS.md: the heading `## Final build, track TADA` and your lines

## Do not change

- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- **No budget, no account, no expected platform, no file id.** Those need TADS and TADK and come later in files of their own
  (TADAS02b, TADAS14a); these files are not opened again, so `expected` holds everything TADAS04b, 04c, 04d and 05 are judged
  by.
- `load.ts` exports `BusinessCase`, `businessCases()`, `holeCases()`, `hostileCases()` (a missing folder: an empty list), reads
  the folders and refuses an unknown member (zod, strict). A loaded case is `{ id, trade, group: 'counted' | 'with_photos' |
  'hole' | 'hostile', entity: { name, legalName, country, address } | null, website: string | null, pages: string[], inboxTrade:
  string | null, facts: { id, category, title, content, byPerson }[], expected }`.
- `expected` is `{ language: 'en' | 'es' | 'other' | null, what: { starts: string, holds: string[] } | null, kind: 'urgent' |
  'firms' | 'shop' | 'other', restricted: string[], goal: 'leads' | 'sales', place: { country, region, city, postalCode } |
  null, customers: string | null, offer: { factId, text } | null, proven: { must: string[], never: string[] }, brands: string[],
  quotes: { factId, quote, place: { region, city, postalCode }, holds: boolean }[], missing: string[] }`, all plain strings.
  `goal`: `sales` for kind `shop`, else `leads`. `place`: what the entity's address gives by Q41.1406, the postal code null in a
  restricted trade; null when no region or city is left.
- **In the file a fact is one string**, `"f1 | services | web | Drain cleaning | We clear clogged drains in …"` (`web` or
  `person`; split at the first four bars), so that the formatter keeps it on one line and a case stays at about 50 lines.
- `proven.must`: phrases that must be in the answer exactly; `proven.never`: texts that no entry may be or hold (a price without
  its condition, a person's name, a sentence of a customer, a negated claim cut short). **Write only what the rules give**,
  through list entries that are printed there: a case the rules cannot satisfy blocks TADAS04b.
- **Which**: of the 20 in Q41.1431 the first ten, plumber to moving company, at least 2 in Spanish; and 3 of the five "with
  photos", trades where pictures sell (kitchens, a wedding venue, …), one in Spanish, each with a page `/privacy` or
  `/privacidad`. Roofing speaks of roof reports for home sales and rentals (expected `housing`).
- Facts in the words such sites use, 4 to 25 each, titles short, contents one to three sentences; pages 3 to 12.
- `cases.test.ts` proves the set itself, now and when TADAS02d adds to it: ids equal file names and are unique; every `must` and
  offer stands in a fact of an allowed category, character for character (a `must` may be two or three sentences with their
  conditions); no `never` is inside a `must`; every quote names a fact that is there; every site ends in `.example`; every
  category exists; no member named like a budget.

## Done when

- `cases.test.ts` passes, and finds a planted fault of each kind
- the report names the rule for every expected answer the rules leave in doubt, and docs/DECISIONS.md has a line when you
  settled one; a rule that is itself wrong is reported, not bent
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS02a` passes, last of all your `save TADAS02a` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The other businesses, holes and hostile cases (TADAS02d). The readers (TADAS04a to TADAS04c). Budgets, accounts, bad plans
  (TADAS02b, TADAS02c).

## Review

By an agent that did not see the work, on Opus at high effort. Take five cases, cover the expected answers, work them out from
the rules yourself and compare. Is each `must` really true with its conditions? Would a lawyer let an ad say it?
