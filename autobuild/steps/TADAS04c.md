# TADAS04c · Kind of business and restricted trades

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: A module without a caller passes; the list is JSON, which `no-crm-code` does not read.
- Requirements: Q41.1408. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1408`
- Independent of (may be built beside; contract file, section 7): TADAS04b, TADAS03a, TADAS09a, TADAS10a.

## Outcome

Code says what kind of business a tenant is and whether its trade is restricted, by our own list of words, and shows which word
decided.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- autobuild/steps/TADA-brief-rules.md, "Kind of business"
- packages/server/src/advertising/planner/knowledge.ts (`BusinessFact`); packages/server/test/advertising/planner/cases/load.ts
  and four case files (roofing, staffing agency, online shop, the political hole)

## Owns

- packages/server/src/advertising/planner/trades.json, packages/server/src/advertising/planner/trades.ts
- packages/server/test/advertising/planner/trades.test.ts

## Do not change

- packages/server/test/advertising/planner/cases/** and packages/server/test/advertising/planner/cases.test.ts: the cases are
  the specification of this step.
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `trades.json`: `{ urgent, firms, shop, housing, employment, credit, political }`, each `{ en: string[], es: string[] }`, 15 to
  60 entries a language, our own words.
- `trades.ts`, pure: `findTrade(input: { facts: readonly BusinessFact[]; inboxTrade: string | null }): TradeFound`; `TradeFound`
  is `{ kind: BusinessKind; restricted: RestrictedTrade[]; hits: { list; word; factId: string | null }[] }`. `BusinessKind` is
  `'urgent' | 'firms' | 'shop' | 'other'`. `RestrictedTrade` is taken from the keys of the file, not written as a type named
  like the kernel's; TADAS04d proves that it fits the kernel's `Category`.
- `restricted` in the order housing, employment, credit, political; `hits` at most 20, for staff.
- What restricted means for targeting is not here (TADAS04d, TADAS08, TADAS09c).
- Whole words after `comparable`; build the lookup once.

## Done when

- `trades.test.ts` runs every case of the three folders (`kind`, `restricted`), each point of the rules, both languages, and
  shows that "home", "we are hiring" and "campaign signs" restrict nothing
- the list: no entry twice, no entry in two of `urgent`, `firms`, `shop`
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/trades.test.ts packages/server/test/advertising/planner/imports.test.ts`,
  `node autobuild/steps/tada-checks.mjs free`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS04c` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- Held trades of managed accounts (TADM). The order of platforms per kind (TADAS06).

## Review

By an agent that did not see the work, on Opus at high effort. Name ten real trades per restricted category from memory, in both
languages, and see that each is found; and ten harmless trades that must not be. A reviewer does not run the full `pnpm verify`.
